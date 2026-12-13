'use client'

/**
 * The controls on a card that is waiting on you.
 *
 * The optimistic state is the point and also the trap. Showing the result
 * immediately is what makes a queue of 45 feel workable; showing a result that
 * did not happen is worse than showing nothing, because the operator moves on
 * believing the item is handled. So every action **reverts on refusal and says
 * why** — the server's own sentence, not a generic "something went wrong".
 *
 * The commonest refusal is the interesting one: the branch moved between the
 * card rendering and the click, so the diff being approved is not the diff that
 * was read. That has to be visible, not swallowed.
 */
import { askedText, type TriageQuestion, type WaitId } from '@lingtai/domain'
import {
  allowedResolutions,
  triageCauseOf,
  type Resolution,
  type TriageResult,
  type WaitReason,
} from '@lingtai/domain/wait'
import Link from 'next/link'
import { useState, useTransition } from 'react'

import type { ActionResult } from '@/lib/diff'
import { ticketPath } from '@/lib/paths'
import { clippedApproveCopy, RESOLUTION_COPY, VOID_APPROVE_COPY } from '@/lib/resolution-copy'

import {
  answerCard,
  approveCard,
  closeCard,
  confirmSatisfiedCard,
  continueFixingCard,
  rerunStepCard,
  answerQuestionsCard,
  editBodyAndRequeueCard,
  requeueCard,
  runNow,
  sendAttempt,
} from './actions.ts'
import { askedOf } from './asked-of.ts'
import { MarkdownField } from './markdown-field.tsx'
import { TriageChoices, useTriageDraft, type Sending } from './triage-picks.tsx'

/**
 * The recommended move, as the diagnosis's own recommendation named it.
 *
 * It decides which button is primary and nothing else. A recommendation is not
 * an action taken — the click is still a person's — but a card that recommends
 * approving and dresses Approve as the same weight as Requeue is asking the
 * question #83 says it should stop asking: *work out what to do.*
 *
 * `reject` is still a value the log can hold, and no button carries it any more
 * (#150). What a person agreeing with a refusal wants is a new run, so it reads
 * as `requeue` — see `primaryMove`.
 */
export type Recommended = 'approve' | 'reject' | 'requeue' | 'answer' | null

/**
 * Which of the two moves is the primary. A block (card, row, panel) has at most one primary.
 *
 * Not exported: this is a client module, and a server component calling a
 * function from one gets a reference rather than the function.
 */
function primaryMove(recommended: Recommended | undefined): 'approve' | 'requeue' | 'answer' | null {
  if (recommended === 'reject' || recommended === 'requeue') return 'requeue'
  return recommended ?? null
}

/**
 * Approve, and the reason it needs when a gate still refuses.
 *
 * **One button, and the waiver is inside it** (#150). There were three beside
 * it: Reject appended a wait that started again and Waive appended a waiver
 * which `approve()` never read — so explaining an overruled refusal took two
 * clicks and not explaining it took one. Now `approve()` reads
 * the refusing gates off the run itself, waives each with this reason in the
 * same append, and refuses without one. Nothing here names a gate.
 */
