/**
 * The acceptance action (#1646): the agent answers with the cases, the action parses them and commits them alone, and
 * the design the drafter wrote is never touched.
 */
import type { RunOutcome, RunRequest, Runtime } from '@lingtai/agent'
import type { CaseEdit } from '@lingtai/domain'
import { CASE_WRITING_RULES, SeedFilesError, sentenceHash } from '@lingtai/verify'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  makeAcceptanceAction,
  type AcceptancePortDeps,
  casesAnsweredText,
  casesTextOf,
  withoutExampleTitle,
  type SeedFilesPort,
  type WhoWrote,
} from '../src/acceptance-action.ts'
import { NEEDS_INPUT, redoParagraph, runActionPipelineEffect, type ActionContext } from '../src/action.ts'
import { makeDraftAction, parseDraft, type AgentPortDeps } from '../src/agent-action.ts'
import { answerSectionOf, applyEdits } from '../src/case-review.ts'
import type { KeptAnswer } from '../src/file-action.ts'

const ISSUE = { ref: '58', title: 'a title', body: 'the ticket body, in full' }
const GOOD = ['# 58: a title', '', '## it shows', 'do: open /x', 'check: the heading = "Hi"', ''].join('\n')
const BAD = ['# 58: a title', '', '## it shows', ''].join('\n')
const HEAD = 'b'.repeat(40)

const outcome = (text: string | null, turns = 5, costUsd: number | null = 0.5): RunOutcome => ({
  exitCode: 0,
  turns,
  durationMs: 1000,
  costUsd,
  text,
  failure: null,
  sessionId: 's',
})

/** A check answer as the runtime reports a forced tool call. */
const checkAnswer = (structured: unknown): RunOutcome => ({ ...outcome(null, 1, 0.01), structured })

/** The form check's default answer: every requested line translated (0132 §2), none refused. */
const translateAll = (prompt: string) => ({
  refused: [],
  steps: (/Translate lines ([\d, ]+)/.exec(prompt)?.[1] ?? '')
    .split(',')
    .map((n) => Number(n.trim()))
    .filter((n) => n > 0)
    .map((line) => ({ line, step: 'do: open /x' })),
})

/**
 * Replies by request: a schema request is the cases check (#1713) and takes the next of `checkReplies`, defaulting to
 * `{ refused: [] }`; any other is the cases agent and takes the next of `replies`. `seen` holds the agent's requests only.
 */
function runtimeReplying(
  ...replies: RunOutcome[]
): Runtime & { seen: RunRequest[]; checks: RunRequest[]; checkReplies: RunOutcome[] } {
  const seen: RunRequest[] = []
  const checks: RunRequest[] = []
  const checkReplies: RunOutcome[] = []
  return {
    seen,
    checks,
    checkReplies,
    capabilities: {
      id: 'claude-code',
      hooks: [],
      canFailClosed: true,
      canRewriteToolCall: false,
      enforces: ['turns', 'wall'],
    },
    run: (request) => {
      if (request.outputSchema !== undefined) {
        checks.push(request)
        return Effect.succeed(checkReplies[checks.length - 1] ?? checkAnswer(translateAll(request.prompt)))
      }
      seen.push(request)
      return Effect.succeed(replies[seen.length - 1] ?? outcome(null))
    },
  }
}

const context = { runId: 'pass-abc', onSha: 'a'.repeat(40), cwd: '/tmp/wt', env: {} } as unknown as ActionContext

function agentOver(runtime: Runtime): AgentPortDeps {
  return {
    runtime,
    issue: () => Effect.succeed(ISSUE),
    diff: () => Effect.succeed(''),
    restore: () => Effect.succeed({ untouched: true as const }),
    settingsPath: '/tmp/settings.json',
    limits: { turns: 40, wallMs: 60_000, diffBytes: 400_000 },
  }
}

const noSeeds: SeedFilesPort = { list: () => Effect.succeed(null), read: () => Effect.succeed(null) }

/** A fake seeds directory: name → SEED.md text. */
const seedsOf = (files: Record<string, string>): SeedFilesPort => ({
  list: () => Effect.succeed(Object.keys(files).map((n) => `e2e/seeds/${n}`)),
  read: (file) => Effect.succeed(files[file.split('/')[2]!] ?? null),
})
const SEED_ONE =
  '---\nname: one-project\ndescription: a project with one ticket\nparams:\n  tickets: how many\nrun: make\ntaken-if: check\n---\nbody text\n'

/** `who` is what the history says on each ask, the last one repeating: before the agent runs, then after. */
function build(
  runtime: Runtime,
  who: readonly WhoWrote[] = [{ _tag: 'nobody' }],
  keep?: () => KeptAnswer,
  brief: boolean | null = null,
  seedFiles: SeedFilesPort = noSeeds,
  example: string | null = '## an example\ndo: open /\n',
  template: () => Effect.Effect<string, Error> = () => Effect.succeed('THE TEMPLATE'),
) {
  let asked = 0
  const kept: Parameters<AcceptancePortDeps['keep']>[0][] = []
  const action = makeAcceptanceAction({ name: 'the cases' }, agentOver(runtime), {
    keep: (spec) =>
      Effect.sync((): KeptAnswer => {
        kept.push(spec)
        return keep?.() ?? { at: spec.path, head: HEAD }
      }),
    whoWrote: () => Effect.sync(() => who[Math.min(asked++, who.length - 1)]!),
    read: () => Effect.succeed(GOOD),
    brief,
    seeds: 'e2e/seeds',
    seedFiles,
    checkModel: 'haiku',
    workdir: () => Effect.succeed('/tmp/cases-dir'),
    cases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
    example: () => Effect.succeed(example),
    template,
  })
  return { action, kept }
}

const BODY = '## it shows\ndo: open /x\ncheck: the heading = "Hi"\n'

