/**
 * The agent action.
 *
 * Everything here is about the three properties experiment 001 said the action
 * lives or dies by: the reviewer is cold, a finding without a failure scenario
 * is not a finding, and severity is not the reviewer's to soften.
 */
import type { RunOutcome, RunRequest, Runtime } from '@lingtai/agent'
import { sessionIdFor } from '@lingtai/agent'
import {
  REFUSED_ABOUT,
  REVIEW_ANSWER_JSON_SCHEMA,
  SEVERITIES,
  askedText,
  expandPrompt,
  parsePayload,
  type ComposedPrompt,
} from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  NEEDS_INPUT,
  redoParagraph,
  type Action,
  type ActionContext,
  type ActionEvent,
  type ActionFinding,
} from '../src/action.ts'
import {
  type AgentActionDeps,
  buildDesignPrompt,
  designPromptParts,
  buildReviewPrompt,
  landedOnBaseBlock,
  landedPathsSection,
  parseDraft,
  parseFindings,
  reviewPromptParts,
  verdictFor,
} from '../src/agent-action.ts'
import { REVIEW_THAT_DID_NOT_PARSE } from '../test/fixtures/review-269-attempt-3.ts'
import { createAgentAction, createDraftAction, runActionPipeline } from '../test/promise-actions.ts'

const ISSUE = { ref: '58', title: 'alias-aware skill merging', body: 'merge skills by alias' }

/** The recipe's default, written here rather than imported: this file is about
 *  the action's behaviour at *a* bound, not about which bound the schema picks. */
const DIFF_BYTES = 400_000

const outcome = (over: Partial<RunOutcome> = {}): RunOutcome => ({
  exitCode: 0,
  turns: 7,
  durationMs: 1234,
  costUsd: 0.42,
  text: null,
  failure: null,
  sessionId: 's',
  ...over,
})

/** Records what it was asked, so the test can assert on the prompt and the id. */
function reviewer(reply: RunOutcome): Runtime & { seen: RunRequest[] } {
  const seen: RunRequest[] = []
  return {
    seen,
    capabilities: {
      id: 'claude-code',
      hooks: [],
      canFailClosed: true,
      canRewriteToolCall: false,
      enforces: ['turns', 'wall'],
    },
    run: (request) => {
      seen.push(request)
      return Effect.succeed(reply)
    },
  }
}

/** A diff whose one hunk covers `src/x.ts` lines 40–44, where `finding()` sits. */
const HUNK_DIFF = [
  'diff --git a/src/x.ts b/src/x.ts',
  '--- a/src/x.ts',
  '+++ b/src/x.ts',
  '@@ -40,5 +40,5 @@',
  ' a',
  ' b',
  '-c',
  '+d',
  ' e',
  ' f',
  '',
].join('\n')

const actionWith = (reply: RunOutcome, diff = HUNK_DIFF, prompt = '') =>
  createAgentAction(
    { name: 'review', prompt },
    {
      runtime: reviewer(reply),
      issue: async () => ISSUE,
      diff: async () => diff,
      restore: async () => ({ untouched: true as const }),
      settingsPath: '/tmp/settings.json',
      limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
    },
  )

const context = { runId: 'pass-abc', onSha: 'a'.repeat(40), cwd: '/tmp/wt', env: {} }

const finding = (over: Record<string, unknown> = {}) => ({
  file: 'src/x.ts',
  line: 42,
  severity: 'blocker',
  claim: 'the guard is not asserted in the write',
  failureScenario: 'two writers interleave and the second overwrites the first',
  ...over,
})

describe('the review prompt', () => {
  it("says the attempt's cases are not in the diff and not the reviewer's, only when the read left one out (#1712)", () => {
    const spec = { name: 'review', prompt: '' }
    const without = buildReviewPrompt(spec, ISSUE, 'D', DIFF_BYTES)
    expect(without).not.toContain('acceptance cases')
    const prompt = buildReviewPrompt(spec, ISSUE, 'D', DIFF_BYTES, [], '', undefined, 'tickets/7/cases.md')
    expect(prompt).toContain('The acceptance cases for this ticket, `tickets/7/cases.md`, were written separately')
    expect(prompt).toContain('not in the diff below and they are not yours to review')
  })

  it('records the exclusion on the diff ref, and only then (#1712)', () => {
    const spec = { name: 'review', prompt: '' }
    const from = 'a'.repeat(40)
    const to = 'b'.repeat(40)
    const refOf = (excluded?: string) =>
      reviewPromptParts(
        spec,
        ISSUE,
        { text: 'D', from, to, ...(excluded === undefined ? {} : { excluded }) },
        DIFF_BYTES,
      )
        .map((p) => (typeof p === 'string' ? undefined : p.ref))
        .find((r) => r?._tag === 'Diff')
    expect(refOf()).toEqual({ _tag: 'Diff', from, to })
    expect(refOf('tickets/7/cases.md')).toEqual({ _tag: 'Diff', from, to, exclude: 'tickets/7/cases.md' })
  })

  it('asks for the class of a repeatable mistake, listed within this diff', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'THE-DIFF', DIFF_BYTES)
    expect(prompt).toContain('Name the class where the same mistake could occur elsewhere')
    expect(prompt).toMatch(/every place in\s+\*\*this diff\*\*/)
  })

  it('carries the ticket and the diff and nothing from the implementer', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'THE-DIFF', DIFF_BYTES)

    expect(prompt).toContain('#58 — alias-aware skill merging')
    expect(prompt).toContain('THE-DIFF')
    // The structural guarantee is the signature: `buildReviewPrompt` takes the
    // spec, the ticket and the diff, and there is no parameter through which
    // the implementer's output could arrive. Asserting the *word* "transcript"
    // is absent was the first version of this test and it was wrong — the
    // prompt says "no transcript", so the assertion failed on the sentence that
    // makes the guarantee. The real risk is the session id, and that is tested
    // against the action rather than the prompt.
    expect(prompt).toMatch(/nothing else/i)
  })

  it('fixes the severity rubric rather than leaving it to judgement', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'd', DIFF_BYTES)

    // 001 rated silent corruption `major`. The rubric exists to stop that, so
    // the words that correct it have to actually be in the prompt.
    expect(prompt).toContain('blocker')
    expect(prompt).toMatch(/silent corruption is a blocker/i)
    expect(prompt).toMatch(/take the higher one/i)
  })

  it('names concurrency and check-then-write first', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'd', DIFF_BYTES)

    // All four known defects in 001 were this one shape, and the experiment is
    // explicit that naming it is part of what was tested.
    expect(prompt).toMatch(/check-then-write/i)
    expect(prompt).toMatch(/no failure scenario, no finding/i)
  })

  it("appends a recipe's prompt without letting it replace the brief", () => {
    const spec = { name: 'review', prompt: 'watch the RLS policies' }
    const prompt = buildReviewPrompt(spec, ISSUE, 'd', DIFF_BYTES)

    expect(prompt).toContain('watch the RLS policies')
    // A recipe adds strictness and never removes it — the same rule everywhere.
    expect(prompt).toMatch(/silent corruption is a blocker/i)
  })

  it('truncates a diff rather than sending an unbounded one', () => {
    const huge = 'x'.repeat(DIFF_BYTES + 5_000)
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, huge, DIFF_BYTES)

    expect(prompt).toContain('[diff truncated at')
    expect(prompt.length).toBeLessThan(huge.length)
  })

  /**
   * **The one line `#293` adds to the contract**, and it is in the prompt or the
   * field is one nothing ever fills. The two words are `REFUSED_ABOUT`'s, read
   * from the array rather than spelled again, so a third value added there is a
   * red test here and not a reviewer answering a word the parser drops.
   */
  it('asks a refusing reviewer which kind of refusal it is, in the two words', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'd', DIFF_BYTES)

    expect(prompt).toMatch(/say what your findings are about/i)
    for (const word of REFUSED_ABOUT) expect(prompt).toContain(`"${word}"`)
    // And that not answering is a real answer — a reviewer told to pick one
    // anyway is a reviewer inventing the number this field exists to measure.
    // The schema (`#369`) makes that answer an explicit `null` rather than an
    // omitted key, so the prompt now says so in those words.
    expect(prompt).toMatch(/answer `null` whenever you cannot say which/i)
  })

  it('says nothing about a re-review when there is nothing to re-check', () => {
    // Every review before a fix is this one, and it has to be the prompt it was
    // — the block below is an addition and never a rewrite.
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'd', DIFF_BYTES)

    expect(prompt).not.toContain('must no longer happen')
  })
})

/**
 * **`## How to report` is the last thing a reviewer reads, never the middle of
 * the prompt** (`#368`). A cold reviewer answered in prose instead of the
 * schema's shape on a first review and on a re-review, both times with this
 * contract sitting above the recheck block and the diff. The reorder is at
 * most a contributing fix alongside the schema itself (`#369`) — these pin the
 * contract's position rather than claim the reorder alone explains either
 * occurrence, which the tests above already cover in another way.
 */
describe("the output contract's place in the prompt", () => {
  it('comes after the diff on a plain review', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'THE-DIFF', DIFF_BYTES)

    const contract = prompt.indexOf('## How to report')
    expect(contract).toBeGreaterThan(prompt.lastIndexOf('```diff'))
    expect(contract).toBeGreaterThan(prompt.indexOf('THE-DIFF'))
  })

  it("stays after the diff and a recipe's own extras", () => {
    const prompt = buildReviewPrompt(
      { name: 'review', prompt: 'watch the RLS policies' },
      ISSUE,
      'THE-DIFF',
      DIFF_BYTES,
    )

    const contract = prompt.indexOf('## How to report')
    expect(contract).toBeGreaterThan(prompt.lastIndexOf('```diff'))
    expect(contract).toBeGreaterThan(prompt.indexOf('watch the RLS policies'))
  })

  it('stays after a diff truncated for being over the byte limit', () => {
    const huge = 'x'.repeat(DIFF_BYTES + 5_000)
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, huge, DIFF_BYTES)

    expect(prompt.indexOf('## How to report')).toBeGreaterThan(prompt.lastIndexOf('[diff truncated at'))
  })
})

/**
 * The re-review, which is the acceptance contract of the fix loop
 * ([0038](../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md) §2).
 *
 * **The reviewer and the fixer are both agents**, so a fix that makes a
 * finding's *text* go away — the line deleted, the symbol renamed, a suppression
 * added — passes a review that is asked whether it still has the same complaint.
 * The guard is that it is asked something else: whether the sequence still
 * produces the outcome, against a scenario written before anybody knew what the
 * fix would be.
 */
describe('asking the reviewer again after a fix', () => {
  const scenario =
    'call deliver() while the log file is unreadable; readFile throws, the catch\n' +
    'swallows it, and the promise resolves as a success'
  const refused = [finding({ failureScenario: scenario })] as never[]

  /**
   * The recheck block's own text — the slice between its heading and the
   * diff's. `toContain("failureScenario")` over the *whole* prompt would also
   * be satisfied by `CONTRACT`'s own prose if a future edit ever named the key
   * there, which is exactly the weakening attempt 1's review caught: assert
   * against this slice, not the prompt as a whole.
   */
  function recheckSlice(prompt: string): string {
    const start = prompt.indexOf('## Scenarios that must no longer happen')
    if (start === -1) return ''
    const end = prompt.indexOf('## The diff', start)
    return prompt.slice(start, end === -1 ? undefined : end)
  }

  it('quotes every failure scenario verbatim, because the fixer cannot author it', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'THE-FIXED-DIFF', DIFF_BYTES, refused)

    // Verbatim, line for line. A paraphrase here is a looser criterion than the
    // one the fixer was held to, which is worse than having none.
    for (const line of scenario.split('\n')) expect(prompt).toContain(line.trim())
    expect(prompt).toContain('src/x.ts:42')
    expect(prompt).toContain('blocker')
  })

  it('asks whether the sequence still happens, not whether the finding is still reported', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'd', DIFF_BYTES, refused)

    expect(prompt).toMatch(/does that sequence still produce that outcome/i)
    // The Goodhart move, named: deleting the code is the cheap way to make a
    // finding's text go away, and the prompt has to refuse it in as many words.
    expect(prompt).toMatch(/deleted, renamed, moved or suppressed is not, on its own, a\s+fix/i)
    expect(prompt).toMatch(/still reachable by \*any\* path is still a finding/i)
  })

  it('keeps the rubric, the checklist and the diff exactly as they were', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'THE-DIFF', DIFF_BYTES, refused)

    // Not a second kind of action. A re-review that lost the rubric would rate the
    // fix's own defects the way 001's reviewer rated silent corruption.
    expect(prompt).toMatch(/silent corruption is a blocker/i)
    expect(prompt).toMatch(/check-then-write/i)
    expect(prompt).toContain('THE-DIFF')
  })

  it('keeps the output contract after the recheck block and the diff, not between them', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'THE-FIXED-DIFF', DIFF_BYTES, refused)

    const contract = prompt.indexOf('## How to report')
    expect(contract).toBeGreaterThan(prompt.indexOf('Scenarios that must no longer happen'))
    expect(contract).toBeGreaterThan(prompt.lastIndexOf('```diff'))
  })

  it("says a surviving scenario's verdict goes in the finding, not beside it", () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'd', DIFF_BYTES, refused)
    const slice = recheckSlice(prompt)

    expect(slice).toMatch(/`claim`/)
    expect(slice).toMatch(/`failureScenario`/)
  })

  it('carries none of that recheck wording on a first review', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'd', DIFF_BYTES)

    expect(recheckSlice(prompt)).toBe('')
  })

  /**
   * **The contradiction attempt 1's own review found** (`#368`): a re-review
   * instructed, with no scope, that *every verdict is a finding* will emit one
   * per scenario even where the fix closed everything, and `parseFindings`
   * keeps them all — a correct diff refused. Nothing here may read that way,
   * and the empty-list answer has to still be reachable in words.
   */
  it('never tells the reviewer every verdict is a finding, unqualified', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'd', DIFF_BYTES, refused)
    const slice = recheckSlice(prompt)

    // "finding" singular, not "findings list" — the empty-list sentence below
    // says "empty findings list" and must not trip this. No copula required,
    // so "becomes a finding", "belongs in a finding" and "gets its own finding"
    // are caught the same as "is a finding".
    expect(slice).not.toMatch(/\b(every|each) (verdict|scenario)\b[^.]*\bfinding\b/i)
  })

  it("puts the surviving-scenario bullet before the simply-not-reported one, so the scope isn't overridden", () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'd', DIFF_BYTES, refused)
    const bullets = recheckSlice(prompt).split(/\n- /)

    const reachable = bullets.findIndex((b) => /still reachable/.test(b))
    // Wrapped across a line break in the prompt, so the check has to tolerate one.
    const notReported = bullets.findIndex((b) => /simply not\s+reported/.test(b))
    expect(reachable).toBeGreaterThanOrEqual(0)
    expect(notReported).toBeGreaterThan(reachable)
  })

  it('can answer an empty findings list where every scenario is closed and nothing else is wrong', () => {
    const prompt = buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'd', DIFF_BYTES, refused)

    expect(recheckSlice(prompt)).toMatch(/\{"findings":\[\]\}/)
  })

  it('runs under an id of its own, so it is not asked whether it still agrees with itself', async () => {
    const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async () => 'a diff',
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/s.json',
        limits: { turns: 40, wallMs: 1000, diffBytes: DIFF_BYTES },
      },
    )

    await action.run(context)
    await action.run({ ...context, onSha: 'b'.repeat(40), recheck: refused })

    // The session id is a function of the run id, so a re-review sharing the
    // first review's id would resume that session — warm, and agreeing with
    // itself by construction.
    expect(runtime.seen[1]?.runId).not.toBe(runtime.seen[0]?.runId)
    expect(runtime.seen[1]?.prompt).toContain('Scenarios that must no longer happen')
    expect(runtime.seen[0]?.prompt).not.toContain('Scenarios that must no longer happen')
  })

  /**
   * **The round the id forgot** (`#195`).
   *
   * The test above sends findings, and findings were the only path that carried
   * the commit. A refusal that has none — a red build, an answer that would not
   * parse, a reviewer that did not finish — buys a round all the same and sends
   * `recheck` empty, and that round's review used to run under the id round 1
   * had already used. Claude Code refuses a `--session-id` it has been given
   * before, so it died in one second with no receipt, the round was spent, and
   * `ticket-lingtai-192` reached a person with no verdict about its diff at all.
   *
   * The runtime here refuses a repeat the way the binary does, through the same
   * `sessionIdFor` the adapter derives it with — so what is pinned is the UUID
   * and not the shape of the string it is made from.
   *
   * **And the assertion is that the second review produced a verdict**, not
   * that the two ids differ: two ids that differ and a review that never ran is
   * the bug, wearing the fix's clothes.
   */
  it('reviews the round after a refusal that carried no findings, under a session of its own', async () => {
    const taken = new Set<string>()
    const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
    runtime.run = (request) =>
      Effect.sync(() => {
        runtime.seen.push(request)
        const session = sessionIdFor(request.runId)
        if (taken.has(session)) {
          // `pass-9e510ffc`, verbatim: one second, exit 1, nothing on the stream.
          return outcome({
            exitCode: 1,
            turns: 0,
            costUsd: null,
            text: null,
            failure: { kind: 'crash', detail: `Error: Session ID ${session} is already in use.` },
          })
        }
        taken.add(session)
        return outcome({ text: '{"findings":[]}' })
      })
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async () => 'a diff',
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/s.json',
        limits: { turns: 40, wallMs: 1000, diffBytes: DIFF_BYTES },
      },
    )

    // One run, two rounds. The head moves because a round is only bought when
    // the fixer committed, and nothing else about the context changes.
    const first = await action.run({ ...context, onSha: 'a'.repeat(40) })
    const second = await action.run({ ...context, onSha: 'b'.repeat(40), round: 2 })

    expect(first.verdict).toBe('passed')
    expect(second.verdict).toBe('passed')
    expect(second.evidence).not.toContain('already in use')
  })
})

