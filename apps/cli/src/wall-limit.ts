import { runBound, runBoundOf, type ProjectFilter, projectFiltersEffect } from '@lingtai/conductor'
import { describeInFlight } from '@lingtai/daemon'
import { loadProjectsEffect } from '@lingtai/project'
import { LIMIT_DEFAULTS } from '@lingtai/recipe'
import { Cause, Effect } from 'effect'

/** What the schema defaults to, as one `runBound` line. */
const defaultBound = (): string => runBound(LIMIT_DEFAULTS.run)

/**
 * What bounds a run, said before a drain's waiting starts (#1542, #1579).
 *
 * **Read from each registered project's recipe**, as `runBoundOf(filter)` — `runtime.limits.run`, not the implement step's narrowed figures — — one short line on what stops a run.
 * `attemptCeiling`'s whole count stays on the recipe page, `lingtai doctor --verbose` and `lingtai start --verbose`.
 * One clause per project, never one sum and never the largest alone, which would hide the
 * project actually running. With one project the clause carries no name. A project whose recipe could not be read
 * gives the schema's defaults and says so; it never borrows another project's limits. With no filters at all the
 * answer is the defaults.
 *
 * **Computed rather than written down** ([0039](../../../doc/decisions-archive/0039-the-worktree-is-the-whole-of-a-pass.md) §3):
 * the defaults are made out of `LIMIT_DEFAULTS`, so the only way to make the sentence wrong is to change the schema
 * and the sentence together.
 *
 * Its own module because four commands say it — the daemon's Ctrl+C, `lingtai shutdown`, `lingtai restart` and
 * `lingtai service` — and two sentences about one limit are one sentence too many.
 */
export const wallLimit = (filters: readonly ProjectFilter[]): string => {
  if (filters.length === 0) return `the recipe's runtime.limits — by default, ${defaultBound()}`
  const clause = (filter: ProjectFilter): string =>
    filter.ok ? runBoundOf(filter) : `its recipe could not be read, so by default ${defaultBound()}`
  const [only] = filters
  if (filters.length === 1 && only !== undefined) return clause(only)
  return filters.map((f) => `${f.project}: ${clause(f)}`).join('; ')
}

/**
 * Whether a drain waits on an attempt, and so owes the reader a limit (#1579). **An unread list is not an empty one**:
 * `null` is a read that failed, so an attempt may be in flight and which is unknown. Only a list that was read and
 * found empty is *nothing*.
 */
export const holdsAnAttempt = (held: readonly string[] | null): boolean => held === null || held.length > 0

/**
 * `lingtai shutdown`'s wait sentence, built from what is in flight and what a run is bounded by. No limits clause when
 * nothing is in flight, which is what the reader needs to know; an unread list keeps it.
 */
export const shutdownWaitSentence = (held: readonly string[] | null, limits: string): string => {
  const doing = held === null ? 'what is in flight could not be read' : describeInFlight(held)
  return `the daemon finishes the attempt in flight first — ${doing}${holdsAnAttempt(held) ? ` — which can take as long as ${limits}` : ''}.`
}

/**
 * `wallLimit` over the registered projects, read in this process (#1542) — what `lingtai shutdown`, `restart` and
 * `service` say, since they are not the daemon and have no filters in hand. **A read that fails is the defaults**, as
 * a failed `inFlight` read is recovered: a sentence about a limit must not be the reason a command stops.
 */
export const wallLimitNow = (): Effect.Effect<string> =>
  loadProjectsEffect().pipe(
    Effect.flatMap((projects) => projectFiltersEffect(projects)),
    Effect.map((filters) => wallLimit(filters)),
    // A store failure is a defect (`Effect.promise`), which `Effect.catch` never sees: any cause but an interrupt is the defaults.
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause) ? Effect.failCause(cause as Cause.Cause<never>) : Effect.succeed(wallLimit([])),
    ),
  )
