import { inWords } from '@lingtai/conductor/queue'
import { formatTurns } from '@lingtai/recipe/duration'
import type { CSSProperties } from 'react'

import {
  elapsed,
  RAIL_STEPS,
  stepOf,
  type AttemptProgress,
  type RoutedLine,
  type StepProgress,
  type StepState,
} from '@/lib/progress'
import type { PlanView } from '@/lib/queued'

/**
 * The nine steps of the line as a sequence, on every surface that draws one; the router is drawn under the step
 * it left (0103 §1), never as a segment.
 *
 * **Two surfaces, one file.** The board's running and waiting cards draw
 * `Rail`, its landed rows draw `Segs` bare, and the task page draws both: the
 * rail at rank 2 of a running item, and the segments under every attempt in
 * the record (#189). They were the board's alone, and the task page listed the
 * points off `task.ts`'s own reduce — which had no `running` and no `never-ran`,
 * so it printed `N pending` for the two states `progress.ts` exists to tell
 * apart. Lifted rather than copied, because a copy is the second reduce again.
 *
 * Both read `progressOf` and nothing else ([the-card.md](../../../../doc/design/the-card.md)).
 */
/**
 * Where a point got to, as one class on one cell.
 *
 * **Not the card's pill vocabulary, and that is the point.** `pill pass` green
 * meant *a gate action passed* in the counters above and *this point passed* in
 * the row below, six tones doing two jobs, and a reader had to know which list
 * they were in before the colour meant anything
 * ([the-card.md](../../../../doc/design/the-card.md)). These are the sequence's
 * own, and nothing else on the card wears them.
 *
 * Three of the seven look empty and mean different things, so shape carries
 * what colour cannot: `pending` is a flat rule, `skipped` is a dashed outline
 * with no fill, and `never-ran` is hatched in the fail colour. A bar that drew
 * all ten steps with only "filled means done" would render the second of
 * those as the first, which is precisely the failure 0016 §4 names.
 */
const CELL_TONE: Record<StepState, string> = {
  passed: 't-pass',
  failed: 't-fail',
  running: 't-run',
  // A person's word standing in for a gate, and never the green one: an
  // override of a red build must not look like a build that went green.
  waived: 't-waived',
  // Hatched, in the fail colour and with no verdict behind it — the one mark
  // that breaks the rhythm, because it is the one state that is our bug.
  'never-ran': 't-never',
  // The same hatch, because it is the same thing to a reader of a bar: a point
  // that was configured, was reached, and judged nothing. What separates the
  // two is *whose* fault and *what to do*, which is a sentence and not a tone —
  // so it is on the segment's title and on the card, not in a sixth colour.
  'did-not-finish': 't-never',
  // **The same hatch in the held colour, and not the fail one** (`#296`). It was
  // `did-not-finish` until *asked* was its own ending, so a step waiting for an
  // answer wore the mark that means *our bug*. The hatch is kept because the fact
  // it carries is the one `never-ran` and `did-not-finish` carry too — nothing
  // judged this diff here — and the colour is the one `waived` wears, because
  // what is standing in for a verdict is a person either way.
  asked: 't-asked',
  pending: 't-pending',
  skipped: 't-skipped',
}

/**
 * Which of the five weights a point's name carries.
 *
 * `off` is the one doing work no colour can. *Nothing configured* and *not
 * reached yet* are both grey, so the difference between them has to survive
 * being grey: it is italic.
 *
 * `held` is the newest and it is `bad`'s opposite number (`#296`): a step that
 * stopped and asked is the one non-pass that is nothing going wrong, so the fail
 * colour over its name would say the thing the ending exists to stop saying.
 */
function labelTone(p: StepProgress, at: string | null): string {
  if (p.actions.length === 0) return 'l-off'
  if (p.state === 'failed' || p.state === 'never-ran' || p.state === 'did-not-finish') return 'l-bad'
  if (p.state === 'asked') return 'l-held'
  if (p.state === 'running' || p.step === at) return 'l-at'
  return 'l-done'
}

