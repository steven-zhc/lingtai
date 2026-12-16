import type { Runtime } from '@lingtai/agent'
/**
 * Turning a step's action list into actions that can run.
 *
 * An action whose dependency is missing is **refused loudly**, naming what is
 * absent. A pipeline that silently skipped a `human` action because nothing
 * supplied it would produce a green board for a change nobody approved — which
 * is worse than a run that will not start.
 */
import type { RuntimeId, Step } from '@lingtai/domain'
import {
  type ActionKind,
  DESIGN_FILE,
  folderWritten,
  type SandboxDecision,
  type StepAction,
  kindOfAction,
  kindRefusedAt,
  parseDuration,
  whyNoKindAt,
} from '@lingtai/recipe'
import type { Effect } from 'effect'

import {
  makeAcceptanceAction,
  acceptancePortDepsFrom,
  type AcceptanceActionDeps,
  type AcceptancePortDeps,
} from './acceptance-action.ts'
import { type ActionPort } from './action.ts'
import {
  type AgentActionDeps,
  type AgentPortDeps,
  agentPortDepsFrom,
  makeAgentAction,
  makeDraftAction,
} from './agent-action.ts'
import { makeFileAction, filePortDepsFrom, type FileActionDeps, type FilePortDeps } from './file-action.ts'
import {
  makeFileBriefAction,
  fileBriefPortDepsFrom,
  type FileBriefActionDeps,
  type FileBriefPortDeps,
} from './file-brief-action.ts'
import { makeHumanAction } from './human-action.ts'
import {
  makeKeptRunAction,
  keptRunPortDepsFrom,
  type KeptRunActionDeps,
  type KeptRunPortDeps,
} from './kept-run-action.ts'
import { makeMergeAction, mergePortDepsFrom, type MergeActionDeps, type MergePortDeps } from './merge-action.ts'
import { type CommandRunner, type FlakyPort, type RunSandbox, makeProcessAction } from './process-action.ts'
import { makeQueueAction, queuePortDepsFrom, type QueueActionDeps, type QueuePortDeps } from './queue-action.ts'
import { makeVerifyAction, verifyPortDepsFrom, type VerifyActionDeps, type VerifyPortDeps } from './verify-action.ts'
import { makeWatchAction, watchPortDepsFrom, type WatchActionDeps, type WatchPortDeps } from './watch-action.ts'
import { type WorkActionDeps, type WorkPortDeps, makeWorkAction, workPortDepsFrom } from './work-action.ts'
import {
  makeWorktreeAction,
  worktreePortDepsFrom,
  type WorktreeActionDeps,
  type WorktreePortDeps,
} from './worktree-action.ts'

/**
 * What the actions that are not pure processes need from the caller.
 *
 * Optional, because `lingtai doctor` and the config tests build actions purely to
 * check that a recipe *can* be built. Absent deps make an `agent` action refuse
 * loudly, rather than by quietly not running.
 */