describe("reading the reviewer's answer", () => {
  it('takes findings out of a fenced block, which is what models actually emit', () => {
    const { findings, parsed } = parseFindings(
      'Here is what I found:\n\n```json\n' + JSON.stringify({ findings: [finding()] }) + '\n```\n',
    )

    expect(parsed).toBe(true)
    expect(findings).toHaveLength(1)
    expect(findings[0]?.claim).toContain('not asserted in the write')
  })

  it('drops a finding with no failure scenario', () => {
    const { findings, parsed } = parseFindings(
      JSON.stringify({
        findings: [finding(), { file: 'a.ts', line: 1, severity: 'major', claim: 'this feels wrong' }],
      }),
    )

    expect(parsed).toBe(true)
    // An observation without a scenario is an opinion, and opinions are what
    // made the old review queue unworkable. The rule is in the prompt; this is
    // what makes it true rather than aspirational.
    expect(findings).toHaveLength(1)
  })

  it('treats an empty list as a real answer, not as a failure to answer', () => {
    const { findings, parsed } = parseFindings('{"findings":[]}')

    expect(parsed).toBe(true)
    expect(findings).toEqual([])
  })

  it('keeps a class, and leaves no key for a null, empty or absent one', () => {
    const read = (over: Record<string, unknown>) =>
      parseFindings(JSON.stringify({ findings: [finding(over)] })).findings[0]!
    expect(read({ class: ' a failed read taken as empty ' }).class).toBe('a failed read taken as empty')
    expect('class' in read({ class: null })).toBe(false)
    expect('class' in read({ class: '  ' })).toBe(false)
    expect('class' in read({})).toBe(false)
  })

  it('reads an unrecognised severity as the highest, not the lowest', () => {
    const { findings } = parseFindings(JSON.stringify({ findings: [finding({ severity: 'meh' })] }))

    // The rubric exists because severity ran *low*. Guessing downwards on a
    // malformed answer would reintroduce exactly that.
    expect(findings[0]?.severity).toBe('blocker')
  })

  /**
   * **And *unrecognised* is decided by `SEVERITIES`, which is where a second
   * copy of the ladder goes red** (`#237`).
   *
   * The check above held its own `"blocker" | "major" | "minor"`, linked to
   * nothing, so a severity added to the enum was unrecognised here and
   * recorded as `blocker` by the line directly above — the gentlest new rung
   * arriving as the harshest, refusing the action and buying a fix round. That
   * is the failure a reader of `SEVERITIES`' comment would have walked into,
   * and walking the array rather than naming three members is what makes it a
   * failing test rather than a claim.
   */
  it('keeps every severity that is on the ladder, whatever the ladder is', () => {
    for (const severity of SEVERITIES) {
      const { findings } = parseFindings(JSON.stringify({ findings: [finding({ severity })] }))

      expect(findings[0]?.severity, severity).toBe(severity)
    }
  })

  it('says it could not parse rather than reporting no findings', () => {
    // The difference matters: "nothing wrong" and "I could not read the answer"
    // must not both render as a green action.
    expect(parseFindings('I looked at it and it seems fine to me.')).toEqual({
      findings: [],
      parsed: false,
    })
    expect(parseFindings(null).parsed).toBe(false)
  })

  /**
   * **`#262`'s answer, prose and all** (`#272`).
   *
   * The reviewer verified every citation in the diff — `endingOf`, `StepWork`,
   * `StepBody`, the package graph, the twelve plugins' `notBuiltYet` values,
   * that the commit avoided GitHub's closing verbs — and said `{"findings":[]}`.
   * `indexOf("{")` found the brace in `` `{ending:"passed"}` `` instead, so the
   * candidate was that fragment followed by a paragraph of English; there was no
   * fence to fall back to, and a clean review was refused with *the reviewer's
   * answer was not readable as findings*. A person had to waive it.
   *
   * **This punished exactly the behaviour the prompt asks for**: the more
   * precisely a reviewer quotes the code, the more braces its prose carries.
   */
  it('reads an answer whose prose quotes a brace, because it ends in findings', () => {
    const answer = [
      'I checked every citation in the diff against the files.',
      '',
      '- `endingOf` at `run-attempt.ts:1473` maps each event to what the table says: `StepPassed` = `{ending:"passed"}`,',
      '  `StepFailed` = `{ending:"failed"}`. Both hold.',
      '- `StepWork` is at `440` and `StepBody` at `532`, as the diff claims.',
      '- The package graph holds: nothing new is imported across the seam.',
      '- All twelve plugins carry a `notBuiltYet` value.',
      '- The commit body mentions `#231` with no closing verb beside it.',
      '',
      'Nothing to report.',
      '',
      '{"findings":[]}',
    ].join('\n')

    const { findings, parsed } = parseFindings(answer)

    // `parsed` is the whole point: an empty list is an answer, and this one was
    // read as a refusal for want of knowing where it started.
    expect(parsed).toBe(true)
    expect(findings).toEqual([])
  })

  it('reads a finding under prose that quotes a brace, nested braces and all', () => {
    // And this is why it is *every* brace rather than `lastIndexOf` alone: the
    // last brace in a non-empty answer opens the last finding, not the object.
    const { findings, parsed } = parseFindings(
      `The ending table says \`{ending:"passed"}\`, which is where this goes wrong.\n\n` +
        JSON.stringify({ findings: [finding()] }),
    )

    expect(parsed).toBe(true)
    expect(findings).toHaveLength(1)
  })

  it('still refuses an answer truncated mid-object', () => {
    // `#253`'s attempt 1, where the answer was cut off mid-JSON and was readable
    // only by luck. Scanning every brace must not turn *cannot be read* into a
    // green action: no position in a truncated object parses, and that is the
    // whole of the difference the refusal downstream is for.
    const { findings, parsed } = parseFindings(
      `Here is what I found.\n\n{"findings":[{"file":"run-attempt.ts","line":1473,"severity":"major","claim":"the ending is`,
    )

    expect(parsed).toBe(false)
    expect(findings).toEqual([])
  })

  /**
   * **`#269` attempt 3's own answer, and what it cost** (`#279`).
   *
   * Four findings — a `major` with a failure scenario and three minors — ending one
   * closing brace short of valid JSON, with `stop_reason: end_turn`: the model
   * believed it had finished. 61 turns, $8.97, and the pass then parked as though
   * the reviewer had held an opinion not worth a round, because `parsed` stopped at
   * this function.
   *
   * The assertion is `false` and not a repair. Reading four findings out of an
   * object that does not close would mean guessing where the writer meant to stop,
   * and the case above is the rule: no position in a truncated object parses. What
   * `#279` changed is that *this* answer and `{"findings":[]}` no longer reach the
   * router as the same thing.
   */
  it('refuses the answer that was dropped whole, which is a truncation and not a fence', () => {
    // Not a fenced block and not prose around a brace: there is no fence to strip,
    // an inner `{` is followed by the rest of the array, and the outer one never
    // closes. So every candidate fails and the answer is refused.
    expect(REVIEW_THAT_DID_NOT_PARSE).not.toContain('```')
    expect(REVIEW_THAT_DID_NOT_PARSE.startsWith('{"findings":[')).toBe(true)
    expect(REVIEW_THAT_DID_NOT_PARSE.endsWith('}]')).toBe(true)

    expect(parseFindings(REVIEW_THAT_DID_NOT_PARSE)).toEqual({ findings: [], parsed: false })

    // And the fixture is only worth keeping while that is true of it: one more
    // brace and it parses, which is the thing a tidy-up would quietly do.
    expect(parseFindings(`${REVIEW_THAT_DID_NOT_PARSE}}`)).toMatchObject({ parsed: true })
  })

  /**
   * **The reviewer's own classification of its refusal, taken as it was said**
   * (`#293`, for `#223`).
   *
   * Both words, off `REFUSED_ABOUT` rather than spelled here, for the reason the
   * severity walk above reads `SEVERITIES`.
   */
  it('takes the two words the reviewer may classify its refusal with', () => {
    for (const about of REFUSED_ABOUT) {
      expect(parseFindings(JSON.stringify({ about, findings: [finding()] }))).toMatchObject({
        parsed: true,
        about,
      })
    }
  })

  /**
   * **Absent is the third state, and nothing here invents a value for it.**
   *
   * A `severity` off the ladder is raised to the worst, because the rubric is
   * something the reviewer was told and under-rating it is the failure 001
   * measured. There is no safe direction here: `lines` and `approach` are
   * opposite answers, and a repaired one would be counted as a reviewer's when
   * the whole point of the field is the count (0031 §1, `#223`'s own rule).
   */
  it('leaves the classification absent where the reviewer did not give one of the two', () => {
    const answers = [
      JSON.stringify({ findings: [finding()] }),
      JSON.stringify({ about: 'the lines', findings: [finding()] }),
      JSON.stringify({ about: 'Lines', findings: [finding()] }),
      JSON.stringify({ about: null, findings: [finding()] }),
      JSON.stringify({ about: ['lines'], findings: [finding()] }),
    ]

    for (const answer of answers) {
      const read = parseFindings(answer)
      expect(read.parsed).toBe(true)
      expect(read.findings).toHaveLength(1)
      // Absent, not `undefined` under a key: the spread is what carries *did not
      // say* through to the event, and a present key would survive a schema.
      expect(read).not.toHaveProperty('about')
    }
  })
})

describe('the verdict', () => {
  it('refuses on a blocker or a major, and allows a minor', () => {
    expect(verdictFor([{ ...finding(), severity: 'minor' } as never])).toBe('passed')
    expect(verdictFor([{ ...finding(), severity: 'major' } as never])).toBe('failed')
    expect(verdictFor([{ ...finding(), severity: 'blocker' } as never])).toBe('failed')
    expect(verdictFor([])).toBe('passed')
  })
})