/**
 * Steps where `asked` is always a person's hold: a `signoff` reduces to `asked` (`attempt.ts` `verdictOf`)
 * and only `humanPlugin.at` (`proposed`) and the conductor's own hold (`proposed`, `merge`) write one.
 */
const HELD_FOR_A_PERSON: readonly string[] = ['proposed', 'merge']

/** The rule of `wait-words.ts`'s `said`: one line, trimmed, `n - 1` characters then an ellipsis. */
function clip(text: string, n: number): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

/** What a segment says on hover: what was configured there, and what came of it. */
export function segTitle(p: StepProgress): string {
  if (p.actions.length === 0) return `${p.step}: nothing configured, so nothing runs`
  if (p.state === 'never-ran') {
    const ran = p.actions.filter((a) => a.name !== '' && a.judge === undefined && p.planned.includes(a.name))
    return `${p.step}: ${(ran.length > 0 ? ran.map((a) => a.name) : p.planned).join(', ')} — configured and did not run, which is Lingtai's bug (0016 §4)`
  }
  if (p.state === 'did-not-finish') {
    return `${p.step}: ${p.planned.join(', ')} — its agent started and produced no verdict (0057)`
  }
  if (p.state === 'asked' && HELD_FOR_A_PERSON.includes(p.step)) {
    const q = p.actions.find((a) => a.state === 'asked' && a.question !== undefined)?.question
    return q === undefined ? `${p.step}: held for you` : `${p.step}: held for you — ${clip(q, 120)}`
  }
  if (p.state === 'asked') {
    return `${p.step}: ${p.planned.join(', ')} — its agent stopped and asked something (0058 §3c)`
  }
  const named = p.actions.filter((a) => a.name !== '')
  // A `judge:` whose reason did not come up is not a fault and not an action that did not run (#1546).
  const said = (a: (typeof named)[number]): string =>
    a.judge !== undefined && a.state === 'skipped'
      ? `${a.name} — a judge for "${a.judge.when}", not consulted: nothing came up for it`
      : `${a.name} ${a.state}`
  const verdicts = named.map(said).join(named.some((a) => a.judge !== undefined && a.state === 'skipped') ? '; ' : ', ')
  if (p.state === 'running') return `${p.step}: running${verdicts === '' ? '' : ` — ${verdicts}`}`
  return `${p.step}: ${verdicts}`
}

/** The words of one routing line, under the step the attempt left. */
const ROUTE_WORDS: Record<RoutedLine['form'], (r: RoutedLine) => string> = {
  back: (r) => `↩ ${r.to}`,
  on: () => '→ go on',
  person: () => '● waiting on you',
  'new-attempt': () => '↺ new attempt',
}

