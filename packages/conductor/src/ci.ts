/**
 * CI is a provider behind an interface (0130 §5, #1339). **Designed for two, built for one**: `github-actions` is the
 * only adapter in 0.16 and Jenkins shapes `trigger: 'api'` and `start` without being built, because writing the second
 * adapter before the first interface has survived real use is guessing at the wrong abstractions.
 *
 * A provider only **talks to the CI**. The verdict, the required filter, the none-started rule, the timeout and what
 * each verdict does to the PR are Lingtai's (`ciVerdict` in `@lingtai/domain`, the `ci` step in `pr.ts`) and are shared
 * by every provider. Nothing here imports an adapter.
 */
import type { CiCheck, CiFailure } from '@lingtai/domain'
import { Context, type Effect } from 'effect'

export interface CiCapabilities {
  /** `on-push`: the code host starts the CI by itself. `api`: Lingtai has to start it (`start`). */
  readonly trigger: 'on-push' | 'api'
  readonly canRerun: boolean
  readonly canReadLogs: boolean
}

/** The commit a PR is at. */
export interface CiHead {
  readonly sha: string
  readonly branch: string
  readonly pr?: { readonly number: number } | undefined
}

export interface CiProviderShape {
  readonly capabilities: CiCapabilities
  /** Whether the project has CI that runs on a pull request at `head`. A failed read fails: never `none`. */
  detect(head: CiHead): Effect.Effect<'configured' | 'none', Error>
  /** Starts the CI on `head`. A no-op for an on-push provider. */
  start(head: CiHead): Effect.Effect<void, Error>
  /** The checks the CI reports on `sha`. A failed read fails: never *no checks*. */
  observe(sha: string): Effect.Effect<{ readonly checks: readonly CiCheck[] }, Error>
  /**
   * Why a check failed, where the provider can read logs (#1609): `null` only means *no log for this check*; a read
   * that fails fails with its reason. Defined when `capabilities.canReadLogs` is true.
   */
  failureOf?(check: CiCheck): Effect.Effect<CiFailure | null, Error>
  /**
   * Re-runs the failed jobs of the runs `checks` belong to, once per run (#1632). Defined when `capabilities.canRerun`
   * is true. Fails with its reason, and never reads as success when nothing could be re-run. A failure after some runs
   * were accepted names them; a timeout means *unknown*, not *not started*: GitHub may have accepted the request.
   */
  rerun?(checks: readonly CiCheck[]): Effect.Effect<void, Error>
  /** A page where a person sees the runs of `head`'s branch, when the provider has one (#1730). */
  runsUrl?(head: CiHead): string
}

export class CiProvider extends Context.Service<CiProvider, CiProviderShape>()('@lingtai/conductor/CiProvider') {}