export interface ActionDeps {
  /**
   * The cold reviewer's, and the drafting agent's — **with `runtime` and
   * `limits` as the defaults a step's own `agent:` narrows from** (`#314`).
   *
   * The keys stay exactly the ones `createAgentAction` reads; what a step
   * declared is applied here, at the seam that holds both the action and the
   * recipe entry, and `runtimeFor` below is how the first of them is answered.
   */
  agent?: AgentActionDeps
  /**
   * **Which runtime a step's `agent:` names, constructed** (`#314`, 0070 §7).
   *
   * Beside `agent` rather than a sixth key on it, because `AgentActionDeps` is
   * what an *action* needs and this is what building one needs: an action is
   * handed a runtime and never chooses between two. Absent, every action gets
   * `deps.agent.runtime` — which is what happened for every `agent:` at every
   * step until this ticket, because `agentRefusal` had refused any entry naming
   * anything else.
   */
  runtimeFor?: (id: RuntimeId) => Runtime
  /**
   * The dispatch the `agent:` at `implement` wraps (`#266`).
   *
   * Its own dep rather than a field on `agent`, because the two share only the
   * key a recipe writes: a cold reviewer needs a runtime and the diff, and the
   * agent that writes the change needs the hook wired, the socket served and the
   * receipt measured — all of which is `conduct.ts`'s and none of which this
   * package can build.
   */
  work?: WorkActionDeps
  watch?: WatchActionDeps
  /**
   * The cut a `worktree:` action runs — `provisionWorktree`, as the conductor
   * already calls it (0065 §2, `#268`).
   *
   * Optional for the reason the other two are: `lingtai doctor` and the config
   * tests build actions to check that a recipe *can* be built, and have no
   * machine to cut a tree on. Absent, a `worktree:` action is refused by name
   * rather than becoming a step that passes having cut nothing — which at
   * `admit` is a pass that briefs an agent on a directory that does not exist.
   */
  worktree?: WorktreeActionDeps
  /** The branch a `worktree:` action cuts from: `branchOf`'s answer, never the block's own (0104 §5). */
  base?: string
  /**
   * The lane a `merge:` action runs — `integrate`, as the conductor already
   * calls it (0065 §2, `#270`).
   *
   * Optional for the reason the other three are, and absent it refuses a
   * `merge:` action by name rather than becoming a step that passes having
   * landed nothing — which at `merge` is a pass the board says merged and a
   * branch that is not on the base.
   */
  merge?: MergeActionDeps
  /**
   * The machine a `verify:` action runs the ticket's cases on, and the cases' place (#1648).
   *
   * Optional for the reason the others are, and absent it refuses a `verify:` action by name rather than becoming
   * a step that passes having run nothing — which at `build` is a change nobody checked against its use cases.
   */
  verify?: VerifyActionDeps
  /**
   * The take a `queue:` action runs — `runnableNow` and `claimTicket`, as the
   * conductor already calls them (0065 §2, `#269`).
   *
   * Optional for the reason the other three are, and absent it refuses a
   * `queue:` action by name rather than becoming a step that passes having
   * claimed nothing — which at `claim` is a pass that cuts a worktree and briefs
   * an agent about an item nobody holds.
   */
  queue?: QueueActionDeps
  /**
   * The keep a `ticket:` action runs — the write into the worktree, and the commit
   * where the recipe asked for one (0066 §5, `#300`).
   *
   * Optional for the reason the others are, and absent it refuses a `ticket:`
   * action by name rather than becoming a step that passes having kept nothing —
   * which at `design` is a locator on the card pointing at a file that was never
   * written.
   */
  file?: FileActionDeps
  /** The keep and the reads an `acceptance:` at `design` runs (#1646). Absent, the action is refused by name. */
  acceptance?: AcceptanceActionDeps
  /**
   * The read a `file-brief:` action runs — the other end of the same
   * destination, and what turns a locator back into the document an agent is
   * briefed with (0066 §4, 0069 §4, `#301`).
   *
   * Its own dep and not a field on `file`, because the two are two plugins: a
   * recipe may keep a design without reading one back, and a step that reads one
   * back needs no keep. Optional for the reason the others are, and absent it
   * refuses a `file-brief:` by name rather than becoming a step that passes
   * having read nothing — which at `implement` is the agent dispatched on the
   * brief the plugin was declared to replace, with a card saying it was replaced.
   */
  fileBrief?: FileBriefActionDeps
  /**
   * The declared names of a `run:` action → the whole environment its process
   * gets ([0037](../../../doc/decisions-archive/0037-an-extension-is-a-command.md) §1).
   *
   * A function rather than a map because only the caller can read 0021's
   * layers, and only it knows to add `runnableEnv`'s `PATH`. It is optional for
   * the reason the other two are — a caller checking that a recipe *can* be
   * built has no machine to read — and absent it refuses a `run:` action by
   * name rather than running one with no environment at all.
   */
  env?: (declared: readonly string[]) => Record<string, string>
  /**
   * The git port a `run:` at `implement` wraps itself in — put the worktree
   * back to `HEAD` and commit what the command changed (`#390`).
   *
   * Its own dep and not a field on `env` above, because the two `run:` actions
   * need different things from the caller: every step's needs an environment,
   * and only `implement`'s needs a `git` binary under it to reset and commit
   * with. Optional for the reason the others are, and absent it refuses a
   * `run:` at `implement` by name rather than running a plain process action
   * that commits nothing — which would make the ticket's own promise silently
   * untrue.
   */
  keptRun?: KeptRunActionDeps
  /**
   * What this run is, decided once per pass before the claim (#1147): every `run:` is wrapped when it is
   * *sandboxed*. Absent is the same as *unsandboxed* — a caller that decided nothing spawns as it always has.
   * **A *sandboxed* or *refused* decision with no `sandbox` below refuses a `run:` by name**: only a decision
   * that is not sandboxed may spawn as today, and an unwrapped spawn under `required: true` is the failure
   * this exists to prevent (#1152).
   */
  sandboxDecision?: SandboxDecision
  /** The wrap a sandboxed decision's `run:` commands go through. Built per pass in `conduct.ts`. */
  sandbox?: RunSandbox
  /**
   * Appends the boundary of a `run:` the pass decided not to wrap (#1164): its step and action. Absent, nothing is
   * recorded for it. Built per pass in `conduct.ts`, which holds the store.
   */
  recordUnwrapped?: (keys: { readonly step: Step; readonly action: string }) => Effect.Effect<void>
  /** The runner a `run:` spawns through. Absent, `commandEffect`, as the subscriber's. A test hands one that records. */
  command?: CommandRunner
  /**
   * Judges a `run:` that went red then green (0108 §17, #1222). Read only at `build`, `proposed` and `merge`;
   * absent, or at any other step, a `run:` runs once. Built per pass in `conduct.ts`, which holds the reads.
   */
  flaky?: FlakyPort
}

