// Historical V1 Bun-only regression test. Do not use this test to qualify V2; see native.test.ts.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const target = process.argv[2]
if (!target) throw new Error('Usage: bun run test.ts /path/to/register.ts')
const { register } = await import(pathToFileURL(resolve(target)).href)
const long = 'This is a long ordinary spoken request. '.repeat(5)
const heading =
  '──── From: ORCA_SESSION_ID:BOT-GROUP-MEMBER-11111111-2222-3333-4444-555555555555 (orca_session_id:bot-group-member-11111111-2222-3333-4444-555555555555)'
const divider = '─'.repeat(60)
function mail(type: string, body: string) {
  return `${heading} (${type}) ────\nSubject: Council test\n${body}\n${divider}\n\n[Agent mail. Test fixture.]`
}

type Case = {
  name: string
  text: string
  origin?: string
  entrypoint?: string
  bypass: boolean
  expected?: string
  context?: string[]
}
const cases: Case[] = [
  { name: 'question to Claude expert, with raw marker', text: mail('question', 'raw: ' + long), bypass: true },
  { name: 'status back to Claude Chair, without raw marker', text: mail('status', long), bypass: true, context: ['Keep original context'] },
  { name: 'handoff without raw marker', text: mail('handoff', long), bypass: true },
  { name: 'decision gate is transported without being approved', text: mail('decision_gate', long), bypass: true },
  { name: 'Windows line endings', text: mail('status', long).replaceAll('\n', '\r\n'), bypass: true },
  { name: 'normal human in Orca SDK', text: long, bypass: false },
  { name: 'normal human composer', text: long, origin: 'composer', bypass: false },
  { name: 'normal human bridge', text: long, origin: 'bridge', bypass: false },
  { name: 'raw marker quoted mid-sentence', text: long + ' raw: quoted text', bypass: false },
  { name: 'complete mail quoted in a human message', text: long + '\n' + mail('question', long), bypass: false },
  { name: 'header without frame divider', text: mail('question', long).split('\n' + divider)[0]!, bypass: false },
  { name: 'unknown message type', text: mail('example', long), bypass: false },
  { name: 'non-Orca SDK with identical text', text: mail('question', long), entrypoint: 'cli', bypass: false },
  { name: 'Orca composer with identical text', text: mail('question', long), origin: 'composer', bypass: false },
  { name: 'explicit human raw: still works', text: 'raw: ' + long, bypass: true, expected: long },
  { name: 'explicit human 原话: still works', text: '原话：' + long, bypass: true, expected: long },
  { name: 'short human prompt unchanged', text: 'Short prompt.', bypass: true },
]

const saved = process.env.CLAUDE_CODE_ENTRYPOINT
try {
  for (const c of cases) {
    process.env.CLAUDE_CODE_ENTRYPOINT = c.entrypoint ?? 'orca'
    let handler: any
    register((event: string, fn: unknown) => {
      assert.equal(event, 'prompt.submit')
      handler = fn
      return { catch() {} }
    })
    const e = { text: c.text, origin: { kind: c.origin ?? 'sdk' }, context: c.context ?? [] }
    let completions = 0, asks = 0, forwarded = 0
    const $ = {
      ui: {
        status() {},
        toast() {},
        async ask() { asks++; return '发送' },
      },
      model: {
        async complete() { completions++; return { isAnswered: true, text: 'Outline\n===疑似听错===\n无' } },
      },
      prompt: { async fill() { throw new Error('Unexpected fill') } },
    }
    const sent = await handler($, e, async (event: unknown) => { forwarded++; return event })
    assert.equal(forwarded, 1, c.name)
    assert.equal(completions, c.bypass ? 0 : 1, c.name + ': completions')
    assert.equal(asks, c.bypass ? 0 : 1, c.name + ': asks')
    assert.equal(sent.text, c.bypass ? (c.expected ?? c.text) : 'Outline', c.name + ': text')
    if (c.bypass) assert.deepEqual(sent.context, e.context, c.name + ': context')
    else assert.ok(sent.context.at(-1)?.includes(c.text), c.name + ': original human words')
    console.log('PASS', c.name)
  }
  console.log(`${cases.length} cases passed`)
} finally {
  if (saved === undefined) delete process.env.CLAUDE_CODE_ENTRYPOINT
  else process.env.CLAUDE_CODE_ENTRYPOINT = saved
}