export function Decide({
  project,
  issue,
  onSha,
  waitId,
  refusing,
  recommended,
  clippedLimit,
  voidsFindings,
}: {
  project: string
  issue: number
  /**
   * The sha the run is *asking* about. `approve()` compares this against the
   * run's own `onSha` — so sending what the run produced instead refused
   * approvals `lingtai approve` accepted (#92).
   */
  onSha: string
  /**
   * The wait this card is rendering — `StandingView.waitId` — so a second
   * card open on an item whose wait has since moved resolves the one it was
   * shown rather than whatever is open now (#465).
   *
   * **Required, not optional** (#508). It used to default to `null` and the
   * server read that as "whatever is open now" — the same tautology a
   * missing `waitId` always was. A caller with no wait id to offer renders
   * no `Decide` at all (`standing.tsx`, `page.tsx`) rather than one that
   * sends nothing and gets approved anyway.
   */
  waitId: WaitId
  /**
   * Whether the card knows of a gate that refused, so the reason is asked for
   * before the click rather than after a refusal. A hint, and only that: the
   * server decides from the run, and if it asks for a reason the card did not
   * expect to need, the field opens with its sentence.
   */
  refusing: boolean
  /**
   * What this wait recommends, when it recommends anything. Approve is the primary
   * only when it is recommended; an absent recommendation marks no control.
   */
  recommended?: Recommended
  /**
   * Set on a `DiffTooLarge` wait (#892): Approve there reviews the first N
   * characters rather than merging, so the button says that.
   */
  clippedLimit?: number
  /** Set on a fixer's dispute (#1763): Approve there rules the findings it named void, so the button says that. */
  voidsFindings?: boolean
}) {
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const [, startTransition] = useTransition()

  const approve = (withNote: string) => {
    // Optimistic: the button reports the intent straight away.
    setPending(true)
    setRefusal(null)
    startTransition(async () => {
      const result: ActionResult = await approveCard({
        project,
        issue,
        onSha,
        note: withNote,
        waitId,
      })
      setPending(false)
      if (result.ok) {
        setDone(result.detail)
        return
      }
      // Reverted. The card goes back to undecided and the operator is told the
      // server's actual reason, because "it didn't work" sends them nowhere.
      // A refusal for want of a reason opens the field it wants.
      if (result.detail.startsWith('reason-required')) setAsking(true)
      setRefusal(result.detail)
    })
  }

  if (done) return <p className="decided">{done}</p>

  const clipped = clippedLimit !== undefined
  const idle = clipped ? clippedApproveCopy(clippedLimit).title : voidsFindings ? VOID_APPROVE_COPY.title : 'Approve'
  const busy = clipped ? 'reviewing…' : voidsFindings ? 'voiding…' : 'merging…'

  if (asking) {
    return (
      <div className="decide">
        <label className="reason">
          {/* Approving over a refusal waives it, and a waiver with no reason is a
              silent waiver by another name — so the button stays disabled
              without one. */}
          <span>Why merge over the refusal?</span>
          <input
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="unrelated flake in the importer suite"
          />
        </label>
        <div className="btnrow">
          <button className="btn pri" disabled={!note.trim() || pending} onClick={() => approve(note)}>
            {pending ? busy : idle}
          </button>
          <button className="btn" onClick={() => setAsking(false)} disabled={pending}>
            Cancel
          </button>
        </div>
        {refusal ? <p className="refusal">{refusal}</p> : null}
      </div>
    )
  }

  return (
    <div className="decide">
      <div className="btnrow">
        <button
          className={primaryMove(recommended) === 'approve' ? 'btn pri' : 'btn'}
          disabled={pending}
          onClick={() => (refusing ? setAsking(true) : approve(''))}
        >
          {pending ? busy : idle}
        </button>
      </div>
      {refusal ? <p className="refusal">{refusal}</p> : null}
    </div>
  )
}

/**
 * The one control an `approved` item offers (#465's board-recovery finding).
 *
 * `WaitResolved{Approve}` already landed — the question is answered, and
 * `standing.state` is `approved`, not `blocked` — so `Decide` has nothing to
 * ask for here. What can still be missing is the *continuation*: the retried
 * `ContinueRequested` append `resolveWaitHolding` makes can exhaust its
 * retries, and when it does, `approveCard`'s own detail says so
 * ("approve again to schedule it") on a card whose Approve button is
 * already gone, because `card.waiting`/`standing.state === 'blocked'` is
 * what every other control here is gated on.
 *
 * **Safe to click only because the click now names the approval it was
 * shown** (#508). Before this it sent neither `onSha` nor `waitId`, so a
 * click made after the continuation had already stopped at a *new* wait
 * resolved that wait's diff — one nobody on this render had seen —
 * rather than rescheduling the approval the card actually displayed.
 * `approveHolding`'s `waitId` check (`packages/conductor/src/approve.ts`)
 * now refuses that by name: this click can still land on a continuation
 * already under way and change nothing, which is still safe and still
 * costs nothing to ask again, but it can no longer land on a different
 * approval than the one the card rendered.
 */
export function ScheduleContinuation({
  project,
  issue,
  onSha,
  waitId,
  grant = false,
  rerun = false,
}: {
  project: string
  issue: number
  /** The sha `WaitResolved{Approve}` recorded — `StandingView.approvedSha`. */
  onSha: string
  /** The wait that approval resolved — `StandingView.waitId`. */
  waitId: WaitId
  /** A recorded fix grant must be retried as that same resolution. */
  grant?: boolean
  /** A recorded rerun must be retried as that same resolution, never as an `Approve`. */
  rerun?: boolean
}) {
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  if (done !== null) return <p className="decided">{done}</p>

  return (
    <div className="decide">
      <div className="btnrow">
        <button
          className="btn"
          disabled={pending}
          onClick={() => {
            setPending(true)
            setRefusal(null)
            startTransition(async () => {
              const result = rerun
                ? await rerunStepCard({ project, issue, onSha, waitId })
                : grant
                  ? await continueFixingCard({ project, issue, onSha, waitId })
                  : await approveCard({ project, issue, onSha, waitId, note: '' })
              setPending(false)
              if (result.ok) {
                setDone(result.detail)
                return
              }
              setRefusal(result.detail)
            })
          }}
        >
          {pending ? 'asking…' : grant ? 'Schedule saved-work refusal fix' : 'Schedule it'}
        </button>
      </div>
      {refusal ? <p className="refusal">{refusal}</p> : null}
    </div>
  )
}