/**
 * The nine steps of the line, in pass order, as a bar. `proposed` is the router and is drawn as the line under
 * the step the attempt left (`routed`), not as a segment; it stays in the step list below the rail.
 *
 * **All nine, always.** A step that is merely omitted is indistinguishable
 * from one that was configured and silently did not run, and only the second of
 * those is Lingtai's bug (0016 §4). It was all *five*, always, until the
 * vocabulary widened (0058 §3); the rule did not change and the number it
 * ranges over did — which is what
 * [0061](../../../../doc/decisions-archive/0061-the-recipe-is-the-pipeline.md) §5 says
 * in as many words: *the resolved recipe may not omit a step, and the board
 * draws all ten.*
 *
 * **The mark is the guarantee; the word beside it is a convenience.** Ten
 * labels need more than a lane may give a card, so `.slab` cuts a word with an
 * ellipsis on a whole character — the full name where it fits, otherwise whole
 * characters and `…` — and the segment they sit under is not cut, nor is the
 * `title` on it, which starts with the step's name. At the narrowest lane two
 * labels may read the same (`pr…`); position and `title` tell them apart.
 * That trade is the right way round: omitting a segment
 * loses the distinction 0016 §4 exists for, and clipping a word loses the
 * characters a reader can get back by hovering. **None** of the ten is `skipped`
 * on every card any more, and the dashed outline it was for now means only what a
 * recipe left empty — which is the distinction 0016 §4 wanted and is what a rail
 * that drew only the declared ones would still hide. It was six until 2026-09-27,
 * when `build` and `review` were opened to a plugin each; then `merge` (`#270`),
 * `proposed`'s judge (`#277`), `claim` (`#269`), `design` (`#265`) and
 * `implement` (`#266`) followed, and `step-matrix.test.ts`'s `unimplemented` is
 * `[]`. The same count is in `progress.ts`, and **this copy has now been wrong
 * twice in one night** — nothing derives the number, so it is a sentence to check
 * against that assertion rather than a fact the code keeps. A step opened without
 * touching this line leaves it false and nothing fails.
 *
 * **One cell per step.** Each step is a single cell toned by its own state; the
 * verdict of each action in it is in the cell's title. A step the recipe left
 * empty draws a dashed cell — it keeps its place in the sequence without
 * claiming anything happened in it.
 */
export function Segs({
  steps,
  at,
  labels,
  times,
  routed = null,
}: {
  steps: readonly StepProgress[]
  /** The attempt's latest routing decision, drawn under the step it left. */
  routed?: RoutedLine | null
  /** How long a finished step took, printed under its name. Only the live task page hands it in. */
  times?: Partial<Record<string, string>>
  at: string | null
  /**
   * Off on a landed row, which is one line by #81's decision and has no room
   * for ten names — it had none for five. The row's rail is scanned for the one
   * mark that is wrong — the hatch — and the title on each segment says the rest.
   */
  labels: boolean
}) {
  // The held sentence of a sign-off declared at `proposed:` is said on the segment it is drawn under.
  const router = steps.find((p) => p.step === 'proposed')
  const title = (p: StepProgress): string => {
    if (routed === null || routed.under !== p.step) return segTitle(p)
    const hold = routed.form === 'person' && router?.state === 'asked' ? ` — ${segTitle(router)}` : ''
    return `${segTitle(p)} — ${ROUTE_WORDS[routed.form](routed)}: ${routed.title}${hold}`
  }
  return (
    <ol className="segs">
      {steps
        .filter((p) => RAIL_STEPS.includes(p.step))
        .map((p) => (
          <li key={p.step} className={`seg s-${p.state}`} title={title(p)}>
            <span className="sbar">
              <span className={`scell ${CELL_TONE[p.state]}`} />
            </span>
            {labels ? <span className={`slab ${labelTone(p, at)}`}>{p.step}</span> : null}
            {labels && routed !== null && routed.under === p.step ? (
              <span className={`sroute mono r-${routed.form}`}>{ROUTE_WORDS[routed.form](routed)}</span>
            ) : null}
            {labels && p.step !== at && times?.[p.step] !== undefined ? (
              <span className="stime mono">{times[p.step]}</span>
            ) : null}
          </li>
        ))}
    </ol>
  )
}

/**
 * What stopped this run, named as the action it was.
 *
 * A refusal clears the live phase, so a run with a red segment and nothing in
 * flight is stopped on it rather than *between* two points. In point order,
 * because the first refusal is the one that stopped it.
 *
 * **Only where nothing is in flight, and a bought round is in flight.** The
 * pipeline stops at the first refusal (0041 §4) and then, here, ordinarily buys
 * a round to answer it: `rounds: 3`, an agent patching the diff, and the card
 * still `running`. `progressOf` names that phase for exactly this reason — a
 * refusal being answered is not a refusal waiting for a person, and this
 * function cannot tell them apart on its own.
 *
 * **`step:action`, and the qualifier is not decoration.** This read `build
 * refused` while the bar had five segments and none of them was called
 * `build`. It has ten now, and `build` and `review` — the two action names this
 * repository configures at `proposed` — are *also* two of the labels, drawn
 * grey and dashed because no pipeline is constructed at them. An operator
 * reading `build refused` looked for the `build` label, found it empty, and
 * either disbelieved the sentence or went hunting a failure at a step that
 * cannot have one. The live line above may still drop the step, because its
 * own label is lit and eight columns of highlight say which; a refusal lights
 * nothing, so it says the pair.
 */
