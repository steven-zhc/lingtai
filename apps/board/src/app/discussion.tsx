'use client'

import type { TriageStatus, WaitReason } from '@lingtai/domain/wait'
/**
 * The discussion box, inside the decision column.
 *
 * One of the two objects the layout notes allow a frame in that column — the
 * outgoing prompt is the other — because it is a place you *do* something and
 * not a thing you read.
 *
 * **The meter, and why it is here rather than in a limit.**
 * [0033](../../../../doc/decisions-archive/0033-the-third-kind-of-agent.md) §4: a run
 * is unattended and needs a hard bound; a discussion is attended and the person
 * is the control loop. That is only true if the person can see the number, so
 * the running total sits on the box's own rule and updates as the conversation
 * goes — the task page re-renders on every append (`Follow`, in `live.tsx`), so
 * this needs no poller and no second reducer.
 *
 * **The two outputs are two buttons, and there is no third.** *Use for the next
 * run* appends `PromptEdited`, which the next claim consumes and discards; *Add
 * to the ticket* appends the sentence to the GitHub issue body, where everybody
 * can see it and every later attempt reads it (0033 §2). *Close* ends the
 * conversation with neither, which is the commonest ending there is.
 *
 * **What it cannot do is printed, not implied.** `reading` is Lingtai's own
 * sentence about what was readable, recorded on the ask before the assistant
 * said anything — so *"attempt 2 left no branch; I am reading main"* appears
 * whether or not the answer mentions it. `cannot` is the assistant's own list
 * of what a command would have been needed for, and it is shown at the same
 * weight as the answer rather than reduced into it: `#89` cost two attempts
 * because an inference was presented as a finding, and this is the page that
 * exists so that does not happen again.
 *
 * **The answer arrives as it is produced, not when the agent exits.** That is
 * the defect [0034](../../../../doc/decisions-archive/0034-the-run-log.md) opens with,
 * and it was solved for runs and not here — where the silence costs most,
 * because *a discussion is attended and the person is the loop* (0033 §4) and a
 * loop with no feedback is a person asking again and paying twice. `Thinking`
 * below follows the chat's own log while the answer is being written; see it
 * for what that trace is and is not.
 *
 * **The box has one height, and the viewport sets it** (#173). The conversation
 * scrolls in `.chatscroll` with the input box under it (#132), so however long
 * the exchange runs, the box you type in is on the screen — the room left
 * under the moves, so they and the input are on one screen together (see
 * `pairTop`). It was a fixed `24rem` while the moves sat under the pair; they are
 * above it now (#152), and the cap read the conversation through a ten-line slot
 * for nothing.
 * `Enter` asks and `Shift+Enter` is a newline — see `onAskKey`.
 *
 * **Turns, not a transcript** (#152): a bubble each, with who said it, pinned
 * to the newest line, and an answer being written grows under a caret.
 *
 * The optimistic state is `decide.tsx`'s and so is the trap: a result shown
 * that did not happen is worse than no result, so every action reverts on
 * refusal and says the server's own sentence.
 */
import { useSelectedLayoutSegments } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'

import { shownAttemptOf, type TabKey } from '@/lib/tabs'
import type { DiscussionView, StandingState } from '@/lib/task'

import { askDiscussion, concludeChat } from './actions.ts'
import { useFollowing } from './live.tsx'
import { MarkdownField } from './markdown-field.tsx'
import { useLogTail, type TailState } from './run-log.tsx'
import { useTriageDraft } from './triage-picks.tsx'

/**
 * The meter, on the box's own rule: `this conversation $0.64 · 3 messages · no limit`.
 *
 * **0033 §4 is not implemented without it, it is merely unenforced.** There is
 * no spend limit on a discussion because the person is the control loop — and a
 * person can only be the limit if the person can see the number. The heading
 * carried the boundary (*it cannot run anything*) and no cost at all, so the one
 * agent on this page with no ceiling was the one with no reading (#111).
 *
 * Three facts, in the order a person checks them: what this conversation has
 * cost, how many exchanges bought it, and that nothing will stop it. `no limit`
 * is said rather than implied, because an unstated limit reads as a limit
 * somebody else is keeping.
 *
 * `$0.00` is not printed for a conversation that has not reported a figure yet.
 * A null cost is *nobody said*, not *free* — the same reading `RunFinished`
 * gets — so a first question in flight says `asked` and waits for the number.
 */
