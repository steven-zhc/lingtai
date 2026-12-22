import {
  chatStream,
  parsePayload,
  reduceChat,
  type ChatTurn,
  type RuntimeId,
  type ToAppend,
  type Usage,
} from '@lingtai/domain'
import type { TriageResult } from '@lingtai/domain/wait'
import type { EventStore } from '@lingtai/event-store'
import { Cause, Effect } from 'effect'

import type { IssueChannel } from './edit-body.ts'
import {
  jsonCandidates,
  MAX_READ_ROUNDS,
  READ_CONTRACT,
  READS_PER_TURN,
  readOf,
  renderIndex,
  renderServed,
  type ReadableRef,
} from './read-step.ts'
import { recordPrompt } from './record-prompt.ts'
/**
 * The discussion assistant: a third kind of agent, which reads and cannot run.
 *
 * [0033](../../../doc/decisions-archive/0033-the-third-kind-of-agent.md). Lingtai
 * dispatches two shapes today and both are containers — a run agent with a
 * disposable worktree, a filtered environment, a fail-closed hook and the
 * pass's gates; and a gate agent given a diff and asked for a verdict. There was no
 * shape for *asking a question about what happened*, so when an item blocked
 * the only move was to read the log yourself. Diagnosing `#89` on 2026-09-08
 * took an hour — the events, then `claude-code.ts`, then one test fixture — and
 * the conclusion was four lines long.
 *
 * ## It reads. It does not run.
 *
 * Its inputs are the log, the ticket, and files from the mirror. It has **no
 * command execution**, and that line is where it is because a command is what
 * makes a run a run: the worktree exists so an agent's writes are disposable,
 * the hook so a tool call is refusable, the gates so nothing it produced reaches
 * `main` unchecked. An agent that only reads needs none of those, and one that
 * executes needs all of them.
 *
 * So the containment here is *the absence of a tool*, and it is structural
 * rather than configured. The assistant is given no worktree and no tools; when
 * it wants a file it **names one and Lingtai serves it** from the bare mirror,
 * where there is no working tree to run anything in. `serve` below is that
 * whole capability.
 *
 * ## Two things it must not pretend
 *
 * **It says what it cannot do.** Reading the shipped bundle reaches *"
 * `error_max_turns` is among the result subtypes"* and no further; proving the
 * binary *accepts* the flag needs a command it does not have. `#89` cost two
 * attempts and $13.04 because `--max-turns` is absent from `claude --help` and
 * present in the binary, and because two agents in a row concluded absence from
 * the help text meant absence from the CLI. An assistant that repeats that
 * inference is worse than none, because it launders a guess into an answer. The
 * rule is in the brief and `cannot` is a field on every answer, so it survives
 * being skimmed.
 *
 * **An attempt may have left no branch.** `worktree.ts` resets it with `-B` on
 * every run and an attempt that committed nothing never had one — `#89`'s second
 * attempt is exactly that. The sentence *"attempt 2 left no branch; I am reading
 * main"* is **Lingtai's**, computed in `readingFor` before the assistant is
 * asked anything and recorded on `DiscussionAsked.reading`. It is not left to
 * the model to remember: reproducing that blind spot inside the tool built to
 * explain it would be the worst outcome available here.
 *
 * ## No spend limit; a meter
 *
 * A run is unattended and needs a hard bound; a discussion is attended and the
 * person is the loop (0033 §4). Every ending appends a `DiscussionAnswered`
 * carrying what it cost — failures included — so the number the person is
 * supposed to be limiting is one they can see.
 *
 * The bounds that *are* here bound **context, not spend**: how many files one
 * turn may ask for, and how many times it may ask before it has to answer. A
 * loop that could ask forever is not a person being the limit, it is a person
 * watching. They are constants rather than recipe fields — unlike the prompt
 * budget of [0029](../../../doc/decisions-archive/0029-the-prompt-budget-is-the-recipes.md)
 * — because nothing repository-specific decides them yet, and a knob with no
 * measurement behind it is a knob nobody can set.
 *
 * **What it cost is `RunSpent`'s alone, since #502 (0110 §9/§13).** Every
 * ending still appends one `RunSpent` per process that returned an outcome
 * (`#496`), which the `spend` projection reduces; `DiscussionAnswered` carries
 * no dollar figure of its own any more, and `held.costUsd` below is the
 * caller's own in-memory receipt, not a second write of the same fact.
 */