function refusedAt(steps: readonly StepProgress[]): string | null {
  for (const p of steps) {
    const bad = p.actions.find((a) => a.state === 'failed')
    if (bad) return `${p.step}:${bad.name}`
    // A step that failed with no action naming it is already a step name, and
    // qualifying it with itself would read `proposed:proposed`.
    if (p.state === 'failed') return p.step
  }
  return null
}

/**
 * Where the run has got to, and what it is doing this second.
 *
 * **A sequence drawn as one, which it was not.** The steps were a wrapped
 * row of equal pills — a set — and a set loses the one thing a sequence has:
 * that it runs one way, and one of its members is *here*
 * ([the-card.md](../../../../doc/design/the-card.md), #170). Anything added to
 * this card that has an order gets a form that shows the order; anything that
 * does not stays a pill. `attempt` and `restart` are the other sequence, and
 * they are one object above for that reason.
 *
 * **The point name is said once.** The line used to read `proposed:build 42s /
 * 20m`; the highlighted label already says `proposed`, so the sentence is the
 * action and its bound and nothing else. A phase that names no point — the
 * agent, a bought round — is printed whole, which is `stepOf`'s whole job.
 *
 * **The sentence has four readings and the lane settles three of them.** What
 * is running, what refused, a run in flight between two points, and a run that
 * is not in flight at all. The last two look identical on this stream — no
 * phase, no refusal — and only one of them is *between* anything; the thing
 * holding the other is not on the run's stream to be found, because the merge
 * lane appends `IntegrationRefused` to its own and the card gets the note. And
 * the second is only ever true off the running lane: a refusal a pass is still
 * working through is not a refusal anybody has been handed.
 *
 * The clock is the server's, read at render. That is exactly as current as
 * everything else on the page: an append re-renders the route (`live.tsx`), and
 * a run appends steadily enough that this moves on its own.
 */