describe("the example's own title is not copied (#1892)", () => {
  it('drops a matching title and the blank lines after it, and nothing else', () => {
    expect(withoutExampleTitle('# Example cases\n\n' + BODY, '\n# Example cases\n\n## x\n')).toBe(BODY)
    expect(withoutExampleTitle('# Mine\n\n' + BODY, '# Example cases\n')).toBe('# Mine\n\n' + BODY)
    expect(withoutExampleTitle(BODY, '# Example cases\n')).toBe(BODY)
    expect(withoutExampleTitle('## a\n', '## a\ndo: x\n')).toBe('## a\n')
    expect(withoutExampleTitle('# Example cases\n' + BODY, '## a\ndo: x\n')).toBe('# Example cases\n' + BODY)
  })

  it("drops the built-in example's title through the action", async () => {
    const { action, kept } = build(
      runtimeReplying(outcome('# Example cases\n\n' + BODY)),
      [{ _tag: 'nobody' }],
      undefined,
      null,
      noSeeds,
      null,
      () => Effect.succeed('# Example cases\n\n## an example\ndo: open /\n'),
    )
    expect((await Effect.runPromise(action.run(context))).verdict).toBe('passed')
    expect(kept[0]!.document).toBe(BODY.trim())
  })

  it("drops a project's own example's title, and only that one", async () => {
    const own = '# Our cases\n\n## an example\ndo: open /\n'
    const a = build(
      runtimeReplying(outcome('# Our cases\n\n' + BODY)),
      [{ _tag: 'nobody' }],
      undefined,
      null,
      noSeeds,
      own,
    )
    await Effect.runPromise(a.action.run(context))
    expect(a.kept[0]!.document).toBe(BODY.trim())
    const b = build(
      runtimeReplying(outcome('# Example cases\n\n' + BODY)),
      [{ _tag: 'nobody' }],
      undefined,
      null,
      noSeeds,
      own,
    )
    await Effect.runPromise(b.action.run(context))
    expect(b.kept[0]!.document).toBe(('# Example cases\n\n' + BODY).trim())
  })

  it('says in the prompt that the title is not part of the format', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    await Effect.runPromise(build(runtime).action.run(context))
    expect(runtime.seen[0]!.prompt).toContain('title line is not part of the format')
  })
})

describe('the generic example template (#1770)', () => {
  const noFallback = 'The recipe names no example file'

  it('is shown in place of the one sentence where the project keeps no example', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action } = build(runtime, [{ _tag: 'nobody' }], undefined, null, noSeeds, null, () =>
      Effect.succeed('A MARKER OF THE TEMPLATE'),
    )
    await Effect.runPromise(action.run(context))
    expect(runtime.seen[0]!.prompt).toContain('A MARKER OF THE TEMPLATE')
    expect(runtime.seen[0]!.prompt).not.toContain(noFallback)
  })

  it('does not run an agent where the template cannot be read, and names why', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action } = build(runtime, [{ _tag: 'nobody' }], undefined, null, noSeeds, null, () =>
      Effect.fail(new Error('the example template at /lingtai/x.md could not be read: EACCES')),
    )
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('did-not-finish')
    expect(result.evidence).toContain('/lingtai/x.md')
    expect(runtime.seen).toHaveLength(0)
  })

  it('never reads the template where the project keeps its own example', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    let read = 0
    const { action } = build(runtime, [{ _tag: 'nobody' }], undefined, null, noSeeds, '## the project own\n', () =>
      Effect.sync(() => (read++, 'THE TEMPLATE')),
    )
    await Effect.runPromise(action.run(context))
    expect(read).toBe(0)
    expect(runtime.seen[0]!.prompt).toContain('## the project own')
  })
})

describe('beside the implementer (#1752)', () => {
  it('is told the design note under the folder it lives in, and that there is none when there is none', async () => {
    const withNote = runtimeReplying(outcome(GOOD))
    await Effect.runPromise(
      build(withNote).action.run({ ...context, design: { document: 'THE SHAPE OF IT' } } as ActionContext),
    )
    expect(withNote.seen[0]!.prompt).toContain('`tickets/58/design.md`')
    expect(withNote.seen[0]!.prompt).toContain('THE SHAPE OF IT')
    const without = runtimeReplying(outcome(GOOD))
    await Effect.runPromise(build(without).action.run(context))
    expect(without.seen[0]!.prompt).toContain('There is no design note')
    expect(without.seen[0]!.prompt).not.toContain('the worktree as it stands')
  })

  it('runs in the directory of its own and never in the worktree', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    await Effect.runPromise(build(runtime).action.run(context))
    expect(runtime.seen.map((r) => r.cwd)).not.toContain('/tmp/wt')
    expect(new Set(runtime.seen.map((r) => r.cwd))).toEqual(new Set(['/tmp/cases-dir']))
  })

  it('keeps the cases only once the others have ended and passed, and writes nothing where they did not', async () => {
    for (const passed of [true, false]) {
      const runtime = runtimeReplying(outcome(GOOD))
      const { action, kept } = build(runtime)
      const order: string[] = []
      const result = await Effect.runPromise(
        action.run({
          ...context,
          keepAfterOthers: Effect.sync(() => (order.push(`others answered ${passed}`), passed)),
        } as ActionContext),
      )
      expect(kept).toHaveLength(passed ? 1 : 0)
      expect(result.verdict).toBe('passed')
      expect(result.head).toBe(passed ? HEAD : undefined)
    }
  })
})

const DECLINE = '```no-cases\nnothing here can be seen in a browser\n```'

describe('declining (#1676)', () => {
  it('a retired `no-script` fence is not a decline: it does not parse, and is sent back once', async () => {
    const runtime = runtimeReplying(outcome('```no-script\nnothing here can be seen in a browser\n```'), outcome(GOOD))
    const { action, kept } = build(runtime, undefined, undefined, true)
    const result = await Effect.runPromise(action.run(context))
    expect(result.declined).toBeUndefined()
    expect(runtime.seen).toHaveLength(2)
    expect(kept).toHaveLength(1)
  })

  it('a brief ticket may decline: passed, the reason recorded, nothing committed', async () => {
    const runtime = runtimeReplying(outcome(DECLINE))
    const { action, kept } = build(runtime, undefined, undefined, true)
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('passed')
    expect(result.declined).toEqual({ reason: 'nothing here can be seen in a browser' })
    expect(result.head).toBeUndefined()
    expect(result.document).toBeUndefined()
    expect(kept).toEqual([])
    expect(runtime.seen).toHaveLength(1)
    expect(runtime.seen[0]!.prompt).toContain('```no-cases')
  })

  it.each([false, null])('brief=%s: the same answer is refused twice, and nothing is kept', async (brief) => {
    const runtime = runtimeReplying(outcome(DECLINE), outcome(DECLINE))
    const { action, kept } = build(runtime, undefined, undefined, brief)
    const result = await Effect.runPromise(action.run(context))
    expect(runtime.seen).toHaveLength(2)
    expect(runtime.seen[0]!.prompt).not.toContain('```no-cases')
    expect(result.verdict).toBe('failed')
    expect(result.unreadable).toBe(true)
    expect(result.declined).toBeUndefined()
    expect(kept).toEqual([])
  })

  it('an empty reason is refused even on a brief ticket', async () => {
    const runtime = runtimeReplying(outcome('```no-cases\n\n```'), outcome(GOOD))
    const { action, kept } = build(runtime, undefined, undefined, true)
    const result = await Effect.runPromise(action.run(context))
    expect(runtime.seen).toHaveLength(2)
    expect(result.declined).toBeUndefined()
    expect(kept).toHaveLength(1)
  })

  it('the retry says a brief ticket needs a reason, and never that it is spec', async () => {
    const runtime = runtimeReplying(outcome('```no-cases\n\n```'), outcome('```no-cases\n\n```'))
    const { action } = build(runtime, undefined, undefined, true)
    const result = await Effect.runPromise(action.run(context))
    expect(runtime.seen[1]!.prompt).toContain('needs a reason')
    expect(runtime.seen[1]!.prompt).not.toContain('is `spec`')
    expect(result.evidence).toContain('needs a reason')
    expect(result.evidence).not.toContain('is `spec`')
  })

  it('the retry says a spec ticket may not decline', async () => {
    const runtime = runtimeReplying(outcome(DECLINE), outcome(DECLINE))
    const { action } = build(runtime, undefined, undefined, false)
    await Effect.runPromise(action.run(context))
    expect(runtime.seen[1]!.prompt).toContain('allowed only where the ticket is `brief`')
  })
})