import { concludeDiscussionOnTicketEffect } from './ticket/commands.ts'
import { writeSectionEffect } from './write-section.ts'

export type { IssueChannel } from './tell.ts'
// Re-exported: `apps/board/src/lib/recipe.ts` and `discuss.test.ts` both
// import these from `@lingtai/conductor/discuss`, and the move to
// `read-step.ts` (`#412`) must not change what this subpath exports.
export { MAX_READ_ROUNDS, READS_PER_TURN }
export type { ReadableRef }

/**
 * What one turn of the assistant comes back with.
 *
 * A caller's own requirement rather than `@lingtai/agent`'s `RunOutcome`, which
 * this is structurally a subset of. Two reasons, and the second is the binding
 * one: what a discussion needs is *one prompt in, one answer out*, and naming
 * that keeps a runtime out of this file — the board imports this module for
 * `concludeDiscussion`, and a type import from `@lingtai/agent` would make it
 * compile `claude-code.ts`, which is exactly what the subpath exports exist to
 * stop it doing.
 */
export interface Answered {
  turns: number
  durationMs: number
  costUsd: number | null
  /** The model's final message, or null when it produced nothing parseable. */
  text: string | null
  /** Set when the turn did not complete. Never null and silent. */
  failure: { kind: string; detail: string } | null
  /** What this turn billed, by the runtime's own counts (0110 §3). */
  usage?: Usage
}

/** Bytes of one file served into the prompt. */
export const FILE_BYTES = 24_000

/** Events of the item's log put in front of the assistant, newest kept. */
export const LOG_LINES = 400

// -------------------------------------------------------------- evidence ----

/** The ticket, as GitHub has it now. */
export interface DiscussionTicket {
  ref: string
  title: string
  body: string
}

/** Everything the assistant is given before it asks for anything. */
export interface DiscussionEvidence {
  ticketId: string
  /** 1-based, or null when the question is about the item as a whole. */
  attempt: number | null
  ticket: DiscussionTicket | null
  /** Why the ticket is absent, when it is. Never merely missing (#76). */
  ticketProblem: string | null
  /** What triage found for the current blocked wait, if its latest triage succeeded. */
  triage: Exclude<TriageResult, { _tag: 'TriageFailed' }> | null
  /**
   * Run ids in claim order; index + 1 is the attempt number the task page shows.
   *
   * It is the page's numbering by construction: the page numbers from
   * `ticketState.claims` and this is `item.runs`, and `reduceTicket` appends to
   * both in the same `TicketClaimed` branch, only for a run not seen before.
   * Prompt material only — not recorded on `DiscussionAsked`.
   */
  runs: readonly string[]
  /** The log, oldest first, one line per event. */
  log: readonly string[]
  /**
   * What is readable and what is not, in Lingtai's words.
   *
   * Rendered into the brief *and* recorded on `DiscussionAsked`, so an answer
   * that forgets to mention a missing branch cannot make the page forget too.
   */
  reading: readonly string[]
  refs: readonly ReadableRef[]
}

/**
 * The `reading` sentences, from what the mirror actually has.
 *
 * The `-B` blind spot, stated rather than discovered. `head` is the commit the
 * attempt produced — `RunProducedDiff.headSha`, off that attempt's own stream —
 * and it is null when the attempt produced none.
 *
 * The branch ref is deliberately **not** what is asked. `worktree.ts` runs
 * `worktree add --force -B agent/<n> … <baseSha>` on every run, so the mirror's
 * `agent/<n>` exists after an attempt that committed nothing and points at the
 * base: a caller that checked the ref would find one, read `main` under another
 * name, and report neither. That is `#89`'s second attempt exactly, and it is
 * the thing that killed the repair.
 */