/** A fix grant has its own action; sending a new attempt always starts from base. */
export function ContinueFixing({
  project,
  issue,
  waitId,
  onSha,
  primary,
}: {
  project: string
  issue: number
  waitId: WaitId
  onSha: string
  primary: boolean
}) {
  const [pending, setPending] = useState(false)
  const [detail, setDetail] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [, startTransition] = useTransition()
  const triage = useTriageDraft()
  const picks = triage?.waitId === waitId ? triage.picks : {}
  return (
    <div className="decide">
      {done ? null : (
        <button
          className={primary ? 'btn pri' : 'btn'}
          disabled={pending || triage?.refusal != null}
          title={triage?.refusal ?? undefined}
          onClick={() => {
            setPending(true)
            setDetail(null)
            startTransition(async () => {
              const result = await continueFixingCard({ project, issue, waitId, onSha, picks })
              setPending(false)
              setDone(result.ok)
              setDetail(result.detail)
            })
          }}
        >
          {pending ? 'fixing…' : 'Fix the refusal on the saved work'}
        </button>
      )}
      {detail ? <p className={done ? 'decided' : 'refusal'}>{detail}</p> : null}
    </div>
  )
}

/** `ContinueFixing`'s sibling: rerun the stopped step on the saved head shown, never primary (#1219). */
export function RerunStepButton({
  project,
  issue,
  waitId,
  onSha,
}: {
  project: string
  issue: number
  waitId: WaitId
  onSha: string
}) {
  const [pending, setPending] = useState(false)
  const [detail, setDetail] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [, startTransition] = useTransition()
  return (
    <div className="decide">
      {done ? null : (
        <button
          className="btn"
          disabled={pending}
          onClick={() => {
            setPending(true)
            setDetail(null)
            startTransition(async () => {
              try {
                const result = await rerunStepCard({ project, issue, waitId, onSha })
                setDone(result.ok && !result.detail.includes('not scheduled'))
                setDetail(result.detail)
              } catch (err) {
                setDone(false)
                setDetail(`could not reach the server: ${(err as Error).message}`)
              } finally {
                setPending(false)
              }
            })
          }}
        >
          {pending ? 'redoing…' : `Redo this step on ${onSha.slice(0, 7)}`}
        </button>
      )}
      {detail ? <p className={done ? 'decided' : 'refusal'}>{detail}</p> : null}
    </div>
  )
}