describe('the action', () => {
  it("runs the reviewer under its own id, never the implementer's", async () => {
    const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async () => 'a diff',
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/s.json',
        limits: { turns: 40, wallMs: 1000, diffBytes: DIFF_BYTES },
      },
    )

    await action.run(context)

    // The session id is a pure function of the run id, so reusing the run's own
    // id would resume the implementer's session — a warm review wearing a cold
    // review's name, and no test would notice.
    expect(runtime.seen[0]?.runId).not.toBe(context.runId)
    expect(runtime.seen[0]?.runId).toContain('review')
  })

  /**
   * **`model:` reaches the spawn, or it is a price nobody is charged** (`#245`,
   * [0063](../../../doc/decisions-archive/0063-every-setting-is-the-recipes.md) §1's
   * *written, believed, and connected to nothing*).
   *
   * An operator writes `model: claude-haiku-4-5` on `review` to make cold
   * review cheap. The recipe resolves, `configHash` changes and the board draws
   * the new value — and if the key stopped at the schema every review would go
   * on running on the default model at the default price, with no refusal, no
   * warning and no log line saying it was dropped. The seam is this one, and
   * the assertion is on `RunRequest`: the adapter turns it into `--model`.
   */
  it("hands the recipe's model to the runtime, and omits the key when there is none", async () => {
    const deps = (runtime: Runtime) => ({
      runtime,
      issue: async () => ISSUE,
      diff: async () => 'a diff',
      restore: async () => ({ untouched: true as const }),
      settingsPath: '/tmp/s.json',
      limits: { turns: 40, wallMs: 1000, diffBytes: DIFF_BYTES },
    })

    const named = reviewer(outcome({ text: '{"findings":[]}' }))
    await createAgentAction({ name: 'review', prompt: '', model: 'claude-haiku-4-5' }, deps(named)).run(context)
    expect(named.seen[0]?.model).toBe('claude-haiku-4-5')

    // Absent stays absent, rather than becoming a name chosen here: what a
    // runtime defaults to is the runtime's to know, and `in` rather than
    // `toBeUndefined` because the claim is that no key was sent at all.
    const bare = reviewer(outcome({ text: '{"findings":[]}' }))
    await createAgentAction({ name: 'review', prompt: '' }, deps(bare)).run(context)
    expect('model' in (bare.seen[0] ?? {})).toBe(false)
  })

  /**
   * The reviewer is eighteen minutes a person used to wait on in the dark
   * (#153). It writes into the run's own log, under its action, with its tool
   * calls — which no hook reports for it — between the pipeline's start and end.
   */
  it("hands its agent the run's log, tagged with the step and the action", async () => {
    const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
    runtime.run = (request) =>
      Effect.sync(() => {
        runtime.seen.push(request)
        request.log?.note('Read', 'src/x.ts')
        request.log?.note('receipt', 'success · 7 turns · $0.42 · exit 0')
        return outcome({ text: '{"findings":[]}' })
      })
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async () => 'diff --git a/x b/x\n+1',
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )
    const lines: string[] = []
    const log = { note: (label: string, detail = '') => void lines.push(`${label} | ${detail}`) }

    await runActionPipeline({ step: 'proposed', actions: [action], context: { ...context, log }, emit: () => {} })

    expect(runtime.seen[0]?.traceTools).toBe(true)
    expect(lines).toEqual([
      'proposed:review | started · agent on aaaaaaa',
      expect.stringMatching(/^proposed:review \| review  pass-abc:review:review:aaaaaaa · \d+ bytes of diff$/),
      'proposed:review | Read    src/x.ts',
      'proposed:review | receipt  success · 7 turns · $0.42 · exit 0',
      expect.stringMatching(/^proposed:review \| passed · after \d+s$/),
    ])
    expect(lines.some((l) => l.startsWith('agent'))).toBe(false)
  })

  it('passes with no findings', async () => {
    const result = await actionWith(outcome({ text: '{"findings":[]}' })).run(context)

    expect(result.verdict).toBe('passed')
    expect(result.findings).toEqual([])
  })

  it('fails with the findings attached, so the card can show them', async () => {
    const result = await actionWith(outcome({ text: JSON.stringify({ findings: [finding()] }) })).run(context)

    expect(result.verdict).toBe('failed')
    expect(result.findings).toHaveLength(1)
    expect(result.evidence).toContain('src/x.ts:42')
  })

  /**
   * The rubric's third tier (#135). A minor does not refuse, so the action passes
   * — and before `StepPassed` carried findings, everything the reviewer said
   * survived only as prose inside `evidence`. Asserted on the event the pipeline
   * emits, because the event is what a program reads back.
   */
  it('passes on a minor-only review and leaves its findings structured on the result', async () => {
    const minor = finding({ severity: 'minor', line: 313, file: 'packages/actions/src/command.ts' })
    const result = await runActionPipeline({
      step: 'proposed',
      actions: [actionWith(outcome({ text: JSON.stringify({ findings: [minor] }) }))],
      context,
      emit: () => {},
    })

    expect(result.ok).toBe(true)
    const passed = result.results.at(-1)
    expect(passed?.verdict).toBe('passed')
    expect(passed?.findings).toEqual([minor])
    // The prose stays: it is what a person reads.
    expect(passed?.evidence).toContain('packages/actions/src/command.ts:313')
  })

  it('writes an empty array, not an absent field, on a pass with nothing to say', async () => {
    const result = await runActionPipeline({
      step: 'proposed',
      actions: [actionWith(outcome({ text: '{"findings":[]}' }))],
      context,
      emit: () => {},
    })

    const passed = result.results.at(-1)
    expect(passed?.verdict).toBe('passed')
    expect(passed).toHaveProperty('findings', [])
  })

  it("fails when the reviewer's answer cannot be read", async () => {
    const result = await actionWith(outcome({ text: 'looks fine to me' })).run(context)

    // Not passed. A reviewer whose answer is unreadable has reviewed nothing,
    // and a green action for a diff nobody assessed is the failure this whole
    // system exists to remove.
    expect(result.verdict).toBe('failed')
    expect(result.evidence).toContain('not readable')
    // And in a word as well as in the sentence (`#279`): `carriesACriterion` one
    // layer up reads fields, not prose, and for four days the only difference
    // between this and a clean review lived in the string above.
    expect(result.unreadable).toBe(true)
  })

  /**
   * **The other half of `#279`, which is `#262` not re-opening.**
   *
   * *Could not read it* and *read it, it was empty* are two outcomes, and a fix
   * that made them one would give a clean review the unreadable route — which is
   * the bug `#262` was filed for, pointed the other way. So the flag is absent on
   * every answer that parsed, whatever it said.
   */
  it('leaves the flag off an answer it could read, however little it said', async () => {
    const empty = await actionWith(outcome({ text: '{"findings":[]}' })).run(context)
    expect(empty.verdict).toBe('passed')
    expect(empty.unreadable).toBeUndefined()

    const refused = await actionWith(outcome({ text: JSON.stringify({ findings: [finding()] }) })).run(context)
    expect(refused.verdict).toBe('failed')
    expect(refused.unreadable).toBeUndefined()
  })

  it('says on the result that the answer could not be read, and says nothing where it could', async () => {
    const resultFor = async (text: string) =>
      (
        await runActionPipeline({
          step: 'review',
          actions: [actionWith(outcome({ text }))],
          context,
          emit: () => {},
        })
      ).results.at(-1)

    const dropped = await resultFor(REVIEW_THAT_DID_NOT_PARSE)
    expect(dropped?.verdict).toBe('failed')
    expect(dropped).toHaveProperty('unreadable', true)

    // **Absent rather than `false`** — the failures with no answer to parse are
    // most of them, and *absent* is what says so without a step over the log.
    const refused = await resultFor(JSON.stringify({ findings: [finding()] }))
    expect(refused?.verdict).toBe('failed')
    expect(refused).not.toHaveProperty('unreadable')
  })

  /**
   * **What `#293` adds and the whole of what it adds**: a refused review says
   * which kind of refusal it is, the word rides to the log, and nothing reads it.
   *
   * On the event rather than only on the result because the question it exists
   * for — *how often is a refusal about the approach* — is asked of a fortnight
   * of passes, and the only store that keeps a fortnight is `events`: a run log
   * is deleted when the item lands (0034), and `results` is memory.
   */
  it("carries the reviewer's classification of its refusal onto the result", async () => {
    for (const about of REFUSED_ABOUT) {
      const text = JSON.stringify({ about, findings: [finding()] })
      const result = await runActionPipeline({
        step: 'review',
        actions: [actionWith(outcome({ text }))],
        context,
        emit: () => {},
      })

      expect(result.results[0]).toMatchObject({ verdict: 'failed', about })
    }
  })

  /**
   * **Absent is what every reviewer that has not been updated produces**, and it
   * has to stay a third thing all the way to the row (`#293`, `#223`'s rule and
   * 0031 §1's).
   *
   * Three ways to say nothing — no key, a word that is neither, and an answer
   * nobody could read at all — and none of them may arrive as `lines`. A count
   * whose unclassified rows were filled in with a default is a count of the
   * default, and this field exists only to be counted.
   */
  it('says nothing about the kind of refusal where the reviewer said nothing', async () => {
    const saidNothing = [
      JSON.stringify({ findings: [finding()] }),
      JSON.stringify({ about: 'the approach', findings: [finding()] }),
      REVIEW_THAT_DID_NOT_PARSE,
    ]

    for (const text of saidNothing) {
      const result = await runActionPipeline({
        step: 'review',
        actions: [actionWith(outcome({ text }))],
        context,
        emit: () => {},
      })

      expect(result.results[0]?.verdict).toBe('failed')
      expect(result.results[0]).not.toHaveProperty('about')
    }
  })

  /**
   * **A review that passed refused nothing, so it classified nothing.**
   *
   * `#223`'s question is *of the reviews that stopped a change, how many said the
   * approach was wrong* — a denominator with passes in it answers a different
   * question — and `StepPassed` has no field to carry one anyway. A reviewer that
   * volunteers `about` beside an empty list, or beside minors that do not stop
   * anything, is answering about a change that is going ahead.
   */
  it('keeps the classification off a review that did not refuse', async () => {
    const clean = await actionWith(outcome({ text: '{"about":"approach","findings":[]}' })).run(context)
    expect(clean.verdict).toBe('passed')
    expect(clean).not.toHaveProperty('about')

    const minorOnly = await actionWith(
      outcome({
        text: JSON.stringify({ about: 'lines', findings: [finding({ severity: 'minor' })] }),
      }),
    ).run(context)
    expect(minorOnly.verdict).toBe('passed')
    expect(minorOnly).not.toHaveProperty('about')
  })

  /**
   * **A reviewer that started and did not finish is not a refusal either**
   * ([0057](../../../doc/decisions-archive/0057-a-gate-that-did-not-finish.md) §1, `#196`).
   *
   * This test asserted `failed` for two years, and the verdict it asserted is
   * the one a reviewer that read the diff and refused it returns. So
   * the conductor bought a fix round for an action that judged nothing, and on
   * `pass-9e510ffc` the fixing agent spent fourteen seconds working out that
   * *the review never looked at the change*. The evidence sentence had said so
   * all along — and a sentence is not something `decideFix` reads.
   *
   * **Every kind that is not `never-started`**, which is the whole of this
   * branch: a timeout here and a crash below. Splitting them would put a second
   * classification at a seam 0031 §1 says may only have one.
   */
  it('says a reviewer that did not finish judged nothing, with the kind', async () => {
    const result = await actionWith(outcome({ failure: { kind: 'timeout', detail: 'no result within 60000ms' } })).run(
      context,
    )

    expect(result.verdict).toBe('did-not-finish')
    expect(result.evidence).toContain('timeout')
    expect(result.findings).toEqual([])
  })

  /**
   * The measured one: exit 1 in a second, no receipt on the stream, for a
   * reason that has nothing to do with the diff (`#192`, `#195`).
   */
  it("says the same of a reviewer that crashed, and carries the runtime's words", async () => {
    const result = await actionWith(
      outcome({
        exitCode: 1,
        turns: 0,
        costUsd: null,
        text: null,
        failure: { kind: 'crash', detail: 'Error: Session ID 0f1e is already in use.' },
      }),
    ).run(context)

    expect(result.verdict).toBe('did-not-finish')
    // Prefixed, unlike `never-ran`'s: the prefix is what says the sentence
    // under it is about the machinery and never about the diff.
    expect(result.evidence).toContain('the reviewer did not finish (crash)')
    expect(result.evidence).toContain('already in use')
    expect(result.findings).toEqual([])
  })

  /**
   * **A quota is not a verdict**, and this is where the two stopped being told
   * apart (`#133`).
   *
   * The line above asserts the ordinary case: the reviewer ran and did not
   * finish, so the action refuses. This is the case that looks identical and is
   * not — the reviewer never started, so there is nothing it could have refused.
   * `never-started` is 0031 §1's three checkable facts, decided by the adapter
   * and taken here rather than re-derived, and `never-ran` is what the pipeline
   * turns into a conductor standing down instead of a card saying a review action
   * refused this diff.
   */
  it('says a reviewer that never started judged nothing, rather than refusing', async () => {
    const said = "You've hit your session limit \u00b7 resets 2pm (America/Chicago)"
    const result = await actionWith(
      outcome({ turns: 0, costUsd: 0, exitCode: 1, failure: { kind: 'never-started', detail: said } }),
    ).run(context)

    expect(result.verdict).toBe('never-ran')
    // The runtime's own words, whole and unwrapped: `conduct.ts` reads a reset
    // time out of them, and a prefix like "the reviewer did not finish" would
    // read as a sentence about the diff.
    expect(result.evidence).toBe(said)
    expect(result.findings).toEqual([])
  })

  /**
   * **The runtime forced the schema and could not make an answer fit it after
   * retrying** — `error_max_structured_output_retries`, the one new
   * `RunFailureKind` `#369` adds. The agent answered something and the runtime
   * is what dropped it, so this is `unreadable` in `#279`'s sense rather than
   * `did-not-finish`: a `failed` verdict that buys no round (0038 §2).
   */
  it('fails and marks the answer unreadable when the runtime could not fit it to the schema', async () => {
    const result = await actionWith(
      outcome({
        turns: 3,
        costUsd: 0.08,
        exitCode: 1,
        text: null,
        failure: { kind: 'no-structured-answer', detail: 'retried and gave up' },
      }),
    ).run(context)

    expect(result.verdict).toBe('failed')
    expect(result.unreadable).toBe(true)
    expect(result.evidence).toContain('retried and gave up')
    expect(result.findings).toEqual([])
  })

  /**
   * **Every reviewer run sends the schema** (`#369`). The flag is the hard
   * constraint the ticket's measurement found — `--json-schema`/
   * `--output-schema` forces a tool call rather than merely asking for one —
   * so the action has to actually send it rather than rely on the prompt's
   * prose, which `CONTRACT` no longer carries the shape rules for.
   */
  it('sends the findings schema with every review run', async () => {
    const reply = reviewer(outcome({ text: '{"findings":[]}' }))
    await createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime: reply,
        issue: async () => ISSUE,
        diff: async () => 'diff --git a/x b/x\n+1',
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    ).run(context)

    expect(reply.seen[0]?.outputSchema).toBe(REVIEW_ANSWER_JSON_SCHEMA)
  })

  /** A runtime that cannot force the shape (#1300) answers in text: valid JSON in it is read, and prose is `unreadable`. */
  it('reads the findings from the text of a runtime that sent no structured answer', async () => {
    const result = await actionWith(outcome({ text: JSON.stringify({ findings: [finding()] }) })).run(context)

    expect(result.verdict).toBe('failed')
    expect(result.findings).toHaveLength(1)
    expect(result.unreadable).toBeUndefined()
  })

  it('is unreadable when the text of such a runtime holds no JSON answer', async () => {
    const result = await actionWith(outcome({ text: 'Looks fine to me, nothing to flag.' })).run(context)

    expect(result.verdict).toBe('failed')
    expect(result.unreadable).toBe(true)
    expect(result.findings).toEqual([])
  })

  /**
   * **`outcome.structured` is read directly, and `outcome.text` is not a
   * second opinion on the same answer** (`#369`). A runtime that honoured the
   * schema already returned the parsed object; re-parsing `text` would only
   * matter if the two could disagree, and reading both would mean deciding
   * which one wins.
   */
  it("reads the runtime's own parse when it sent one, and ignores the text beside it", async () => {
    const result = await actionWith(
      outcome({ text: 'not json at all', structured: { findings: [finding()], about: null } }),
    ).run(context)

    expect(result.verdict).toBe('failed')
    expect(result.findings).toHaveLength(1)
    expect(result.unreadable).toBeUndefined()
  })

  /**
   * **A `structured` answer with no `findings` array is `unreadable`, and
   * `text` is not consulted to rescue it** (`#369`). The schema guarantees the
   * key is present on anything the runtime actually constrained; an object
   * that still lacks it did not come from the schema path working, and
   * falling back to `text` would be a second reading of one answer — exactly
   * what the structured path exists to avoid.
   */
  it('is unreadable when the structured answer has no findings array, and does not fall back to text', async () => {
    const result = await actionWith(
      outcome({ text: JSON.stringify({ findings: [finding()] }), structured: { about: null } }),
    ).run(context)

    expect(result.verdict).toBe('failed')
    expect(result.unreadable).toBe(true)
    expect(result.findings).toEqual([])
  })

  it('does not spend an agent call on an empty diff', async () => {
    const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async () => '   \n  ',
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/s.json',
        limits: { turns: 1, wallMs: 1, diffBytes: DIFF_BYTES },
      },
    )

    const result = await action.run(context)

    expect(result.verdict).toBe('passed')
    expect(runtime.seen).toHaveLength(0)
  })

  describe('a diff longer than the reviewer reads whole (0108 §14)', () => {
    const withDiff = (diff: string, runtime: ReturnType<typeof reviewer>, fetched: { n: number }) =>
      createAgentAction(
        { name: 'review', prompt: '' },
        {
          runtime,
          issue: async () => {
            fetched.n += 1
            return ISSUE
          },
          diff: async () => diff,
          restore: async () => ({ untouched: true as const }),
          settingsPath: '/tmp/s.json',
          limits: { turns: 1, wallMs: 1, diffBytes: 100 },
        },
      )

    it('limit + 1 code units stops before the ticket is read or the reviewer dispatched', async () => {
      const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
      const fetched = { n: 0 }
      const result = await withDiff('x'.repeat(101), runtime, fetched).run(context)

      expect(result.verdict).toBe('failed')
      expect(result.findings).toEqual([])
      expect(result.diffTooLarge).toEqual({ size: 101, limit: 100 })
      expect(runtime.seen).toHaveLength(0)
      expect(fetched.n).toBe(0)
    })

    it('approved to read it clipped, on this head: the reviewer runs once on the clipped diff and the result says so (#892)', async () => {
      const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
      const result = await withDiff('x'.repeat(101), runtime, { n: 0 }).run({
        ...context,
        readClippedAt: context.onSha,
      })

      expect(result.verdict).toBe('passed')
      expect(result.diffTooLarge).toBeUndefined()
      expect(result.clipped).toEqual({ read: 100, of: 101 })
      expect(runtime.seen).toHaveLength(1)
      expect(runtime.seen[0]!.prompt).toContain('[diff truncated at 100 bytes]')
    })

    it('approved for another head: measured again, and stops', async () => {
      const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
      const result = await withDiff('x'.repeat(101), runtime, { n: 0 }).run({
        ...context,
        readClippedAt: 'b'.repeat(40),
      })

      expect(result.diffTooLarge).toEqual({ size: 101, limit: 100 })
      expect(result.clipped).toBeUndefined()
      expect(runtime.seen).toHaveLength(0)
    })

    it('approved but the diff is within the limit: read whole, and not marked clipped', async () => {
      const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
      const result = await withDiff('x'.repeat(100), runtime, { n: 0 }).run({
        ...context,
        readClippedAt: context.onSha,
      })

      expect(result.clipped).toBeUndefined()
      expect(runtime.seen).toHaveLength(1)
    })

    it('exactly the limit is reviewed whole', async () => {
      const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
      const result = await withDiff('x'.repeat(100), runtime, { n: 0 }).run(context)

      expect(result.diffTooLarge).toBeUndefined()
      expect(runtime.seen).toHaveLength(1)
    })
  })

  it('does not fetch the ticket when there is nothing to review', async () => {
    let fetched = 0
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime: reviewer(outcome()),
        issue: async () => {
          fetched += 1
          return ISSUE
        },
        diff: async () => '',
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/s.json',
        limits: { turns: 1, wallMs: 1, diffBytes: DIFF_BYTES },
      },
    )

    await action.run(context)
    expect(fetched).toBe(0)
  })
})

