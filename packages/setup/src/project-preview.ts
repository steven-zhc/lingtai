/** A preview is an isolated list walk. Adoption copies its answers, never replays its reads or writes. */
import type { Recipe } from '@lingtai/recipe'
import { Effect } from 'effect'

import { projectContext, projectList, type ProjectContext } from './project-list.ts'
import { runSetupList, setupRows, type SetupInput, type SetupRow } from './setup-list.ts'

export function forkProjectContext(ctx: ProjectContext): ProjectContext {
  const fork = projectContext({
    ...ctx,
    seeds: structuredClone(ctx.pending),
    // Construct the list without the trial capability, too: applicability captures the ports.
    ports: { ...ctx.ports, trial: undefined },
  })
  fork.answers = structuredClone(ctx.answers)
  return fork
}

export function runProjectList(
  ctx: ProjectContext,
  input: SetupInput<ProjectContext>,
  previewInput: SetupInput<ProjectContext>,
  /** Draws the rows of the preview, given the draft's resolved recipe. The caller owns width and colour; the rows are the card's (0125 §9). */
  draw: (rows: readonly SetupRow[], recipe: Recipe) => readonly string[],
) {
  return Effect.gen(function* () {
    const list = projectList(ctx.ports)
    const split = list.findIndex((q) => q.defaultsSwitch)
    const prefix = yield* runSetupList(list.slice(0, split), input, ctx)
    if (prefix.refused !== undefined) return { ...prefix, rows: [] as SetupRow[] }
    const configuration = list.slice(split + 1).filter((q) => q.id !== 'trial' && q.id !== 'register')
    const fork = forkProjectContext(ctx)
    const previewList = projectList(fork.ports).filter((q) => configuration.some((c) => c.id === q.id))
    const preview = yield* runSetupList(previewList, { ...previewInput, log: () => {}, answersAreDefaults: true }, fork)
    // Disabling the capability in the fork must not describe the preview as lacking a checkout: read the live ports.
    if ((fork.answers.checks?.length ?? 0) > 0) {
      const flag = ctx.flags['check-build']
      fork.answers.trial = {
        trial: 'not-run',
        because:
          ctx.ports.trial === undefined
            ? 'no checkout'
            : flag === 'no'
              ? 'declined'
              : flag === 'yes'
                ? 'will run'
                : input.defaults || !input.interactive
                  ? 'defaults'
                  : 'will run',
      }
    }
    const resolution = fork.view.resolution()
    const failure =
      preview.refused ??
      ('error' in resolution
        ? `this setup does not resolve — ${resolution.error instanceof Error ? resolution.error.message : String(resolution.error)}`
        : undefined)
    // The trial is not walked in the fork, but its row is drawn: it reads the answer set above.
    const rows = setupRows([...previewList, ...list.filter((q) => q.id === 'trial')], fork)
    const why =
      failure === undefined && !('error' in resolution)
        ? [...draw(rows, resolution.value.recipe)]
        : [preview.failedId === undefined ? failure! : `${preview.failedId}  could not read — ${failure}`]
    const beforeChoice = structuredClone(ctx.answers)
    const question = { ...list[split]!, why }
    const choice = yield* runSetupList([question], input, ctx)
    const entries = [...prefix.entries, ...choice.entries]
    if (choice.refused !== undefined) return { ...choice, entries, rows: [] as SetupRow[] }
    if (ctx.answers.defaults === 'yes') {
      if (failure !== undefined) {
        ctx.answers = beforeChoice
        return { refused: failure, entries, deferred: [], rows: [] as SetupRow[] }
      }
      ctx.pending.splice(0, ctx.pending.length, ...fork.pending)
      ctx.answers = { ...fork.answers, defaults: 'yes' }
      if (ctx.ports.trial === undefined && (ctx.answers.checks?.length ?? 0) > 0)
        ctx.answers.trial = { trial: 'not-run', because: 'no checkout' }
      // Preview diagnostics are discarded. Completion still runs against the live ports.
      // The switch is on, the flag is not: the trial descriptor owns the safe defaults rule; registration retains the original input.
      const trial = yield* runSetupList(
        list.filter((q) => q.id === 'trial'),
        { ...input, switchedOn: true },
        ctx,
      )
      const registration =
        trial.refused === undefined
          ? yield* runSetupList(
              list.filter((q) => q.id === 'register'),
              input,
              ctx,
            )
          : trial
      return {
        ...registration,
        entries: [
          ...entries,
          ...preview.entries.map((e) => ({ ...e, asked: false })),
          ...trial.entries,
          ...(trial.refused === undefined ? registration.entries : []),
        ].sort((a, b) => list.findIndex((q) => q.id === a.id) - list.findIndex((q) => q.id === b.id)),
        rows: setupRows(list, ctx),
      }
    }
    const rest = yield* runSetupList(list.slice(split + 1), input, ctx)
    return { ...rest, entries: [...entries, ...rest.entries], rows: setupRows(list, ctx) }
  })
}