describe('the acceptance action', () => {
  it("commits the parsed cases at the ticket's path, answering a head and no document", async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('passed')
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatchObject({ path: 'tickets/58/cases.md', document: GOOD.trim() })
    expect(result.head).toBe(HEAD)
    // Either of these would replace the design `implement` is briefed with (`designFrom`).
    expect(result.document).toBeUndefined()
    expect(result.locator).toBeUndefined()
    expect(runtime.seen).toHaveLength(1)
    expect(runtime.seen[0]!.prompt).toContain('the ticket body, in full')
    expect(runtime.seen[0]!.prompt).toContain('## an example')
    expect(runtime.seen[0]!.prompt).toContain('Use no `given:` lines')
  })

  it('takes one whole-answer code fence off before parsing', async () => {
    const { action, kept } = build(runtimeReplying(outcome('```md\n' + GOOD.trim() + '\n```')))
    expect((await Effect.runPromise(action.run(context))).verdict).toBe('passed')
    expect(kept[0]!.document).toBe(GOOD.trim())
    expect(casesTextOf('no fence')).toBe('no fence')
  })

  it('runs once more, quoting the refusals, in a session of its own, and bills both as one', async () => {
    const runtime = runtimeReplying(outcome(BAD, 5, 0.5), outcome(GOOD, 7, 0.25))
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('passed')
    expect(runtime.seen).toHaveLength(2)
    expect(runtime.seen[1]!.runId).not.toBe(runtime.seen[0]!.runId)
    expect(runtime.seen[1]!.prompt).toContain('has no step')
    expect(kept).toHaveLength(1)
    // Both answers and the check of the one that parsed: 5 + 7 + 1 turns.
    expect(result.spent).toMatchObject({ turns: 13, durationMs: 3000 })
    expect(result.spent?.costUsd).toBeCloseTo(0.76, 10)
  })

  it('unparsable cases twice is AnswerUnreadable material: failed, unreadable, nothing kept, one spend', async () => {
    const runtime = runtimeReplying(outcome(BAD, 5, 0.5), outcome('', 3, null))
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(runtime.seen).toHaveLength(2)
    expect(result.verdict).toBe('failed')
    expect(result.unreadable).toBe(true)
    expect(kept).toEqual([])
    // A cost that left a run out would understate the spend.
    expect(result.spent).toMatchObject({ turns: 8, costUsd: null })
  })

  it('an empty answer is a parse refusal like any other', async () => {
    const runtime = runtimeReplying(outcome(''), outcome(GOOD))
    const { action } = build(runtime)
    expect((await Effect.runPromise(action.run(context))).verdict).toBe('passed')
    expect(runtime.seen).toHaveLength(2)
  })

  it('a question ends the step asking, and keeps nothing', async () => {
    const question =
      '```question\n[{"id":"q1","text":"which page?","answers":[{"id":"a","text":"x"},{"id":"b","text":"y"}],"recommended":"a"}]\n```'
    const { action, kept } = build(runtimeReplying(outcome(question)))
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('did-not-finish')
    expect(result.because).toBe(NEEDS_INPUT)
    expect(kept).toEqual([])
  })

  it('the prompt documents the question fence in the shape the drafter parser reads', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action } = build(runtime)
    await Effect.runPromise(action.run(context))
    const fence = /```question\n([\s\S]*?)\n```/.exec(runtime.seen[0]!.prompt)
    expect(fence).not.toBeNull()
    const drafted = parseDraft(`\`\`\`question\n${fence![1]}\n\`\`\``)
    expect(drafted.kind).toBe('question')
  })

  it("a person's cases are kept as they are: no agent, no write", async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action, kept } = build(runtime, [{ _tag: 'a-person' }])
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('passed')
    expect(result.evidence).toContain('cases were already written')
    expect(runtime.seen).toEqual([])
    expect(kept).toEqual([])
  })

  it('our own cases from an earlier run is written again', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action, kept } = build(runtime, [{ _tag: 'ours' }])
    expect((await Effect.runPromise(action.run(context))).verdict).toBe('passed')
    expect(runtime.seen).toHaveLength(1)
    expect(kept).toHaveLength(1)
  })

  it('a history that cannot be read does not finish, and is never taken for absent', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action, kept } = build(runtime, [{ _tag: 'unreadable', detail: 'not a git repository' }])
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('did-not-finish')
    expect(runtime.seen).toEqual([])
    expect(kept).toEqual([])
  })

  it('a person who committed cases while the agent worked is not overwritten', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action, kept } = build(runtime, [{ _tag: 'nobody' }, { _tag: 'a-person' }])
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('passed')
    expect(result.evidence).toContain('cases were already written')
    expect(kept).toEqual([])
  })

  it('a translation saved while the first writing was checked is not written over', async () => {
    let reads = 0
    const runtime = runtimeReplying(outcome(GOOD))
    const kept: unknown[] = []
    const action = makeAcceptanceAction({ name: 'the cases' }, agentOver(runtime), {
      keep: (spec) => Effect.sync((): KeptAnswer => (kept.push(spec), { at: spec.path, head: HEAD })),
      whoWrote: () => Effect.succeed({ _tag: 'nobody' }),
      read: (path) => Effect.succeed(path.endsWith('.steps.json') ? (reads++ < 1 ? '[]\n' : '[ ]\n') : GOOD),
      brief: null,
      seeds: 'e2e/seeds',
      seedFiles: noSeeds,
      checkModel: 'haiku',
      workdir: () => Effect.succeed('/tmp/cases-dir'),
      cases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
      example: () => Effect.succeed('## an example\ndo: open /\n'),
      template: () => Effect.succeed('THE TEMPLATE'),
    })
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('did-not-finish')
    expect(result.evidence).toContain('was changed while the cases were being checked')
    expect(kept).toEqual([])
  })

  it('the keep is told what each file was made over, so it can refuse a save made after the last look', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const kept: { over?: string | null; also?: readonly { over?: string | null }[] }[] = []
    const action = makeAcceptanceAction({ name: 'the cases' }, agentOver(runtime), {
      keep: (spec) => Effect.sync((): KeptAnswer => (kept.push(spec), { at: spec.path, head: HEAD })),
      whoWrote: () => Effect.succeed({ _tag: 'nobody' }),
      read: (path) => Effect.succeed(path.endsWith('.steps.json') ? '[]\n' : GOOD),
      brief: null,
      seeds: 'e2e/seeds',
      seedFiles: noSeeds,
      checkModel: 'haiku',
      workdir: () => Effect.succeed('/tmp/cases-dir'),
      cases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
      example: () => Effect.succeed('## an example\ndo: open /\n'),
      template: () => Effect.succeed('THE TEMPLATE'),
    })
    await Effect.runPromise(action.run(context))
    expect(kept).toHaveLength(1)
    expect(kept[0]!.over).toBe(GOOD)
    expect(kept[0]!.also![0]!.over).toBe('[]\n')
  })

  it('a keep that was refused does not finish', async () => {
    const { action } = build(runtimeReplying(outcome(GOOD)), [{ _tag: 'nobody' }], () => ({
      notKept: 'git commit refused it',
    }))
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('did-not-finish')
    expect(result.evidence).toContain('git commit refused it')
  })

  /**
   * **The ticket's Watch out, end to end through the pipeline:** the drafter's document is the last one that
   * exists, whichever order the two are written in.
   */
  it('beside a drafter, in either order, no result after the drafter carries a document', async () => {
    for (const acceptanceFirst of [false, true]) {
      const drafter = makeDraftAction(
        { name: 'draft', prompt: '', step: 'design' },
        agentOver(runtimeReplying(outcome('## The shape\n\nit goes in x.ts'))),
      )
      const { action } = build(runtimeReplying(outcome(GOOD)))
      const result = await Effect.runPromise(
        runActionPipelineEffect({
          step: 'design',
          actions: acceptanceFirst ? [action, drafter] : [drafter, action],
          context,
          emit: () => {},
          putBack: () => Effect.succeed(null),
        }),
      )
      expect(result.ok).toBe(true)
      const withDocument = result.results.filter((each) => each.document !== undefined)
      expect(withDocument.map((each) => each.document)).toEqual(['## The shape\n\nit goes in x.ts'])
    }
  })
})

