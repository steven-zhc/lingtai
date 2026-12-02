/**
 * The `verify:` action's machine as the conductor's hosts hand it over (#1648). The real one (`verify-machine.ts`)
 * reaches a browser, a runtime and a process group, so it is imported on the first `verify:` and never by a process
 * whose recipes declare none.
 */
import type { VerifyMachine } from '@lingtai/actions'
import { Effect } from 'effect'

export const verifyMachineLazy: VerifyMachine = (request) =>
  Effect.promise(() => import('./verify-machine.ts')).pipe(Effect.flatMap((m) => m.verifyMachine(request)))
