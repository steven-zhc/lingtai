import {
  assigneeChanges,
  kindsChanges,
  findingsJudgeChanges,
  landingChanges,
  landOnBranchChanges,
  LIMIT_DEFAULTS,
  type RecipeChange,
  newAttemptsChange,
  conflictResolutionsChange,
  refusalFixesChange,
  type Said,
  ticketsChange,
  triageFor,
  turnsChange,
  unboundedTurnsChange,
  wallChange,
} from '@lingtai/recipe'
/**
 * `setupAnswers`: what step 2 of "add a repository" collected, as the
 * `Answers` `applySetup` writes (#971).
 *
 * **Pure, and the form is plain data.** The page holds `SetupForm`; the server
 * builds the changes from it, never the other way round — a client does not
 * hand the writer a `RecipeChange[]`. **The order and the omissions are
 * `askRecipe`'s** (`apps/cli/src/recipe-flow.ts`), because the page and
 * `lingtai add` are held to writing the same text for the same answers: seeds,
 * agents, install and checks, tickets, kinds, then `source.tickets` where the
 * tickets question wrote none, then the landing and the limits. A limit is
 * written only when it differs from the recipe's default.
 */
import { UNBOUNDED } from '@lingtai/recipe/duration'

import { type Answers, reservedNameRefusal } from './apply-setup.ts'
import { personalRefusal } from './personal-branch.ts'
import type { SetupTarget, TicketsProposal } from './propose-setup.ts'
import { hostsRefusal } from './sandbox-step.ts'

/** A GitHub login: letters, digits and single dashes (`loginRefusal`'s shape). */
export const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/

/** The branch a directory with no GitHub base lands on: made from the checked-out one (0104 §15). */
export const LINGTAI_BASE = 'lingtai-base'
/** Where the filtered env file is planted inside the worktree. */
export const ENV_PLANT_AT = '.env.local'

/** The sentence above each block of a new file, keyed by its dotted path. */
export const SAID: Said = {
  runtime: "which agent's attempt this is",
  'steps.implement': 'which agent writes the change',
  'steps.review': 'which agent, if any, reads it cold before it moves on',
  sandbox: "what an agent's commands may reach",
  'steps.prepared': 'getting the worktree ready before the agent starts',
  'steps.build': 'what must pass before review',
  'source.tickets': "where this project's tickets live",
  'source.kinds': 'which labels are work, most wanted first',
  branch: 'the branch this project governs',
  repo: 'where this project pushes',
  'steps.end': 'what happens to the ticket once it ends',
  'steps.proposed': 'what happens once an attempt is ready to land',
  'runtime.limits': 'what one attempt may spend before it comes back to you',
  env: "what the agent's environment is filtered to",
  discuss: 'who answers when a ticket is discussed',
  triage: 'who reads a hold no rule answers',
}

/** `steps.end` of a new GitHub project: close the ticket when landed, and when a person ended it. */
export const END_ACTIONS = [
  { name: 'close the ticket', when: 'landed', close: true },
  { name: 'close the ticket a person ended', when: 'closed', close: true },
]

/** The labels, as `--kinds` parses them: split on commas, trimmed, none empty, none twice. */
export function parseKinds(answer: string): string[] | string {
  const parts = answer
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
  if (parts.length === 0) return 'needs at least one label, comma-separated'
  const seen = new Set<string>()
  for (const label of parts) {
    if (seen.has(label)) return `${label} is named twice — list each label once`
    seen.add(label)
  }
  return parts
}

/** Every answer step 2 collects. Plain data: a client component holds it and a server action receives it. */
export interface SetupForm {
  project: string
  target: SetupTarget
  /** The branch the recipe governs. A local directory's is `LINGTAI_BASE`, which the caller makes. */
  base: string
  /** A local directory's `repo.remote`: the checkout itself (0104 §15). */
  remote: string | null
  install: string
  /** The ticked checks, in order. */
  checks: { name: string; run: string }[]
  writer: string
  /** `none` for no cold reviewer. */
  reviewer: string
  /** The runtime that answers a discussion; empty where none is usable, which writes nothing (#1616). */
  discuss: string
  /** The runtimes signed in here: where the writer cannot triage, `claude-code` is the fallback only if it is one (#1684). */
  signedIn: string[]
  tickets: TicketsProposal['source']
  kinds: string[]
  /** A label that holds a ticket back; empty for none. */
  heldBy: string
  /** Close the ticket when it ends (every target). */
  closeOnEnd: boolean
  /** A person approves the merge: `Yes` is the hold, `No` writes nothing. */
  personApprovesMerge: boolean
  limits: {
    turns: number | 'unbounded'
    wall: string
    refusalFixes: number
    conflictResolutions: number
    newAttempts: number
  }
  /** The writer's runtime enforces no turn count, so the recipe promises none. */
  turnsUnbounded: boolean
  /**
   * The sandbox step (#1160): `null` where it was not asked — an existing recipe, which this never touches.
   * `allow` is the extra hosts; `required` is never written here.
   */
  sandbox: { enabled: boolean; allow: string[] } | null
  /** Does anyone else work on this repository (0130 §1): `team` works on `personal`, `solo` lands on `base`. */
  mode: 'team' | 'solo'
  /** The personal branch of a team project; ignored in solo. */
  personal: string
  /** Whose issues a GitHub team project takes; `null` where nobody is known. Never read from the page — `trusted` reads it again. */
  login: string | null
}

