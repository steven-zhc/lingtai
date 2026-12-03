import type { RuntimeId } from '@lingtai/domain'

import { FIRST_USABLE_DISCUSS, isBuiltInJudge, type Recipe } from './recipe.ts'
import type { ResolvedRecipe } from './resolve.ts'
import { callForPr, modeOf } from './settings.ts'

/**
 * Every runtime a recipe's attempts use: `runtime.agent`, then each step's
 * `agent:`, then each `judge:` that is not built in, in `recipe.steps` order,
 * without duplicates. `discuss.agent` and `triage.agent` are not in it: a
 * project whose attempts run on one runtime is not stopped because the default
 * discussion runtime is limited (0126 §6).
 */
export function runtimesOf(recipe: Pick<ResolvedRecipe['recipe'], 'runtime' | 'steps'>): readonly RuntimeId[] {
  const seen = new Set<RuntimeId>([recipe.runtime.agent as RuntimeId])
  for (const actions of Object.values(recipe.steps)) {
    for (const action of actions) {
      if ('agent' in action) seen.add(action.agent)
      else if ('acceptance' in action) seen.add(action.acceptance)
      else if ('judge' in action && !isBuiltInJudge(action.judge)) seen.add(action.judge)
    }
  }
  return [...seen]
}

/**
 * The steps that run on `runtime.agent` because they name no agent of their own (#1554), and the agent `discuss`
 * uses. Read from the resolved recipe, never from a constant list of what ought to follow.
 *
 * - `design`: never listed. An `agent:` action there names its own runtime (`agent` is required on it, `recipe.ts`
 *   `agentPlugin`), and a design with no action runs nothing at all — `defaultsAt` (`conduct.ts`) has no default for
 *   it — so an absent action is not inheritance.
 * - `PR summary`: `callForPr` (`settings.ts`) takes `pr.agent`, else `runtime.agent` where a run with no tools can be
 *   held to it. Listed only in team mode, where the summary runs, and only when `callForPr` lands on `runtime.agent`.
 *   Where `pr.agent` is unset the summary runs with no tools, which the name says.
 *
 * Not listed: `implement`, its fix rounds and conflict resolutions (`conduct.ts`, `spec.agent ?? options.runtime…`
 * — the writer step names its agent, so these follow the writer by naming it); triage (`triage.agent`, its own
 * default, not `runtime.agent`); the findings judge (it names the writer, #1448).
 */
export function stepsFollowingRuntime(recipe: Recipe): { agent: string; steps: string[]; discuss: string } {
  const steps: string[] = []
  if (modeOf(recipe) === 'team' && recipe.pr?.agent === undefined && callForPr(recipe).agent === recipe.runtime.agent) {
    steps.push('PR summary (runs with no tools)')
  }
  return { agent: recipe.runtime.agent, steps, discuss: recipe.discuss.agent ?? FIRST_USABLE_DISCUSS }
}