export function readingFor(input: {
  attempt: number | null
  base: string
  baseSha: string | null
  /** The commit the attempt produced, or null when it produced none. */
  head: string | null
}): string[] {
  const lines: string[] = []
  lines.push(
    input.baseSha === null
      ? `${input.base}: not in Lingtai's mirror — no file can be read`
      : `${input.base}: readable at ${input.baseSha.slice(0, 7)}`,
  )
  if (input.attempt === null) return lines
  if (input.head !== null) {
    lines.push(`attempt-${input.attempt}: readable at ${input.head.slice(0, 7)}`)
    return lines
  }
  lines.push(
    `attempt ${input.attempt} left no branch; I am reading ${input.base}. ` +
      'worktree.ts resets the branch with -B on every run, so an attempt that committed nothing ' +
      `left agent/<n> pointing at ${input.base} — there is no code of its own to read.`,
  )
  return lines
}

// ----------------------------------------------------------------- brief ----

const CANNOT = `
## What you cannot do, and must say so about

You have **no command execution**. You cannot run \`claude --help\`, a test, a
build, \`git\`, or anything else. You have exactly the log above, the ticket
above, and files you ask me for. That is the whole of it.

Two inferences are specifically forbidden, because each one has already cost
this project money:

1. **Absence from documentation is not absence from the program.** Reading a
   shipped bundle can show that a string is present. It cannot show that a
   binary accepts a flag, that a flag does what its name suggests, or that a
   version behaves as its changelog says. \`#89\` cost two attempts and $13.04
   because \`--max-turns\` is missing from \`claude --help\` and present in the
   binary, and two agents in a row concluded otherwise from the help text. If
   answering needs a command, **say that it needs a command** and stop.
2. **A file you were not given is a file you have not read.** Do not describe
   what is in a path you did not ask for and receive.

Everything you could not establish goes in \`cannot\`, in your own words, one
entry each. An empty \`cannot\` is a claim that nothing was left open, so make it
only when that is true.`

const CONTRACT = `
## How to reply

One JSON object and nothing else. Two shapes, and only two.

${READ_CONTRACT}

To answer:

{"answer":"the answer, in prose",
 "cannot":["what a command would have been needed for"],
 "proposal":{"kind":"prompt","text":"the sentence to add"}}

\`proposal\` is what you think should be **written down**, or null when nothing
should be. There are exactly two places it can go and you choose which:

- \`"prompt"\` — an instruction for the *next attempt only*. It is appended to
  that run's prompt and then it is gone.
- \`"ticket"\` — an instruction that outlives every attempt. It is appended to
  the GitHub issue body, where everybody can see it and every later attempt
  reads it.

You are proposing, not deciding. A person clicks, or does not.`

/**
 * The document the assistant is handed.
 *
 * Assembled in one place so that what it was given is a function of what the
 * log and the mirror held, and is reproducible from them — the same property
 * `RunPrompted` buys for a run (#88). Nothing here reaches anything; it takes
 * evidence and returns text.
 */