function openMeter(open: DiscussionView): string {
  const messages = open.turns.length
  return [
    `this conversation ${open.waiting ? 'asked' : 'no figure'}`,
    `${messages} message${messages === 1 ? '' : 's'}`,
    'no limit',
  ].join(' · ')
}

/**
 * What the box's rule says when nothing is open.
 *
 * The boundary before the first question, because what it *cannot* do is the
 * thing worth knowing before asking; afterwards the ledger's own shape — how
 * many were held, and what they came to. The total joins the attempts' figures
 * in `totalsFact`, where it is counted into `$13.04` rather than sitting beside
 * it (0033 §4, #111).
 *
 * `total` is read off `spend`'s own Discussion rows, already formatted by
 * `billText` — `p/[project]/ticket/[n]/page.tsx`'s `task.totals.byPurpose.Discussion`, the
 * same figure `totalsFact` sums in (`#498`). Not `DiscussionAnswered.costUsd`
 * summed here with `?? 0`: that read a Codex discussion, which 0110 §1 says
 * always records null, as free. Null when `billHasAny` says there is nothing
 * to show — never `$0.00` for a bill with an unknown conversation in it.
 */
function closedMeter(discussions: readonly DiscussionView[], total: string | null): string {
  if (discussions.length === 0) {
    return 'reads the log, the ticket and the code — it cannot run anything'
  }
  return `${discussions.length} ${discussions.length === 1 ? 'discussion' : 'discussions'}${total === null ? '' : ` · ${total}`} · no limit`
}

const HELD: Record<NonNullable<DiscussionView['held']>, string> = {
  prompt: 'used for the next attempt',
  ticket: 'added to the ticket',
  none: 'closed',
}

/** A question this page sent, and how many turns the reducer held when it was sent. */
export interface Echo {
  question: string
  turns: number
}

/**
 * The question to echo, or null once the reducer holds it.
 *
 * **The person sees their own words land before the log does** (#172). The
 * append is what makes a question real, and it is a round trip and then a
 * re-render away; a box that shows nothing in between reads as a button that did
 * nothing, and the answer to that is to press it again. So the words are shown
 * the moment Ask is pressed, and stop being shown the moment the reducer has one
 * more turn than it had then — which is the question, arrived, in its place.
 * Not matched on its text: the same question asked twice is two turns.
 */
export function echoing(discussions: readonly DiscussionView[], echo: Echo | null): string | null {
  if (echo === null) return null
  return turnsIn(discussions) > echo.turns ? null : echo.question
}

function turnsIn(discussions: readonly DiscussionView[]): number {
  return discussions.reduce((n, d) => n + d.turns.length, 0)
}

/**
 * The sentence above a turn nothing has answered yet, for each state its trace
 * can be in.
 *
 * Separated from the follow so that **this is a value and not a connection**: a
 * test can hand it every state, where it could not hand `Thinking` an
 * `EventSource`.
 *
 * **No state here says the turn is dead, and none says to ask again.** Both were
 * tried and both were wrong. A question with no daemon to answer it is queued on
 * the log and will be answered when one starts. Telling a reader it had died sent
 * them to ask again, which buys a second agent for a question that was going to
 * be answered anyway — the exact cost #132 is about.
 *
 * **And a deleted trace is not said to be an answer.** `answerDiscussion`
 * deletes the file twice: in its `finally`, after the answer is recorded, and at
 * the *start* of a turn, to clear what a daemon killed mid-answer left behind.
 * Both look the same to a follower, and only the first has an answer behind it,
 * so the sentence claims neither — and the follower asks again (`asksAgain`), so
 * a second daemon's trace replaces this one as soon as it is opened.
 *
 * **And an open trace is not said to be work unless its writer is touching it.**
 * A daemon killed mid-answer leaves its file, and nothing removes it while the
 * item is blocked: a follower opens it, reports `reading`, and tails a file
 * nobody writes. The daemon's beacon cannot tell the two apart — a
 * `--no-conduct` daemon beats and answers nothing, and a page reads the beacon
 * once, so a daemon killed under an open page is still up on it. The file's own
 * mtime can: the daemon answering bumps it every `RUN_LOG_BEAT_MS`, and the route
 * says, while the page is open, when it stops (`writing`). False means what is
 * on screen is what a daemon wrote before it stopped. Null, before the route has
 * said, keeps the ordinary sentence rather than accusing a daemon that may be
 * writing.
 *
 * **And nothing is said to appear here once the page has stopped following the
 * log.** Every sentence but a live trace's promises the answer shows up on its
 * own, and that is the page's subscription (`Follow`) and not the trace's. With
 * `following` false the answer lands on the log and nothing re-renders, so the
 * sentence says to reload rather than to wait (#172).
 */
