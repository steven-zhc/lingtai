/**
 * The claim-side read of the pr-fix tickets that may be fixing the open PR (#1506, #1587): `task_view`'s rows and each
 * one's ticket stream, as plain data for `fixingOf`. **Every read is a port**, because this package may not load the
 * store barrel or the projector, and `@lingtai/conductor` (which owns the snapshot read) depends on this package. The
 * board and `lingtai pr` each bring their own live ports; the rule they feed is `fixingOf`'s, in `@lingtai/domain`.
 */
import { PR_FIX_LABEL, type PrFixRead, type PrFixTicket, type PrState, fixingOf } from '@lingtai/domain'
import { Effect } from 'effect'

const ISSUE_READ_BUDGET = '3 seconds'

const failed = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

const normal = (kind: string): string => kind.toLowerCase().replace(/\s+/g, '-')

/** The reads `readPrFixes` makes, as a seam: a test hands in plain ones and needs no store. */
export interface PrFixReads {
  readonly tasks: (
    project: string,
  ) => Effect.Effect<
    readonly { issue: string; title: string; kind: string; state: string; runId: string | null }[],
    Error
  >
  readonly claim: (
    project: string,
    issue: string,
  ) => Effect.Effect<{ cutFromPr: number | null | undefined; claimedAt: string | null }, Error>
  /** The step a run is at; null where there is none or the run's stream could not be read. Absent: no ticket has a step. */
  readonly step?: (runId: string) => Effect.Effect<string | null>
  /** The open issues on the ticket source. Absent: no listing, even where the options ask for one. */
  readonly listing?: (
    project: string,
  ) => Effect.Effect<readonly { number: number; title: string; labels: readonly { name: string }[] }[], Error>
}

/**
 * The pr-fix tickets that may be fixing `pr`. The projection first: the rows whose kind is the pr-fix label; then, for
 * those, the ticket stream (the claim's `cutFrom` and time) and, for a running one, the run's step. **The ticket source is
 * asked only with `listing`, and only when the projection found nothing** that fixes this PR, because only it knows a
 * ticket nobody has claimed. A failure is `{ kind: 'failed' }`, never an empty list; a run whose stream cannot be read is
 * a ticket with no step.
 */
export const readPrFixes = (
  project: string,
  pr: PrState,
  options: { listing: boolean; history?: boolean; steps?: boolean },
  reads: PrFixReads,
): Effect.Effect<PrFixRead> =>
  Effect.gen(function* () {
    // Every pr-fix row, ended ones too: `fixingOf` excludes them, but they are authoritative for which issues the
    // projection already knows (the listing must not re-add them) and they carry the claim time History needs.
    const all = yield* reads.tasks(project).pipe(Effect.timeout(ISSUE_READ_BUDGET))
    const rows = all.filter((t) => normal(t.kind) === PR_FIX_LABEL)
    const claimed = yield* Effect.forEach(
      rows,
      (t) =>
        Effect.gen(function* () {
          const ended = ['landed', 'satisfied', 'closed'].includes(t.state)
          // An ended row's claim is read only for History; a failed read fails the whole read (said on the card), never drops the entry.
          const claim = ended
            ? options.history === true
              ? yield* reads.claim(project, t.issue).pipe(Effect.timeout(ISSUE_READ_BUDGET))
              : { cutFromPr: undefined, claimedAt: null }
            : yield* reads.claim(project, t.issue).pipe(Effect.timeout(ISSUE_READ_BUDGET))
          const running = ['running', 'verifying', 'approved'].includes(t.state)
          // A slow or failed run read is a ticket with no step, never a stalled page.
          const step =
            running && t.runId !== null && options.steps !== false && reads.step !== undefined
              ? yield* reads.step(t.runId).pipe(
                  Effect.timeout(ISSUE_READ_BUDGET),
                  Effect.orElseSucceed(() => null),
                )
              : null
          // A row with no run yet is queued, whatever the row says.
          const state = running && t.runId === null ? 'queued' : t.state
          return {
            issue: Number(t.issue),
            title: t.title,
            source: 'claim',
            state,
            cutFromPr: claim.cutFromPr,
            labels: [],
            step,
            claimedAt: claim.claimedAt,
          } satisfies PrFixTicket
        }),
      { concurrency: 4 },
    )
    const mine = fixingOf(pr, { kind: 'read', tickets: claimed })
    if (!options.listing || reads.listing === undefined || mine.tickets.length > 0)
      return { kind: 'read', tickets: claimed } as PrFixRead
    const open = yield* reads.listing(project).pipe(Effect.timeout(ISSUE_READ_BUDGET))
    // Every projection row, of any kind: a ticket the conductor has claimed is not unclaimed because its row says `bug`.
    const seen = new Set(all.map((c) => Number(c.issue)))
    const listed = open
      .filter((i) => !seen.has(i.number) && i.labels.some((l) => normal(l.name) === PR_FIX_LABEL))
      .map((i): PrFixTicket => ({
        issue: i.number,
        title: i.title,
        source: 'listing',
        state: 'queued',
        cutFromPr: undefined,
        labels: i.labels.map((l) => l.name),
        step: null,
        claimedAt: null,
      }))
    return { kind: 'read', tickets: [...claimed, ...listed] } as PrFixRead
  }).pipe(Effect.catch((err) => Effect.succeed({ kind: 'failed', error: failed(err).message } as PrFixRead)))