export function buildBrief(input: {
  evidence: DiscussionEvidence
  /** Earlier turns of this same conversation, oldest first. */
  history: readonly ChatTurn[]
  question: string
  /** Files served so far in this question's rounds, `<ref>:<path>` → contents. */
  served: readonly { at: string; text: string | null }[]
  /** Rounds of reading left. Zero means answer now. */
  roundsLeft: number
  /**
   * The recipe's `discuss.prompt`, appended after the fixed brief below and
   * never substituted for it — that brief is the reply protocol `parseReply`
   * reads, which is 0070 §3's reason `judge:` takes no `prompt:` either.
   */
  prompt?: string
}): string {
  const { evidence } = input
  const index = renderIndex(evidence.refs)
  const attemptLines =
    evidence.runs.length === 0
      ? ''
      : `\n${evidence.runs.map((id, i) => `attempt ${i + 1} = ${id}`).join('\n')}\nThe run ids above are the attempt numbers; a branch name's \`attempt-N\` is not.`

  const ticket =
    evidence.ticket === null
      ? `The ticket could not be read: ${evidence.ticketProblem ?? 'no reason recorded'}.`
      : `#${evidence.ticket.ref} — ${evidence.ticket.title}\n\n${evidence.ticket.body}`

  const quote = (value: string): string =>
    value
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n')
  const triage = evidence.triage
  const triageParts: string[] = []
  if (triage !== null) {
    triageParts.push(`Cause: ${triage.cause._tag}`, `Summary: ${triage.summary}`)
    if (triage.cause._tag === 'UndecidedQuestion') {
      for (const question of triage.cause.questions) {
        triageParts.push(`Question: ${question.text}`)
        triageParts.push(
          `Recommended answer: ${question.answers.find((a) => a.id === question.recommended)?.text ?? ''}`,
        )
      }
    } else if (triage.cause._tag === 'ConflictingHunks') {
      for (const hunk of triage.cause.hunks) {
        if (hunk._tag !== 'Divergent') continue
        triageParts.push(`Question (${hunk.path}:${hunk.line ?? '?'}): ${hunk.question.text}`)
        triageParts.push(
          `Recommended answer: ${hunk.question.answers.find((a) => a.id === hunk.question.recommended)?.text ?? ''}`,
        )
      }
    } else if (triage.cause._tag === 'FixableLines') {
      for (const fix of triage.cause.fixes)
        triageParts.push(fix.path === null ? `Fix: ${fix.what}` : `Fix (${fix.path}:${fix.line ?? '?'}): ${fix.what}`)
    }
  }
  const triageSection = triage === null ? '' : `\n\n## What triage found\n\n${quote(triageParts.join('\n'))}`

  const conversation =
    input.history.length === 0
      ? ''
      : `## Earlier in this conversation\n\n${input.history
          .map(
            (t) =>
              `**${t.by} asked:** ${t.question}\n\n**You answered:** ${t.answer === null ? '(no answer was recorded)' : t.answer.text}`,
          )
          .join('\n\n')}\n`

  const files = renderServed(input.served)

  const budget =
    input.roundsLeft > 0
      ? `You may ask for files ${input.roundsLeft} more time(s) before you have to answer.`
      : 'You have no reading left. Answer with what you have, and say in `cannot` what you would have read next.'

  return `You are explaining one work item to the person who owns it. You did not
work on it. You are not going to work on it — you cannot run anything, and
nothing you say is applied to a repository by you.

Your conclusion is one of two things a person could already have written: a
sentence for the next attempt's prompt, or a sentence for the GitHub ticket.
Nothing else. Be short; the answer to "why is this stuck" is usually four lines.

This discussion uses no tools: do not run, read or write anything yourself. The only files you may read are the ones Lingtai serves you, asked for below.

## The work item

${evidence.ticketId}${evidence.attempt === null ? '' : ` · the question is about attempt ${evidence.attempt}`}${attemptLines}

## The ticket

${ticket}${triageSection}

## The log, in order

${evidence.log.join('\n')}

## What is readable

${evidence.reading.join('\n')}

## The file index
${index === '' ? '\nNothing is readable, so no path can be asked for.' : `\n${index}`}
${conversation}${files}${CANNOT}
${CONTRACT}

${budget}

## The question

${input.question}
${input.prompt === undefined || input.prompt.trim() === '' ? '' : `\n${input.prompt.trim()}\n`}`
}

// ----------------------------------------------------------------- reply ----

export type Reply =
  | { kind: 'read'; paths: string[] }
  | {
      kind: 'answer'
      text: string
      cannot: string[]
      proposal: { kind: 'prompt' | 'ticket'; text: string } | null
    }
  /** The assistant's answer could not be read as either shape. */
  | { kind: 'unreadable'; text: string }

/**
 * The reply, from whatever the assistant actually said.
 *
 * Defensive in the way `parseFindings` and `parseResult` are, and for the same
 * reason: a model asked for JSON usually gives JSON, and the turn where it does
 * not must not become a crash with no record of the money it cost.
 *
 * An unreadable reply is **not** repaired into an answer. The prose is kept and
 * shown as it stands, marked as unreadable, because the alternative — treating
 * the raw text as the answer — is how a refusal or a half-finished thought gets
 * presented as a conclusion.
 */