describe('seeds (#1700)', () => {
  const GIVEN = [
    '## it shows',
    'given: one-project a project with one ticket',
    'do: open /x',
    'check: the heading = "Hi"',
    '',
  ].join('\n')
  const NO_SUCH = GIVEN.replace('one-project', 'ghost')

  it('the prompt lists a seed with its frontmatter and path, and leaves a refused one out', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action } = build(
      runtime,
      undefined,
      undefined,
      null,
      seedsOf({ 'one-project': SEED_ONE, broken: 'no frontmatter' }),
    )
    await Effect.runPromise(action.run(context))
    const prompt = runtime.seen[0]!.prompt
    expect(prompt).toContain('`one-project` — a project with one ticket')
    expect(prompt).toContain('`tickets` — how many')
    // The agent has no worktree to read the seed's own file from (#1752).
    expect(prompt).not.toContain('SEED.md')
    expect(prompt).toContain('given: <seed> <sentence>')
    expect(prompt).not.toContain('broken')
    expect(prompt).not.toContain('body text')
  })

  it('no seeds is said in words', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    await Effect.runPromise(build(runtime).action.run(context))
    expect(runtime.seen[0]!.prompt).toContain('The project has no seeds')
  })

  it('a seeds directory that cannot be listed does not finish, and no agent runs', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const files: SeedFilesPort = {
      list: () => Effect.fail(new SeedFilesError({ message: 'EACCES' })),
      read: () => Effect.succeed(null),
    }
    const result = await Effect.runPromise(build(runtime, undefined, undefined, null, files).action.run(context))
    expect(result.verdict).toBe('did-not-finish')
    expect(result.evidence).toContain('could not be read')
    expect(runtime.seen).toEqual([])
  })

  it('a given naming no seed is sent back once with the list, and stopped the second time', async () => {
    const runtime = runtimeReplying(outcome(NO_SUCH), outcome(NO_SUCH))
    const { action, kept } = build(runtime, undefined, undefined, null, seedsOf({ 'one-project': SEED_ONE }))
    const result = await Effect.runPromise(action.run(context))
    expect(runtime.seen).toHaveLength(2)
    expect(runtime.seen[1]!.prompt).toContain('no seed is named "ghost"; the seeds are: one-project')
    expect(result.verdict).toBe('failed')
    expect(kept).toEqual([])
  })

  it('a given naming a listed seed is kept', async () => {
    const runtime = runtimeReplying(outcome(GIVEN))
    const { action, kept } = build(runtime, undefined, undefined, null, seedsOf({ 'one-project': SEED_ONE }))
    expect((await Effect.runPromise(action.run(context))).verdict).toBe('passed')
    expect(kept).toHaveLength(1)
  })

  const MISSING = '```missing-seed\na project with two merged pull requests\n```'

  it('missing-seed on a spec ticket stops for a person, with no questions', async () => {
    const { action, kept } = build(runtimeReplying(outcome(MISSING)))
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('did-not-finish')
    expect(result.because).toBe(NEEDS_INPUT)
    expect(result.evidence).toBe(
      'missing test data: a project with two merged pull requests. Add a seed (`lingtai seed write "…"`, then `lingtai seed merge <name>`) and run `lingtai requeue #58`.',
    )
    expect(result.questions).toBeUndefined()
    expect(kept).toEqual([])
  })

  it('missing-seed on a brief ticket declines', async () => {
    const result = await Effect.runPromise(
      build(runtimeReplying(outcome(MISSING)), undefined, undefined, true).action.run(context),
    )
    expect(result.verdict).toBe('passed')
    expect(result.declined).toEqual({ reason: 'a project with two merged pull requests' })
  })

  it('an empty missing-seed is sent back', async () => {
    const runtime = runtimeReplying(outcome('```missing-seed\n\n```'), outcome(MISSING))
    const result = await Effect.runPromise(build(runtime).action.run(context))
    expect(runtime.seen).toHaveLength(2)
    expect(runtime.seen[1]!.prompt).toContain('needs the state it is missing')
    expect(result.because).toBe(NEEDS_INPUT)
  })

  it('cases with a missing-seed fence under them are sent back', async () => {
    const runtime = runtimeReplying(outcome(`${GOOD}\n${MISSING}\n`), outcome(GOOD))
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(runtime.seen[1]!.prompt).toContain('the whole reply')
    expect(result.verdict).toBe('passed')
    expect(kept).toHaveLength(1)
  })
})