/**
 * **The drafting agent's three answers, and the one that is none of them**
 * (`#294`, 0058 §3c).
 *
 * `design` is on `ARRIVE_AT_THE_ROUTER`, `goesToTheRouter` admits a
 * `did-not-finish` whose `because` is `needs-input`, and `the-attempt.py` draws the
 * fan — and until this ticket no branch in `createDraftAction` produced the token,
 * so a design agent that could not answer the ticket had one move: write its
 * doubts into the document and hand them to the implementer, which is the shape
 * the step exists to avoid.
 *
 * **Three states and they are driven here together**, because the trap is that
 * they collapse into two. *Answering with nothing is a real answer, and it is the
 * common one* — a typo fix needs no design — so a parse that read silence as a
 * question would stop every trivial ticket for a person, and one that read an
 * announced-but-unasked question as a document would hand `implement` a design
 * note that is really a difficulty (`#279`).
 */
/** One question in triage's shape (#1253), and the fence a design agent writes around a list of them. */
const aQuestion = (text: string, extra: object = {}) => ({
  id: 'q1',
  text,
  answers: [
    { id: 'a', text: 'the first reading' },
    { id: 'b', text: 'the second reading' },
  ],
  recommended: 'a',
  ...extra,
})
const questionFence = (questions: unknown) => '```question\n' + JSON.stringify(questions) + '\n```'

describe("the drafting agent's answer", () => {
  const drafter = (reply: RunOutcome) =>
    createDraftAction(
      { name: 'draft', prompt: '' },
      {
        runtime: reviewer(reply),
        issue: async () => ISSUE,
        diff: async () => '',
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )

  it('is a design when it is a document', async () => {
    const result = await drafter(outcome({ text: 'Put it in `packages/recipe`.' })).run(context)

    expect(result.verdict).toBe('passed')
    expect(result.document).toBe('Put it in `packages/recipe`.')
    expect(result.evidence).toContain('packages/recipe')
    // Neither of the other two, said out loud: this is the state the other two
    // are most likely to be mistaken for.
    expect(result.because).toBeUndefined()
    expect(result.unreadable).toBeUndefined()
  })

  it('is *this change needs no design* when it is empty', async () => {
    const result = await drafter(outcome({ text: '  \n ' })).run(context)

    expect(result.verdict).toBe('passed')
    // `""` and not absent: *the agent answered that this change needs none* and
    // *nothing here drafts* are one brief to `implement`, and the key is what
    // `designFrom` tells them apart by.
    expect(result.document).toBe('')
    expect(result.evidence).toContain('no design: this change needs none')
    expect(result.because).toBeUndefined()
  })

  it("is a question when it is a question, and that is 0058 §3c's token", async () => {
    const questions = [aQuestion('The ticket asks for a hold at `merge` and for nothing to hold there. Which wins?')]
    const asked = askedText({ questions })
    const result = await drafter(outcome({ text: questionFence(questions) })).run(context)

    // `did-not-finish` and not `failed`: the agent judged nothing, so nothing is
    // charged for the asking (0058 §3b), and `because` is what carries it past
    // `goesToTheRouter` to `proposed`.
    expect(result.verdict).toBe('did-not-finish')
    expect(result.because).toBe(NEEDS_INPUT)
    // The question alone, and no turn count spliced into it: this string is read
    // back to the next design agent as `SentBack.asked`.
    expect(result.evidence).toBe(asked)
    expect(result.evidence).not.toContain('turns')
    // And the same asking in triage's shape, for the page to draw and the answer to be picked from (#1253).
    expect(result.questions).toEqual(questions)
    // And it is not a document — nothing reaches `implement` from a question.
    expect(result.document).toBeUndefined()
  })

  /**
   * **The answer that is both, and the one the prompt makes likely** (`#294`, the
   * fix round).
   *
   * The block is taught in the prompt, so a model that has both a shape and a
   * doubt emits both — a finished design note and a question after it. Read as a
   * question and nothing else, that note is in no `document`, no `StepPassed`
   * evidence and no event: the pass stops at `design` and the person is handed a
   * side doubt with no sign a design was written, and what held it was a run log
   * 0034 deletes on landing.
   *
   * So the question still stops the pass — it is the thing that has to be
   * answered — and the note rides with it, in the one field that reaches both a
   * person's card and the log.
   */
  it('keeps the design note when the answer is a document and a question', async () => {
    const note = "## Shape\n\nPut `judgeDeclaredAt` in `judge.ts` and hand it the step's own list."
    const questions = [aQuestion('should the hold go at `proposed:` or `merge:`?')]
    const asked = askedText({ questions })
    const result = await drafter(outcome({ text: `${note}\n\n${questionFence(questions)}` })).run(context)

    // Still a question: the agent asked, so the pass has somewhere to go and
    // nothing is charged for the asking.
    expect(result.verdict).toBe('did-not-finish')
    expect(result.because).toBe(NEEDS_INPUT)
    // The question leads, because that is what a judge is offered and what a
    // person answers.
    expect(result.evidence.startsWith(asked)).toBe(true)
    // **And the note the agent was paid to write is not thrown away.**
    expect(result.evidence).toContain(note)
    expect(result.evidence).toContain('What it had written before it asked:')
    // Still no turn count spliced in: this string is read back as `SentBack.asked`.
    expect(result.evidence).not.toContain('turns')
  })

  it('is `unreadable` when it announced a question and asked none', async () => {
    // The fence opened and never closed: read as a document this is a design note
    // whose first line is a code fence and whose body is the agent's difficulty.
    const result = await drafter(
      outcome({ text: '```question\nI do not know which of the two readings is meant' }),
    ).run(context)

    expect(result.unreadable).toBe(true)
    // A refusal's verdict, so the flag reaches `StepFailed` and the log can be
    // asked how often this happens — and `design` does not refuse, so the step
    // reports `did-not-finish` and buys nothing (`endingOf`).
    expect(result.verdict).toBe('failed')
    // Never a silently empty document, which is the whole of `#279` here.
    expect(result.document).toBeUndefined()
    expect(result.evidence).toContain('I do not know which of the two readings is meant')
  })

  it('is `unreadable` when the question block is empty', async () => {
    const result = await drafter(outcome({ text: '```question\n\n```' })).run(context)

    expect(result.unreadable).toBe(true)
    expect(result.document).toBeUndefined()
  })

  /**
   * **`NEEDS_INPUT` is compared here and nowhere above here** (`#296`).
   *
   * The token is what an action says; where the pass *goes* is an ending and an
   * event type. Both were one `StepDidNotFinish` whose `because` the conductor
   * re-read at four call sites, each of which would have compiled having lost the
   * destination to a typo — so the comparison is made once, in the file that
   * defines the word, and what leaves the pipeline is `askedAt` and `StepAsked`.
   *
   * Driven as the pair, because the whole of the claim is that they separate: the
   * same action shape, one answer a question and one a crash, and the two fields
   * are never both set.
   */
  it('leaves a question as `askedAt`, and a crash as neither', async () => {
    const questions = [aQuestion('which of the two `base` values is meant?')]
    const asked = askedText({ questions })
    const question = await runActionPipeline({
      step: 'design',
      actions: [drafter(outcome({ text: questionFence(questions) }))],
      context,
      emit: () => {},
    })

    expect(question.askedAt).toEqual({ action: 'draft', detail: asked, questions })
    // And not the other field: a reader that checked `didNotFinishAt` first would
    // otherwise still see a crash where a person was being asked something.
    expect(question.didNotFinishAt).toBeNull()

    const crash = await runActionPipeline({
      step: 'design',
      actions: [drafter(outcome({ failure: { kind: 'timeout', detail: 'no result within 60000ms' } }))],
      context,
      emit: () => {},
    })

    expect(crash.askedAt).toBeNull()
    expect(crash.didNotFinishAt).toMatchObject({ action: 'draft' })
    // No `because`: the drafting agent that crashed has no word of its own, so
    // `endingOf` spells it `did-not-finish` — and nothing routes on it.
    expect(crash.didNotFinishAt).not.toHaveProperty('because')
  })

  /**
   * The parse, read directly, so the three states are one table rather than four
   * dispatches. The action's branches above are what each state *costs*; this is
   * what each answer *is*.
   */
  it('tells the three apart by what the answer is', () => {
    expect(parseDraft(null)).toEqual({ kind: 'document', document: '' })
    expect(parseDraft('')).toEqual({ kind: 'document', document: '' })
    expect(parseDraft('a design')).toEqual({ kind: 'document', document: 'a design' })
    const questions = [aQuestion('which?')]
    expect(parseDraft(questionFence(questions))).toEqual({ kind: 'question', questions, draft: '' })
    // A document that quotes a fenced block is still a document: only the
    // `question` tag announces one.
    expect(parseDraft('use:\n\n```ts\nconst x = 1\n```')).toMatchObject({ kind: 'document' })
    // And whatever stood before the fence comes back on `draft`, at every width:
    // one sentence of apology and a whole design note are the same slice, because
    // nothing about the answer tells them apart.
    expect(parseDraft('I cannot.\n\n' + questionFence(questions))).toEqual({
      kind: 'question',
      questions,
      draft: 'I cannot.',
    })
    expect(parseDraft('## Shape\n\nDo it in `judge.ts`.\n\n' + questionFence(questions))).toEqual({
      kind: 'question',
      questions,
      draft: '## Shape\n\nDo it in `judge.ts`.',
    })
  })

  /** Every way a fence can fail to be one to five questions of two to four answers is `unreadable`, never a guess (#1253). */
  it.each([
    ['JSON that JSON.parse refuses', '```question\n1. which?\n   - (a) x (recommended)\n```'],
    ['no questions', questionFence([])],
    [
      'more than five questions',
      questionFence(Array.from({ length: 6 }, (_, i) => aQuestion(`q${i}?`, { id: `q${i}` }))),
    ],
    ['one answer', questionFence([aQuestion('which?', { answers: [{ id: 'a', text: 'only' }], recommended: 'a' })])],
    [
      'five answers',
      questionFence([
        aQuestion('which?', { answers: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, text: id })), recommended: 'a' }),
      ]),
    ],
    ['a recommended answer that names none', questionFence([aQuestion('which?', { recommended: 'z' })])],
    ['an object rather than an array', questionFence(aQuestion('which?'))],
  ])('is unreadable for %s', (_name, text) => {
    expect(parseDraft(text)).toEqual({ kind: 'unreadable', answer: text })
  })

  it('reads five questions', () => {
    const questions = Array.from({ length: 5 }, (_, i) => aQuestion(`q${i}?`, { id: `q${i}` }))
    expect(parseDraft(questionFence(questions))).toMatchObject({ kind: 'question', questions })
  })
})

/**
 * **The other half of 0058 §3c's sentence** — *or that step again with state your
 * assumption* (`#294`).
 *
 * A judge may answer a design's question by sending the pass back to `design`,
 * which buys a round. A design agent handed that round with no memory of asking
 * reads the same ticket, finds the same gap and asks the same thing: one round
 * spent, and a person at the end of it anyway. So what it asked and what the
 * judge said travel into the prompt, with the instruction the ADR names.
 */
