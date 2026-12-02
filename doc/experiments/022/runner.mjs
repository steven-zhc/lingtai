// Prototype for doc/design/zh/e2e-acceptance.md §九 step 1: read an acceptance
// script, run it in a real browser one step at a time, with `claude -p` doing
// only "which element" (do:) and "what value" (check:), and code doing every
// comparison. Throwaway: it measures, it is not the verify subsystem.
//
//   node runner.mjs <script.md> --base http://localhost:PORT --out <dir>
//        [--seed "<cmd>"]  given: lines run `<cmd> <name> '<json>'`
//        [--model haiku] [--judge-model sonnet]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : dflt;
};
const scriptPath = argv[0];
const BASE = opt('base');
const OUT = resolve(opt('out', 'out'));
const SEED = opt('seed');
const MODEL = opt('model', 'haiku');
const JUDGE_MODEL = opt('judge-model', 'sonnet');
mkdirSync(OUT, { recursive: true });

// ---------- parse ----------
export function parse(text) {
  const cases = [];
  let title = '';
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('# ')) title = line.slice(2);
    else if (line.startsWith('## ')) cases.push((cur = { name: line.slice(3), steps: [] }));
    else if (line.startsWith('- ') && cur) {
      const m = line.slice(2).match(/^(given|do|check|look):\s*(.*)$/);
      if (!m) throw new Error(`unknown step: ${line}`);
      cur.steps.push({ kind: m[1], text: m[2] });
    }
  }
  return { title, cases };
}

// check: <description> (= | contains | matches | count =) <expected>
export function parseCheck(text) {
  const m = text.match(/^(.*?)\s+(count =|=|contains|matches)\s+(.+)$/);
  if (!m) throw new Error(`check without an operator: ${text}`);
  let expected = m[3].trim();
  if (/^".*"$/.test(expected)) expected = expected.slice(1, -1);
  return { description: m[1].trim(), op: m[2], expected };
}

// ---------- model ----------
let spent = 0;
function ask({ system, prompt, schema, model = MODEL, tools = '', addDir }) {
  const args = [
    '-p', '--model', model, '--tools', tools, '--strict-mcp-config',
    '--setting-sources', '', '--no-session-persistence',
    '--output-format', 'json', '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
  ];
  if (tools) args.push('--allowedTools', tools);
  if (addDir) args.push('--add-dir', addDir);
  const t0 = Date.now();
  return new Promise((ok, fail) => {
    const p = spawn('claude', args, { cwd: OUT, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', () => {
      try {
        const d = JSON.parse(out);
        spent += d.total_cost_usd ?? 0;
        ok({
          answer: d.structured_output,
          cost: d.total_cost_usd,
          ms: Date.now() - t0,
          tokensIn: (d.usage?.input_tokens ?? 0) + (d.usage?.cache_creation_input_tokens ?? 0) + (d.usage?.cache_read_input_tokens ?? 0),
        });
      } catch {
        fail(new Error(`claude: ${err || out}`));
      }
    });
    p.stdin.end(prompt);
  });
}

const ACT_SYSTEM = `You operate a web page for an acceptance test, one step at a time.
You get one instruction and an accessibility snapshot of the page, where elements carry [ref=eN].
Answer with the single element the instruction means and the action to perform on it.
If no element on the page matches the instruction, answer ref null and say why. Never guess a ref that is not in the snapshot.`;
const ACT_SCHEMA = {
  type: 'object',
  properties: {
    ref: { type: ['string', 'null'] },
    action: { enum: ['click', 'fill', 'press', 'hover'] },
    value: { type: 'string', description: 'text to fill or key to press; empty otherwise' },
    reason: { type: 'string' },
  },
  required: ['ref', 'action', 'reason'],
};

const EXTRACT_SYSTEM = `You read values off a web page for an acceptance test.
You get a description of one thing on the page and an accessibility snapshot where elements carry [ref=eN].
When the description asks for the page's address, return it with ref "url".
Return the value exactly as the page shows it (its visible text, verbatim; for a link target, the URL), and the ref of the element you read it from.
For a list ("in order", "top to bottom"), return the items joined by ", " and the ref of the element that contains them all.
If the thing described is not on the page, answer found false. Do not invent or normalise text.`;
const EXTRACT_SCHEMA = {
  type: 'object',
  properties: {
    found: { type: 'boolean' },
    value: { type: 'string' },
    ref: { type: ['string', 'null'] },
    reason: { type: 'string' },
  },
  required: ['found', 'value', 'ref'],
};