export function parseReply(text: string | null): Reply {
  if (text === null || text.trim() === '') return { kind: 'unreadable', text: '' }

  for (const candidate of jsonCandidates(text)) {
    let value: unknown
    try {
      value = JSON.parse(candidate.trim())
    } catch {
      continue
    }
    if (typeof value !== 'object' || value === null) continue
    const v = value as Record<string, unknown>

    // Read before answer, but per candidate rather than across all of them —
    // a later candidate's `{"read":[...]}` must not outrank an earlier
    // candidate that already answered.
    const read = readOf(v)
    if (read.kind === 'read') return read
    if (read.kind === 'skip') continue

    if (typeof v['answer'] === 'string') {
      const proposal = v['proposal']
      return {
        kind: 'answer',
        text: v['answer'],
        cannot: Array.isArray(v['cannot']) ? v['cannot'].map((c) => String(c)) : [],
        proposal:
          proposal !== null && typeof proposal === 'object' && proposal !== undefined
            ? proposalOf(proposal as Record<string, unknown>)
            : null,
      }
    }
  }

  return { kind: 'unreadable', text }
}

function proposalOf(p: Record<string, unknown>): { kind: 'prompt' | 'ticket'; text: string } | null {
  const text = typeof p['text'] === 'string' ? p['text'] : ''
  if (text.trim() === '') return null
  // Anything that is not the two carriers is dropped rather than guessed at.
  // 0033 §2: a discussion introduces no third place to put an instruction.
  return p['kind'] === 'prompt' || p['kind'] === 'ticket' ? { kind: p['kind'], text } : null
}

// ------------------------------------------------------------------ hold ----

export interface DiscussionPorts {
  /** One file from the mirror, or null when there is no such path at that ref. */
  serve(ref: string, path: string): Effect.Effect<string | null, unknown>
  /**
   * Runs the assistant once.
   *
   * A port rather than a `Runtime`, because what this needs is *one prompt in,
   * one answer out* — no worktree, no settings, no environment. **The host
   * chooses which runtime answers, off the recipe's `discuss.agent` (#243);
   * what one call may spend arrives through `call`, on every round, off the
   * same recipe's `discuss.limits`.**
   */
  ask(
    prompt: string,
    round: number,
    call: { model?: string; turns: number; wallMs: number },
  ): Effect.Effect<Answered, unknown>
  /**
   * The version of the runtime `ask` will use for this round, as it prints it
   * (#929), or null. Asked every round, just before `ask`; a host answers for
   * the runtime it chose, and a failure or a defect is recorded as null.
   */
  version(): Effect.Effect<string | null, unknown>
  store: EventStore
  log?: (line: string) => void
}

export interface DiscussionTurnOptions {
  chatId: string
  evidence: DiscussionEvidence
  question: string
  by: string
  /**
   * What one `ask` call may spend, and which model — the recipe's `discuss:`
   * (#243), resolved by `@lingtai/recipe`'s `callFor`. Required: the one
   * production caller (`apps/cli/src/discuss.ts`) always has a recipe in hand,
   * and an optional field with a silent default is exactly the failure this
   * ticket exists to remove — a recipe's value written, believed, and reaching
   * nothing.
   */
  call: { model?: string; turns: number; wallMs: number }
  /** The recipe's `discuss.prompt`, forwarded to `buildBrief` on every round. */
  prompt?: string
  /**
   * Which runtime is dispatched, for `RunSpent.runtime` (#496). `discuss.agent`
   * resolved by the caller — `DiscussAgent` is a subset of `RuntimeId`, so it
   * type-checks straight through.
   */
  runtime: RuntimeId
  /**
   * Set when no runtime could be chosen (#1615): the turn is asked and answered as failed with this
   * sentence, and `version`, `recordPrompt` and `ask` are never called — a prompt nobody was sent is not
   * recorded. `runtime` is then only a placeholder.
   */
  unrunnable?: string
}

/** What one question cost and what it concluded. */
export interface HeldTurn {
  costUsd: number | null
  answered: boolean
  proposal: { kind: 'prompt' | 'ticket'; text: string } | null
}

