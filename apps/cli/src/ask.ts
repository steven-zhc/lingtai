import { userInfo } from 'node:os'

/**
 * `lingtai ask <project> --issue <n> "<question>"` and
 * `lingtai answer <project> --issue <n> "<choice>"` — a decision a ticket needs
 * before any run, asked and answered on the log (#147).
 *
 * Before these, the only channel an answer had to an agent was the GitHub
 * issue body: #51's choice of a credential guard was written there by hand,
 * and a replay of `events` could say nothing about it. The two commands are
 * wrappers over `ask()` and `answer()` in `@lingtai/conductor` and nothing more,
 * for `requeue`'s reason — one decision, one function, whichever side asks.
 *
 * **Neither holds a projector** (0100 §13): the conductor lock's holder is the
 * board's only writer, so each says when none is up.
 */
import { answerEffect, askEffect } from '@lingtai/conductor/ask'
import { readProjectEffect } from '@lingtai/project'
import { Effect } from 'effect'

import { withConductorNote } from './conductor-note.ts'
import { VERBS, fromOutcome, logVerdict, refusal, type Answered } from './verdict.ts'

export interface AskCommandOptions {
  project: string
  issue: number
  /** The question for `ask`, the choice for `answer`. Refused when blank. */
  text: string
  by?: string
}

/** The conductor's `not-a-question` sentence names the command after this; the verdict draws it as `next:`. */
const USE_MARK = ' — use '

/**
 * What a person is told (0121 §5): the ticket as `#n`, never its stream id, and
 * the command the outcome names as the closing `next:` rather than in the
 * detail's prose. `--json` keeps `ticketId`, which `verdictJson` emits and
 * `subject` is not part of.
 */
export function toldAsIssue(options: Pick<AskCommandOptions, 'project' | 'issue'>, answered: Answered): Answered {
  const { verdict } = answered
  if (verdict.ticketId === undefined) return answered
  const subject = `#${options.issue}`
  let detail = verdict.detail.replaceAll(verdict.ticketId, subject)
  let next = verdict.next
  if (verdict.reason === 'not-a-question') {
    const cut = detail.indexOf(USE_MARK)
    if (cut >= 0) {
      detail = detail.slice(0, cut)
      next = `lingtai start-new-attempt ${options.project} --issue ${options.issue} --into-body "<answer>"`
    }
  }
  return { ...answered, verdict: { ...verdict, subject, detail, ...(next === undefined ? {} : { next }) } }
}

/** The refusal for a question or answer nobody wrote; its `next` names the real project and issue. */
export function blankRefusal(verb: 'ask' | 'answer', options: AskCommandOptions): Answered {
  return refusal(
    2,
    'blank',
    verb === 'ask' ? 'the question is the whole of the hold' : 'the answer is what every attempt is told',
    {
      next:
        verb === 'ask'
          ? `lingtai ask ${options.project} --issue ${options.issue} "<question>"`
          : `lingtai answer ${options.project} --issue ${options.issue} "<choice>"`,
    },
  )
}

/** The refusal for a project that was never added. */
export function noProjectRefusal(options: Pick<AskCommandOptions, 'project'>): Answered {
  return refusal(1, 'no-project', `no project named "${options.project}"`, {
    next: 'lingtai add <owner>/<repo>',
  })
}

function decide(
  verb: 'ask' | 'answer',
  options: AskCommandOptions,
  _progress: (line: string) => void,
): Effect.Effect<Answered, unknown> {
  return Effect.gen(function* () {
    // Refused here and not defaulted, for the reason `requeue` refuses an empty
    // note: a question nobody wrote holds a ticket for nothing, and an answer
    // nobody wrote is a block overruled in silence.
    if (!options.text.trim()) {
      return blankRefusal(verb, options)
    }

    const project = yield* readProjectEffect(options.project)
    if (!project) {
      return noProjectRefusal(options)
    }

    const append = Effect.gen(function* () {
      // The local account, as `requeue` and the board record it (0007).
      const by = options.by ?? `human:${userInfo().username}`
      const outcome =
        verb === 'ask'
          ? yield* askEffect({ project: options.project, issue: options.issue, question: options.text, by })
          : yield* answerEffect({ project: options.project, issue: options.issue, answer: options.text, by })
      return fromOutcome(outcome)
    })
    const answered: Answered = toldAsIssue(options, yield* append)
    return answered.code === 0 ? yield* withConductorNote(answered) : answered
  })
}

export function askVerdict(options: AskCommandOptions, progress: (line: string) => void) {
  return decide('ask', options, progress)
}

export function answerVerdict(options: AskCommandOptions, progress: (line: string) => void) {
  return decide('answer', options, progress)
}

export function askCommand(options: AskCommandOptions, log = console.log): Effect.Effect<number, unknown> {
  return Effect.map(askVerdict(options, log), (answered) => logVerdict(VERBS['ask'], answered, log))
}

export function answerCommand(options: AskCommandOptions, log = console.log): Effect.Effect<number, unknown> {
  return Effect.map(answerVerdict(options, log), (answered) => logVerdict(VERBS.answer, answered, log))
}