/** Write text into the ticket body and requeue only when the current wait allows it. */
export function EditBodyAndRequeue({
  project,
  issue,
  waitId,
  reason,
  triaged = null,
  answerOnly = false,
  part = 'all',
  primary = false,
}: {
  project: string
  issue: number
  waitId: WaitId | null
  reason: WaitReason | null
  /** Save and start is the block's one primary: the resolution is recommended. */
  primary?: boolean
  /**
   * Which card this is drawn in (#1344): `answer` is the choices the page has not drawn elsewhere and the button that
   * sends them, `edit` the answer field and its button, `all` the whole form.
   */
  part?: 'all' | 'answer' | 'edit'
  /** The wait offers the answering but no body edit: only the picked answers and their button are drawn (#1254). */
  answerOnly?: boolean
  /** What triage answered on this wait: an `UndecidedQuestion` is answerable whatever the wait began as (#1254). */
  triaged?: TriageResult | null
}) {
  const [localSending, setLocalSending] = useState<Sending>({ pending: false, doneWaitId: null })
  const [detail, setDetail] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  const triage = useTriageDraft()
  // Two cards each draw a button; one state keeps either press disabling both (#1344).
  const { pending, doneWaitId } = triage?.sending ?? localSending
  const setSending = triage?.setSending ?? setLocalSending
  const setPending = (next: boolean) => setSending({ pending: next, doneWaitId })
  const setDoneWaitId = (next: WaitId | null) => setSending({ pending: false, doneWaitId: next })
  const composed = triage?.waitId === waitId ? triage.text : ''
  // Own answers are carried over only where the wait itself ended (the page's wait is null too): a body edit that is
  // merely unavailable passes null here while the wait stands. They join a body draft rather than yield to it.
  const ended = waitId === null && triage?.waitId === null
  const retained = ended ? (triage?.retainedOwn ?? null) : null
  const kept = triage?.body ?? null
  // A draft edited after a wait ended already holds the retained words it was edited beside (`absorbed`); only words
  // it has not absorbed — a later wait's — are joined, so an earlier wait's edited draft never hides a newer answer.
  const body: { waitId: WaitId | null; text: string } | null =
    retained === null ||
    retained.text.trim() === '' ||
    (kept !== null && kept.waitId === null && kept.absorbed != null && kept.absorbed.from === retained.waitId)
      ? kept
      : {
          waitId: kept?.waitId ?? retained.waitId,
          text: [kept?.text ?? '', retained.text].filter((t) => t.trim() !== '').join('\n\n'),
        }
  const draftWaitId = body?.waitId ?? null
  const currentText = waitId === null ? (body?.text ?? '') : body?.waitId === waitId ? body.text : composed
  // What the agent asked: its questions drawn as choices, or the prose where it asked in prose (#1253).
  const ownAsked = askedOf(reason)
  const triageCause = triageCauseOf(triaged)
  const triageAsked =
    ownAsked.length === 0 && triageCause !== null && triageCause._tag === 'UndecidedQuestion'
      ? triageCause.questions
      : []
  const asked = ownAsked.length > 0 ? ownAsked : triageAsked
  const askedSource = ownAsked.length > 0 ? 'asked' : 'triage'
  const asking =
    reason?._tag === 'AgentQuestion'
      ? reason
      : reason?._tag === 'ProposedEscalated' && reason.proposal._tag === 'InputNeeded'
        ? reason.proposal
        : null
  const question = asking === null ? null : askedText(asking)
  // The answer button writes the picked answers, never the field: where the text was changed it is not offered (#1254).
  const edited = waitId !== null && body?.waitId === waitId && body.text !== composed

  const answerAllowed = reason !== null && allowedResolutions(reason, triaged).includes('AnswerQuestions')
  const showAnswer = part !== 'edit'
  const showEdit = part !== 'answer' && !answerOnly
  // The triage block draws triage's questions already; only a form with nothing else to say draws them again.
  const drawn: readonly TriageQuestion[] =
    part === 'all' || answerOnly ? asked : part === 'answer' || !answerAllowed ? ownAsked : []

  if (part === 'answer' && waitId === null) return null
  if (part !== 'answer' && waitId === null && (body?.text ?? '') === '' && !pending && detail === null) return null

  return (
    <div className="decide">
      {part !== 'answer' && waitId === null && (doneWaitId === null || doneWaitId !== draftWaitId) ? (
        <p className="refusal">
          This ticket is no longer waiting on you. Your unsent draft is below; copy it before leaving.
        </p>
      ) : null}
      {drawn.length > 0 ? (
        drawn.map((q, index) => <TriageChoices key={q.id} question={q} index={index} source={askedSource} />)
      ) : question !== null && asked.length === 0 ? (
        <p>{question}</p>
      ) : null}
      {showEdit ? (
        <label className="reason">
          <span>{question !== null ? 'Your answer' : 'Text to add to the ticket body'}</span>
          <MarkdownField
            aria-label={question !== null ? 'Your answer' : 'Text to add to the ticket body'}
            value={currentText}
            placeholder={question !== null ? 'every attempt at this ticket is told this' : undefined}
            onChange={(text) => {
              triage?.setBody(text)
              if (draftWaitId !== waitId) setDetail(null)
            }}
          />
        </label>
      ) : null}
      {showAnswer && waitId !== null && asked.length > 0 && triage !== null && answerAllowed ? (
        <button
          className="btn pri"
          disabled={pending || doneWaitId === waitId || edited || triage.refusal !== null}
          title={
            triage.refusal !== null
              ? triage.refusal
              : edited
                ? 'You changed the answer text: this sends the picked answers only. Revert it, or use the edit below.'
                : undefined
          }
          onClick={() => {
            setPending(true)
            setDetail(null)
            startTransition(async () => {
              const result = await answerQuestionsCard({
                project,
                issue,
                waitId,
                answers: Object.fromEntries(asked.map((q, index) => [index, triage.selected(index, q, askedSource)])),
              })
              setPending(false)
              setDoneWaitId(result.ok ? waitId : null)
              setDetail(result.detail)
            })
          }}
        >
          {pending ? '…' : 'Answer and continue the step'}
        </button>
      ) : null}
      {showEdit && waitId !== null ? (
        <button
          className={primary ? 'btn pri' : 'btn'}
          disabled={pending || doneWaitId === waitId || !currentText.trim()}
          onClick={() => {
            if (!currentText.trim()) return
            setPending(true)
            setDetail(null)
            startTransition(async () => {
              const result = await editBodyAndRequeueCard({
                project,
                issue,
                waitId,
                text: currentText,
              })
              setPending(false)
              setDoneWaitId(result.ok ? waitId : null)
              setDetail(result.detail)
            })
          }}
        >
          {pending ? '…' : question !== null ? 'Answer' : 'Write it into the body & start a new attempt'}
        </button>
      ) : null}
      {detail ? <p className={doneWaitId !== null ? 'decided' : 'refusal'}>{detail}</p> : null}
    </div>
  )
}