describe('the design prompt', () => {
  it('teaches the three states and the bar between a question and a preference', () => {
    const prompt = buildDesignPrompt({ name: 'draft', prompt: '' }, ISSUE)

    expect(prompt).toContain('#58 — alias-aware skill merging')
    // Empty is still a real answer, and still the common one.
    expect(prompt).toContain('reply with nothing at all')
    // A question is announced, and the block is what announces it.
    expect(prompt).toContain('```question')
    // The bar, which is the line no parse can hold.
    expect(prompt).toContain('A question is not a doubt')
    expect(prompt).toContain('have a preference, and the document is where preferences go')
    // Nothing was sent back, so nothing says it was.
    expect(prompt).not.toContain('a second time')
  })
})

/**
 * **Up to five questions in one fence** (`#649`): the list is one string, one
 * `AgentQuestion` wait, and the brief is what holds the bar.
 */
describe('the design step asks about undecided edges', () => {
  const SPEC = { name: 'draft', prompt: '' }
  const THREE = Array.from({ length: 3 }, (_, i) => aQuestion(`question ${i + 1}?`, { id: `q${i + 1}` }))
  const CHECKLIST = [
    'a read that fails',
    'a process that restarts or dies halfway',
    'two runs at once',
    'a pause or a shutdown',
    'a stale or disconnected page',
    'a retry',
    'a null or unknown value',
    'when an action in a step is redone or skipped, what happens to the other actions in that step',
    'the cost to every later change',
  ]

  it('keeps a fence of three numbered questions as one question, and charges no round', async () => {
    expect(parseDraft(questionFence(THREE))).toEqual({ kind: 'question', questions: THREE, draft: '' })

    const result = await createDraftAction(SPEC, {
      runtime: reviewer(outcome({ text: questionFence(THREE) })),
      issue: async () => ISSUE,
      diff: async () => '',
      restore: async () => ({ untouched: true as const }),
      settingsPath: '/tmp/settings.json',
      limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
    }).run(context)

    expect(result.verdict).toBe('did-not-finish')
    expect(result.because).toBe(NEEDS_INPUT)
    expect(result.evidence).toBe(askedText({ questions: THREE }))
  })

  it('still reads an answer with no question form as a document, and an empty one as empty', () => {
    expect(parseDraft('## Shape\n\n1. one\n2. two')).toEqual({
      kind: 'document',
      document: '## Shape\n\n1. one\n2. two',
    })
    expect(parseDraft('')).toEqual({ kind: 'document', document: '' })
  })

  it('carries the checklist, the bar and the question form, and never tells the agent to assume', () => {
    const prompt = buildDesignPrompt(SPEC, ISSUE)

    for (const edge of CHECKLIST) expect(prompt).toContain(edge)
    expect(prompt).toContain(
      'Ask only where two reasonable readings of the ticket would build different code\nand the body does not say which.',
    )
    expect(prompt).toContain('```question')
    expect(prompt).toContain('at most five questions')
    expect(prompt).toContain('"recommended": "a"')
    expect(prompt).toContain('two to four')
    expect(prompt).toContain('A ticket with no `## Edges` section is not a question in itself')
    expect(prompt).not.toContain('One question, not a list')
    expect(prompt).not.toContain('## Assumptions')
  })
})

/**
 * **The bound a `run:` had and an `agent:` did not** (`#298`, 0066 §8).
 *
 * `command.ts` has clipped a command's output to `EVIDENCE_LINES` and
 * `EVIDENCE_BYTES` since it was written — *enough to act on, bounded*. An
 * `agent:` action put on the log whatever the model produced, and the only
 * thing holding it down was a sentence in a prompt asking for brevity: at
 * `design` that is the whole document, at `review` whatever the answer was.
 *
 * **Asserted on the event and not on the result**, because the event is the
 * thing that outlives this: `task_view` and `finding_backlog` are reduces, so an
 * unbounded string is replayed on every rebuild, for as long as the log exists.
 *
 * The three properties together, because two of them without the third is a
 * quieter bug than the one being fixed — it is bounded, the turn count and the
 * start both survive the cut, and **it says it was cut**. A card that shows the
 * first half of a design with no mark where it stops is a person told they have
 * the whole answer.
 */
describe("an agent's evidence on the log", () => {
  /** Comfortably above `EVIDENCE_BYTES` and its quarter-sized head. */
  const BOUND = 12_000

  type Step = Parameters<typeof runActionPipeline>[0]['step']

  const evidenceOf = async (action: Action, step: Step) => {
    const result = await runActionPipeline({ step, actions: [action], context, emit: () => {} })
    const last = result.results.at(-1)
    if (last === undefined) throw new Error('no result at all')
    return last.evidence
  }

  it('clips a review that said far too much, and says that it clipped it', async () => {
    const many = Array.from({ length: 400 }, (_, i) =>
      finding({ file: `src/f${i}.ts`, line: i, claim: `the guard at ${i} is not asserted in the write` }),
    )

    const evidence = await evidenceOf(actionWith(outcome({ text: JSON.stringify({ findings: many }) })), 'review')

    expect(evidence.length).toBeLessThan(BOUND)
    // The start is what a reader needs first, and `tail` keeps it.
    expect(evidence).toContain('src/f0.ts:0')
    // The end is what carries the turn count, and it is the last thing appended.
    expect(evidence).toContain('(7 turns)')
    expect(evidence).toContain('this is not the whole answer')
  })

  /**
   * `design` is the case 0066 §8 names, and the worst of them: `createDraftAction`
   * put the entire document on `evidence`. The document itself still leaves the
   * action whole on `result.document` — `WroteTheDesign` is where a design is
   * kept, and clipping the card's copy of it costs nothing.
   */
  it('clips a design document, and leaves the document itself whole', async () => {
    const document = Array.from({ length: 4_000 }, (_, i) => `- line ${i} of the design`).join('\n')
    const drafter = createDraftAction(
      { name: 'draft', prompt: '' },
      {
        runtime: reviewer(outcome({ text: document })),
        issue: async () => ISSUE,
        diff: async () => '',
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )

    const result = await drafter.run(context)
    expect(result.document).toBe(document)

    const evidence = await evidenceOf(drafter, 'design')

    expect(document.length).toBeGreaterThan(80_000)
    expect(evidence.length).toBeLessThan(BOUND)
    expect(evidence).toContain('- line 0 of the design')
    expect(evidence).toContain('(7 turns)')
    expect(evidence).toContain('this is not the whole answer')
  })

  /**
   * The other half, and the one a careless fix breaks: nearly every evidence is
   * short, and a bound that rewrote those would put a clip marker on answers
   * nothing was cut from.
   */
  it('leaves an evidence that fits exactly as it was', async () => {
    const evidence = await evidenceOf(
      actionWith(outcome({ text: JSON.stringify({ findings: [finding()] }) })),
      'review',
    )

    expect(evidence).toBe('blocker src/x.ts:42 — the guard is not asserted in the write\n\n(7 turns)')
  })

  it('carries no dollar figure for the reviewer: the spend is on RunSpent, not evidence (#324)', async () => {
    const evidence = await evidenceOf(
      actionWith(outcome({ text: JSON.stringify({ findings: [finding()] }) })),
      'review',
    )

    expect(evidence).not.toContain('0.42')
    expect(evidence).not.toMatch(/\$\d/)
    expect(evidence).toContain('(7 turns)')
  })

  it('carries no dollar figure for the designer: the spend is on RunSpent, not evidence (#324)', async () => {
    const drafter = createDraftAction(
      { name: 'draft', prompt: '' },
      {
        runtime: reviewer(outcome({ text: 'a short design document' })),
        issue: async () => ISSUE,
        diff: async () => '',
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )

    const evidence = await evidenceOf(drafter, 'design')

    expect(evidence).not.toContain('0.42')
    expect(evidence).not.toMatch(/\$\d/)
    expect(evidence).toContain('(7 turns)')
  })
})

/**
 * **`RunSpent`, on every branch a dispatch returned a `RunOutcome` for**
 * (`#494`, 0110 §2, §9, §10). Before this ticket only the parsed answer's
 * `evidence` prose said what a review or design call cost, and every failure
 * branch dropped it entirely — #485's third review round, $7.40, nowhere on
 * `/spend`.
 *
 * Asserted through `runActionPipeline`, never on the bare `ActionResult`:
 * `spent` is the action's own half of the claim, and the event the pipeline
 * turns it into — with `step`, `name` and `round` attached — is the half a
 * person or a reducer actually reads.
 */
describe('RunSpent, on every branch (#494)', () => {
  const runSpentEvents = (events: readonly ActionEvent[]): Extract<ActionEvent, { type: 'RunSpent' }>[] =>
    events.filter((e): e is Extract<ActionEvent, { type: 'RunSpent' }> => e.type === 'RunSpent')

  describe('the cold reviewer', () => {
    it('on a pass, exactly once and before StepPassed', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'review',
        actions: [actionWith(outcome({ text: '{"findings":[]}' }))],
        context,
        emit: (e) => void events.push(e),
      })

      expect(events.map((e) => e.type)).toEqual(['RunSpent'])
      const spent = runSpentEvents(events)
      expect(spent).toHaveLength(1)
      expect(spent[0]!.data).toEqual({
        for: { _tag: 'Action', step: 'review', name: 'review', round: 0 },
        runtime: 'claude-code',
        turns: 7,
        durationMs: 1234,
        costUsd: 0.42,
        usage: [],
      })
      expect(parsePayload('RunSpent', spent[0]!.data)).toEqual(spent[0]!.data)
    })

    it('on a failed verdict (findings), exactly once', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'review',
        actions: [actionWith(outcome({ text: JSON.stringify({ findings: [finding()] }) }))],
        context,
        emit: (e) => void events.push(e),
      })

      expect(events.map((e) => e.type)).toEqual(['RunSpent'])
      expect(runSpentEvents(events)).toHaveLength(1)
    })

    it('on an unreadable answer, exactly once', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'review',
        actions: [actionWith(outcome({ text: 'looks fine to me' }))],
        context,
        emit: (e) => void events.push(e),
      })

      expect(events.map((e) => e.type)).toEqual(['RunSpent'])
      expect(runSpentEvents(events)).toHaveLength(1)
    })

    it('on no-structured-answer, exactly once', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'review',
        actions: [
          actionWith(outcome({ text: null, failure: { kind: 'no-structured-answer', detail: 'retries exhausted' } })),
        ],
        context,
        emit: (e) => void events.push(e),
      })

      expect(events.map((e) => e.type)).toEqual(['RunSpent'])
      expect(runSpentEvents(events)).toHaveLength(1)
    })

    it('on a did-not-finish, exactly once, whatever the cause', async () => {
      for (const kind of ['crash', 'timeout', 'out-of-turns', 'out-of-usd'] as const) {
        const events: ActionEvent[] = []
        await runActionPipeline({
          step: 'review',
          actions: [actionWith(outcome({ text: null, failure: { kind, detail: 'detail' } }))],
          context,
          emit: (e) => void events.push(e),
        })

        expect(events.map((e) => e.type)).toEqual(['RunSpent'])
        expect(runSpentEvents(events)).toHaveLength(1)
      }
    })

    it('on never-started, exactly once', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'review',
        actions: [actionWith(outcome({ text: null, failure: { kind: 'never-started', detail: 'quota' } }))],
        context,
        emit: (e) => void events.push(e),
      })

      expect(events.map((e) => e.type)).toEqual(['RunSpent'])
      expect(runSpentEvents(events)).toHaveLength(1)
    })

    it('carries the context round, not 0, once a fix round was bought', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'review',
        actions: [actionWith(outcome({ text: '{"findings":[]}' }))],
        context: { ...context, round: 2 },
        emit: (e) => void events.push(e),
      })

      expect(runSpentEvents(events)[0]!.data.for).toEqual({ _tag: 'Action', step: 'review', name: 'review', round: 2 })
    })

    it("carries the dispatched runtime's own id, not a constant", async () => {
      const codex: Runtime = {
        capabilities: {
          id: 'codex',
          hooks: [],
          canFailClosed: true,
          canRewriteToolCall: true,
          enforces: ['turns', 'wall'],
        },
        run: () => Effect.succeed(outcome({ text: '{"findings":[]}' })),
      }
      const action = createAgentAction(
        { name: 'review', prompt: '' },
        {
          runtime: codex,
          issue: async () => ISSUE,
          diff: async () => 'diff --git a/x b/x\n+1',
          restore: async () => ({ untouched: true as const }),
          settingsPath: '/tmp/settings.json',
          limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
        },
      )

      const events: ActionEvent[] = []
      await runActionPipeline({ step: 'review', actions: [action], context, emit: (e) => void events.push(e) })

      expect(runSpentEvents(events)[0]!.data.runtime).toBe('codex')
    })

    it('writes costUsd null and usage [] through rather than defaulting either', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'review',
        actions: [actionWith(outcome({ text: '{"findings":[]}', costUsd: null }))],
        context,
        emit: (e) => void events.push(e),
      })

      const spent = runSpentEvents(events)[0]!.data
      expect(spent.costUsd).toBeNull()
      expect(spent.usage).toEqual([])
    })

    it('writes none for an empty diff — there is no outcome to bill', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'review',
        actions: [actionWith(outcome(), '')],
        context,
        emit: (e) => void events.push(e),
      })

      expect(runSpentEvents(events)).toHaveLength(0)
    })

    it('writes none when the runtime rejects — the pipeline makes up a failed with nothing to bill', async () => {
      const rejecting: Runtime = {
        capabilities: {
          id: 'claude-code',
          hooks: [],
          canFailClosed: true,
          canRewriteToolCall: false,
          enforces: ['turns', 'wall'],
        },
        run: () => Effect.die(new Error('the process died')),
      }
      const action = createAgentAction(
        { name: 'review', prompt: '' },
        {
          runtime: rejecting,
          issue: async () => ISSUE,
          diff: async () => 'diff --git a/x b/x\n+1',
          restore: async () => ({ untouched: true as const }),
          settingsPath: '/tmp/settings.json',
          limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
        },
      )

      const events: ActionEvent[] = []
      const result = await runActionPipeline({
        step: 'review',
        actions: [action],
        context,
        emit: (e) => void events.push(e),
      })

      expect(result.failedAt).toBeNull()
      expect(result.didNotFinishAt).toMatchObject({ action: 'review' })
      expect(runSpentEvents(events)).toHaveLength(0)
    })
  })

  describe('the designer', () => {
    const drafter = (reply: RunOutcome) =>
      createDraftAction(
        { name: 'draft', prompt: '' },
        {
          runtime: reviewer(reply),
          issue: async () => ISSUE,
          diff: async () => '',
          restore: async () => ({ untouched: true as const }),
          settingsPath: '/tmp/settings.json',
          limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
        },
      )

    it('on a pass (a document), exactly once and before StepPassed', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'design',
        actions: [drafter(outcome({ text: 'put it in packages/recipe' }))],
        context,
        emit: (e) => void events.push(e),
      })

      expect(events.map((e) => e.type)).toEqual(['RunSpent'])
      const spent = runSpentEvents(events)
      expect(spent).toHaveLength(1)
      expect(spent[0]!.data).toEqual({
        for: { _tag: 'Action', step: 'design', name: 'draft', round: 0 },
        runtime: 'claude-code',
        turns: 7,
        durationMs: 1234,
        costUsd: 0.42,
        usage: [],
      })
    })

    it('on a question (StepAsked), exactly once', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'design',
        actions: [drafter(outcome({ text: questionFence([aQuestion('which reading?')]) }))],
        context,
        emit: (e) => void events.push(e),
      })

      expect(events.map((e) => e.type)).toEqual(['RunSpent'])
      expect(runSpentEvents(events)).toHaveLength(1)
    })

    it('on an unreadable answer, exactly once', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'design',
        actions: [drafter(outcome({ text: '```question\n\n```' }))],
        context,
        emit: (e) => void events.push(e),
      })

      expect(events.map((e) => e.type)).toEqual(['RunSpent'])
      expect(runSpentEvents(events)).toHaveLength(1)
    })

    it('on a did-not-finish, exactly once', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'design',
        actions: [drafter(outcome({ text: null, failure: { kind: 'timeout', detail: 'no result within 60000ms' } }))],
        context,
        emit: (e) => void events.push(e),
      })

      expect(events.map((e) => e.type)).toEqual(['RunSpent'])
      expect(runSpentEvents(events)).toHaveLength(1)
    })

    it('on never-started, exactly once', async () => {
      const events: ActionEvent[] = []
      await runActionPipeline({
        step: 'design',
        actions: [drafter(outcome({ text: null, failure: { kind: 'never-started', detail: 'quota' } }))],
        context,
        emit: (e) => void events.push(e),
      })

      expect(events.map((e) => e.type)).toEqual(['RunSpent'])
      expect(runSpentEvents(events)).toHaveLength(1)
    })
  })
})