/**
 * One question, answered, with both events on `chat-<id>`.
 *
 * The ask is appended **before** the assistant is run, and it carries
 * `reading`. So a discussion that crashes, times out or is killed still leaves
 * the record of what was asked and of what could not be read — which is the
 * half of `#89` that no amount of answering would have fixed.
 *
 * It never throws. A discussion is a thing a person is watching; an exception
 * that reached the daemon's subscription would stop the loop over a question.
 *
 * It never fails: a port that fails or dies, a store that refuses and a defect all end the turn as
 * `answered: false`, with the cause said through `ports.log`. An interruption is not one of them.
 */
export function holdDiscussionEffect(ports: DiscussionPorts, options: DiscussionTurnOptions): Effect.Effect<HeldTurn> {
  // Outside the generator so the catch below can still report what was spent before the cause.
  let cost: number | null = null
  const log = ports.log ?? (() => {})
  return Effect.gen(function* () {
    const stream = chatStream(options.chatId)
    const before = yield* lift(() => ports.store.read(stream))
    const call = options.call

    // `by` is already an actor — `human:steven`, the same string the board's card
    // actions record. Prefixing it here would make it `human:human:steven` and
    // fail the envelope's own regex, which is the check that catches it.
    yield* appendEvent(ports.store, stream, before.length, options.by, 'DiscussionAsked', {
      ticketId: options.evidence.ticketId,
      attempt: options.evidence.attempt,
      by: options.by,
      question: options.question,
      reading: [...options.evidence.reading],
    })

    const history = reduceChat(before).turns
    const served: { at: string; text: string | null }[] = []
    let turns = 0
    let durationMs = 0
    // **Not on `DiscussionAnswered` or `DiscussionHeld` any more** (#502, 0110
    // §9/§13): spend is `RunSpent`'s alone, read by the `spend` projection —
    // `cost` here is kept only for `HeldTurn.costUsd`, the caller's own
    // in-memory receipt, never persisted a second time.
    const spend = (outcome: Answered) => {
      turns += outcome.turns
      durationMs += outcome.durationMs
      if (outcome.costUsd !== null) cost = (cost ?? 0) + outcome.costUsd
    }

    const answer = (data: {
      text: string
      cannot: string[]
      proposal: { kind: 'prompt' | 'ticket'; text: string } | null
      failure: string | null
    }) =>
      appendEvent(ports.store, stream, -1, `agent:${options.chatId}`, 'DiscussionAnswered', {
        text: data.text,
        read: served.map((s) => s.at),
        cannot: data.cannot,
        proposal: data.proposal,
        turns,
        durationMs,
        failure: data.failure,
      })

    // No runtime could be chosen (#1615): asked and answered as failed, and nothing is built, recorded or run.
    if (options.unrunnable !== undefined) {
      yield* answer({ text: '', cannot: [], proposal: null, failure: options.unrunnable })
      return { costUsd: null, answered: false, proposal: null }
    }

    for (let round = 0; round <= MAX_READ_ROUNDS; round += 1) {
      const prompt = buildBrief({
        evidence: options.evidence,
        history,
        question: options.question,
        served,
        roundsLeft: MAX_READ_ROUNDS - round,
        prompt: options.prompt,
      })

      // Set inside the `.catch` below: `ports.ask` threw rather than returning, so
      // the `Answered` beneath it is made up by this function and not reported by
      // the process. The one `RunSpent` per process the ticket asks for (#496,
      // 0110 §2) is for a process that returned an outcome — a killed one has
      // nothing to record, and records nothing.
      let threw = false
      // Before the call, so a crash or a kill still leaves the prompt on the log
      // (#923). `ports.ask` hands `prompt` to the runtime unchanged.
      const runtimeVersion = yield* Effect.suspend(() => ports.version()).pipe(
        notInterrupted(() => Effect.succeed(null)),
      )
      yield* Effect.promise(() =>
        recordPrompt(
          ports.store,
          stream,
          {
            for: { _tag: 'Discussion' },
            promptVersion: `discussion@${prompt.length}`,
            runtimeVersion,
            prompt,
          },
          log,
        ),
      )
      const outcome = yield* Effect.suspend(() => ports.ask(prompt, round, call)).pipe(
        notInterrupted((err) => {
          threw = true
          return Effect.succeed<Answered>({
            turns: 0,
            durationMs: 0,
            costUsd: null,
            text: null,
            failure: { kind: 'crash', detail: err.message },
          })
        }),
      )
      spend(outcome)

      if (!threw) {
        yield* appendEvent(ports.store, stream, -1, 'conductor', 'RunSpent', {
          for: { _tag: 'Discussion' },
          runtime: options.runtime,
          turns: outcome.turns,
          durationMs: outcome.durationMs,
          costUsd: outcome.costUsd,
          usage: outcome.usage ?? [],
        })
      }

      if (outcome.failure) {
        log(`discussion ${options.chatId}: ${outcome.failure.kind} — ${outcome.failure.detail}`)
        yield* answer({
          text: '',
          cannot: [],
          proposal: null,
          failure: `${outcome.failure.kind}: ${outcome.failure.detail}`,
        })
        return { costUsd: cost, answered: false, proposal: null }
      }

      const reply = parseReply(outcome.text)

      if (reply.kind === 'read' && round < MAX_READ_ROUNDS) {
        for (const at of reply.paths) {
          const cut = at.indexOf(':')
          const ref = at.slice(0, cut)
          const path = at.slice(cut + 1)
          const text = yield* Effect.suspend(() => ports.serve(ref, path)).pipe(
            notInterrupted(() => Effect.succeed(null)),
          )
          served.push({ at, text })
        }
        log(`discussion ${options.chatId}: served ${reply.paths.length} file(s)`)
        continue
      }

      if (reply.kind === 'answer') {
        yield* answer({ text: reply.text, cannot: reply.cannot, proposal: reply.proposal, failure: null })
        return { costUsd: cost, answered: true, proposal: reply.proposal }
      }

      // Out of rounds while still asking, or an answer nothing could read. Both
      // end the turn, and both say which — an unreadable reply presented as an
      // answer is the thing `parseReply` refuses to do.
      yield* answer({
        text: reply.kind === 'unreadable' ? reply.text : '',
        cannot: [],
        proposal: null,
        failure:
          reply.kind === 'unreadable'
            ? "the assistant's reply was not readable as an answer"
            : `the assistant asked for files after ${MAX_READ_ROUNDS} rounds of reading`,
      })
      return { costUsd: cost, answered: false, proposal: null }
    }

    // Unreachable: the loop answers or fails on every path.
    return { costUsd: cost, answered: false, proposal: null }
  }).pipe(
    Effect.catchCause((cause): Effect.Effect<HeldTurn> => {
      // An interruption is not a failed turn: it passes, so the enclosing scan stops too.
      if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause as Cause.Cause<never>)
      return Effect.sync((): HeldTurn => {
        log(`discussion ${options.chatId}: ${(Cause.squash(cause) as Error).message}`)
        return { costUsd: cost, answered: false, proposal: null }
      })
    }),
  )
}