describe('the cases check (#1713)', () => {
  it('the check runs in the sandbox the cases agent is given, under its own run id', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const asked: string[] = []
    const agent: AgentPortDeps = {
      ...agentOver(runtime),
      sandboxFor: (id) => Effect.sync(() => (asked.push(id), { sandbox: { id } as never })),
    }
    const action = makeAcceptanceAction({ name: 'the cases' }, agent, {
      keep: (spec) => Effect.succeed({ at: spec.path, head: HEAD }),
      whoWrote: () => Effect.succeed({ _tag: 'nobody' }),
      read: () => Effect.succeed(GOOD),
      brief: null,
      seeds: 'e2e/seeds',
      seedFiles: noSeeds,
      checkModel: 'gpt-5-mini',
      workdir: () => Effect.succeed('/tmp/cases-dir'),
      cases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
      example: () => Effect.succeed('## an example\ndo: open /\n'),
      template: () => Effect.succeed('THE TEMPLATE'),
    })
    await Effect.runPromise(action.run(context))
    expect(runtime.seen[0]!.sandbox).toBeDefined()
    expect(runtime.checks).toHaveLength(1)
    expect(runtime.checks[0]!.sandbox).toBeDefined()
    expect(runtime.checks[0]!.model).toBe('gpt-5-mini')
    expect(asked).toContain(runtime.checks[0]!.runId)
  })

  /** A form check that refuses line 4 and translates the check on line 5. */
  const refuseFour = (why: string) =>
    checkAnswer({ refused: [{ line: 4, why }], steps: [{ line: 5, step: 'check: the heading = "Hi"' }] })

  it('an answer with a property the schema forbids is not a skip: nothing is committed', async () => {
    const extra = checkAnswer({ refused: [{ line: 4, why: 'unsupported', rewrite: 'do: open /' }], steps: [] })
    const runtime = runtimeReplying(outcome(GOOD))
    runtime.checkReplies.push(extra)
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('did-not-finish')
    expect(result.evidence).toContain('the form check could not translate them')
    expect(kept).toEqual([])
    expect(runtime.seen).toHaveLength(1)
  })

  const WINDOW = ['# 58: a title', '', '## it shows', 'do: scroll to the footer', 'check: the heading = "Hi"', ''].join(
    '\n',
  )

  it('a refusal names line and reason, goes back once, and the second answer is committed', async () => {
    const runtime = runtimeReplying(outcome(WINDOW), outcome(GOOD))
    runtime.checkReplies.push(refuseFour('a window size: there is no form that does it'))
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(runtime.seen).toHaveLength(2)
    expect(runtime.seen[1]!.prompt).toContain('The runner cannot do these steps:')
    expect(runtime.seen[1]!.prompt).toContain('line 4: a window size: there is no form that does it')
    expect(runtime.seen[1]!.prompt).toContain('`do: scroll to the footer`')
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatchObject({ path: 'tickets/58/cases.md', document: GOOD.trim() })
    expect(result.verdict).toBe('passed')
    expect(result.evidence).toContain('sent back line 4')
    expect(runtime.checks).toHaveLength(2)
    expect(runtime.checks.every((c) => c.model === 'haiku')).toBe(true)
  })

  it('commits the translation beside the cases, one entry per sentence, in one keep', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    runtime.checkReplies.push(
      checkAnswer({
        refused: [],
        steps: [
          { line: 4, step: 'do: open /x' },
          { line: 5, step: 'check: the heading contains "Bye"' },
        ],
      }),
    )
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('passed')
    // The same pairs reach the log, and so the PR body.
    expect(result.translated).toEqual([
      { sentence: 'do: open /x', step: 'do: open /x' },
      { sentence: 'check: the heading = "Hi"', step: 'check: the heading contains "Bye"' },
    ])
    expect(kept).toHaveLength(1)
    expect(kept[0]!.also).toHaveLength(1)
    expect(kept[0]!.also![0]!.path).toBe('tickets/58/cases.steps.json')
    const entries = JSON.parse(kept[0]!.also![0]!.document) as { sentence: string; step: string; hash: string }[]
    expect(entries.map((e) => [e.sentence, e.step])).toEqual([
      ['do: open /x', 'do: open /x'],
      ['check: the heading = "Hi"', 'check: the heading contains "Bye"'],
    ])
    expect(entries.every((e) => /^[0-9a-f]{64}$/.test(e.hash))).toBe(true)
  })

  it('a negative with nothing positive before it is refused by code, naming the open, and goes back once (#1880)', async () => {
    const runtime = runtimeReplying(outcome(GOOD), outcome(GOOD))
    runtime.checkReplies.push(
      checkAnswer({
        refused: [],
        steps: [
          { line: 4, step: 'do: open /x' },
          { line: 5, step: 'check: the heading does not contain "Bye"' },
        ],
      }),
      checkAnswer({
        refused: [],
        steps: [
          { line: 4, step: 'do: open /x' },
          { line: 5, step: 'check: the heading = "Hi"' },
        ],
      }),
    )
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(runtime.seen).toHaveLength(2)
    expect(runtime.seen[1]!.prompt).toContain('line 5')
    expect(runtime.seen[1]!.prompt).toContain('nothing positive before it on this page')
    expect(runtime.seen[1]!.prompt).toContain('line 4')
    expect(result.verdict).toBe('passed')
    expect(kept).toHaveLength(1)
  })

  it('the cases prompt carries the case writing rules (#1880)', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action } = build(runtime)
    await Effect.runPromise(action.run(context))
    expect(runtime.seen[0]!.prompt).toContain(CASE_WRITING_RULES)
  })

  it('a translation that hands the comparison to the model is a refusal of that line', async () => {
    const runtime = runtimeReplying(outcome(GOOD), outcome(GOOD))
    runtime.checkReplies.push(
      checkAnswer({
        refused: [],
        steps: [
          { line: 4, step: 'do: open /x' },
          { line: 5, step: 'check: the heading contains the word "Hi" = "no"' },
        ],
      }),
    )
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(runtime.seen).toHaveLength(2)
    expect(runtime.seen[1]!.prompt).toContain('line 5:')
    expect(runtime.seen[1]!.prompt).toContain('yes/no')
    expect(result.verdict).toBe('passed')
    expect(kept).toHaveLength(1)
  })

  it('the check is given the rules and the lines numbered as the file is, and asked for each sentence', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    const { action } = build(runtime)
    await Effect.runPromise(action.run(context))
    expect(runtime.checks[0]!.prompt).toContain('does not contain')
    expect(runtime.checks[0]!.prompt).toContain('Translate lines 4, 5')
    expect(runtime.checks[0]!.prompt).toContain('4: do: open /x')
  })

  it('two refusals fail the action with the lines named, as unreadable (no fix round)', async () => {
    const runtime = runtimeReplying(outcome(WINDOW), outcome(WINDOW))
    const refusal = refuseFour('a window size')
    runtime.checkReplies.push(refusal, refusal)
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('failed')
    expect(result.unreadable).toBe(true)
    expect(result.evidence).toContain('steps the runner cannot do')
    expect(result.evidence).toContain('line 4: a window size')
    expect(kept).toEqual([])
    expect(runtime.seen).toHaveLength(2)
  })

  it('a check that errors is no skip: nothing is committed, and the reason is said', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    runtime.checkReplies.push({ ...outcome(null), failure: { kind: 'timeout', detail: 'took too long' } })
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('did-not-finish')
    expect(result.evidence).toContain('timeout: took too long')
    expect(kept).toEqual([])
    expect(runtime.seen).toHaveLength(1)
  })

  it('an answer naming a line that is not a step is ignored, and commits nothing', async () => {
    const runtime = runtimeReplying(outcome(GOOD))
    runtime.checkReplies.push(checkAnswer({ refused: [{ line: 1, why: 'the heading' }], steps: [] }))
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(result.verdict).toBe('failed')
    expect(kept).toEqual([])
    expect(runtime.seen).toHaveLength(2)
  })

  it('an unparseable first answer then a refused second one fails without a third run', async () => {
    const runtime = runtimeReplying(outcome(BAD), outcome(WINDOW))
    runtime.checkReplies.push(refuseFour('a window size'))
    const { action, kept } = build(runtime)
    const result = await Effect.runPromise(action.run(context))
    expect(result.unreadable).toBe(true)
    expect(result.evidence).toContain('steps the runner cannot do')
    expect(kept).toEqual([])
    expect(runtime.seen).toHaveLength(2)
  })
})