/**
 * **`ActionFinding` and the schema cannot diverge, because one declaration is
 * the source of both** (`#369`). `ActionFinding` is a re-export of domain's
 * `Finding` type, and `REVIEW_ANSWER_JSON_SCHEMA` is generated from the same
 * zod object — so a field added to one and not the other is a red test here
 * rather than a runtime discovering it mid-review.
 */
describe('the schema and ActionFinding cannot diverge', () => {
  it("has exactly the keys the schema's own finding shape has", () => {
    const full: Required<ActionFinding> = {
      file: 'x.ts',
      line: null,
      claim: 'c',
      failureScenario: 'f',
      severity: 'minor',
      reachableBecause: 'r',
      class: 'k',
    }
    const findingsProp = (REVIEW_ANSWER_JSON_SCHEMA.properties as Record<string, unknown>).findings as Record<
      string,
      unknown
    >
    const items = findingsProp.items as Record<string, unknown>
    const schemaKeys = Object.keys(items.properties as Record<string, unknown>)

    expect(Object.keys(full).sort()).toEqual(schemaKeys.sort())
  })

  it("carries severity's ladder as SEVERITIES, not a copy of it", () => {
    const findingsProp = (REVIEW_ANSWER_JSON_SCHEMA.properties as Record<string, unknown>).findings as Record<
      string,
      unknown
    >
    const items = findingsProp.items as Record<string, unknown>
    const severity = (items.properties as Record<string, { enum: readonly string[] }>).severity!

    expect(severity.enum).toEqual(SEVERITIES)
  })
})

describe('a review after a base-moved merge (#594)', () => {
  const MOVED = { paths: ['src/a.ts', 'src/b.ts'], fromSha: 'fork0001', toSha: 'base0002' }
  const HEADING = '## What landed on the base'
  const QUESTION =
    'Does what landed on the base change the behaviour this change relies on or alters? Name the line on each side.'

  function run(ctx: Record<string, unknown>) {
    const runtime = reviewer(outcome({ text: '{"findings":[]}' }))
    const diffFrom: (string | undefined)[] = []
    const landedAsked: unknown[] = []
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async (from) => {
          diffFrom.push(from)
          return 'THE-DIFF'
        },
        restore: async () => ({ untouched: true }),
        landed: async (moved) => {
          landedAsked.push(moved)
          return moved.paths.map((path) => ({ path, diff: `+changed ${path}` }))
        },
        settingsPath: '/tmp/s.json',
        limits: { turns: 40, wallMs: 1000, diffBytes: DIFF_BYTES },
      },
    )
    return action.run({ ...context, ...ctx }).then(() => ({ runtime, diffFrom, landedAsked }))
  }

  it('is shown what landed on exactly the overlapping paths, and the branch diff against toSha', async () => {
    const { runtime, diffFrom, landedAsked } = await run({ landedOnBase: MOVED })
    const prompt = runtime.seen[0]?.prompt ?? ''

    expect(prompt).toContain(HEADING)
    expect(prompt).toContain('+changed src/a.ts')
    expect(prompt).toContain('+changed src/b.ts')
    expect(prompt).toContain(QUESTION)
    expect(landedAsked).toEqual([MOVED])
    expect(diffFrom).toEqual([undefined])
  })

  it('leaves an ordinary review’s prompt as it was', async () => {
    const { runtime, diffFrom, landedAsked } = await run({})
    const prompt = runtime.seen[0]?.prompt ?? ''

    expect(landedAsked).toEqual([])
    expect(diffFrom).toEqual([undefined])
    expect(prompt).not.toContain(HEADING)
    expect(prompt).toBe(buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'THE-DIFF', DIFF_BYTES, []))
  })

  it('asks the first diff with no start even when mergedOnto is set, once the section has been dropped', async () => {
    const { runtime, diffFrom, landedAsked } = await run({ mergedOnto: 'base0002' })

    expect(diffFrom).toEqual([undefined])
    expect(landedAsked).toEqual([])
    expect(runtime.seen[0]?.prompt ?? '').not.toContain(HEADING)
  })

  it('after a conflict resolution, marks the conflicted paths and asks what the resolution lost (#1120)', () => {
    const block = landedOnBaseBlock(
      { paths: ['a.ts', 'b.ts'], fromSha: 'f'.repeat(40), toSha: 't'.repeat(40), conflicted: ['a.ts'] },
      [
        { path: 'a.ts', diff: '+one' },
        { path: 'b.ts', diff: '+two' },
      ],
    )

    expect(block).toContain('a.ts (conflicted), b.ts')
    expect(block).toContain('resolving that conflict')
    expect(block).toContain(`${'f'.repeat(7)}..${'t'.repeat(7)}`)
    expect(block).toContain(
      'Did the resolution drop or undo any of these base changes? Name each one that is not in the merged result, with the line on each side.',
    )
    // The ordinary section is untouched for a merge with no conflict.
    const plain = landedOnBaseBlock({ paths: ['a.ts'], fromSha: 'f', toSha: 't' }, [{ path: 'a.ts', diff: '+one' }])
    expect(plain).toContain('While this change was being built the base moved')
    expect(plain).not.toContain('resolution')
  })

  it('cuts a diff over the cap, and names the path it cut and the paths it left out', () => {
    const lines = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `+${tag}${i}`).join('\n')
    const moved = { paths: ['a.ts', 'b.ts', 'c.ts'], fromSha: 'f', toSha: 't' }
    const block = landedOnBaseBlock(
      moved,
      [
        { path: 'a.ts', diff: lines(300, 'a') },
        { path: 'b.ts', diff: lines(300, 'b') },
        { path: 'c.ts', diff: lines(300, 'c') },
      ],
      400,
    )

    const shown = block.split('\n').filter((l) => /^\+[abc]\d+$/.test(l))
    expect(shown).toHaveLength(400)
    expect(block).toContain('Cut at 400 lines: b.ts.')
    expect(block).toContain('Left out, past the 400-line cap: c.ts.')
    expect(block).not.toContain('+c0')
    // The overlap is listed up front, even where its diff was cut.
    expect(block).toContain('a.ts, b.ts, c.ts')
  })
})

describe('the landed block, per conflicted path (#1121)', () => {
  const sha = (c: string) => c.repeat(40)
  const moved = {
    paths: ['a.ts', 'b.ts'],
    fromSha: sha('f'),
    toSha: sha('t'),
    branchSha: sha('b'),
    conflicted: ['a.ts'],
  }

  it('shows the commits, the base diff and the branch diff under the path', () => {
    const block = landedOnBaseBlock(moved, [
      {
        path: 'a.ts',
        diff: '+base',
        branchDiff: '+branch',
        commits: {
          lines: [
            {
              sha: sha('1'),
              subject: "Merge branch 'agent/1065' into HEAD",
              ticket: { n: 1065, title: { known: 'T' } },
            },
            { sha: sha('2'), subject: "Merge branch 'agent/9' into HEAD", ticket: { n: 9, title: { none: true } } },
            { sha: sha('3'), subject: "Merge branch 'agent/8' into HEAD", ticket: { n: 8, title: { failed: 'boom' } } },
            { sha: sha('4'), subject: "Merge branch 'main' of x" },
            { sha: '', subject: 'odd record' },
          ],
        },
      },
      { path: 'b.ts', diff: '+two' },
    ])

    expect(block).toContain('What landed here:')
    expect(block).toContain('`1111111` #1065 — T')
    expect(block).toContain('#9 (no title for #9 in this log)')
    expect(block).toContain('#8 (title not read: boom)')
    expect(block).toContain("`4444444` Merge branch 'main' of x")
    expect(block).toContain('- odd record')
    expect(block).toContain(`What this branch did to it, \`${'f'.repeat(7)}..${'b'.repeat(7)}\`:`)
    expect(block).toContain('+branch')
    expect(block).toContain('Did the resolution drop or undo any of these base changes?')
  })

  it('says what it found when there are no commits or no branch change, and when a read failed', () => {
    const section = landedPathsSection(
      moved,
      [
        { path: 'a.ts', diff: '+x', branchDiff: '', commits: { lines: [] } },
        { path: 'c.ts', diff: '+y', branchDiff: '+z', commits: { failed: 'no git' } },
      ],
      400,
    )

    expect(section).toContain('(no first-parent commit in')
    expect(section).toContain('(this branch did not change this path)')
    expect(section).toContain('[could not read the commits: no git]')
  })

  it('counts commit lines and both diffs against one cap, and names what it cut and left out', () => {
    const lines = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `+${tag}${i}`).join('\n')
    const section = landedPathsSection(
      moved,
      [
        {
          path: 'a.ts',
          diff: lines(5, 'a'),
          branchDiff: lines(10, 'b'),
          commits: { lines: [{ sha: sha('1'), subject: 's1' }] },
        },
        { path: 'b.ts', diff: lines(3, 'c') },
      ],
      26,
    )

    expect(section).toContain('Cut at 26 lines: a.ts (cut in: branch diff).')
    expect(section).toContain('Left out, past the 26-line cap: b.ts.')
    expect(section.split('\n').length).toBeLessThanOrEqual(26)
    const cutInBase = landedPathsSection(
      moved,
      [{ path: 'a.ts', diff: lines(20, 'a'), branchDiff: lines(3, 'b'), commits: { lines: [] } }],
      20,
    )
    expect(cutInBase).toContain('a.ts (cut in: base diff)')
    expect(cutInBase).toContain('(not shown: past the cap)')
    expect(cutInBase).not.toContain('+b0')
  })

  it('keeps the whole block, structure and multi-line details included, within the cap', () => {
    const paths = Array.from({ length: 40 }, (_, i) => `p${i}.ts`)
    const per = paths.map((path, i) => ({
      path,
      diff: '+a\n+b',
      branchDiff: '+c',
      commits:
        i === 0
          ? { failed: 'line1\nline2\nline3' }
          : {
              lines: [
                { sha: sha('1'), subject: "Merge branch 'agent/1' into HEAD", ticket: { n: 1, title: { known: 'T' } } },
              ],
            },
    }))
    const section = landedPathsSection({ ...moved, paths, conflicted: paths }, per, 400)

    expect(section.split('\n').length).toBeLessThanOrEqual(400)
    expect(section).toContain('Left out, past the 400-line cap:')
  })

  it('renders an entry without commits as #594 did', () => {
    const block = landedOnBaseBlock({ paths: ['a.ts'], fromSha: 'f', toSha: 't' }, [{ path: 'a.ts', diff: '+one\n' }])

    expect(block).toContain('### a.ts\n\n```diff\n+one\n```\n\nDoes what landed')
  })
})