export function traceSays(state: TailState, lines: number, writing: boolean | null = null, following = true): string {
  if (!following && state !== 'reading') {
    return (
      'this page stopped following the log, so the answer will not appear here on its own — reload to see it. ' +
      'The question is on the log, and asking again would buy a second one'
    )
  }
  switch (state) {
    case 'reading':
      if (writing === false) {
        return (
          'nothing is writing this trace, so nothing is answering this now · what is here is what a daemon wrote ' +
          'before it stopped. The question is answered when a conducting daemon starts, and asking again would buy a second one'
        )
      }
      return lines === 0
        ? 'the daemon has started on this — nothing written yet'
        : `answering · ${lines} line${lines === 1 ? '' : 's'} so far`
    case 'queued':
      return (
        'no daemon has started on this yet. The question is on the log and is answered ' +
        'when one runs; the answer appears here when it lands, and asking again would buy a second one'
      )
    case 'removed':
    case 'landed':
    case 'did not land':
      // The trace ended. That is an answer being recorded, or a daemon starting
      // this turn over after one died — and this page cannot tell which, so it
      // says what it is doing about both.
      return (
        'the trace this page was following has ended · the answer appears here when it is ' +
        'recorded, and if a daemon starts this turn over its trace appears here instead'
      )
    case 'trouble':
    case 'gone':
      // The trace's follow failed, not the turn and not the page's. The answer
      // re-renders the page when it is appended whether or not anything here is
      // tailing the trace; a page that stopped following is handled above.
      return 'this page stopped following the answer as it is written — it still appears here when it lands; reload to follow it again'
    case 'off':
    case 'waiting':
      return 'waiting for the daemon to answer'
  }
}

/**
 * What the box shows for a turn nothing has answered yet — the sentence, and the
 * trace under it once there is one.
 *
 * `data-trace` is the state the sentence was chosen from, on the element, so
 * what the box is following is a fact of the page and not only of its words.
 */
export function Trace({
  lines,
  state,
  writing = null,
  following = true,
}: {
  lines: readonly string[]
  state: TailState
  /** Whether the file's writer is still touching it, as the route last said. See `traceSays`. */
  writing?: boolean | null
  /** Whether the page still re-renders on append. See `traceSays`. */
  following?: boolean
}) {
  const tail = useRef<HTMLDivElement | null>(null)

  // Pinned to the bottom of its own scroller, which is where the newest line
  // is. The box's height is `.chat`'s and does not grow with this — a pane that
  // grew with its content would have pushed the moves off the screen when they
  // sat under it, and still pushes the input box.
  useEffect(() => {
    tail.current?.scrollTo({ top: tail.current.scrollHeight })
  }, [lines])

  // **The answer grows under a caret** (#152), and only while something could
  // be writing it: a trace nobody is touching (`writing === false`) or one that
  // has ended is not a cursor, and a blinking one there would say *answering*
  // over a sentence that says it is not.
  const caret = state === 'reading' && writing !== false

  return (
    <>
      <p className="chatwait" data-trace={state}>
        {traceSays(state, lines.length, writing, following)}
      </p>
      {lines.length > 0 ? (
        <div className="chattrace" ref={tail}>
          {/* Never markdown and never a paragraph: it is a log (design §6). */}
          <pre className="hdoctext">
            {lines.join('\n')}
            {caret ? <span className="caret" aria-hidden="true" /> : null}
          </pre>
        </div>
      ) : caret ? (
        <span className="caret" aria-hidden="true" />
      ) : null}
    </>
  )
}