export function Rail({
  progress,
  live,
  held = null,
  line = true,
  plan,
  times,
}: {
  /** Null on a ticket that has never run: the segments are then the plan's. */
  progress: AttemptProgress | null
  /**
   * Whether the run is in flight — the lane's word, as it is for the elapsed
   * pill above, and never the rail's. A reducer cannot answer it: a pass stopped
   * by the merge lane's refusal has a run stream that simply ends, which is
   * indistinguishable here from one a second between two points.
   */
  live: boolean
  /**
   * The resolved budget — `describeHeld`'s sentence — or null, for a held
   * item's own line (`#415`).
   *
   * **Appended in every non-live reading**: after `{refused} refused`, after
   * `nothing running`, and after a phase that is itself a hold rather than
   * work in flight — a sign-off was requested, and its `now` persists with no
   * clock on it for as long as nobody has answered it. Never where `live` is
   * true: a running phase's own line
   * already says its depth (`fixing round 2 of 3`, `build 2m34s / 20m`), and a
   * budget beside it would say the same fact twice in two words. Composed by
   * the caller from the log and the recipe — this component only places the
   * sentence it is handed.
   */
  held?: string | null
  /**
   * False draws the segments and nothing under them — none of the `snow`,
   * `refused` or `nothing running` readings. A card held for approval says one
   * line of its own instead (0118 §2).
   */
  line?: boolean
  /**
   * What the next pass would do at each step, reduced into the rail (#781).
   *
   * Draws only the segments of a never-run ticket; the list of what the next
   * attempt does is the queued panel's (0118 §2). **`undefined` and `null`**
   * both draw nothing here — null is a queued page whose recipe could not be
   * read, and the panel says so (#76).
   */
  plan?: PlanView | null
  /** The finished steps' times, drawn under their names; the live task page's rail only. */
  times?: Partial<Record<string, string>>
}) {
  if (progress === null && !plan) return null
  const drawn =
    progress !== null ? progress.steps.filter((p) => RAIL_STEPS.includes(p.step)) : plannedSegments(plan ?? null)
  const columns = plan ? columnsOf(drawn, plan) : null
  const style = columns === null ? undefined : ({ '--steps': columns.length } as CSSProperties)
  if (progress === null) {
    return (
      <div className="seq" style={style}>
        <Segs steps={drawn} at={null} labels />
      </div>
    )
  }
  const now = progress.now
  // The point half of `proposed:build`, which is what the label highlights.
  // Null where the phase names no point — the agent, and a bought round.
  const at = now === null ? null : stepOf(now.label)
  // At `proposed` the marked segment is the step the attempt came from (`progressOf`'s `marked`).
  const marked = progress.marked === undefined ? at : progress.marked
  // Only when nothing is in flight, **and** only off the running lane — the
  // sentence's own title says a person is being waited on, and that is a fact
  // about the lane rather than about the stream. A refusal from an earlier
  // round sits under a live gate on the same card, and between a refusal and
  // the round bought to answer it there is a moment with neither; both are a
  // pass still working, and neither is anybody's to act on.
  const refused = now === null && !live ? refusedAt(progress.steps) : null

  return (
    <div className="seq" style={style}>
      <Segs steps={progress.steps} at={marked} labels times={times} routed={progress.routed ?? null} />
      {!line ? null : now ? (
        <p
          className="snow"
          title={
            now.budgetMs === null
              ? `${now.label} since ${now.since}; nothing puts a clock on it`
              : `${now.label} since ${now.since}, out of ${inWords(now.budgetMs)}`
          }
        >
          {/* The denominator is what separates *slow* from *about to be
              killed*, and it is absent rather than invented where nothing
              bounds the phase — an approval waits on a person, and a person has
              no timeout. */}
          {at === null ? now.label : now.label.slice(at.length + 1)} {elapsed(Date.now() - Date.parse(now.since))}
          {now.budgetMs === null ? '' : ` / ${inWords(now.budgetMs)}`}
          {!live && held !== null ? <span className="shold"> — {held}</span> : null}
        </p>
      ) : refused ? (
        /* The action and what came of it, the same shape as the line above —
           and never the neutral one, whose title says the agent has just
           finished and nothing has started. On a card in the Waiting lane that
           is the opposite of true: the rail's own segment is red, a person is
           being asked, and a sentence saying *between points* under a red
           segment contradicts the bar it is there to explain.

           Qualified `step:action` where the live line is not, and `refusedAt`
           says why: nothing is highlighted here, and two of the ten labels are
           spelled the same as two of this repository's action names. */
        <p
          className="snow"
          title="the pipeline stops at the first refusal and waits for a person, so nothing is running (0041 §4)"
        >
          {refused} refused
          {held !== null ? <span className="shold"> — {held}</span> : null}
        </p>
      ) : live ? (
        /* **`point` and not `step`, and the whole of the operator's copy says
           it.** The type is `Step` and the enum has ten names, which is what
           `#227` renamed; this sentence, its title and the task page's empty
           state are what a person reads, and renaming half of them is how the
           card and the task page come to describe one run in two vocabularies.
           They move together or not at all, and what that costs is this
           string, its title, the task page's, the assertions in
           `rail.test.tsx` that quote them, and `the-card.md`'s copy of the
           same sentence. */
        <p className="snow quiet" title="the agent has finished and no step has started yet">
          between steps
        </p>
      ) : (
        /* The fourth reading, and the one the run's own stream cannot name.
           Nothing is in flight and nothing on this stream refused, and the pass
           is stopped anyway — so what stopped it happened somewhere this reduce
           does not read. `IntegrationRefused` is the ordinary one: it goes to
           the merge lane's stream, `task_view` turns it into the note below,
           and the rail above it is a run that passed every step it reached.
           Saying *between points* here told an operator the agent had just
           finished and something was coming, about a card that had been still
           for hours. */
        <p
          className="snow quiet"
          title="nothing in this attempt is running and nothing in it refused — what it is stopped on is outside it, and the note says what"
        >
          nothing running
          {held !== null ? <span className="shold"> — {held}</span> : null}
        </p>
      )}
    </div>
  )
}