/**
 * `ActionDeps` over Effect ports (#1043): each kind's own port deps in place of
 * its promise deps, `runtimeFor` and `env` unchanged. Every key is documented on
 * `ActionDeps`.
 */
export interface ActionPortDeps {
  agent?: AgentPortDeps
  runtimeFor?: ActionDeps['runtimeFor']
  work?: WorkPortDeps
  watch?: WatchPortDeps
  worktree?: WorktreePortDeps
  /** The branch a `worktree:` action cuts from: `branchOf`'s answer, never the block's own. */
  base?: string
  merge?: MergePortDeps
  verify?: VerifyPortDeps
  queue?: QueuePortDeps
  file?: FilePortDeps
  /** The keep and the reads an `acceptance:` at `design` runs (#1646); Effects already. */
  acceptance?: AcceptancePortDeps
  fileBrief?: FileBriefPortDeps
  env?: ActionDeps['env']
  keptRun?: KeptRunPortDeps
  sandboxDecision?: ActionDeps['sandboxDecision']
  sandbox?: ActionDeps['sandbox']
  recordUnwrapped?: ActionDeps['recordUnwrapped']
  command?: ActionDeps['command']
  flaky?: ActionDeps['flaky']
}

/**
 * Lifts each present key with its kind's lift; an absent key stays absent, which
 * is what makes `actionPortsFromRecipe` refuse by name. Every key is written out
 * (never a spread), and a new key on `ActionDeps` fails to compile here.
 */
export const actionPortDepsFrom = (deps: ActionDeps): ActionPortDeps => {
  const lifted: { [K in keyof Required<ActionDeps>]: ActionPortDeps[K] } = {
    agent: deps.agent === undefined ? undefined : agentPortDepsFrom(deps.agent),
    runtimeFor: deps.runtimeFor,
    work: deps.work === undefined ? undefined : workPortDepsFrom(deps.work),
    watch: deps.watch === undefined ? undefined : watchPortDepsFrom(deps.watch),
    worktree: deps.worktree === undefined ? undefined : worktreePortDepsFrom(deps.worktree),
    base: deps.base,
    merge: deps.merge === undefined ? undefined : mergePortDepsFrom(deps.merge),
    verify: deps.verify === undefined ? undefined : verifyPortDepsFrom(deps.verify),
    queue: deps.queue === undefined ? undefined : queuePortDepsFrom(deps.queue),
    file: deps.file === undefined ? undefined : filePortDepsFrom(deps.file),
    acceptance: deps.acceptance === undefined ? undefined : acceptancePortDepsFrom(deps.acceptance),
    fileBrief: deps.fileBrief === undefined ? undefined : fileBriefPortDepsFrom(deps.fileBrief),
    env: deps.env,
    keptRun: deps.keptRun === undefined ? undefined : keptRunPortDepsFrom(deps.keptRun),
    sandboxDecision: deps.sandboxDecision,
    sandbox: deps.sandbox,
    recordUnwrapped: deps.recordUnwrapped,
    command: deps.command,
    flaky: deps.flaky,
  }
  return lifted
}

