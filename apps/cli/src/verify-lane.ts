/**
 * The `verify:` action's machine as the conductor's hosts hand it over (#1648). The real one (`verify-machine.ts`)
 * reaches a browser, a runtime and a process group, so it is imported on the first `verify:` and never by a process
 * whose recipes declare none.
 */
import type { VerifyMachine } from '@lingtai/actions'
import { Effect } from 'effect'

export const verifyMachineLazy: VerifyMachine = (request) =>
  Effect.promise(() => import('./verify-machine.ts')).pipe(Effect.flatMap((m) => m.verifyMachine(request)))

/**
 * The machine for one project, **asking the guard before every model call** (#1648): the day's spend ceiling, a
 * usage limit and a person's pause are `locked`'s, and a script that spends over many calls meets them at the next
 * call and not at its end. Without a `locked`, nothing is asked, as a host that has no guard behaves.
 */
export const verifyMachineFor =
  (project: string, locked: ((project: string) => Effect.Effect<string | null>) | undefined): VerifyMachine =>
  (request) =>
    verifyMachineLazy(locked === undefined ? request : { ...request, locked: () => locked(project) })