export const UNREADABLE = 'The recipe could not be read, so what an attempt would do here is not known.'

/**
 * The plan's steps drawn as a rail nothing has run on: every one `pending`, or
 * `skipped` where nothing is configured. Not `progressOf` over an empty
 * stream — that takes a `StepPlan`, and saying "nothing has happened" is not a
 * reduce. A name that is not one of the ten has no segment (it still gets its
 * column and its cell), narrowed the way `stepOf` does it rather than cast.
 */
function plannedSegments(plan: PlanView | null): StepProgress[] {
  if (plan === null) return []
  const out: StepProgress[] = []
  for (const p of plan.steps) {
    const step = stepOf(p.step)
    if (step === null || !RAIL_STEPS.includes(step)) continue
    const state: StepState = p.skipped ? 'skipped' : 'pending'
    out.push({ step, planned: p.actions, state, actions: p.actions.map((name) => ({ name, state })) })
  }
  return out
}

/** The rail's steps in order, then any plan step the rail lacks. Nothing is dropped. */
function columnsOf(drawn: readonly StepProgress[], plan: PlanView): string[] {
  const names: string[] = drawn.map((p) => p.step)
  for (const p of plan.steps) if (p.step !== 'proposed' && !names.includes(p.step)) names.push(p.step)
  return names
}

/**
 * The bounds, on the plan's own footer.
 *
 * `runtime.limits` in the recipe's own words rather than in milliseconds, so
 * the line reads back against the file it came from. `rounds` is stated whether
 * it buys anything or not (0025 §2): a default that spends money and only
 * appears when it is doing something is a default nobody can audit.
 *
 * **Two cells for the two ceilings, and `straight to you` is the second one's**
 * (0040 §5). It used to be what `rounds: 0` rendered, which was true while
 * depth was the whole policy and is false beside a non-zero `restarts`: the
 * configuration 0040 calls *never patch, start over twice* buys no round and
 * three agent runs, and this footer would have promised the operator standing
 * over the button that the first refusal was theirs. Depth says how many
 * rounds a pass buys; breadth says whether a spent pass is yours.
 */
export function limits(plan: PlanView): string {
  return [
    formatTurns(plan.turns),
    plan.wall,
    plan.refusalFixes === 0 ? 'no refusal fixes' : `${plan.refusalFixes} refusal fix(es)`,
    plan.conflictResolutions === 0 ? 'no conflict resolutions' : `${plan.conflictResolutions} conflict resolution(s)`,
    plan.newAttempts === 0 ? 'then straight to you' : `${plan.newAttempts} new attempt(s)`,
  ].join(' · ')
}

/** One step's line in a plan list: its recipe action names, or nothing for a skipped step. */
export function planStepLine(_step: string, actions: readonly string[], skipped: boolean): string {
  return skipped ? '' : actions.join(', ')
}

/** One `<li>` of a plan list; a skipped step is not drawn (the list names it in its *nothing configured* line). */
export function PlanStep({ step, actions, skipped }: { step: string; actions: readonly string[]; skipped: boolean }) {
  if (skipped) return null
  return (
    <li>
      <b>{step}</b>
      <span>{planStepLine(step, actions, skipped)}</span>
    </li>
  )
}