// -------------------------------------------------------------- conclude ----

/**
 * The heading a discussion's addition to a ticket sits under.
 *
 * Named rather than anonymous so a second addition is legible as a second
 * addition, and so a person reading the issue can see which sentences came out
 * of Lingtai rather than out of whoever filed it. Written through
 * `writeSection` (`edit-body.ts`, #422) keyed `chat-<chatId>`, so a second
 * conclusion of the same discussion replaces its own section rather than
 * appending a duplicate.
 */
export function discussionSection(text: string, by: string, at: Date): string {
  const stamp = at.toISOString().slice(0, 10)
  return `## Added from a discussion, ${stamp}, by ${by}\n\n${text.trim()}`
}

export interface ConcludeOptions {
  store: EventStore
  ticketId: string
  chatId: string
  by: string
  outcome: 'prompt' | 'ticket' | 'none'
  /** The artefact, for the two outcomes that have one. */
  text?: string
  /**
   * GitHub, for `ticket`. `body` is no longer read: `writeSection` reads the
   * body itself. Kept on the type so `apps/board/src/app/actions.ts` still
   * compiles unchanged — #520 is what drops it there.
   */
  ticket?: { github: IssueChannel; body: string }
  now?: Date
}

/**
 * Ending a discussion: the artefact, then the one line on the work item.
 *
 * **Two outputs and only two** (0033 §2). `prompt` appends `PromptEdited`,
 * which the next claim consumes and then discards; `ticket` edits the issue
 * body, where it versions as `ticket@NNNN` and every later attempt reads it.
 * There is no third carrier, and `none` — a question answered that needed
 * nothing written down — is the commonest ending of all.
 *
 * `DiscussionHeld` is appended **last and always**, including when the artefact
 * did not land — the one line on the work item that says a discussion
 * happened and how it ended. What it cost is `RunSpent`'s, through the
 * `spend` projection (#502, 0110 §9/§13), not this event's own field any more.
 */