/** What the form refuses before anything is written, by name; `null` where it can be written. */
export function refusalOf(form: SetupForm): string | null {
  const reserved = reservedNameRefusal(form.project)
  if (reserved !== null) return reserved
  if (form.base.trim() === '') return 'there is no base branch — choose the branch this project governs'
  if (form.writer.trim() === '') return 'no agent is chosen yet — choose the agent that writes the change'
  const kinds = parseKinds(form.kinds.join(','))
  if (typeof kinds === 'string') return kinds
  if (form.sandbox !== null && form.sandbox.enabled) {
    const bad = hostsRefusal(form.sandbox.allow)
    if (bad !== null) return bad
  }
  if (form.target.kind === 'local' && form.tickets === 'github') {
    return 'a project with no owner cannot take its tickets from GitHub — there is no repository to read issues from'
  }
  if (form.mode === 'team') {
    const bad = personalRefusal(form.personal, form.base)
    if (bad !== null) return bad
    if (form.target.kind === 'github' && (form.login === null || !GITHUB_LOGIN.test(form.login))) {
      return form.login === null || form.login === ''
        ? 'a team project takes the issues assigned to you — give your GitHub login'
        : `${form.login} is not a GitHub login (letters, digits and single -)`
    }
  }
  return null
}

/** A recipe refuses ":" in an action name (it is the conductor's namespace), and a script's name or a typed command may carry one. */
export const actionNameOf = (name: string): string => name.replaceAll(':', '-')

/** Names in a step must be unique, and ":" → "-" can make two distinct ones equal (`lint:check`, `lint-check`): the later gets `-2`, `-3`… */
function runsOf(checks: readonly { name: string; run: string }[]): { name: string; run: string }[] {
  const taken = new Set<string>()
  return checks.map((c) => {
    const base = actionNameOf(c.name)
    let name = base
    for (let n = 2; taken.has(name); n++) name = `${base}-${n}`
    taken.add(name)
    return { name, run: c.run }
  })
}

/** `sandbox: { enabled: true }` with `network.allow` only where hosts were added; off is `{ enabled: false }`. Never `required`. */
export function sandboxChanges(answer: { enabled: boolean; allow: readonly string[] }): RecipeChange[] {
  if (!answer.enabled) return [{ path: ['sandbox'], value: { enabled: false } }]
  return [
    {
      path: ['sandbox'],
      value: answer.allow.length === 0 ? { enabled: true } : { enabled: true, network: { allow: [...answer.allow] } },
    },
  ]
}

/** The changes, in `askRecipe`'s order. */
/**
 * The sentence saying why a new recipe declares no `triage:` (#1684), or `null` where it declares one or the recipe is
 * already on disk. The preview shows it beside the file, so a person sees triage is off before Add.
 */
export function triageNote(form: Pick<SetupForm, 'writer' | 'signedIn'>, rewrite: boolean): string | null {
  if (rewrite) return null
  const triage = triageFor(form.writer, form.signedIn)
  return 'none' in triage ? triage.none : null
}

/**
 * **`rewrite` is a recipe already on disk** — a registration that failed after
 * the write, now retried. `setRecipe` sets only the paths it is given, so an
 * answer that is the default and is normally omitted would leave the failed
 * attempt's value standing: those are written explicitly then. On an absent
 * file they are still omitted, which is what `lingtai add` writes.
 */