/**
 * The move that ends a wait with a new run — on every blocked card (#150).
 *
 * A card in "Waiting on you" whose run is not actually asking anything —
 * because its approved merge hit a conflict, and the approval went with it —
 * used to render Approve, and Approve could not work: `approve()` accepts only
 * `awaiting-approval` and the run is back to `gating`. Three items sat like
 * that, one of them for four days (#84).
 *
 * So the card offers what it really has. Putting it back in the queue means the
 * next attempt is cut from a base that has since moved, which for the
 * commonest case — a conflict the pass could not resolve — is the fix. The
 * reason is optional here, unlike a waiver's (#424): a requeue cuts a fresh
 * pass with the recipe's own rounds again rather than overruling anything, so
 * there is no decision left for the box to defend. Answer is the one move off
 * this button that still refuses a blank box — what it writes is read by
 * every later attempt's prompt, and a blank answer is not an answer.
 *
 * **And this is the move for every refused merge now** (`#143`). A lane refusal
 * used to buy a whole new run for some of them; nothing does, so the button is
 * what answers the commonest failure in the system rather than the leftover it
 * was written as.
 *
 * **And it sits beside Approve, not in its place** (#150). It was the else of
 * *is there an approval open*, so it was missing exactly where a person reading
 * the findings agrees with the reviewer and wants the ticket run again.
 */
export function Requeue({
  project,
  issue,
  waitId,
  recommended,
  asked = false,
  question = null,
}: {
  project: string
  issue: number
  /** The wait this card is rendering — see `Decide`'s own comment, and required for the same reason (#508). */
  waitId: WaitId
  /**
   * Whether the block is a question asked before any run (#147). Then the move
   * is an *answer* — the same event, through `answer()`, which refuses anything
   * else — and the words say so: *Back to the queue* and *Why?* are about an
   * attempt that failed, and there has been no attempt.
   *
   * **And Withdraw beside it**, for the question that should not have been
   * asked. It is `requeue()`, which writes the unblock `withdrawn`, so its why
   * is kept as a reason and never told to an attempt. Without it the only way
   * out of a mistaken question was an answer every later prompt would carry.
   */
  asked?: boolean
  /**
   * The question on screen, whole, when `asked`. The answer is sent with it, so
   * a question withdrawn and asked again since the page was read is refused
   * rather than answered with words meant for the old one.
   */
  question?: string | null
  /**
   * A recommendation to run it again — `requeue`, or a `reject` from before
   * #150 — promotes the button to primary (`primaryMove`). Without one the
   * button stays as it was: the move is available, and nothing is telling you
   * to take it.
   */
  recommended?: Recommended
}) {
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  // Which box is open: the requeue's why (or the answer), or a withdrawal's why.
  const [openedBy, setAsking] = useState<'primary' | 'withdraw' | false>(false)
  const [localNote, setLocalNote] = useState('')
  // An answer is kept by the page, so a discussion's answer can be added to it
  // (#574); a withdrawal's why and a requeue's why are this card's own.
  const shared = useTriageDraft()
  const sharedAnswer = asked && shared?.answer?.waitId === waitId ? shared.answer : null
  const asking = openedBy || (sharedAnswer?.open ? 'primary' : false)
  const withdrawing = asking === 'withdraw'
  const note = asked && !withdrawing && shared !== null ? (sharedAnswer?.text ?? '') : localNote
  const setNote = (value: string) =>
    asked && !withdrawing && shared !== null ? shared.setAnswer(value) : setLocalNote(value)
  const [, startTransition] = useTransition()

  if (done) return <p className="decided">{done}</p>

  if (!asking) {
    return (
      <div className="decide">
        <div className="btnrow">
          <button
            className={primaryMove(recommended) === (asked ? 'answer' : 'requeue') ? 'btn pri' : 'btn'}
            onClick={() => setAsking('primary')}
          >
            {asked ? 'Answer' : 'Start a new attempt from base'}
          </button>
          {asked ? (
            <button className="btn" onClick={() => setAsking('withdraw')}>
              Withdraw
            </button>
          ) : null}
        </div>
        {refusal ? <p className="refusal">{refusal}</p> : null}
      </div>
    )
  }

  return (
    <div className="decide">
      <label className="reason">
        <span>{withdrawing ? 'Why withdraw it? (optional)' : asked ? 'Your answer' : 'Why? (optional)'}</span>
        {asked && !withdrawing ? (
          <MarkdownField
            aria-label="Your answer"
            autoFocus
            value={note}
            onChange={setNote}
            placeholder="every attempt at this ticket is told this"
          />
        ) : (
          <input
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              withdrawing
                ? 'asked on the wrong issue — no attempt is told this'
                : 'main has moved; a fresh branch should merge'
            }
          />
        )}
      </label>
      <div className="btnrow">
        <button
          className="btn pri"
          disabled={(asked && !withdrawing && !note.trim()) || pending}
          onClick={() => {
            setPending(true)
            setRefusal(null)
            startTransition(async () => {
              const result =
                asked && !withdrawing
                  ? await answerCard({
                      project,
                      issue,
                      answer: note,
                      question: question ?? '',
                      waitId,
                    })
                  : await requeueCard({
                      project,
                      issue,
                      note,
                      waitId,
                      // A withdrawal sends no agent, so it carries no triage answers.
                      picks: withdrawing || shared?.waitId !== waitId ? {} : shared.picks,
                    })
              setPending(false)
              if (result.ok) {
                setDone(result.detail)
                return
              }
              // Reverted, with the server's own sentence. "It didn't work"
              // sends an operator nowhere.
              setRefusal(result.detail)
            })
          }}
        >
          {pending ? '…' : withdrawing ? 'Withdraw' : asked ? 'Answer' : 'Start a new attempt'}
        </button>
        <button
          className="btn"
          onClick={() => {
            setAsking(false)
            shared?.closeAnswer()
          }}
          disabled={pending}
        >
          Cancel
        </button>
      </div>
      {refusal ? <p className="refusal">{refusal}</p> : null}
    </div>
  )
}