export function concludeDiscussion(options: ConcludeOptions): Promise<{ ok: boolean; detail: string }> {
  return Effect.runPromise(concludeDiscussionEffect(options))
}

/** `concludeDiscussion` as an Effect. It never fails: a store or GitHub that refuses is `{ ok: false, detail }`. */
export function concludeDiscussionEffect(options: ConcludeOptions): Effect.Effect<{ ok: boolean; detail: string }> {
  return Effect.gen(function* () {
    const { store, ticketId, chatId, by } = options
    const text = (options.text ?? '').trim()

    let detail = 'the discussion is closed'
    let ok = true

    if (options.outcome === 'prompt') {
      if (text === '') return { ok: false, detail: "there is nothing to add to the next run's prompt" }
      detail = "the next attempt's prompt carries it"
    }

    if (options.outcome === 'ticket') {
      if (text === '') return { ok: false, detail: 'there is nothing to add to the ticket' }
      if (!options.ticket) return { ok: false, detail: 'the ticket could not be read, so it cannot be edited' }
      const section = discussionSection(text, by, options.now ?? new Date())
      const written = yield* writeSectionEffect({
        store,
        github: options.ticket.github,
        ticketId,
        key: `chat-${chatId}`,
        text: section,
      })
      ok = written.written
      // `written.detail` already says what went wrong — including the cases
      // `upsertSection` refuses before any request reaches GitHub, such as an
      // unclosed marker in the body — so it is the detail, not a parenthetical
      // under a claim that assumes every refusal is GitHub's.
      detail = written.written ? 'the ticket carries it' : written.detail
    }

    yield* concludeDiscussionOnTicketEffect(
      store,
      ticketId,
      options.outcome === 'prompt'
        ? { chatId, by, outcome: 'prompt', prompt: text }
        : { chatId, by, outcome: options.outcome },
    )

    return { ok, detail }
  }).pipe(Effect.catchCause((cause) => Effect.succeed({ ok: false, detail: (Cause.squash(cause) as Error).message })))
}

/**
 * Appends one event, re-reading the stream's length when `at` is `-1`.
 *
 * The re-read is not a nicety: the ask was appended at the top of
 * `holdDiscussionEffect` and minutes of agent time have passed since, during which a
 * follow-up question can have landed on the same stream. Reading the length
 * again is what an `expectedVersion` is for.
 */
function appendEvent(
  store: EventStore,
  stream: string,
  at: number,
  actor: string,
  type: 'DiscussionAsked' | 'DiscussionAnswered' | 'RunSpent',
  data: unknown,
): Effect.Effect<void, unknown> {
  return Effect.gen(function* () {
    const version = at >= 0 ? at : (yield* lift(() => store.read(stream))).length
    const event: ToAppend = { type, actor, data: parsePayload(type, data) }
    yield* lift(() => store.append(stream, version, [event]))
  })
}

/**
 * `catchCause` that lets an interruption through. A runtime's `run` has no error channel, so one
 * that fails arrives as a defect, which `Effect.catch` would let past.
 */
const notInterrupted =
  <B>(onError: (err: Error) => Effect.Effect<B>) =>
  <A, E>(self: Effect.Effect<A, E>): Effect.Effect<A | B, never> =>
    self.pipe(
      Effect.catchCause((cause): Effect.Effect<B> =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause as Cause.Cause<never>)
          : onError(Cause.squash(cause) as Error),
      ),
    )

/** A promise port as an Effect whose failure is whatever it rejected with. */
const lift = <A>(run: () => PromiseLike<A>): Effect.Effect<A, unknown> =>
  Effect.tryPromise({ try: () => run(), catch: (error) => error })