export function setupChanges(
  form: SetupForm,
  rewrite = false,
  rawClaim: readonly unknown[] | null = null,
): RecipeChange[] {
  const github = form.target.kind === 'github'
  const endChanges: RecipeChange[] = form.closeOnEnd
    ? [{ path: ['steps', 'end'], value: END_ACTIONS }]
    : rewrite
      ? [{ path: ['steps', 'end'], value: [] }]
      : []
  const changes: RecipeChange[] = github
    ? [{ path: ['branch', 'main'], value: form.base }, { path: ['env', 'plantAt'], value: ENV_PLANT_AT }, ...endChanges]
    : [
        // Solo lands on `lingtai-base`; a team project's `branch.main` is the branch the directory is on (0130 §2).
        ...landOnBranchChanges(form.base, []),
        { path: ['repo', 'remote'], value: form.remote },
        { path: ['env', 'plantAt'], value: ENV_PLANT_AT },
        ...endChanges,
      ]

  if (form.mode === 'team') {
    changes.push({ path: ['mode'], value: 'team' }, { path: ['branch', 'personal'], value: form.personal })
    // A local store's *mine* is every ticket (0130 §3): no login, no assignee.
    if (github && form.login !== null) changes.push(...assigneeChanges({ login: form.login, take: 'mine' }, rawClaim))
  } else {
    // Every recipe setup writes names its mode, solo as well as team.
    changes.push({ path: ['mode'], value: 'solo' })
    if (rewrite) {
      // A retry from team to solo: `branch.personal` is refused in solo, so a failed team attempt's value is removed.
      // And Team's `take: mine` goes with it: Solo takes every ticket.
      changes.push({ path: ['branch', 'personal'], value: undefined }, ...assigneeChanges({ take: 'all' }, rawClaim))
    }
  }

  changes.push({ path: ['runtime', 'agent'], value: form.writer })
  if (form.turnsUnbounded) changes.push(unboundedTurnsChange())
  changes.push({ path: ['steps', 'implement'], value: [{ name: 'write the change', agent: form.writer, prompt: '' }] })
  changes.push({
    path: ['steps', 'review'],
    value: form.reviewer === 'none' ? [] : [{ name: 'review', agent: form.reviewer, prompt: '' }],
  })

  // The discussion agent: written as chosen, and nothing where no runtime is usable (#1615's absent rule decides then).
  if (form.discuss !== '') changes.push({ path: ['discuss', 'agent'], value: form.discuss })

  // A new recipe declares who triages a hold (#1684); one already on disk is never given the block, as for the sandbox.
  if (!rewrite) {
    const triage = triageFor(form.writer, form.signedIn)
    if ('value' in triage) changes.push({ path: ['triage'], value: triage.value })
  }

  // A recipe already on disk is never given the block (#1160): the step is asked of a new one only.
  if (!rewrite && form.sandbox !== null) changes.push(...sandboxChanges(form.sandbox))

  changes.push({
    path: ['steps', 'prepared'],
    value: form.install.trim() === '' ? [] : [{ name: 'install', run: form.install.trim() }],
  })
  changes.push({ path: ['steps', 'build'], value: runsOf(form.checks) })

  // `askTickets`: a local project writes `db`; a GitHub one writes nothing where the answer is the current `github`.
  if (!github) changes.push(ticketsChange('db'))
  else if (form.tickets !== 'github') changes.push(ticketsChange(form.tickets))
  changes.push(...kindsChanges(form.kinds, null))
  if (!changes.some((c) => c.path.join('.') === 'source.tickets')) {
    changes.push(ticketsChange(form.tickets))
  }
  if (form.heldBy.trim() !== '') changes.push({ path: ['source', 'exclude'], value: [form.heldBy.trim()] })
  else if (rewrite) changes.push({ path: ['source', 'exclude'], value: [] })

  // The hold first, then the writer's judge for `findings` (#1448), as one `steps.proposed` value on every path.
  const holdChanges = form.personApprovesMerge ? landingChanges({ land: 'hold' }, []) : []
  const proposedSoFar = (holdChanges[0]?.value as unknown[] | undefined) ?? []
  const judgeChanges = findingsJudgeChanges(form.writer, proposedSoFar)
  const proposedChanges = judgeChanges.length > 0 ? judgeChanges : holdChanges
  if (proposedChanges.length > 0) changes.push(...proposedChanges)
  else if (rewrite) changes.push({ path: ['steps', 'proposed'], value: [] })

  const limits = form.limits
  if (rewrite || limits.refusalFixes !== LIMIT_DEFAULTS.attempt.refusalFixes) {
    changes.push(refusalFixesChange(limits.refusalFixes))
  }
  if (rewrite || limits.conflictResolutions !== LIMIT_DEFAULTS.attempt.conflictResolutions) {
    changes.push(conflictResolutionsChange(limits.conflictResolutions))
  }
  if (rewrite || limits.wall !== LIMIT_DEFAULTS.run.wall) changes.push(wallChange(limits.wall))
  if (!form.turnsUnbounded) {
    if (limits.turns === 'unbounded') changes.push(turnsChange(UNBOUNDED))
    else if (rewrite || limits.turns !== LIMIT_DEFAULTS.run.turns) changes.push(turnsChange(limits.turns))
  }
  if (rewrite || limits.newAttempts !== LIMIT_DEFAULTS.ticket.newAttempts) {
    changes.push(newAttemptsChange(limits.newAttempts))
  }
  return changes
}

/** The form as the `Answers` `applySetup` and `previewSetup` take. */
export function setupAnswers(form: SetupForm, rewrite = false, rawClaim: readonly unknown[] | null = null): Answers {
  return { project: form.project, changes: setupChanges(form, rewrite, rawClaim), said: SAID }
}