/**
 * The third move: the ticket is over, and nobody is going to do it (`#151`).
 *
 * **The one control that is deliberately two clicks.** Approve and Requeue open
 * their reason box for the same purpose; this one opens it because nothing
 * lifts a close. The sentence typed here is the whole of what a reader six
 * months from now gets, so an empty box refuses rather than defaulting — a
 * close with no why is indistinguishable from a misclick.
 *
 * Triage may recommend closing; the person still confirms the reason.
 *
 * **Offered on a queued card too, not only a blocked one.** The state this was
 * written for is the item nothing is asking about — five sat in Queued that
 * GitHub had closed hours earlier, and the only move the board gave them was
 * `Run now`. A ticket you have decided against is one you decide against while
 * it is waiting, which is most of the time it exists.
 */
export function Close({
  project,
  issue,
  waitId,
  prefill,
  primary = false,
  small = false,
}: {
  project: string
  issue: number
  /**
   * The wait this card is rendering, when there is one — see `Decide`'s own
   * comment. Null on a queued card, which closes nothing it is waiting on.
   * **Still required, unlike `Decide`'s and `Requeue`'s (#508)**: Close is
   * offered on every card, including ones with no wait to show, so `null`
   * is a value this control sends on purpose rather than an omission.
   */
  waitId: WaitId | null
  /** Triage's own sentence for the hold being closed, when there is one. Still a box the person edits. */
  prefill?: string | null
  primary?: boolean
  /** On a queued home card, where Close is the card's only move. */
  small?: boolean
}) {
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [typed, setTyped] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  const reason = typed ?? prefill ?? ''
  const setReason = setTyped

  if (done) return <p className="decided">{done}</p>

  if (!asking) {
    return (
      <div className="decide">
        <div className="btnrow">
          <button className={`${primary ? 'btn pri' : 'btn'}${small ? ' sm' : ''}`} onClick={() => setAsking(true)}>
            Close
          </button>
        </div>
        {refusal ? <p className="refusal">{refusal}</p> : null}
      </div>
    )
  }

  return (
    <div className="decide">
      <label className="reason">
        <span>Why close it? Nothing lifts this.</span>
        <input
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="superseded by #143 — the design this describes is not the design"
        />
      </label>
      <div className="btnrow">
        <button
          className="btn pri"
          disabled={!reason.trim() || pending}
          onClick={() => {
            setPending(true)
            setRefusal(null)
            startTransition(async () => {
              const result = await closeCard({ project, issue, reason, waitId })
              setPending(false)
              if (result.ok) {
                setDone(result.detail)
                return
              }
              // The server's own sentence, for the same reason Requeue keeps
              // it: "already closed" and "changed while closing" send an
              // operator to two different places.
              setRefusal(result.detail)
            })
          }}
        >
          {pending ? '…' : 'Close it'}
        </button>
        <button className="btn" onClick={() => setAsking(false)} disabled={pending}>
          Cancel
        </button>
      </div>
      {refusal ? <p className="refusal">{refusal}</p> : null}
    </div>
  )
}