/**
 * The answer, while it is being produced.
 *
 * **The defect [0034](../../../../doc/decisions-archive/0034-the-run-log.md) opens with,
 * solved for runs and not for discussions** — *the agent produces nothing until
 * it exits* — and a discussion is where the silence costs most: a run is
 * unattended and needs a hard bound, *a discussion is attended and the person is
 * the loop* (0033 §4). The person was the loop and the loop had no feedback, so
 * an assistant thinking for sixty seconds was indistinguishable from one that
 * had died, and the answer was to ask again and pay twice (#132).
 *
 * The mechanism is 0034's and it is unchanged: the daemon writes the turn's
 * trace to a file named for the `chatId`, and this follows it over the route the
 * ledger's run logs already use. Nothing new is in the log, and the one thing
 * new on the wire is `writer` — whether the file is still being touched.
 *
 * **It is a trace and never the answer** (0034 §8). The answer is
 * `DiscussionAnswered` — with its cost, its `read` list and its proposal — and
 * when that lands the page re-renders and this is gone. What is on screen here
 * settles nothing; it says the thing is alive.
 *
 * `awaited`, because the file is *coming*: the board appended the question a
 * moment ago and the daemon has not opened the file yet. A 404 here means not
 * yet, where on a landed attempt it means never — and it is asked about again,
 * less often each time, for as long as the turn is on screen, because a
 * question asked with no daemon running is still going to be answered
 * (`againAfter`).
 *
 * **One per chat, on the oldest unanswered turn.** The file is the chat's and
 * `answerOutstanding` answers a chat's turns one at a time, oldest first, so the
 * trace on disk is always that turn's. A follow-up asked while the first is
 * still being answered does not follow it — it would open the same file and
 * print the first question's trace under the second, called live.
 */
function Thinking({ chatId }: { chatId: string }) {
  const { lines, state, writing } = useLogTail(chatId, true, true)
  const following = useFollowing()
  return <Trace lines={lines} state={state} writing={writing} following={following} />
}

/**
 * A question this page has sent and the reducer does not hold yet. See `echoing`.
 *
 * Says where it is and nothing else: *asking* while the append is in flight,
 * *on the log* once it has returned. What happens to it after that is the
 * turn's own trace, which replaces this the moment the page re-renders — and
 * when the page has stopped following the log that moment never comes, so it
 * says to reload instead of to wait.
 */
export function Echoed({ question, busy, following = true }: { question: string; busy: boolean; following?: boolean }) {
  return (
    <div className="chatturn" data-echo="">
      <div className="bubble asked">
        <p className="chatwho">you</p>
        <p className="chatq">{question}</p>
      </div>
      <p className="chatwait">
        {busy
          ? 'asking…'
          : following
            ? 'on the log · waiting for the daemon to answer'
            : 'on the log · this page stopped following it — reload to see the answer'}
      </p>
    </div>
  )
}

/**
 * Whether a key in the input box asks, shared with the Ask button (#173).
 *
 * `Enter` asks and `Shift+Enter` is a newline — and `Enter` answers to exactly
 * the guard the button's `disabled` does, because **the failure here costs
 * money**: while `asking…` the reducer does not have the conversation yet, so
 * `open` is null and an `askDiscussion` without a `chatId` opens a second
 * discussion and buys a second agent. An `Enter` that finishes an IME
 * composition is the composition's, not a question — and Safari says so only
 * by `keyCode` 229, firing that keydown with `isComposing` already false, so
 * both are read.
 */
export function canAsk(busy: boolean, question: string): boolean {
  return !busy && question.trim() !== ''
}

/** The pair's top edge on the page rather than in the window, so scrolling does not move it. */
export function pairTop(rectTop: number, scrollY: number): number {
  return Math.round(rectTop + scrollY)
}

export function onAskKey(
  event: {
    key: string
    shiftKey: boolean
    isComposing?: boolean
    keyCode?: number
    preventDefault: () => void
  },
  busy: boolean,
  question: string,
  ask: () => void,
): void {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return
  // Never a newline, whether or not it asks: a busy box that took the Enter as
  // text would send it with the next question.
  event.preventDefault()
  if (canAsk(busy, question)) ask()
}

