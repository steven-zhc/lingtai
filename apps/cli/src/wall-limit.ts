import { attemptCeiling, type ProjectFilter, projectFiltersEffect } from '@lingtai/conductor'
import { loadProjectsEffect } from '@lingtai/project'
import { LIMIT_DEFAULTS, parseDuration } from '@lingtai/recipe'
import { Cause, Effect } from 'effect'

/** What the schema defaults to, as one `attemptCeiling` sentence. */
const defaultCeiling = (): string =>
  attemptCeiling({
    ...LIMIT_DEFAULTS.attempt,
    ...LIMIT_DEFAULTS.ticket,
    ...LIMIT_DEFAULTS.run,
    wallMs: parseDuration(LIMIT_DEFAULTS.run.wall),
  })

/**
 * What a drain may cost, said before the waiting starts (#1542).
 *
 * **Read from each registered project's recipe**, as `attemptCeiling(filter.limits)` — the same call the startup block
 * and `lingtai doctor` make — one clause per project, never one sum and never the largest alone, which would hide the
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
  if (filters.length === 0) return `the recipe's runtime.limits — by default, ${defaultCeiling()}`
  const clause = (filter: ProjectFilter): string =>
    filter.ok ? attemptCeiling(filter.limits) : `its recipe could not be read, so by default ${defaultCeiling()}`
  const [only] = filters
  if (filters.length === 1 && only !== undefined) return clause(only)
  return filters.map((f) => `${f.project}: ${clause(f)}`).join('; ')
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