/** Confirm a satisfied ticket is already done (#1252): one click, on the wait the page rendered. */
export function ConfirmSatisfied({
  project,
  issue,
  waitId,
  primary = false,
}: {
  project: string
  issue: number
  waitId: WaitId
  primary?: boolean
}) {
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  if (done) return <p className="decided">{done}</p>
  return (
    <div className="decide">
      <div className="btnrow">
        <button
          className={primary ? 'btn pri' : 'btn'}
          disabled={pending}
          onClick={() => {
            setPending(true)
            setRefusal(null)
            startTransition(async () => {
              const result = await confirmSatisfiedCard({ project, issue, waitId })
              setPending(false)
              if (result.ok) setDone(result.detail)
              else setRefusal(result.detail)
            })
          }}
        >
          {pending ? '…' : 'Confirm'}
        </button>
      </div>
      {refusal ? <p className="refusal">{refusal}</p> : null}
    </div>
  )
}

/**
 * The move the decision column ends in: send the next attempt.
 *
 * **The whole of design §5, and it was missing.** `WILL BE SENT` rendered the
 * composed prompt and offered Edit, and nothing sent it — so a person could
 * compose exactly the right instruction and then had only *Back to the queue*,
 * a button named for a queue rather than for the document it hands over. An
 * editable control with no commit action is a dead end (#111).
 *
 * Named for what it sends, and numbered: `Send attempt 3` agrees with the box
 * above it, which is stamped `attempt 3 only` because that is how long the edit
 * lasts (0032 §5). The click appends `PromptEdited` — when the editor handed a
 * sentence with it — and then the append that resolves the wait; `sendAttempt`
 * keeps that order, and why.
 *
 * **Beside it, the move that is not sending.** *Leave blocked* is here, and it
 * appends nothing on purpose: *I read it and I am not acting* is an answer, and
 * a row of two buttons that does not contain it is a row that makes walking
 * away the third option.
 */
export function Send({
  taskId,
  attempt,
  primary,
}: {
  taskId: string
  /** 1-based, as the outgoing box numbers it. The button says this number. */
  attempt: number
  /**
   * Whether this is the primary.
   *
   * Decided by the caller and not by a `Recommended` here, because it takes two
   * facts and this component has one of them: the recommendation, and whether
   * `Decide` is on the row beside it with an Approve already the primary.
   * A block (card, row, panel) has at most one primary, and a row with two
   * dilutes it.
   */
  primary: boolean
}) {
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [left, setLeft] = useState(false)
  const [, startTransition] = useTransition()

  if (done) return <p className="decided">{done}</p>
  // Honest about having written nothing. The class is not `decided`, because
  // green here would claim an append that did not happen.
  if (left) {
    return <p className="undecided">left as it is — nothing was recorded, and it is still waiting on you</p>
  }

  return (
    <div className="decide">
      <div className="btnrow">
        <button
          className={primary ? 'btn pri' : 'btn'}
          disabled={pending}
          onClick={() => {
            setPending(true)
            setRefusal(null)
            startTransition(async () => {
              const result = await sendAttempt({ taskId })
              setPending(false)
              if (result.ok) {
                setDone(result.detail)
                return
              }
              // Reverted, with the server's own sentence: a result shown that
              // did not happen is worse than no result (`decide.tsx`'s trap).
              setRefusal(result.detail)
            })
          }}
        >
          {pending ? 'sending…' : `Send Attempt ${attempt} from base`}
        </button>
        <button className="btn" disabled={pending} onClick={() => setLeft(true)}>
          Leave it waiting
        </button>
      </div>
      {refusal ? <p className="refusal">{refusal}</p> : null}
    </div>
  )
}

/**
 * The move a queued item has: take this one next.
 *
 * `lingtai now`, from the page — an append to `ctl-conductor` and nothing else
 * (`runNow`). It is the only control the Queued column ever had, and it had it
 * only from a terminal: a card there could not be opened at all until `#113`,
 * so the answer to *why is this not moving* and the button that moves it were
 * in two different programs.
 *
 * **It says what pressing it costs when something is holding the item.** A
 * backoff is the recipe's guard against blind retries and this jumps it (0028
 * §3), so the button names that rather than looking like an ordinary Run — the
 * whole reason `#95` put the time on the card is that a held item and a next
 * one read identically, and a control that hid the difference again would undo
 * it. A pause is not jumped by anything: the request lands and waits, and the
 * button says so instead of promising a start.
 */