const JUDGE_SYSTEM = `You judge a screenshot for an acceptance test. Read the image file you are given with the Read tool,
then answer the question about what it shows: YES, NO, or INVALID when the screenshot cannot answer it. Give the reason in one or two sentences, naming what you saw.`;
const JUDGE_SCHEMA = {
  type: 'object',
  properties: { verdict: { enum: ['YES', 'NO', 'INVALID'] }, reason: { type: 'string' } },
  required: ['verdict', 'reason'],
};

// ---------- steps ----------
const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

// Ready = the snapshot stops changing (skeletons streamed in), at most 10 s.
async function settle(page) {
  let last = '';
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(250);
    const now = await page.ariaSnapshot().catch(() => '');
    if (now && now === last) return;
    last = now;
  }
}

async function snapshot(page) {
  return page.ariaSnapshot({ mode: 'ai' });
}

async function provenance(page, ref, value) {
  // The value has to be on the element the model named: its text, or for a
  // link its href. Otherwise the model read it from nowhere.
  if (!ref) return { ok: false, why: 'no ref' };
  if (ref === 'url') {
    const ok = page.url().includes(value);
    return { ok, why: ok ? '' : `"${value}" is not in the address ${page.url()}`, locator: 'page.url()' };
  }
  try {
    const loc = page.getByRef(ref);
    // textContent, not innerText: innerText applies text-transform, so a
    // heading styled uppercase reads "MERGED" while the snapshot says "Merged".
    const text = norm(await loc.textContent({ timeout: 2000 }));
    const href = (await loc.getAttribute('href', { timeout: 2000 }).catch(() => null)) ?? '';
    const parts = norm(value).split(', ');
    const ok = parts.every((p) => text.includes(p) || (href && href.includes(p)));
    let locator = null;
    try { locator = (await loc.normalize()).toString(); } catch {}
    return { ok, why: ok ? '' : `"${value}" is not in ${ref}'s text "${text.slice(0, 200)}" or href "${href}"`, locator };
  } catch (e) {
    return { ok: false, why: `ref ${ref}: ${e.message.split('\n')[0]}` };
  }
}

function compare(op, actual, expected) {
  const a = norm(actual);
  switch (op) {
    case '=': return a === norm(expected);
    case 'contains': return a.includes(norm(expected));
    case 'matches': return new RegExp(expected).test(a);
    case 'count =': return a.split(', ').filter(Boolean).length === Number(expected);
  }
}