export class ActionUnavailableError extends Error {
  override readonly name = 'ActionUnavailableError'
  readonly kind: string
  readonly action: string
  /** The step it was declared at, when it was a step that decided. */
  readonly step: Step | null

  constructor(action: string, kind: string, missing: string, step: Step | null = null) {
    super(
      step === null
        ? `the "${action}" action is a "${kind}", and ${missing}. ` +
            'Refusing to run rather than skipping it: an action that is silently absent is worse than a run that will not start.'
        : kindRefusedAt(step, kind as ActionKind, action, missing),
    )
    this.action = action
    this.kind = kind
    this.step = step
  }
}

/**
 * The step's actions, or a refusal naming the first one it cannot run.
 *
 * **The step is an argument because the answer depends on it** (`#61`). Each
 * plugin's own `at` in `@lingtai/recipe` is which step × kind cells run (0064
 * §4), `whyNoKindAt` is the one reading of it, and it is asked here as well as
 * in the schema: a recipe cannot reach this with a cell that does not run, and
 * a caller constructing actions in code gets the same sentence rather than an
 * action that silently does nothing.
 *
 * **Not every legal cell is an action, and `judge:` at `proposed` is the first
 * that is not** (`#274`). The pipeline runs a list and reads a verdict off each
 * entry; a judge produces neither — it answers *which step is next*, once per
 * arrival, and the router asks it (`judgeDeclaredAt` in
 * `packages/conductor/src/judge.ts`, through `ports.judge`). So it is passed over
 * here rather than refused or wrapped, which is the shape `close:` at `end`
 * already has: a cell whose consumer is a resolver and never `runActionPipeline`.
 *
 * **Passed over is not dropped, and the difference is that something else reads
 * it.** A skip nothing consumed would be `#61` wearing this function's name, so
 * the reader is asserted rather than described: `conductor/unit/step-matrix.test.ts`
 * walks `proposed × judge` through `judgeDeclaredAt` exactly as it walks `end`'s
 * effects through `resolveEndActions`, and `conduct.ts`'s one line handing it
 * `recipe.steps.proposed` is pinned there too.
 */
/**
 * **The reviewer's deps, narrowed to what this one entry declared** (`#314`).
 *
 * Written out key by key rather than `{ ...deps.agent, … }`, because
 * `AgentActionDeps.settingsPath` is a getter on purpose — *read when the action
 * runs … so always after `cut`* — and a spread would evaluate it here, at build
 * time, against a worktree `admit` has not made yet. Re-declared below as a
 * getter delegating to the original, which also makes a sixth key added to
 * `AgentActionDeps` a compile error at this line: the right place for it, since
 * whoever adds one has to say whether a step may narrow it.
 *
 * `limits` is a getter for the same reason, one step weaker: nothing forces it
 * to be read late, and reading it late keeps *building* an action free of
 * anything but the runtime — which is what `step-matrix.test.ts` asserts ten
 * steps' worth of, against deps it never intends to run.
 *
 * `diffBytes` is not in the group and is not narrowed: it is
 * `runtime.budget.diff`, a fact about how large this repository's diffs are
 * (0029), and not a bound on what a call may spend. `usd` (`#370`) is carried
 * the same way: it bounds one call, the same as `turns` and `wall`, but a
 * dispatch's own `limits:` has no key for it to narrow — so `action.limits`
 * is never asked about it here either.
 */