export function RunNow({
  project,
  issue,
  holding,
  primary = true,
}: {
  project: string
  /** The issue number as GitHub numbers it, which is what `RunRequested` carries. */
  issue: string
  /**
   * What is holding this item, in one phrase, or null when nothing is.
   *
   * `queuedStanding`'s own wording, passed down rather than rebuilt here: the
   * card, `lingtai status` and this button say the same thing about the same
   * hold, which is the property `#100` cost a ticket to establish.
   */
  holding: string | null
  /**
   * Whether this is the primary. A block (card, row, panel) has at most one
   * primary, and on a queued page this is the move — there is no Approve beside
   * it.
   */
  primary?: boolean
}) {
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  if (done) return <p className="decided">{done}</p>

  return (
    <div className="decide">
      <div className="btnrow">
        <button
          className={primary ? 'btn pri' : 'btn'}
          disabled={pending}
          onClick={() => {
            setPending(true)
            setRefusal(null)
            startTransition(async () => {
              const result = await runNow({ project, issue })
              setPending(false)
              if (result.ok) {
                setDone(result.detail)
                return
              }
              // Reverted, with the server's own sentence: a result shown that
              // did not happen is worse than no result (this file's trap).
              setRefusal(result.detail)
            })
          }}
        >
          {pending ? 'asking…' : 'Run it now'}
        </button>
      </div>
      {/* Under the button rather than on it. What the click does is one fact and
          what is currently stopping the item is another, and a label that tried
          to be both would be a button whose name changes while you read it. */}
      {holding ? <p className="jumps">{holding}</p> : null}
      {refusal ? <p className="refusal">{refusal}</p> : null}
    </div>
  )
}

/**
 * The one button a waiting card on the board carries: triage's advised
 * resolution (#647, 0118 §2).
 *
 * Takes data only, because the board's page is a server component and cannot
 * call a function from here. **One click** for the three resolutions that need
 * nothing typed, through the actions the task page already uses and with the
 * card's own `waitId`, so a stale card refuses and says why. **A link** for the
 * four that need text or a plan — it writes nothing, and opens the task page at
 * that resolution's card (`Split` has none, so it lands on the triage band).
 * Never a `confirm()`: the refusal, not a dialog, is what protects a click.
 */
export function TriageMove({
  project,
  issue,
  taskId,
  waitId,
  move,
  small = false,
}: {
  project: string
  issue: number
  taskId: string
  waitId: WaitId
  /** On a waiting home card, where this is the card's one primary. */
  small?: boolean
  move: { resolution: Resolution['_tag']; onSha: string | null; note: string | null; clippedLimit?: number }
}) {
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  const label =
    move.resolution === 'Approve' && move.clippedLimit !== undefined
      ? clippedApproveCopy(move.clippedLimit).title
      : RESOLUTION_COPY[move.resolution].title

  const run = (act: () => Promise<ActionResult>) => {
    setPending(true)
    setRefusal(null)
    startTransition(async () => {
      const result = await act()
      setPending(false)
      if (result.ok) setDone(result.detail)
      else setRefusal(result.detail)
    })
  }

  let click: (() => void) | null = null
  if (move.resolution === 'FixRefusal' && move.onSha !== null) {
    const onSha = move.onSha
    click = () => run(() => continueFixingCard({ project, issue, waitId, onSha }))
  } else if (move.resolution === 'StartNewAttempt') {
    // An empty note on purpose: the requeue note is what every later attempt is
    // told, and triage's sentence is not the person's.
    click = () => run(() => requeueCard({ project, issue, note: '', waitId }))
  } else if (move.resolution === 'Approve' && move.onSha !== null) {
    const onSha = move.onSha
    click = () => run(() => approveCard({ project, issue, onSha, note: move.note ?? '', waitId }))
  }

  if (done) return <p className="decided">{done}</p>

  if (click === null) {
    const anchor = move.resolution === 'Split' ? 'triage' : `resolution-${move.resolution}`
    return (
      <div className="decide">
        <div className="btnrow">
          <Link className={small ? 'btn pri sm' : 'btn pri'} href={`${ticketPath(taskId)}#${anchor}`}>
            {label}
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="decide">
      <div className="btnrow">
        <button className={small ? 'btn pri sm' : 'btn pri'} disabled={pending} onClick={click}>
          {pending ? 'working…' : label}
        </button>
      </div>
      {refusal ? <p className="refusal">{refusal}</p> : null}
    </div>
  )
}