/** Only facts about the current wait belong above the conversation. */
export function discussionContext(
  reason: WaitReason | null,
  status: TriageStatus | null,
): {
  state: string
  label: string
  detail: string | null
} {
  if (reason === null) return { state: 'other', label: 'Ask about this ticket', detail: null }
  if (reason._tag === 'OwnQuestion')
    return { state: 'question', label: 'Ask the code before you answer the question', detail: null }
  if (status === null || status._tag === 'NotDeclared')
    return { state: 'no-triage', label: 'No triage analysis for this decision', detail: null }
  if (status._tag === 'NotNeeded')
    return { state: 'not-needed', label: 'Triage is not needed for this decision', detail: null }
  if (status._tag === 'Queued')
    return { state: 'pending', label: 'Triage is queued', detail: 'Ask now; your question is answered after triage.' }
  if (status._tag === 'Running')
    return {
      state: 'running',
      label: 'Triage is analysing this decision',
      detail: 'Ask now; your question is answered after triage.',
    }
  if (status._tag === 'Interrupted')
    return {
      state: 'interrupted',
      label: 'Triage was interrupted',
      detail: 'Triage has not finished on this decision.',
    }
  if (status.result._tag === 'TriageFailed')
    return { state: 'failed', label: 'No analysis to start from', detail: status.result.why }
  // `advised` is the chat's style name for a triage that has something to say; only an old row advised a move.
  if (status.result._tag === 'TriageAnswered')
    return { state: 'advised', label: 'Triage read the cause', detail: status.result.summary }
  return { state: 'advised', label: 'Triage advised a move', detail: status.result.summary }
}

/**
 * The example question in the empty box: about the attempt the stepper shows, and naming only an attempt that
 * exists (0118 §2). `shown` is null when there is none, or the URL names one that does not exist (#1656).
 */
export function askPlaceholder(shown: number | null): string {
  return shown === null ? 'ask about this ticket…' : `ask about attempt ${shown}…`
}

/** The attempt a new question carries: a chat already open keeps its own, else the one the stepper shows (#1656). */
export function questionAttempt(open: { attempt: number | null } | null, shown: number | null): number | null {
  return open === null ? shown : open.attempt
}