async function runStep(page, step, i, dir) {
  const r = { kind: step.kind, text: step.text, ok: false, calls: [] };
  const t0 = Date.now();
  if (step.kind === 'given') {
    const m = step.text.match(/^(\w+)\s*(.*)$/);
    if (!SEED) throw new Error('given: without --seed');
    await new Promise((ok, fail) => {
      const p = spawn('sh', ['-c', `${SEED} ${m[1]} '${m[2] || '{}'}'`], { stdio: 'inherit' });
      p.on('close', (c) => (c === 0 ? ok() : fail(new Error(`seed ${m[1]} exited ${c}`))));
    });
    r.ok = true;
  } else if (step.kind === 'do' && step.text.startsWith('open /')) {
    // A route is navigation, not a choice: no model.
    // Not networkidle: the board holds /api/stream open for live refresh.
    await page.goto(BASE + step.text.slice(5).trim(), { waitUntil: 'load', timeout: 120000 });
    await settle(page);
    r.ok = true;
  } else if (step.kind === 'do') {
    const snap = await snapshot(page);
    const c = await ask({ system: ACT_SYSTEM, prompt: `Instruction: ${step.text}\n\nSnapshot:\n${snap}`, schema: ACT_SCHEMA });
    r.calls.push(c);
    r.answer = c.answer;
    if (c.answer.ref) {
      const loc = page.getByRef(c.answer.ref);
      try { r.locator = (await loc.normalize()).toString(); } catch {}
      if (c.answer.action === 'fill') await loc.fill(c.answer.value ?? '');
      else if (c.answer.action === 'press') await loc.press(c.answer.value ?? 'Enter');
      else if (c.answer.action === 'hover') await loc.hover();
      else {
        // A Next.js Link navigates client-side: it fetches `?_rsc=` first and
        // moves the address only once the route is there, which in dev is a
        // compile. If a navigation started, wait for the address to move.
        const before = page.url();
        let rsc = false;
        const seen = (req) => { if (req.url().includes('_rsc=')) rsc = true; };
        page.on('request', seen);
        await loc.click();
        await page.waitForTimeout(1000);
        page.off('request', seen);
        if (rsc) await page.waitForURL((u) => u.href !== before, { timeout: 90000 }).catch(() => {});
      }
      await page.waitForLoadState('load').catch(() => {});
      await settle(page);
      r.ok = true;
    } else r.why = `no element: ${c.answer.reason}`;
  } else if (step.kind === 'check') {
    const { description, op, expected } = parseCheck(step.text);
    const snap = await snapshot(page);
    r.snapshotChars = snap.length;
    // The expected value never reaches the model (rule 2).
    const c = await ask({ system: EXTRACT_SYSTEM, prompt: `Describe: ${description}\n\nPage address: ${page.url()}\n\nSnapshot:\n${snap}`, schema: EXTRACT_SCHEMA });
    r.calls.push(c);
    r.answer = c.answer;
    r.expected = expected;
    if (!c.answer.found) r.why = `not found: ${c.answer.reason ?? ''}`;
    else {
      const p = await provenance(page, c.answer.ref, c.answer.value);
      r.locator = p.locator;
      if (!p.ok) r.why = `provenance: ${p.why}`;
      else {
        r.ok = compare(op, c.answer.value, expected);
        if (!r.ok) r.why = `got "${c.answer.value}", want ${op} "${expected}"`;
      }
    }
  } else if (step.kind === 'look') {
    const shot = join(dir, `${String(i).padStart(2, '0')}-look.png`);
    await page.screenshot({ path: shot, fullPage: true });
    const c = await ask({
      system: JUDGE_SYSTEM, model: JUDGE_MODEL, tools: 'Read', addDir: dir,
      prompt: `Screenshot: ${shot}\n\nQuestion: ${step.text}`, schema: JUDGE_SCHEMA,
    });
    r.calls.push(c);
    r.answer = c.answer;
    r.ok = true; // look: is evidence in 0.17, never red/green
    r.evidenceOnly = true;
  }
  r.ms = Date.now() - t0;
  await page.screenshot({ path: join(dir, `${String(i).padStart(2, '0')}-${step.kind}.png`) }).catch(() => {});
  return r;
}

// ---------- main ----------
const script = parse(readFileSync(scriptPath, 'utf8'));
const browser = await chromium.launch();
const results = { title: script.title, base: BASE, model: MODEL, cases: [] };
const started = Date.now();
for (const [ci, uc] of script.cases.entries()) {
  const dir = join(OUT, `uc${ci + 1}`);
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.tracing.start({ screenshots: true, snapshots: true });
  const page = await context.newPage();
  const res = { name: uc.name, steps: [], ok: true };
  for (const [i, step] of uc.steps.entries()) {
    let r;
    try {
      r = await runStep(page, step, i, dir);
    } catch (e) {
      r = { kind: step.kind, text: step.text, ok: false, why: `error: ${e.message.split('\n')[0]}` };
    }
    res.steps.push(r);
    const cost = (r.calls ?? []).reduce((s, c) => s + (c.cost ?? 0), 0);
    console.log(`${r.ok ? (r.evidenceOnly ? 'LOOK' : ' ok ') : 'FAIL'} ${step.kind}: ${step.text}  [${r.ms ?? '-'}ms $${cost.toFixed(4)}]${r.why ? `\n      ${r.why}` : ''}${r.evidenceOnly ? `\n      ${r.answer?.verdict}: ${r.answer?.reason}` : ''}`);
    // A check that fails changes nothing on the page, so the case goes on and
    // every check reports; only a failed given:/do: leaves nothing to check.
    if (!r.ok) { res.ok = false; if (step.kind !== 'check') break; }
  }
  await context.tracing.stop({ path: join(dir, 'trace.zip') });
  await context.close();
  results.cases.push(res);
  console.log(`${res.ok ? 'GREEN' : 'RED'}  ${uc.name}`);
}
await browser.close();
results.ms = Date.now() - started;
results.cost = spent;
writeFileSync(join(OUT, 'result.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.cases.every((c) => c.ok) ? 'GREEN' : 'RED'}  ${(results.ms / 1000).toFixed(1)}s  $${spent.toFixed(4)}`);
process.exit(results.cases.every((c) => c.ok) ? 0 : 1);