describe('the worktree after a review (#587)', () => {
  const sha = context.onSha
  const throwing: Runtime = {
    ...reviewer(outcome()),
    run: () => Effect.die(new Error('the runtime fell over')),
  }

  function withRestore(restore: AgentActionDeps['restore'], runtime: Runtime, diff = HUNK_DIFF) {
    const calls: string[] = []
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async () => diff,
        restore: async (onSha) => {
          calls.push(onSha)
          return restore(onSha)
        },
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )
    return { action, calls }
  }

  const noted: string[] = []
  const log = { note: (_tag: string, text: string) => void noted.push(text) } as unknown as ActionContext['log']

  it('restores once, with onSha, after a passing review — and an untouched tree adds nothing', async () => {
    const { action, calls } = withRestore(
      async () => ({ untouched: true }),
      reviewer(outcome({ text: '{"findings":[]}' })),
    )
    const plain = await actionWith(outcome({ text: '{"findings":[]}' })).run(context)
    const result = await action.run(context)

    expect(calls).toEqual([sha])
    expect(result).toEqual(plain)
  })

  it('restores after a refusing review, and records what it found without changing the verdict', async () => {
    noted.length = 0
    const refusing = outcome({ text: JSON.stringify({ findings: [finding()] }) })
    const { action, calls } = withRestore(
      async () => ({ restored: 'the reviewer changed the worktree' }),
      reviewer(refusing),
    )
    const plain = await actionWith(refusing).run(context)
    const result = await action.run({ ...context, log })

    expect(calls).toEqual([sha])
    expect(result.verdict).toBe(plain.verdict)
    expect(result.findings).toEqual(plain.findings)
    expect(result.evidence).toBe(`${plain.evidence}\nthe reviewer changed the worktree`)
    expect(noted).toContain('the reviewer changed the worktree')
  })

  it('restores after a throwing review and rethrows the original error', async () => {
    const { action, calls } = withRestore(async () => ({ untouched: true }), throwing)

    await expect(action.run(context)).rejects.toThrow('the runtime fell over')
    expect(calls).toEqual([sha])
  })

  it('carries the restoration on the error a throwing review leaves', async () => {
    const { action } = withRestore(async () => ({ restored: 'the reviewer changed the worktree' }), throwing)

    await expect(action.run(context)).rejects.toThrow(/the runtime fell over.*the reviewer changed the worktree/)
  })

  it('keeps the verdict, findings and spend when the restore fails after a passing review (#1599)', async () => {
    const { action } = withRestore(
      async () => ({ failed: 'index.lock exists' }),
      reviewer(outcome({ text: '{"findings":[]}' })),
    )
    const result = await action.run(context)

    expect(result.verdict).toBe('passed')
    expect(result.spent).toBeDefined()
    expect(result.restoreFailed).toMatch(/could not be restored.*index\.lock exists/)
    expect(result.evidence).toMatch(/could not be restored.*index\.lock exists$/)
  })

  it("copies the restore's failure onto the result and keeps the verdict (#1690)", async () => {
    const failure = { kind: 'lasting' as const, retries: 0, row: 'the token was revoked', repair: 'gh auth login' }
    const { action } = withRestore(
      async () => ({ failed: 'index.lock exists', failure }),
      reviewer(outcome({ text: '{"findings":[]}' })),
    )
    const kept = await action.run(context)
    expect(kept.verdict).toBe('passed')
    expect(kept.restoreFailure).toEqual(failure)

    const crashed = await withRestore(async () => ({ failed: 'index.lock exists', failure }), throwing).action.run(
      context,
    )
    expect(crashed.verdict).toBe('did-not-finish')
    expect(crashed.restoreFailure).toEqual(failure)

    const bare = await withRestore(async () => ({ failed: 'index.lock exists' }), throwing).action.run(context)
    expect('restoreFailure' in bare).toBe(false)
  })

  it('classifies a restore that threw, when the error carries the fields (#1690)', async () => {
    const failure = { kind: 'lasting' as const, retries: 0, row: 'git is missing', repair: 'install git' }
    const { action } = withRestore(
      async () => {
        throw Object.assign(new Error('spawn git ENOENT'), failure)
      },
      reviewer(outcome({ text: '{"findings":[]}' })),
    )
    const result = await action.run(context)
    expect(result.verdict).toBe('passed')
    expect(result.restoreFailure).toEqual(failure)
  })

  it('keeps a refusal and its finding when the restore fails (#1599)', async () => {
    const refusing = outcome({ text: JSON.stringify({ findings: [finding()] }) })
    const plain = await actionWith(refusing).run(context)
    const { action } = withRestore(async () => ({ failed: 'index.lock exists' }), reviewer(refusing))
    const result = await action.run(context)

    expect(result.verdict).toBe('failed')
    expect(result.findings).toEqual(plain.findings)
    expect(result.spent).toBeDefined()
    expect(result.restoreFailed).toMatch(/index\.lock exists/)
    expect(result.evidence).toMatch(/could not be restored.*index\.lock exists$/)
  })

  it('answers a crash that carries restoreFailed when the restore fails and the review had thrown too (#1585)', async () => {
    const both = withRestore(async () => ({ failed: 'index.lock exists' }), throwing)
    const result = await both.action.run(context)

    // Not a bare throw: a throw carries no `restoreFailed`, so the conductor would redo the review from a
    // head that is the reviewer's own commit and record its pass against the commit it never read.
    expect(result.verdict).toBe('did-not-finish')
    expect(result.interrupted).toBe('crash')
    expect(result.restoreFailed).toMatch(/could not be restored.*index\.lock exists/)
    expect(result.evidence).toMatch(/index\.lock exists.*the runtime fell over/)
  })

  it('answers a crash that carries restoreFailed when the restore itself throws (#1585)', async () => {
    const { action } = withRestore(async () => {
      throw new Error('git went away')
    }, throwing)
    const result = await action.run(context)

    expect(result.verdict).toBe('did-not-finish')
    expect(result.interrupted).toBe('crash')
    expect(result.restoreFailed).toMatch(/could not be restored.*git went away/)
  })

  it('does not restore when there was nothing to review', async () => {
    const { action, calls } = withRestore(async () => ({ untouched: true }), reviewer(outcome()), '  ')

    await action.run(context)
    expect(calls).toEqual([])
  })
})

describe('a finding outside every hunk of the reviewed diff (#670)', () => {
  const OUTSIDE = finding({ line: 900 })
  const answer = (findings: unknown[]) => outcome({ text: JSON.stringify({ findings }) })

  it('is demoted to a pre-existing minor, and a review with only that finding passes', async () => {
    const result = await actionWith(answer([OUTSIDE])).run(context)

    expect(result.verdict).toBe('passed')
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.severity).toBe('minor')
    expect(result.findings[0]?.claim).toBe(`pre-existing — was blocker: ${OUTSIDE.claim}`)
    expect(result.findings[0]?.failureScenario).toBe(OUTSIDE.failureScenario)
  })

  it('stays as reported when the reviewer says how the diff makes it reachable', async () => {
    const reach = finding({ line: 900, reachableBecause: 'the new caller passes null into it' })
    const result = await actionWith(answer([reach])).run(context)

    expect(result.verdict).toBe('failed')
    expect(result.findings[0]?.severity).toBe('blocker')
    expect(result.findings[0]?.reachableBecause).toBe('the new caller passes null into it')
  })

  it('treats a blank reachableBecause as absent', async () => {
    const result = await actionWith(answer([finding({ line: 900, reachableBecause: '  ' })])).run(context)

    expect(result.verdict).toBe('passed')
  })

  it('stays a blocker on a context line next to a deletion', async () => {
    const result = await actionWith(answer([finding({ line: 41 })])).run(context)

    expect(result.verdict).toBe('failed')
    expect(result.findings[0]?.severity).toBe('blocker')
  })

  it('classifies against the first diff, asked with no start, unclipped', async () => {
    const froms: (string | undefined)[] = []
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime: reviewer(answer([finding({ line: 900 })])),
        issue: async () => ISSUE,
        diff: async (from) => {
          froms.push(from)
          return from === undefined ? HUNK_DIFF.replace('@@ -40,5 +40,5 @@', '@@ -898,5 +898,5 @@') : HUNK_DIFF
        },
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: 10 },
      },
    )
    const result = await action.run({ ...context, mergedOnto: 'base0002' })

    expect(froms).toEqual([undefined])
    expect(result.verdict).toBe('failed')
  })

  it('demotes nothing, and says so, when the diff has a hunk header it cannot read', async () => {
    const notes: string[] = []
    const log = { note: (_tag: string, line: string) => void notes.push(line) } as unknown as ActionContext['log']
    const result = await actionWith(answer([OUTSIDE]), '--- a/x\n+++ b/x\n@@ nonsense @@\n').run({ ...context, log })

    expect(result.verdict).toBe('failed')
    expect(notes.some((n) => n.includes('no finding was demoted'))).toBe(true)
  })
})

describe('a review after a fix round reviews the fix (#671)', () => {
  const DELTA = [
    'diff --git a/src/z.ts b/src/z.ts',
    '--- a/src/z.ts',
    '+++ b/src/z.ts',
    '@@ -1,2 +1,2 @@',
    '-a',
    '+b',
    ' c',
    '',
  ].join('\n')
  const FULL = `${HUNK_DIFF}${DELTA}`
  const answer = (findings: unknown[]) => outcome({ text: JSON.stringify({ findings }) })
  const SECOND = { ...context, reviewedSha: 'b'.repeat(40) }
  const RECHECK = finding({ line: 900, failureScenario: 'the earlier scenario, quoted' }) as ActionFinding

  const build = (reply: RunOutcome, delta: () => Promise<string>) => {
    const runtime = reviewer(reply)
    const notes: string[] = []
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async (from) => (from === SECOND.reviewedSha ? delta() : FULL),
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )
    return { action, runtime, notes, log: { note: (_: string, t: string) => void notes.push(t) } as never }
  }

  it('shows the delta and drops the full-review sentence', async () => {
    const { action, runtime } = build(answer([]), async () => DELTA)
    await action.run({ ...SECOND, recheck: [RECHECK] })

    const prompt = runtime.seen[0]!.prompt
    expect(prompt).toContain('## What the fix changed')
    expect(prompt).not.toContain('exactly as you would')
  })

  it('demotes a new blocker outside the delta, even with reachableBecause', async () => {
    const { action } = build(
      answer([finding(), finding({ file: 'src/z.ts', line: 1, claim: 'inside' })]),
      async () => DELTA,
    )
    const result = await action.run(SECOND)

    expect(result.findings[0]?.claim).toBe(`outside the fix — was blocker: ${finding().claim}`)
    expect(result.findings[0]?.severity).toBe('minor')
    expect(result.findings[1]?.severity).toBe('blocker')

    const reach = build(answer([finding({ reachableBecause: 'a new caller' })]), async () => DELTA)
    expect((await reach.action.run(SECOND)).findings[0]?.severity).toBe('minor')
  })

  it('never demotes a finding quoting a recheck scenario verbatim', async () => {
    const { action } = build(answer([RECHECK]), async () => DELTA)
    const result = await action.run({ ...SECOND, recheck: [RECHECK] })

    expect(result.verdict).toBe('failed')
    expect(result.findings[0]?.severity).toBe('blocker')
    expect(result.findings[0]?.claim).toBe(RECHECK.claim)
  })

  it('reads the delta for a continuation’s first review, round 0, with recheck kept and the rest demoted (#1534)', async () => {
    const { action, runtime } = build(answer([RECHECK, finding()]), async () => DELTA)
    const result = await action.run({ ...SECOND, round: 0, recheck: [RECHECK] })

    const prompt = runtime.seen[0]!.prompt
    expect(prompt).toContain('## What the fix changed')
    expect(prompt).not.toContain('exactly as you would')
    expect(result.findings[0]?.severity).toBe('blocker')
    expect(result.findings[0]?.claim).toBe(RECHECK.claim)
    expect(result.findings[1]?.claim).toBe(`outside the fix — was blocker: ${finding().claim}`)
  })

  it('is a full review with nothing demoted on the first review', async () => {
    const { action, runtime } = build(answer([finding()]), async () => DELTA)
    const result = await action.run(context)

    expect(runtime.seen[0]!.prompt).not.toContain('## What the fix changed')
    expect(result.findings[0]?.severity).toBe('blocker')
  })

  it('falls back to a full review when the delta cannot be read', async () => {
    for (const delta of [
      async () => {
        throw new Error('bad revision')
      },
      async () => '  ',
    ]) {
      const { action, runtime, log } = build(answer([finding()]), delta)
      const result = await action.run({ ...SECOND, log })

      expect(runtime.seen[0]!.prompt).not.toContain('## What the fix changed')
      expect(result.findings[0]?.severity).toBe('blocker')
    }
  })

  it('shows the delta and the landed-on-base block after an approved merge', async () => {
    const froms: (string | undefined)[] = []
    const runtime = reviewer(answer([finding()]))
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async (from) => {
          froms.push(from)
          return from === SECOND.reviewedSha ? DELTA : FULL
        },
        landed: async () => [{ path: 'src/y.ts', diff: 'landed change' }],
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )
    const result = await action.run({
      ...SECOND,
      mergedOnto: 'c'.repeat(40),
      landedOnBase: { paths: ['src/y.ts'], fromSha: 'd'.repeat(40), toSha: 'c'.repeat(40) },
    })

    expect(froms).toEqual([undefined, SECOND.reviewedSha])
    expect(runtime.seen[0]!.prompt).toContain('## What the fix changed')
    expect(runtime.seen[0]!.prompt).toContain('While this change was being built the base moved')
    expect(result.findings[0]?.severity).toBe('minor')
  })
})

/**
 * #923: the prompt an agent action hands `runtime.run` is recorded first, by the
 * pipeline's `recordPrompt`, under the `for` that action's `RunSpent` carries.
 */
describe('recording the prompt an agent action was handed (#923)', () => {
  const draftDeps = (runtime: Runtime) => ({
    runtime,
    issue: async () => ISSUE,
    diff: async () => '',
    restore: async () => ({ untouched: true as const }),
    settingsPath: '/tmp/settings.json',
    limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
  })

  it('records the cold reviewer’s prompt before the dispatch, with its RunSpent’s for', async () => {
    const runtime = reviewer(outcome({ text: JSON.stringify({ verdict: 'approved', findings: [] }) }))
    const order: string[] = []
    const recorded: { for: unknown; promptVersion: string; prompt: string | ComposedPrompt }[] = []
    const spentFor: unknown[] = []
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime: { ...runtime, run: (r) => Effect.suspend(() => (order.push('run'), runtime.run(r))) },
        issue: async () => ISSUE,
        diff: async () => HUNK_DIFF,
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )

    await runActionPipeline({
      step: 'review',
      actions: [action],
      context,
      emit: (event) => {
        if (event.type === 'RunSpent') spentFor.push(event.data.for)
      },
      recordPrompt: async (call) => {
        order.push('record')
        recorded.push(call)
      },
    })

    expect(order).toEqual(['record', 'run'])
    expect(recorded).toHaveLength(1)
    expect((recorded[0]!.prompt as ComposedPrompt).handed).toBe(runtime.seen[0]!.prompt)
    expect(recorded[0]!.promptVersion).toBe(`review@${runtime.seen[0]!.prompt.length}`)
    expect(spentFor).toEqual([recorded[0]!.for])
    expect(recorded[0]!.for).toEqual({ _tag: 'Action', step: 'review', name: 'review', round: 0 })
  })

  it('records the review with references for the body and the diff, and expands back to what was handed (#927)', async () => {
    const runtime = reviewer(outcome({ text: JSON.stringify({ verdict: 'approved', findings: [] }) }))
    const from = 'a'.repeat(40)
    const to = 'b'.repeat(40)
    const big = `${HUNK_DIFF}\n${'+ x\n'.repeat(5000)}`
    const recorded: { for: unknown; promptVersion: string; prompt: string | ComposedPrompt }[] = []
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ({ ...ISSUE, bodyAt: { stream: 'ticket-p-58', version: 3 } }),
        diff: async () => ({ text: big, from, to }),
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )

    await runActionPipeline({
      step: 'review',
      actions: [action],
      context,
      emit: () => {},
      recordPrompt: async (call) => {
        recorded.push(call)
      },
    })

    const handed = runtime.seen[0]!.prompt
    const composed = recorded[0]!.prompt as ComposedPrompt
    expect(composed.handed).toBe(handed)
    expect(composed.refs.map((r) => r.ref)).toEqual([
      { _tag: 'TicketBody', stream: 'ticket-p-58', version: 3 },
      { _tag: 'Diff', from, to },
    ])
    expect(composed.recorded.length).toBeLessThan(handed.length - big.length + 400)
    expect(composed.recorded).not.toContain(big)
    const expanded = expandPrompt({ prompt: composed.recorded, refs: composed.refs }, [
      { text: ISSUE.body },
      { text: big },
    ])
    expect(expanded).toEqual({ text: handed, unresolved: [] })
  })

  it('writes the body and diff out where nothing says where they came from (#927)', async () => {
    const runtime = reviewer(outcome({ text: JSON.stringify({ verdict: 'approved', findings: [] }) }))
    const recorded: { for: unknown; promptVersion: string; prompt: string | ComposedPrompt }[] = []
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async () => HUNK_DIFF,
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )
    await runActionPipeline({
      step: 'review',
      actions: [action],
      context,
      emit: () => {},
      recordPrompt: async (call) => {
        recorded.push(call)
      },
    })
    const composed = recorded[0]!.prompt as ComposedPrompt
    expect(composed.refs).toEqual([])
    expect(composed.recorded).toBe(runtime.seen[0]!.prompt)
  })

  it('records the design agent’s prompt before the dispatch, with its RunSpent’s for', async () => {
    const runtime = reviewer(outcome({ text: 'Put it in `packages/recipe`.' }))
    const recorded: { for: unknown; promptVersion: string; prompt: string | ComposedPrompt }[] = []
    const spentFor: unknown[] = []

    await runActionPipeline({
      step: 'design',
      actions: [createDraftAction({ name: 'draft', prompt: '' }, draftDeps(runtime))],
      context,
      emit: (event) => {
        if (event.type === 'RunSpent') spentFor.push(event.data.for)
      },
      recordPrompt: async (call) => {
        recorded.push(call)
      },
    })

    expect(recorded).toHaveLength(1)
    const said = recorded[0]!.prompt
    expect(typeof said === 'string' ? said : said.handed).toBe(runtime.seen[0]!.prompt)
    expect(recorded[0]!.promptVersion).toBe(`design@${runtime.seen[0]!.prompt.length}`)
    expect(spentFor).toEqual([recorded[0]!.for])
  })

  it('records nothing, and dispatches all the same, where no recorder is wired', async () => {
    const runtime = reviewer(outcome({ text: 'a design' }))
    const result = await createDraftAction({ name: 'draft', prompt: '' }, draftDeps(runtime)).run(context)
    expect(result.verdict).toBe('passed')
    expect(runtime.seen).toHaveLength(1)
  })
})