export function Discussion({
  taskId,
  state,
  attemptsShown,
  fallback,
  reason = null,
  triageStatus = null,
  discussions,
  discussionTotal = null,
  quiet = false,
  revealed = true,
  results = null,
}: {
  taskId: string
  /** The state the page is in; the example question follows it. */
  state: StandingState
  /** The attempts the record has, so the one the URL names can be checked against them. */
  attemptsShown: number[]
  /** The attempt the bare page opens on; the stepper's own fallback. */
  fallback: TabKey | null
  /** The attempt the Use cases view shows, or null where no attempt has results (#1961). */
  results?: number | null
  reason?: WaitReason | null
  triageStatus?: TriageStatus | null
  discussions: DiscussionView[]
  /**
   * What every closed conversation on this ticket came to, already formatted
   * by `billText` — `spend`'s own Discussion rows, read server-side so this
   * client component never has to import `@lingtai/projector` to compute it.
   * Null when there is nothing to show, the same `billHasAny` question every
   * other reader asks.
   */
  discussionTotal?: string | null
  /**
   * No brass in the box. Brass is *a person is being waited on*, and while an
   * item is running nobody is, so on that page Ask and a proposal's buttons are
   * ordinary buttons (#152). They still work; nothing is asking you to press
   * them.
   */
  quiet?: boolean
  /**
   * Whether the box is drawn (#1620). It is always mounted and only its `hidden`
   * attribute changes, so an unsent question survives the answer and the first
   * event, and `.chat` stays a direct child of `.spair`. A promise starts hidden
   * and never suspends.
   */
  revealed?: boolean | Promise<boolean>
}) {
  const [answered, setAnswered] = useState(false)
  useEffect(() => {
    if (typeof revealed === 'boolean') return
    let live = true
    void revealed.then((v) => {
      if (live) setAnswered(v)
    })
    return () => {
      live = false
    }
  }, [revealed])
  const visible = typeof revealed === 'boolean' ? revealed : answered
  // The waiting page (`state === 'blocked'`) draws Ask as a secondary: the decision block there is the moves above it.
  const pri = quiet || state === 'blocked' ? 'btn' : 'btn pri'
  const [question, setQuestion] = useState('')
  const [refusal, setRefusal] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [echo, setEcho] = useState<Echo | null>(null)
  const [expanded, setExpanded] = useState(false)
  const following = useFollowing()
  // Under a wait whose recommended resolution writes text, an answer is added to
  // that resolution's draft instead of being written to the ticket (#574).
  const target = useTriageDraft()
  const [, startTransition] = useTransition()
  const conversation = useRef<HTMLDivElement | null>(null)

  // The one still going, if any. A second conversation is opened by asking a
  // question when there is none open, which is why there is no New button: the
  // box is the New button.
  const open = discussions.find((d) => d.held === null) ?? null
  // The attempt the stepper shows, read where the stepper reads it: the layout does not re-render on a soft
  // navigation, so the child segment is known only here on the client (#1656). Null outside a router.
  const asking = shownAttemptOf(useSelectedLayoutSegments(), attemptsShown, fallback, results)
  const echoed = echoing(discussions, echo)
  const context = discussionContext(reason, triageStatus)
  const compact = !expanded && question === '' && open === null && echoed === null && reason?._tag === 'SignoffRequired'
  const entry = !compact && open === null && turnsIn(discussions) === 0 && echoed === null

  /**
   * The reply is at the bottom of its own scroller, and that is where the box
   * stays: every append re-renders the page, so a turn arriving scrolls to
   * itself rather than waiting to be scrolled to (#132).
   *
   * **Which page is the fact that matters.** `/` re-renders on append because it
   * mounts `Live`, and `/p/<project>/ticket/<n>` — the only page this pane is on — because
   * its route mounts `Follow`; both are in `live.tsx`. This comment used to say
   * *the board*, which was true of `/` and false here, and every reader after it
   * believed the task page was subscribed when it was not: a question, the
   * trace's sentence and the answer each waited for a reload (#172).
   *
   * **Keyed on what the scroller holds, not on how many turns there are.** The
   * count does not change when an *answer* lands — the turn was already there,
   * asked and unanswered — and that is the one moment the content grows, and the
   * moment the reader is waiting for. So the key is every fact this pane renders
   * off: which chats, how many turns each, which of them are answered, and
   * whether a chat has been concluded.
   *
   * The live trace inside a turn is not in here: it is client state this reduce
   * never sees, and it has its own bounded scroller (`.chattrace`) that pins
   * itself. What it *does* change is this pane's height — a trace box mounting
   * under an unanswered turn grows the turn by up to 9rem — and that is the
   * observer below.
   */
  const shown =
    discussions
      .map((d) => `${d.chatId}:${d.turns.length}:${d.turns.filter((t) => t.answer !== null).length}:${d.held ?? ''}`)
      .join('|') + (echoed === null ? '' : '|echo')
  /** Whether the reader is at the end, so growth follows them and never pulls them back. */
  const atEnd = useRef(true)
  useEffect(() => {
    const pane = conversation.current
    if (!pane) return
    pane.scrollTo({ top: pane.scrollHeight })
    atEnd.current = true

    // **Growth the key cannot see** (#132): the trace mounting under a turn, and
    // its box growing to its bound. Watched on the chats themselves, because a
    // scroller's own box does not change size when its content does. Only while
    // the reader is at the end — somebody who scrolled up to reread is left
    // where they are.
    if (typeof ResizeObserver === 'undefined') return
    const follow = new ResizeObserver(() => {
      if (atEnd.current) pane.scrollTo({ top: pane.scrollHeight })
    })
    for (const child of Array.from(pane.children)) follow.observe(child)
    return () => follow.disconnect()
  }, [shown, compact])

  /**
   * Where the pair starts, handed to `.spair` as `--pair-top` (#173). The pair
   * sits under the bar, the state, the subject, the why and the moves, so a row
   * as tall as the viewport would put this box's input under the reducer and the
   * moves above it off the top the moment you scrolled to type. The row is the
   * room *under* the moves instead, and CSS alone cannot know how tall they are.
   * Measured again when anything on the page changes size.
   */
  const root = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const pair = root.current?.closest<HTMLElement>('.spair')
    if (!pair) return
    const measure = () =>
      pair.style.setProperty('--pair-top', `${pairTop(pair.getBoundingClientRect().top, window.scrollY)}px`)
    measure()
    window.addEventListener('resize', measure)
    const page = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    page?.observe(document.body)
    return () => {
      window.removeEventListener('resize', measure)
      page?.disconnect()
    }
  }, [])

  const run = (action: () => Promise<{ ok: boolean; detail: string }>) => {
    setBusy(true)
    setRefusal(null)
    startTransition(async () => {
      const result = await action()
      setBusy(false)
      if (result.ok) {
        setQuestion('')
        return
      }
      // A refused ask did not happen, so its words come back off the pane.
      setEcho(null)
      setRefusal(result.detail)
    })
  }

  const ask = () => {
    setEcho({ question, turns: turnsIn(discussions) })
    run(() =>
      askDiscussion({
        taskId,
        attempt: questionAttempt(open, asking),
        question,
        ...(open === null ? {} : { chatId: open.chatId }),
      }),
    )
  }

  return (
    <div
      ref={root}
      hidden={!visible}
      className={`chat${quiet ? ' quiet' : ''}${compact ? ' compact' : ''}${entry ? ' entry' : ''}`}
      data-context={context.state}
    >
      {compact ? (
        <button className="chatentry" type="button" onClick={() => setExpanded(true)}>
          <span aria-hidden="true">+</span> Discussion <small>· ask about this decision</small>
        </button>
      ) : (
        <>
          <p className="chathead">
            <span className="chatname">discussion</span>
            {/* Live without a poller: every append re-renders this page
            (`Follow`, in `live.tsx`), so the figure on screen is the figure on
            the log. */}
            <span className="chatfact">
              {open === null ? closedMeter(discussions, discussionTotal) : openMeter(open)}
            </span>
          </p>
          {reason !== null ? (
            <div className="chatcontext">
              <p>{context.label}</p>
              {context.detail ? <p className="chatcontextdetail">{context.detail}</p> : null}
            </div>
          ) : null}

          {/* The conversation, in its own scroller. The box has one height and this
          is the part of it that grows, so a long exchange scrolls here instead
          of moving the input box under it (#132). */}
          <div
            className="chatscroll"
            ref={conversation}
            onScroll={(event) => {
              const pane = event.currentTarget
              // A pixel of slack: fractional scroll positions never reach exactly.
              atEnd.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight <= 1
            }}
          >
            {discussions.map((d) => (
              <div key={d.chatId} className={d.held === null ? 'chatlog' : 'chatlog done'}>
                {d.turns.map((t, i) => (
                  <div key={t.at} className="chatturn">
                    {/* **Turns, not a transcript** (#152): who said it, and a bubble
                  each. The question is the person's and the answer is the
                  assistant's, and a reader scanning up the pane reads the
                  authors before the words. */}
                    <div className="bubble asked">
                      <p className="chatwho">{t.by}</p>
                      <p className="chatq">{t.question}</p>
                    </div>

                    {/* Lingtai's sentence, not the assistant's, and shown before the
                  answer for that reason — between the two bubbles, in neither.
                  An attempt that left no branch is a fact about what was read;
                  leaving it to the answer to mention is exactly what killed
                  #89's repair. */}
                    {t.reading.length > 0 ? (
                      <ul className="chatreading">
                        {t.reading.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    ) : null}

                    <div className="bubble answer">
                      <p className="chatwho">assistant</p>
                      {t.answer === null ? (
                        // Only the turn being answered follows the chat's trace; see
                        // `Thinking`. A later one waits its turn, and says so.
                        i === d.turns.findIndex((u) => u.answer === null) ? (
                          <Thinking chatId={d.chatId} />
                        ) : (
                          <p className="chatwait" data-trace="behind">
                            asked after the question above · answered once that one is, and its trace appears here then
                          </p>
                        )
                      ) : (
                        <>
                          {t.answer.failure ? <p className="chatfail">{t.answer.failure}</p> : null}
                          {/* Raw. An answer is a log's document by `markdown.tsx`'s
                      rule — nobody wrote it in a box that says markdown — and
                      the default there is never rendered. */}
                          {t.answer.text ? <p className="chata">{t.answer.text}</p> : null}

                          {t.answer.cannot.length > 0 ? (
                            <ul className="chatcannot">
                              {t.answer.cannot.map((line) => (
                                <li key={line}>{line}</li>
                              ))}
                            </ul>
                          ) : null}

                          <p className="chatmeta">
                            {t.answer.read.length > 0 ? (
                              <span className="chatread" title={t.answer.read.join('\n')}>
                                read {t.answer.read.length} file(s)
                              </span>
                            ) : (
                              <span className="chatread">read no files</span>
                            )}
                          </p>

                          {/* The proposal, and the two places it can go. Nothing is
                      written until one of these is clicked — the assistant
                      proposes, a person decides (0033 §2). */}
                          {t.answer.proposal && d.held === null ? (
                            <div className="chatprop">
                              <p className="chatpropkind">
                                {t.answer.proposal.kind === 'prompt'
                                  ? 'proposed for the next attempt'
                                  : 'proposed for the ticket'}
                              </p>
                              <p className="chatproptext">{t.answer.proposal.text}</p>
                              <div className="btnrow">
                                <button
                                  className={t.answer.proposal.kind === 'prompt' ? pri : 'btn'}
                                  disabled={busy}
                                  onClick={() =>
                                    run(() =>
                                      concludeChat({
                                        taskId,
                                        chatId: d.chatId,
                                        outcome: 'prompt',
                                        text: t.answer?.proposal?.text ?? '',
                                      }),
                                    )
                                  }
                                >
                                  Use for the next attempt
                                </button>
                                {target?.target != null ? (
                                  <button
                                    className={t.answer.proposal.kind === 'ticket' ? pri : 'btn'}
                                    onClick={() => target.add(t.answer?.proposal?.text ?? '')}
                                  >
                                    Add to this decision
                                  </button>
                                ) : (
                                  <button
                                    className={t.answer.proposal.kind === 'ticket' ? pri : 'btn'}
                                    disabled={busy}
                                    onClick={() =>
                                      run(() =>
                                        concludeChat({
                                          taskId,
                                          chatId: d.chatId,
                                          outcome: 'ticket',
                                          text: t.answer?.proposal?.text ?? '',
                                        }),
                                      )
                                    }
                                  >
                                    Add to the ticket
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : null}
                          {/* A concluded discussion has no proposal block, and its answer
                      is still the person's to add. */}
                          {target?.target != null &&
                          (t.answer.proposal ? d.held !== null : true) &&
                          (t.answer.proposal?.text || t.answer.text) ? (
                            <div className="btnrow">
                              <button
                                className="btn"
                                onClick={() => target.add(t.answer?.proposal?.text || t.answer?.text || '')}
                              >
                                Add to this decision
                              </button>
                            </div>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>
                ))}

                {/* A follow-up, echoed in the conversation it continues. */}
                {echoed !== null && d.chatId === open?.chatId ? (
                  <Echoed question={echoed} busy={busy} following={following} />
                ) : null}

                {d.held !== null ? <p className="chatheld">{HELD[d.held]}</p> : null}
              </div>
            ))}
            {/* A first question opens a conversation the reducer does not have yet. */}
            {echoed !== null && open === null ? (
              <div className="chatlog">
                <Echoed question={echoed} busy={busy} following={following} />
              </div>
            ) : null}
          </div>

          <div className="chatask">
            {/* Grows with what is typed, to the bound `.chatask .cm-scroller` sets, and then scrolls in itself —
                so a long question takes room from the conversation only up to a point (#173). */}
            <MarkdownField
              rows={2}
              value={question}
              onChange={setQuestion}
              onKeyDown={(e) =>
                onAskKey(
                  {
                    key: e.key,
                    shiftKey: e.shiftKey,
                    isComposing: e.isComposing,
                    keyCode: e.keyCode,
                    preventDefault: () => e.preventDefault(),
                  },
                  busy,
                  question,
                  ask,
                )
              }
              placeholder={open === null ? askPlaceholder(asking) : 'ask a follow-up'}
            />
            {open === null && asking !== null ? <p className="chatheld">follows the stepper</p> : null}
            <div className="btnrow">
              <button className={pri} disabled={!canAsk(busy, question)} onClick={ask}>
                {busy ? 'asking…' : 'Ask'}
              </button>
              {/* Closing with neither artefact is an ending and not an absence: a
              question answered that needed nothing written down is the
              commonest discussion there is, and the log says so. */}
              {open !== null && !open.waiting ? (
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => run(() => concludeChat({ taskId, chatId: open.chatId, outcome: 'none', text: '' }))}
                >
                  Close
                </button>
              ) : null}
            </div>
          </div>

          {refusal ? <p className="refusal">{refusal}</p> : null}
        </>
      )}
    </div>
  )
}