function dispatchDeps(
  deps: ActionPortDeps & { agent: AgentPortDeps },
  action: { agent: RuntimeId; limits?: { turns?: number; wall?: string } },
): AgentPortDeps {
  const base = deps.agent
  // Every key of `AgentActionDeps`, optional ones included, must be written here.
  const narrowed: { [K in keyof Required<AgentActionDeps>]: AgentPortDeps[K] } = {
    runtime: deps.runtimeFor === undefined ? base.runtime : deps.runtimeFor(action.agent),
    issue: base.issue,
    diff: base.diff,
    diffSinceMerge: base.diffSinceMerge,
    restore: base.restore,
    landed: base.landed,
    designedSeeds: base.designedSeeds,
    get settingsPath() {
      return base.settingsPath
    },
    get sandboxFor() {
      return base.sandboxFor
    },
    get limits() {
      return {
        turns: action.limits?.turns ?? base.limits.turns,
        wallMs: action.limits?.wall === undefined ? base.limits.wallMs : parseDuration(action.limits.wall),
        diffBytes: base.limits.diffBytes,
        usd: base.limits.usd,
      }
    },
  }
  return narrowed
}

export function actionPortsFromRecipe(
  step: Step,
  actions: readonly StepAction[],
  deps: ActionPortDeps = {},
): ActionPort[] {
  return actions.flatMap((action): ActionPort[] => {
    const kind = kindOfAction(action)

    // The step's own answer first: "there is no diff at `prepared`" is a
    // better refusal than "no file list was supplied", and it is the true one.
    const wrongStep = whyNoKindAt(step, kind)
    if (wrongStep !== null) {
      throw new ActionUnavailableError(action.name, kind, wrongStep, step)
    }

    // The router's, not the pipeline's — and the only cell that is legal here and
    // is no action. `whyNoKindAt` above has already refused it at the other nine
    // steps, so this is `proposed` and nothing else.
    if ('judge' in action) return []

    if ('run' in action) {
      if (!deps.env) {
        // Refused rather than run with `{}`: without a resolver there is no
        // `PATH` either, so every such action would fail on "command not found"
        // and read as a broken build rather than as an action built wrong.
        throw new ActionUnavailableError(action.name, kind, 'no environment resolver was supplied to actionsFromRecipe')
      }
      // Fail closed (#1152): only a decision that is not *sandboxed* spawns as today, and `refused` is
      // not a licence to spawn either. A missing wrap is a refusal by name, never a silent unwrapped spawn.
      const decision = deps.sandboxDecision
      const decided = decision?.kind
      const wrapped = decided === 'sandboxed'
      // A `refused` decision is a failed action, never a throw and never a spawn (#1157): the command is not
      // wrapped, so it neither calls `wrap` nor the runner.
      const refusedWhy = decision?.kind === 'refused' ? decision.why : undefined
      if (wrapped && !deps.sandbox) {
        throw new ActionUnavailableError(
          action.name,
          kind,
          `this run is ${decided} and no sandbox was supplied to actionsFromRecipe`,
        )
      }
      const inner = makeProcessAction({
        name: action.name,
        run: action.run,
        timeout: action.timeout,
        // 0037 §1: the declared set is the whole set. An action that declares
        // nothing gets only what any process needs, never the daemon's.
        env: deps.env(action.env),
        step,
        ...(refusedWhy === undefined ? {} : { refused: refusedWhy }),
        ...(wrapped && deps.sandbox ? { sandbox: deps.sandbox } : {}),
        ...(!wrapped && refusedWhy === undefined && deps.recordUnwrapped
          ? { recordUnwrapped: () => deps.recordUnwrapped!({ step, action: action.name }) }
          : {}),
        ...(deps.command ? { command: deps.command } : {}),
        // Where a `run:` may refuse, and nowhere else (#1222): `implement`'s kept run and `prepared` run once.
        ...(deps.flaky && (step === 'build' || step === 'proposed' || step === 'merge') ? { flaky: deps.flaky } : {}),
      })
      // **`implement` wraps and the other four do not** (`#390`): a `run:`
      // there may not refuse (`REFUSING_STEPS`, `packages/conductor/src/run-attempt.ts`),
      // and what commits what it changed is `createKeptRunAction`, not the
      // plain process action every other step runs unwrapped.
      if (step !== 'implement') return [inner]
      if (!deps.keptRun) {
        throw new ActionUnavailableError(action.name, kind, 'no git port was supplied to actionsFromRecipe')
      }
      return [makeKeptRunAction(action.name, inner, deps.keptRun)]
    }

    if ('agent' in action) {
      // `action.agent` is the *runtime* since `#245`; the prose is `prompt:`.
      // Reading the old field here would compile and send a runtime's name
      // where a reviewer's instructions belong (0063 §2).
      //
      // **`agent` is passed on since `#314`, and this is where it is read.**
      // It used to be dropped here on the grounds that one conductor dispatched
      // one runtime and `agentRefusal` had refused any entry disagreeing with it;
      // 0070 §7 changed that refusal's subject, so the name now picks. `model` is
      // spread rather than assigned, because absent has to reach `RunRequest` as
      // absent (an explicit `undefined` and no key are the same to the adapter,
      // but not to a reader deciding whether this seam invents a default).
      const agent = {
        name: action.name,
        prompt: action.prompt,
        ...(action.model === undefined ? {} : { model: action.model }),
      }
      // **One key, two actions, and the step is what picks** (`#265`). `agent:`
      // at `design` drafts and everywhere else it reviews, which is 0065 §4's own
      // table — *an `agent:` that drafts* at one step, *a cold reviewer* at the
      // others — and it is a branch rather than a flag on the spec because the
      // difference is total: the reviewer opens by asking for the diff and
      // returns `passed` when there is none, and at `design` there never is one.
      // Built here because this is the seam that knows the step; the actions
      // themselves know only what they were handed.
      // **And a third since `#266`.** `agent:` at `implement` is the agent that
      // *writes the change* — it is handed the worktree and leaves a commit, and
      // what it needs from its caller is the dispatch rather than a reviewer's
      // runtime and diff. The reviewer built for this step would ask for the diff
      // one step before there is one and return `passed` on it, which is `#61`
      // with a new spelling and the case 0065 §5 removes.
      if (step === 'implement') {
        if (!deps.work) {
          throw new ActionUnavailableError(action.name, kind, 'no dispatch was supplied to actionsFromRecipe')
        }
        // The dispatch is the conductor's, so `implement` hands the two names on
        // rather than resolving them: `runtimeNamed` and `spendFor` live where
        // the hook is wired and the receipt is measured.
        return [
          makeWorkAction(
            {
              ...agent,
              agent: action.agent,
              ...(action.limits === undefined ? {} : { limits: action.limits }),
            },
            deps.work,
          ),
        ]
      }
      if (!deps.agent) {
        throw new ActionUnavailableError(action.name, kind, 'no reviewer was supplied to actionsFromRecipe')
      }
      const reviewing = dispatchDeps({ ...deps, agent: deps.agent }, action)
      return [
        step === 'design'
          ? makeDraftAction({ ...agent, step }, reviewing)
          : makeAgentAction({ ...agent, step }, reviewing),
      ]
    }

    if ('ticket' in action) {
      if (!deps.file) {
        throw new ActionUnavailableError(action.name, kind, 'no keep was supplied to actionsFromRecipe')
      }
      // The design note is `<folder>/design.md`; the folder is `ticket:`'s own field, or the default (#1722).
      return [makeFileAction({ name: action.name, path: `${folderWritten(action.ticket)}/${DESIGN_FILE}` }, deps.file)]
    }

    if ('file-brief' in action) {
      if (!deps.fileBrief) {
        throw new ActionUnavailableError(action.name, kind, 'no read was supplied to actionsFromRecipe')
      }
      // No field to pass on: what it reads is the locator the `design` step
      // produced, which arrives on `ActionContext.design` rather than out of the
      // recipe (`fileBriefPlugin` in `@lingtai/recipe` is where that is argued).
      return [makeFileBriefAction({ name: action.name }, deps.fileBrief)]
    }

    if ('watch' in action) {
      if (!deps.watch) {
        throw new ActionUnavailableError(action.name, kind, 'no file list was supplied to actionsFromRecipe')
      }
      // Compiles the globs here, so a bad pattern refuses at configuration time
      // rather than becoming a watch that quietly matches nothing.
      return [makeWatchAction({ name: action.name, watch: action.watch, then: action.then }, deps.watch)]
    }

    if ('worktree' in action) {
      if (!deps.worktree) {
        throw new ActionUnavailableError(action.name, kind, 'no cut was supplied to actionsFromRecipe')
      }
      // `submodules` is required by `worktreePlugin`'s schema rather than
      // defaulted there: a block that named nothing would otherwise cut a tree
      // with empty submodule directories and read as the agent breaking the
      // tests (`#268`). The base is not the block's: it is `branchOf`'s, handed
      // in as `deps.base` — one value that flows (0104 §5).
      if (deps.base === undefined) {
        throw new ActionUnavailableError(action.name, kind, 'no base branch was supplied to actionsFromRecipe')
      }
      return [
        makeWorktreeAction(
          { name: action.name, base: deps.base, submodules: action.worktree.submodules },
          deps.worktree,
        ),
      ]
    }

    if ('merge' in action) {
      if (!deps.merge) {
        throw new ActionUnavailableError(action.name, kind, 'no merge lane was supplied to actionsFromRecipe')
      }
      // `strategy` and nothing else, because the plugin declares nothing else:
      // the base is one value that flows, and a `merge:` block carrying one of
      // its own would manufacture a disagreement between what the pass cut and
      // what it lands (0061 §4, `mergePlugin` in `@lingtai/recipe`).
      return [makeMergeAction({ name: action.name, strategy: action.merge.strategy }, deps.merge)]
    }

    if ('acceptance' in action) {
      if (!deps.acceptance) {
        throw new ActionUnavailableError(action.name, kind, 'no acceptance keep was supplied to actionsFromRecipe')
      }
      if (!deps.agent) {
        throw new ActionUnavailableError(action.name, kind, 'no reviewer was supplied to actionsFromRecipe')
      }
      // Under its own runtime, as `agent:` is, so the spend bills under the one the recipe named.
      const writing = dispatchDeps({ ...deps, agent: deps.agent }, { agent: action.acceptance })
      return [makeAcceptanceAction({ name: action.name }, writing, deps.acceptance)]
    }

    if ('verify' in action) {
      if (!deps.verify) {
        throw new ActionUnavailableError(action.name, kind, 'no verify lane was supplied to actionsFromRecipe')
      }
      return [makeVerifyAction({ name: action.name, environment: action.verify }, deps.verify)]
    }

    if ('queue' in action) {
      if (!deps.queue) {
        throw new ActionUnavailableError(action.name, kind, 'no take was supplied to actionsFromRecipe')
      }
      // All four fields, and the far side re-reads none of them: a `claim` that
      // selected over the recipe while the board drew the action's block would be
      // the ticket taken not being the ticket a reading says was taken (`#269`).
      return [makeQueueAction({ name: action.name, ...action.queue }, deps.queue)]
    }

    if ('human' in action) {
      // Needs nothing: it asks, and the answer arrives later on the same
      // stream. The question is the action's own string.
      return [makeHumanAction({ name: action.name, question: action.human })]
    }

    // `close` and `labels` are effects, not verdicts. The check above refuses
    // one at any step that decides; reaching here is `actionsFromRecipe("end",
    // …)`, which nothing does — `end` is resolved by `end-step.ts` and carried
    // out by `tell.ts`, and there is no pipeline for it to be an action in.
    throw new ActionUnavailableError(
      action.name,
      kind,
      'the `end` step resolves its effects rather than running them as actions — see `resolveEndActions`',
      step,
    )
  })
}