describe('the review after a red verify (#1714)', () => {
  const ISSUE_BODY = 'the ticket body, in full. The heading says Hello when the page opens.'
  const reviewing = {
    ...context,
    round: 1,
    again: {
      why: 'verify red',
      asked: null,
      printed: { step: 'build', detail: 'line 5: heading was Hello' },
      verifyRed: true,
    },
  } as unknown as ActionContext

  /** A runtime whose review requests (`answer` in the schema) take `answers` in turn; the check passes. */
  function reviewer(...answers: unknown[]) {
    const asked: RunRequest[] = []
    const checked: RunRequest[] = []
    const runtime: Runtime = {
      capabilities: {
        id: 'claude-code',
        hooks: [],
        canFailClosed: true,
        canRewriteToolCall: false,
        enforces: ['turns', 'wall'],
      },
      run: (request) => {
        const props = (request.outputSchema as { properties?: Record<string, unknown> } | undefined)?.properties
        if (props !== undefined && 'answer' in props) {
          asked.push(request)
          return Effect.succeed(checkAnswer(answers[asked.length - 1]))
        }
        checked.push(request)
        return Effect.succeed(checkAnswer(translateAll(request.prompt)))
      },
    }
    return { runtime, asked, checked }
  }

  function over(
    runtime: Runtime,
    who: WhoWrote = { _tag: 'ours' },
    checkRefusals = false,
    committed: { readonly edits: readonly CaseEdit[] } | { readonly unreadable: string } | null = null,
    body: string = ISSUE_BODY,
    /** What the branch holds in the translation file: `null` is a read that failed. */
    steps: string | null | (() => string | null) = '[]\n',
  ) {
    const kept: { path: string; document: string; message?: string; also?: readonly { path: string }[] }[] = []
    const agent: AgentPortDeps = { ...agentOver(runtime), issue: () => Effect.succeed({ ...ISSUE, body }) }
    const action = makeAcceptanceAction({ name: 'the cases' }, agent, {
      keep: (spec) => Effect.sync((): KeptAnswer => (kept.push(spec), { at: spec.path, head: HEAD })),
      whoWrote: () => Effect.succeed(who),
      roundChange: () => Effect.succeed(committed),
      read: (path) =>
        Effect.succeed(path.endsWith('.steps.json') ? (typeof steps === 'function' ? steps() : steps) : GOOD),
      brief: null,
      seeds: 'e2e/seeds',
      seedFiles: noSeeds,
      checkModel: checkRefusals ? 'refuse' : 'haiku',
      workdir: () => Effect.succeed('/tmp/cases-dir'),
      cases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
      example: () => Effect.succeed(''),
      template: () => Effect.succeed('THE TEMPLATE'),
    })
    return { action, kept }
  }

  const change = (quote: string) => ({
    answer: 'change',
    why: '',
    edits: [{ line: 5, now: 'check: the heading = "Hello"', quote }],
  })

  it("a translation saved while the round's change was being checked is not written over", async () => {
    const { runtime } = reviewer(change('The heading says  Hello\nwhen the page opens.'))
    let reads = 0
    // The translation is read once, before the review; the read before the keep finds it saved.
    const { action, kept } = over(runtime, { _tag: 'ours' }, false, null, ISSUE_BODY, () =>
      reads++ < 1 ? '[]\n' : '[ ]\n',
    )
    const result = await Effect.runPromise(action.run(reviewing))
    expect(result.verdict).toBe('did-not-finish')
    expect(result.evidence).toContain('was changed while the cases were being checked')
    expect(kept).toEqual([])
  })

  it('a change quoting a sentence found in the body is committed under the round subject', async () => {
    const { runtime, asked } = reviewer(change('The heading says  Hello\nwhen the page opens.'))
    const { action, kept } = over(runtime)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(result.verdict).toBe('passed')
    expect(result.head).toBe(HEAD)
    expect(kept).toHaveLength(1)
    // The subject names the round, and the commit carries the changed lines and the quotation as its own record.
    expect(kept[0]!.message?.split('\n')[0]).toBe('test(acceptance): the cases for #58, round 1')
    expect(kept[0]!.message).toContain('lingtai-cases-change: [{"line":5,')
    expect(kept[0]!.document).toContain('check: the heading = "Hello"')
    expect(result.reviewed).toEqual({
      round: 1,
      answer: { _tag: 'change', edits: [expect.objectContaining({ line: 5 })] },
    })
    // The agent is shown what verify printed, and runs in its own directory.
    expect(asked[0]!.prompt).toContain('line 5: heading was Hello')
    expect(asked[0]!.cwd).toBe('/tmp/cases-dir')
  })

  it('a change whose quotation is not in the body is refused whole: nothing is kept and the cases stand', async () => {
    const { runtime } = reviewer(change('The heading says Goodbye.'))
    const { action, kept } = over(runtime)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(result.verdict).toBe('passed')
    expect(kept).toEqual([])
    expect(result.head).toBeUndefined()
    expect(result.reviewed?.answer._tag).toBe('stand')
    expect(result.evidence).toContain('not in the ticket')
  })

  it('a retranslate keeps the sentence, translates it again told why, and commits the translation alone', async () => {
    const { runtime, asked, checked } = reviewer({
      answer: 'retranslate',
      why: '',
      edits: [],
      mistranslated: [{ line: 5, why: 'it reads with contains', quote: 'The heading says Hello when the page opens.' }],
    })
    const { action, kept } = over(runtime)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(asked[0]!.prompt).toContain('retranslate')
    expect(checked).toHaveLength(1)
    expect(checked[0]!.prompt).toContain('Translate lines 5')
    expect(checked[0]!.prompt).toContain('Line 5 was translated before and is mistranslated: it reads with contains')
    expect(result.verdict).toBe('passed')
    expect(result.head).toBe(HEAD)
    expect(kept).toHaveLength(1)
    // The cases are as they were; the translation is what changed.
    expect(kept[0]!.document).toBe(GOOD)
    expect(kept[0]!.also?.[0]?.path).toBe('tickets/58/cases.steps.json')
    expect(kept[0]!.message).toContain('lingtai-cases-change: [{"line":5,')
    expect(result.reviewed).toEqual({
      round: 1,
      answer: { _tag: 'change', edits: [expect.objectContaining({ line: 5, now: GOOD.split('\n')[4] })] },
    })
    // What was committed is recorded, for the PR body.
    expect(result.translated).toEqual(expect.arrayContaining([{ sentence: GOOD.split('\n')[4], step: 'do: open /x' }]))
  })

  it('a retranslate quoting a sentence that is not in the ticket changes nothing', async () => {
    const { runtime, checked } = reviewer({
      answer: 'retranslate',
      why: '',
      edits: [],
      mistranslated: [{ line: 5, why: 'wrong', quote: 'The heading says Goodbye.' }],
    })
    const { action, kept } = over(runtime)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(checked).toEqual([])
    expect(kept).toEqual([])
    expect(result.reviewed?.answer._tag).toBe('stand')
  })

  it('a change with an empty quotation is refused', async () => {
    const { runtime } = reviewer(change('   '))
    const { action, kept } = over(runtime)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(kept).toEqual([])
    expect(result.reviewed?.answer._tag).toBe('stand')
  })

  it("a stand is recorded with its reason, and hands the fixer's objection to the agent", async () => {
    const { runtime, asked } = reviewer({ answer: 'stand', why: 'the ticket says Hello', edits: [] })
    const { action, kept } = over(runtime)
    const result = await Effect.runPromise(action.run({ ...reviewing, disputed: 'line 5 is wrong' } as ActionContext))
    expect(kept).toEqual([])
    expect(result.reviewed).toEqual({
      round: 1,
      answer: { _tag: 'stand', why: 'the ticket says Hello', disputed: true },
    })
    expect(asked[0]!.prompt).toContain('line 5 is wrong')
  })

  it('a change that gives a line its existing text commits nothing and is not reported as a change', async () => {
    const existing = GOOD.split('\n')[4]!
    const { runtime } = reviewer({
      answer: 'change',
      why: '',
      edits: [{ line: 5, now: existing, quote: 'The heading says Hello when the page opens.' }],
    })
    const { action, kept } = over(runtime)
    const result = await Effect.runPromise(action.run(reviewing))
    expect(kept).toEqual([])
    expect(result.head).toBeUndefined()
    expect(result.reviewed?.answer._tag).toBe('stand')
  })

  it('a round whose change a stopped run already committed records it from the commit, with no agent run', async () => {
    const { runtime, asked } = reviewer()
    const { action, kept } = over(runtime, { _tag: 'ours' }, false, {
      edits: [{ line: 5, now: 'check: the heading = "Hello"', quote: 'The heading says Hello' }],
    })
    const result = await Effect.runPromise(action.run(reviewing))
    expect(asked).toEqual([])
    expect(kept).toEqual([])
    // The round's commit is history: a resumed fixer's newer head must not be overridden by it.
    expect(result.head).toBeUndefined()
    expect(result.reviewed).toEqual({
      round: 1,
      answer: {
        _tag: 'change',
        edits: [{ line: 5, now: 'check: the heading = "Hello"', quote: 'The heading says Hello' }],
      },
    })
  })

  it('a round whose already-committed change cannot be read is not reviewed again over the changed cases', async () => {
    const { runtime, asked } = reviewer()
    const { action, kept } = over(runtime, { _tag: 'ours' }, false, { unreadable: 'git log refused it: locked' })
    const result = await Effect.runPromise(action.run(reviewing))
    expect(asked).toEqual([])
    expect(kept).toEqual([])
    expect(result.verdict).toBe('did-not-finish')
    expect(result.evidence).toContain('git log refused it: locked')
    expect(result.reviewed).toBeUndefined()
  })

  describe('a recovered commit records the translation the branch holds, whatever it holds', () => {
    const edits = [{ line: 5, now: 'check: the heading = "Hello"', quote: 'The heading says Hello' }]
    const entry = { hash: sentenceHash('do: open /x'), sentence: 'do: open /x', step: 'do: open /x' }
    // Left in the file by a run for a sentence the cases no longer carry: not what runs, so not recorded.
    const orphan = { hash: 'h-gone', sentence: 'Open /gone.', step: 'do: open /gone' }

    it('a translation of nothing is recorded as nothing, so an earlier visit’s translation does not stand', async () => {
      const { runtime } = reviewer()
      const { action } = over(runtime, { _tag: 'ours' }, false, { edits }, ISSUE_BODY, '[]\n')
      const result = await Effect.runPromise(action.run(reviewing))
      expect(result.verdict).toBe('passed')
      expect(result.translated).toEqual([])
    })

    it('a translation the commit holds is recorded as it is', async () => {
      const { runtime } = reviewer()
      const { action } = over(runtime, { _tag: 'ours' }, false, { edits }, ISSUE_BODY, JSON.stringify([orphan, entry]))
      const result = await Effect.runPromise(action.run(reviewing))
      expect(result.translated).toEqual([{ sentence: entry.sentence, step: entry.step }])
    })

    it('a translation that cannot be read is not passed over: the round does not finish', async () => {
      const { runtime } = reviewer()
      for (const steps of [null, 'not json']) {
        const { action } = over(runtime, { _tag: 'ours' }, false, { edits }, ISSUE_BODY, steps)
        const result = await Effect.runPromise(action.run(reviewing))
        expect(result.verdict).toBe('did-not-finish')
        expect(result.translated).toBeUndefined()
      }
    })
  })

  it("a person's later commit does not hide the change the round already committed: it is recorded, with no agent run", async () => {
    const edits = [{ line: 5, now: 'check: the heading = "Hello"', quote: 'The heading says Hello' }]
    const { runtime, asked } = reviewer()
    const { action, kept } = over(runtime, { _tag: 'a-person' }, false, { edits })
    const result = await Effect.runPromise(action.run(reviewing))
    expect(asked).toEqual([])
    expect(kept).toEqual([])
    expect(result.head).toBeUndefined()
    expect(result.reviewed).toEqual({ round: reviewing.round, answer: { _tag: 'change', edits } })
  })

  it("a person's cases with an unreadable round commit stop for a person rather than stand", async () => {
    const { runtime, asked } = reviewer()
    const { action } = over(runtime, { _tag: 'a-person' }, false, { unreadable: 'git log refused it: locked' })
    const result = await Effect.runPromise(action.run(reviewing))
    expect(asked).toEqual([])
    expect(result.verdict).toBe('did-not-finish')
    expect(result.reviewed).toBeUndefined()
  })

  it("a person's cases stand with no agent run", async () => {
    const { runtime, asked } = reviewer()
    const { action, kept } = over(runtime, { _tag: 'a-person' })
    const result = await Effect.runPromise(action.run(reviewing))
    expect(asked).toEqual([])
    expect(kept).toEqual([])
    expect(result.reviewed?.answer._tag).toBe('stand')
  })

  describe('a person answered a question about the cases (#1812)', () => {
    const KEY = '7/wait-1'
    const ANSWER = 'Drop the browser case that opens the site path, and keep the unit tests.'
    const BODY = `${ISSUE_BODY}\n\n<!-- lingtai:answer ${KEY} -->\n${ANSWER}\n<!-- /lingtai:answer -->\n`
    const answeredCtx = {
      ...context,
      round: 0,
      redo: { why: 'answered', startedAt: 'a', head: 'b', answered: KEY, answeredCases: true },
    } as unknown as ActionContext
    const edit = (quote: string) => ({
      answer: 'change',
      why: '',
      edits: [{ line: 5, now: 'check: the heading = "Hello"', quote }],
    })

    it('an edit quoting the answer is committed under its own subject, with a prompt that holds the answer', async () => {
      const { runtime, asked } = reviewer(edit('Drop the browser case that opens the site path'))
      const { action, kept } = over(runtime, { _tag: 'ours' }, false, null, BODY)
      const result = await Effect.runPromise(action.run(answeredCtx))
      expect(result.verdict).toBe('passed')
      expect(result.head).toBe(HEAD)
      expect(result.reviewed).toBeUndefined()
      expect(kept[0]!.message?.split('\n')[0]).toBe(`test(acceptance): the cases for #58, answered ${KEY}`)
      expect(asked[0]!.prompt).toContain(ANSWER)
      expect(asked[0]!.prompt).toContain('A person answered')
      expect(asked[0]!.prompt).not.toContain('You stopped')
      expect(asked[0]!.prompt).not.toContain('fixer')
    })

    it('an edit quoting the body outside the answer is refused, and nothing is kept', async () => {
      const { runtime } = reviewer(edit('The heading says Hello when the page opens.'))
      const { action, kept } = over(runtime, { _tag: 'ours' }, false, null, BODY)
      const result = await Effect.runPromise(action.run(answeredCtx))
      expect(result.verdict).toBe('did-not-finish')
      expect(result.evidence).toContain('not in the ticket')
      expect(kept).toEqual([])
    })

    it('a stand is refused: the person is told the answer was not applied, and it is no pass', async () => {
      const { runtime } = reviewer({ answer: 'stand', why: 'they are right', edits: [] })
      const { action, kept } = over(runtime, { _tag: 'ours' }, false, null, BODY)
      const result = await Effect.runPromise(action.run(answeredCtx))
      expect(result.verdict).toBe('did-not-finish')
      expect(result.evidence).toContain('the answer was not applied')
      expect(result.reviewed).toBeUndefined()
      // Told and never asked again: the refusal is marked so no `personAsks` is spent on it.
      expect(result.environment?.answerRefused).toBe(true)
      expect(kept).toEqual([])
    })

    it('an edit that leaves the cases as they are is no proof the answer was applied', async () => {
      const { runtime } = reviewer({
        answer: 'change',
        why: '',
        edits: [{ line: 5, now: 'check: the heading = "Hi"', quote: 'Drop the browser case' }],
      })
      const { action, kept } = over(runtime, { _tag: 'ours' }, false, null, BODY)
      const result = await Effect.runPromise(action.run(answeredCtx))
      expect(result.verdict).toBe('did-not-finish')
      expect(result.environment?.answerRefused).toBe(true)
      expect(kept).toEqual([])
    })

    it('the answer already committed by a run that stopped is recorded from that commit, and no agent is paid', async () => {
      const { runtime, asked } = reviewer(edit('Drop the browser case'))
      const committed = { edits: [{ line: 5, now: 'x', quote: 'Drop the browser case' }] }
      const { action, kept } = over(runtime, { _tag: 'ours' }, false, committed, BODY)
      const result = await Effect.runPromise(action.run(answeredCtx))
      expect(result.verdict).toBe('passed')
      expect(asked).toEqual([])
      expect(kept).toEqual([])
    })

    it('cases a person wrote stand, no agent is paid, and the person is told', async () => {
      const { runtime, asked } = reviewer(edit('Drop the browser case'))
      const { action, kept } = over(runtime, { _tag: 'a-person' }, false, null, BODY)
      const result = await Effect.runPromise(action.run(answeredCtx))
      expect(result.verdict).toBe('did-not-finish')
      expect(result.evidence).toContain('a person wrote them, and they are the specification')
      expect(result.environment?.answerRefused).toBe(true)
      expect(asked).toEqual([])
      expect(kept).toEqual([])
    })

    it('its helpers: the section is read between its markers, and only it is quoted', () => {
      expect(answerSectionOf(BODY, KEY)).toBe(ANSWER)
      expect(answerSectionOf(BODY, 'other')).toBeNull()
      const edits = [{ line: 1, now: 'x', quote: 'Drop the browser case' }]
      expect(applyEdits('a', edits, ANSWER).ok).toBe(true)
      expect(applyEdits('a', edits, ISSUE_BODY).ok).toBe(false)
      expect(casesAnsweredText({ ...ISSUE, body: BODY }, 'a', ANSWER)).toContain(ANSWER)
    })

    it('the paragraph an agent that did not ask is handed does not say it stopped to ask', () => {
      const redo = { why: 'answered', startedAt: 'a', head: 'b', answered: KEY }
      expect(redoParagraph(redo)).toContain('You stopped this step to ask a person')
      expect(redoParagraph(redo, [], true)).not.toContain('stopped')
      expect(redoParagraph(redo, [], true)).toContain('A person answered')
    })
  })
})