describe('designPromptParts (#928)', () => {
  it('is buildDesignPrompt byte for byte, with the body a TicketBody part when the claim is known', () => {
    const spec = { name: 'draft', prompt: 'also this' }
    const issue = { ...ISSUE, bodyAt: { stream: 'ticket-p-58', version: 3 } }
    const parts = designPromptParts(spec, issue)
    expect(parts.map((part) => (typeof part === 'string' ? part : part.text)).join('')).toBe(
      buildDesignPrompt(spec, issue),
    )
    expect(parts.filter((part) => typeof part !== 'string')).toEqual([
      { text: ISSUE.body, ref: { _tag: 'TicketBody', stream: 'ticket-p-58', version: 3 } },
    ])
  })

  it('writes the body out as plain text when nothing says where it was read from', () => {
    const parts = designPromptParts({ name: 'draft', prompt: '' }, ISSUE)
    expect(parts.every((part) => typeof part === 'string')).toBe(true)
  })
})

describe('the paragraph a step redone whole ends its brief with (#1245)', () => {
  const REDO = { why: 'API Error: 503', startedAt: 'a'.repeat(40), head: 'b'.repeat(40) }
  const deps = (runtime: Runtime) => ({
    runtime,
    issue: async () => ISSUE,
    diff: async () => HUNK_DIFF,
    restore: async () => ({ untouched: true as const }),
    settingsPath: '/tmp/s.json',
    limits: { turns: 40, wallMs: 1000, diffBytes: DIFF_BYTES },
  })

  it('names why, where the step began, the head, and the WIP saved, and says not to redo what is committed', () => {
    const text = redoParagraph(REDO, ['c'.repeat(40)])
    expect(text).toContain('This step was interrupted (API Error: 503)')
    expect(text).toContain(`it began at ${'a'.repeat(40)}`)
    expect(text).toContain(`is committed to ${'b'.repeat(40)}`)
    expect(text).toContain(`including any unfinished work Lingtai saved for you (${'c'.repeat(40)})`)
    expect(text).toContain('do not redo what is committed')
  })

  it('names the refused block and shows no Implemented example where one was found (#1965)', () => {
    const text = redoParagraph({
      ...REDO,
      unread: '{"outcome":"Disputed","reason":"x"}',
      refused: '`findings` is required; unknown key `reason`',
    })
    expect(text).toContain('This step was interrupted')
    expect(text).toContain('    {"outcome":"Disputed","reason":"x"}')
    expect(text).toContain('An outcome block was found in it and refused: `findings` is required; unknown key `reason`')
    expect(text).not.toContain('No outcome could be read')
    expect(text).not.toContain('"outcome": "Implemented"')
  })

  it('drops the whole clause about saved work when none was kept', () => {
    expect(redoParagraph(REDO, [])).not.toContain('saved for you')
    expect(redoParagraph(REDO)).not.toContain('including')
  })

  it('opens the design brief with it, and leaves a first arrival’s brief as it was', async () => {
    const plain = reviewer(outcome({ text: '## Shape\n\n1. one' }))
    await createDraftAction({ name: 'draft', prompt: '' }, deps(plain)).run(context)
    const redone = reviewer(outcome({ text: '## Shape\n\n1. one' }))
    await createDraftAction({ name: 'draft', prompt: '' }, deps(redone)).run({ ...context, rerun: 1, redo: REDO })

    expect(plain.seen[0]!.prompt).not.toContain('This step was interrupted')
    expect(redone.seen[0]!.prompt).toBe(`${redoParagraph(REDO)}\n\n${plain.seen[0]!.prompt}`)
  })

  it('never writes it into the reviewer’s brief', async () => {
    const plain = reviewer(outcome({ text: '{"findings":[]}' }))
    await createAgentAction({ name: 'review', prompt: '' }, deps(plain)).run(context)
    const redone = reviewer(outcome({ text: '{"findings":[]}' }))
    await createAgentAction({ name: 'review', prompt: '' }, deps(redone)).run({ ...context, rerun: 1, redo: REDO })

    expect(redone.seen[0]!.prompt).not.toContain('This step was interrupted')
    expect(redone.seen[0]!.prompt).toBe(plain.seen[0]!.prompt)
  })
})

describe('a review of declared evidence, not of a diff (#1251, 0108 §21)', () => {
  const BASE = 'b'.repeat(40)
  const items = [
    { item: 'the importer takes the lock', evidence: 'src/importer.ts:12' },
    { item: 'a test pins it', evidence: 'unit/importer.test.ts:30' },
  ]
  const check = { ...context, alreadyDone: { baseSha: BASE, items } }
  const answer = (findings: unknown[]) => outcome({ text: JSON.stringify({ findings }) })

  /** An action whose diff port records being asked: an empty diff is passed unread, so a check must never ask. */
  function checking(reply: RunOutcome) {
    const asked = { diff: 0 }
    const runtime = reviewer(reply)
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async () => {
          asked.diff += 1
          return ''
        },
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )
    return { action, runtime, asked }
  }

  it('dispatches the reviewer — it is not passed unread for want of a diff — and reads no diff', async () => {
    const { action, runtime, asked } = checking(answer([]))
    const result = await action.run(check)

    expect(runtime.seen).toHaveLength(1)
    expect(asked.diff).toBe(0)
    expect(result.verdict).toBe('passed')
    expect(result.evidence).not.toContain('the diff is empty')
  })

  it('hands it each item as written, the evidence for it and the base sha, and a session id of its own', async () => {
    const { action, runtime } = checking(answer([]))
    await action.run(check)

    const prompt = runtime.seen[0]!.prompt
    for (const i of items) {
      expect(prompt).toContain(i.item)
      expect(prompt).toContain(i.evidence)
    }
    expect(prompt).toContain(BASE)
    expect(prompt).not.toContain('## The diff')
    expect(runtime.seen[0]!.runId).toBe(`pass-abc:check:review:${BASE.slice(0, 7)}`)
    expect(runtime.seen[0]!.runId).not.toBe(`pass-abc:review:review:${check.onSha.slice(0, 7)}`)
  })

  it('refuses with a finding per unmet item, each carrying the item as its failure scenario', async () => {
    const { action } = checking(
      answer([
        {
          file: 'src/importer.ts',
          line: 12,
          severity: 'major',
          claim: 'no test pins the lock at the base',
          failureScenario: 'a test pins it',
        },
      ]),
    )
    const result = await action.run(check)

    expect(result.verdict).toBe('failed')
    // Not demoted for lying outside a diff there is none of.
    expect(result.findings).toMatchObject([{ severity: 'major', failureScenario: 'a test pins it' }])
  })

  it('reads an answer it cannot read as unreadable, never as accepted', async () => {
    const { action } = checking(outcome({ text: 'looks fine to me' }))
    const result = await action.run(check)

    expect(result.verdict).toBe('failed')
    expect(result.unreadable).toBe(true)
  })
})

describe('a review after a base merge looks only at the resolution and the overlap (#1274)', () => {
  const RESOLUTION = [
    'diff --git a/src/z.ts b/src/z.ts',
    '--- a/src/z.ts',
    '+++ b/src/z.ts',
    '@@ -1,2 +1,2 @@',
    '-a',
    '+b',
    ' c',
    '',
  ].join('\n')
  const FULL = `${HUNK_DIFF}${RESOLUTION}`
  const answer = (findings: unknown[]) => outcome({ text: JSON.stringify({ findings }) })
  const REVIEWED = 'b'.repeat(40)
  const MERGED = {
    ...context,
    mergedSinceReview: { reviewed: REVIEWED, base: 'c'.repeat(40), overlap: ['src/overlap.ts'] },
  }
  const OVERLAP_FINDING = finding({ file: 'src/overlap.ts', line: 3, claim: 'the base meets the branch' })
  const FULL_WITH_OVERLAP = `${FULL}diff --git a/src/overlap.ts b/src/overlap.ts\n--- a/src/overlap.ts\n+++ b/src/overlap.ts\n@@ -1,5 +1,5 @@\n a\n b\n-c\n+d\n e\n f\n`

  const build = (reply: RunOutcome, since: (() => Promise<string>) | undefined) => {
    const runtime = reviewer(reply)
    const notes: string[] = []
    const calls: Array<[string, string]> = []
    const action = createAgentAction(
      { name: 'review', prompt: '' },
      {
        runtime,
        issue: async () => ISSUE,
        diff: async () => FULL_WITH_OVERLAP,
        ...(since === undefined
          ? {}
          : {
              diffSinceMerge: async (reviewed: string, base: string) => {
                calls.push([reviewed, base])
                return since()
              },
            }),
        restore: async () => ({ untouched: true as const }),
        settingsPath: '/tmp/settings.json',
        limits: { turns: 40, wallMs: 60_000, diffBytes: DIFF_BYTES },
      },
    )
    return { action, runtime, notes, calls, log: { note: (_: string, t: string) => void notes.push(t) } as never }
  }

  it('demotes a new major outside the resolution to a minor and names the overlap in the prompt', async () => {
    const { action, runtime, calls } = build(
      answer([finding(), finding({ file: 'src/z.ts', line: 1 })]),
      async () => RESOLUTION,
    )
    const result = await action.run(MERGED)

    expect(calls).toEqual([[REVIEWED, 'c'.repeat(40)]])
    expect(result.findings[0]?.severity).toBe('minor')
    expect(result.findings[1]?.severity).toBe('blocker')
    const prompt = runtime.seen[0]!.prompt
    expect(prompt).toContain('## What the merge resolution changed')
    expect(prompt).toContain('src/overlap.ts')
  })

  it('keeps a finding on an overlap path blocking, and a recheck', async () => {
    const recheck = finding({ line: 900, failureScenario: 'the earlier scenario, quoted' }) as ActionFinding
    const { action } = build(answer([OVERLAP_FINDING, recheck]), async () => RESOLUTION)
    const result = await action.run({ ...MERGED, recheck: [recheck] })

    expect(result.findings.map((f) => f.severity)).toEqual(['blocker', 'blocker'])
  })

  it('keeps an overlap finding blocking even outside the whole-diff hunks', async () => {
    const outside = finding({ file: 'src/overlap.ts', line: 900, claim: 'a base-added line' })
    const { action } = build(answer([outside]), async () => RESOLUTION)
    const result = await action.run(MERGED)

    expect(result.findings[0]?.severity).toBe('blocker')
    expect(result.verdict).toBe('failed')
  })

  it('keeps a finding blocking inside a resolution hunk on a file the whole diff does not touch (#1283)', async () => {
    const reverted = [
      'diff --git a/src/reverted.ts b/src/reverted.ts',
      '--- a/src/reverted.ts',
      '+++ b/src/reverted.ts',
      '@@ -1,2 +1,2 @@',
      '-a',
      '+b',
      ' c',
      '',
    ].join('\n')
    const dropped =
      'diff --git a/src/dropped.ts b/src/dropped.ts\ndeleted file mode 100644\n--- a/src/dropped.ts\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n'
    const inside = finding({ file: 'src/reverted.ts', line: 1, claim: 'the revert undoes the branch' })
    const gone = finding({ file: 'src/dropped.ts', line: 1, claim: 'the resolution dropped the file' })
    const outside = finding({ file: 'src/reverted.ts', line: 900, claim: 'elsewhere in the same file' })
    const { action } = build(answer([inside, gone, outside]), async () => `${RESOLUTION}${reverted}${dropped}`)
    const result = await action.run(MERGED)

    expect(result.findings.map((f) => f.severity)).toEqual(['blocker', 'blocker', 'minor'])
    expect(result.verdict).toBe('failed')
  })

  it('treats an empty delta as an empty delta: only overlap and rechecks can block', async () => {
    const { action, runtime } = build(answer([finding(), OVERLAP_FINDING]), async () => '')
    const result = await action.run(MERGED)

    expect(result.findings.map((f) => f.severity)).toEqual(['minor', 'blocker'])
    expect(runtime.seen[0]!.prompt).toContain('the merge needed no hand')
  })

  it('falls back to a full review, and says so, when the baseline cannot be built', async () => {
    const { action, runtime, notes, log } = build(answer([finding()]), async () => {
      throw new Error('merge-tree exploded')
    })
    const result = await action.run({ ...MERGED, log })

    expect(result.findings[0]?.severity).toBe('blocker')
    expect(runtime.seen[0]!.prompt).not.toContain('## What the merge resolution changed')
    expect(notes.some((n) => n.includes('the merge baseline could not be built (merge-tree exploded)'))).toBe(true)
  })

  it('falls back to a full review when no baseline reader was supplied', async () => {
    const { action, notes, log } = build(answer([finding()]), undefined)
    const result = await action.run({ ...MERGED, log })

    expect(result.findings[0]?.severity).toBe('blocker')
    expect(notes.some((n) => n.includes('the merge baseline could not be built'))).toBe(true)
  })
})
