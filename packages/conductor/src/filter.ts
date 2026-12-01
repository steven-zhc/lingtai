/**
 * What a project will and will not take, in one value and one wording.
 *
 * The reason this is a module rather than three call sites is #76. The recipe
 * on `main` was edited to name a label the core's `WorkKind` enum did not have,
 * so it stopped parsing and *every* issue in the project vanished from the
 * queue — including the two open bugs. The reason existed the whole time:
 * `resolveRecipe` throws with the offending path, `conduct.ts` puts it in
 * `outcome.refused`, and `lingtai status` prints it. It was simply nowhere the
 * operator was looking, and the operator's report was "I still don't know why
 * the issues weren't picked up."
 *
 * So: **a project's filter is stated where it is taken, before it is taken**,
 * and a project whose recipe will not resolve is a line that says so rather
 * than an absence. `lingtai daemon`, `lingtai status`, `lingtai doctor` and the
 * board all read this, which is what stops any two of them disagreeing about
 * whether a queue is empty or unreadable.
 */
import { STEPS, type Step, type ProjectState } from '@lingtai/domain'
import { githubClientAuth, hasGitHubAuth } from '@lingtai/env'
import { createGitHubClient, type GhRun, type GitHubClient } from '@lingtai/github'
import {
  type AssigneeRule,
  OldSpellingRefusedError,
  type OldSpelling,
  parseDuration,
  type Recipe,
  type ResolvedRecipe,
  type TurnLimit,
} from '@lingtai/recipe'
import {
  assigneeOf,
  backoffOf,
  boundsBesides,
  ceilingOf,
  excludeOf,
  kindsOf,
  limitsFor,
  remoteOf,
  selectionOf,
  ticketSourceOf,
  type Selection,
  type StepBound,
} from '@lingtai/recipe/settings'
import { Cause, Effect } from 'effect'

import { attemptCeiling, runBound } from './ceiling.ts'
import { hasTicketLinks, type TicketLink } from './db-tickets.ts'
import type { TicketSource } from './discover.ts'
import { asFailure } from './port-face.ts'
import { currentRecipeEffect } from './projects.ts'
import {
  ticketedClientOf,
  ticketsForEffect,
  type TicketsFor,
  type Tickets,
  type TicketedClient,
  type TicketsForOptions,
} from './ticket-store.ts'

// Its own file so a page can call it in the browser (#164); every caller that
// imported it from here still does.
export { attemptCeiling, runBound }

/**
 * One thing the recipe configures at a point, and what bounds it.
 *
 * `budgetMs` is null where nothing does — a reviewer, a watch, a person. An
 * absent budget is not an unlimited one; it is a thing with no clock on it, and
 * a card that showed `0` there would say the opposite.
 */
export interface PlannedAction {
  name: string
  budgetMs: number | null
}

/**
 * Every one of the ten steps, in pass order, with what runs at each.
 *
 * All ten are present even where nothing is configured, because an empty step
 * is `skipped` and the skip has to be visible (ADR 0016 §4,
 * [0061](../../../doc/decisions-archive/0061-the-recipe-is-the-pipeline.md) §5) — a
 * step that is merely absent from this map is indistinguishable from one that
 * was configured and silently did not run.
 */
export type StepPlan = ReadonlyMap<Step, readonly PlannedAction[]>

/**
 * The recipe's gates, with every duration already a number.
 *
 * Lifted out of the recipe for the reason `backoffMs` is: no caller reads a
 * duration string, so nothing downstream gets its own idea of what `20m` is.
 * The board needs it to say how far into its timeout a running gate has got,
 * which is the difference between *slow* and *about to be killed* (#79).
 */
export function stepPlan(recipe: Recipe): StepPlan {
  return new Map(
    STEPS.map((step) => [
      step,
      recipe.steps[step].map((action) => ({
        name: action.name,
        // Only a command has a clock. `parseDuration` throws on nonsense, and a
        // recipe that resolved has already been through the schema's check.
        budgetMs: 'run' in action ? parseDuration(action.timeout) : null,
      })),
    ]),
  )
}

/**
 * Resolved or refused, and never a third thing.
 *
 * `ok: false` covers every way the recipe can fail to be read — missing,
 * unparseable, an App that cannot reach the repository, an owner that was never
 * recorded. They are one fact from where an operator sits: nothing will be
 * taken from this project, and here is why.
 */
export type ProjectFilter =
  | {
      project: string
      ok: true
      /** Of the *resolved* recipe. Identifies which configuration this is. */
      configHash: string
      /**
       * The base branch this recipe governs. Since #180 the recipe is read from
       * this machine rather than from that branch, and `provenance` says from
       * where.
       */
      ref: string
      /**
       * Where each value came from — the recipe file, the machine file,
       * detection or a default — keyed by its path in the recipe. What
       * `lingtai doctor` prints, because a value that can come from four places
       * is not answerable by reading one file.
       */
      provenance: Readonly<Record<string, string>>
      /** The labels that name work, most wanted first. */
      kinds: readonly string[]
      /** The labels that keep an agent off a ticket. */
      exclude: readonly string[]
      /**
       * What one pass may spend: `runtime.limits`, as numbers.
       *
       * Lifted out of the recipe for the same reason `kinds` is: this is a
       * thing an operator has to be able to read without opening Lingtai's
       * source (0025 §2), and every place that says what a project will do
       * reads this shape rather than the recipe.
       *
       * **All four together, because the interesting number is not any of
       * them** ([0039](../../../doc/decisions-archive/0039-the-worktree-is-the-whole-of-a-pass.md) §3,
       * [0040](../../../doc/decisions-archive/0040-rounds-bound-depth-restarts-bound-breadth.md) §5).
       * What an operator actually needs is
       * `(restarts + 1) × (rounds + 1) × wall`, and this is where the numbers
       * that make it live in one place. `wallMs` is parsed here so no caller
       * reads a duration string.
       */
      /**
       * **`steps` is the other dispatching steps, since a dispatch may narrow**
       * (`#314`, 0070 §5). The five numbers above are `implement`'s, because
       * `rounds` are rounds at `implement` and they are what the product
       * multiplies; a `review` or a `judge` bounded differently is named here
       * rather than averaged in, and a recipe that narrows nothing carries an
       * empty list and reads exactly as it did.
       */
      limits: {
        refusalFixes: number
        conflictResolutions: number
        newAttempts: number
        turns: TurnLimit
        wall: string
        wallMs: number
        triage?: { turns: number; wall: string; usd: number }
        usd?: number
        steps: readonly StepBound[]
      }
      /**
       * How long a failed attempt keeps its own ticket out of the queue,
       * `source.backoff` in milliseconds
       * ([0028](../../../doc/decisions-archive/0028-the-backoff-is-the-recipes.md)).
       *
       * Lifted out for the reason `limits` is, and it is the same kind of
       * thing: a default that spends money — or, here, one that decides when
       * money is spent next — has to be readable without opening Lingtai's
       * source. Parsed once here so that no caller reads a duration string.
       */
      backoffMs: number
      /**
       * What runs at each of the ten steps, with the timeouts as numbers.
       *
       * Lifted for the reason `backoffMs` is, and used for the same kind of
       * thing: a gate's timeout is the denominator a running card measures
       * against, and the board must not parse `20m` itself (#79).
       */
      plan: StepPlan
      /**
       * The recipe and the client that read it, carried so a caller does not
       * fetch either twice. **Not what asks GitHub what is offered** — that is
       * `tickets`, below. For a GitHub project this is the `GitHubClient`
       * itself; for a project with no owner (#354) there is no `GitHubClient`
       * to carry, so this is `tickets` again — nothing reads `filter.client`
       * today, so the two are indistinguishable to every caller there is.
       */
      recipe: Recipe
      client: TicketSource
      /**
       * Where this project's tickets actually come from — `client` itself for
       * `github`, or `dbTickets` for `db` (`ticketsFor`, `#382`). **This is
       * what a caller that wants to go on and ask what is offered reads** —
       * the queue and the board's Queued column both do — so a `db` project
       * is asked nothing of GitHub for its tickets.
       */
      tickets: TicketSource
      /**
       * What reads a ticket's blockers (#954, #1226): the GitHub client when it
       * is also `tickets`, or the `dbTickets` store for a `db` project, with or
       * without an owner. Null only for a source with no link verbs (tests'
       * `memoryTickets`) — link verbs stay off `Tickets` on purpose.
       */
      links: TicketLinks
    }
  | {
      project: string
      ok: false
      problem: string
      /** Set when the recipe was refused for an old spelling (#1308): what `lingtai doctor` names and `--fix` rewrites. */
      oldSpellings?: readonly OldSpelling[]
    }

/** What the board asks for a ticket's blockers: the repository its numbers belong to, and the read. */
export type TicketLinks = {
  repository: string
  /** `firstPageOnly`: one request, whose 100 may be the start of a longer list (#1423). */
  listBlockedBy(issue: number, firstPageOnly?: boolean): Promise<readonly TicketLink[]>
} | null

export type { TicketLink }

/** GitHub's client when it is the source, else the `db` store `ticketsFor` built (one store, one memo); else null. */
function ticketLinksOf(project: string, tickets: TicketSource, gh: GitHubClient | null): TicketLinks {
  if (gh !== null && (tickets as unknown) === gh) {
    return {
      // A getter, so building the filter reads nothing from the client — doctor's
      // offline one throws on any read ("any question it is asked is a bug, said
      // so"). Never spread or serialise this object: that calls the getter.
      get repository() {
        return `${gh.owner}/${gh.repo}`
      },
      listBlockedBy: (n, firstPageOnly) => gh.listBlockedBy(n, firstPageOnly),
    }
  }
  if (hasTicketLinks(tickets)) return { repository: project, listBlockedBy: (n) => tickets.listBlockedBy(n) }
  return null
}

/** Builds a client for a project, or throws saying why it cannot. */
export type ClientFor = (state: ProjectState) => Promise<GitHubClient>

/** `ClientFor` as an Effect: the failure is the reason the project cannot be reached. */
export type ClientForEffect = (state: ProjectState) => Effect.Effect<GitHubClient, Error>

/**
 * Reads a project's recipe from its base branch.
 *
 * `currentRecipe` for everything that conducts, and that is the point of the
 * seam rather than an aside: a conductor's resolve *is* the governance act
 * (0005), so it reads the file every time and this default must not become
 * something else. What a board does is a different question — it re-renders on
 * every append (#112) and asks the same branch the same thing several times a
 * second — and the answer to that one lives with the board.
 */
export type RecipeFor = (state: ProjectState, client: unknown) => Promise<ResolvedRecipe>

/** `RecipeFor` as an Effect: a recipe that will not resolve is a typed failure carrying its message. */
export type RecipeForEffect = (state: ProjectState, client: unknown) => Effect.Effect<ResolvedRecipe, Error>

/**
 * The three seams a test hands a face, lifted to the Effects the `…Effect`
 * functions take: each is **one lift**, the rejection kept as the failure
 * unchanged. Left out, each is the Effect default itself.
 */
export const clientForSeam = (clientFor: ClientFor | undefined): ClientForEffect =>
  clientFor === undefined
    ? (state) => githubClientForEffect(state)
    : (state) => Effect.tryPromise({ try: () => clientFor(state), catch: asFailure })

export const recipeForSeam = (recipeFor: RecipeFor | undefined): RecipeForEffect =>
  recipeFor === undefined
    ? (state, client) => currentRecipeEffect(state, client)
    : (state, client) => Effect.tryPromise({ try: () => recipeFor(state, client), catch: asFailure })

export const ticketsOfSeam = (ticketsOf: TicketsFor | undefined): typeof ticketsForEffect =>
  ticketsOf === undefined
    ? ticketsForEffect
    : (state, recipe, client, options) =>
        Effect.tryPromise({ try: () => ticketsOf(state, recipe, client, options), catch: asFailure })

/**
 * The `ClientFor` everything outside a test uses.
 *
 * Throws with the reason rather than returning null. A project that cannot be
 * reached and a recipe that will not parse are the same fact to whoever is
 * reading the output — nothing will be taken from here — so they take the same
 * road out, and none of the four callers has to remember a second branch. This
 * is where "an App that is misconfigured" stopped being an empty column.
 */
export function githubClientForEffect(
  state: ProjectState,
  signal?: AbortSignal,
  /** The `gh` runner a test hands in; read only where the machine is on `gh`. */
  gh?: GhRun,
): Effect.Effect<GitHubClient, Error> {
  return Effect.gen(function* () {
    if (!hasGitHubAuth()) {
      return yield* Effect.fail(new Error('no GitHub App configured, so GitHub cannot be asked about this project'))
    }
    if (!state.project) return yield* Effect.fail(new Error('no repository name recorded — re-run lingtai add'))
    if (!state.owner) return yield* Effect.fail(new Error('no owner recorded — re-run lingtai add to record it'))
    const { owner, project } = { owner: state.owner, project: state.project }
    return yield* Effect.tryPromise({
      try: () =>
        createGitHubClient({
          auth: githubClientAuth(),
          owner,
          repo: project,
          signal,
          ...(gh === undefined ? {} : { gh }),
        }),
      catch: asFailure,
    })
  })
}

/** `githubClientForEffect` as the promise the CLI and the board await (a listed face, #790). */
export function githubClientFor(state: ProjectState, signal?: AbortSignal, gh?: GhRun): Promise<GitHubClient> {
  return Effect.runPromise(githubClientForEffect(state, signal, gh))
}

/**
 * Why a project with no owner will take nothing, or null when it will.
 *
 * `state.owner === null` is also true of a GitHub project registered before
 * `ProjectConfigured` carried one (`@lingtai/domain`'s `ProjectState.owner`),
 * and for such a project the missing `source.tickets: db` is the first thing
 * it hits — so that sentence keeps `githubClientFor`'s own advice to re-run
 * `lingtai add <owner>/<repo>`, rather than only offering the setting a
 * project registered `--local` actually wants.
 *
 * The `db` check first and the `remote` check second, matching `lingtai
 * run`'s own order (`run.ts`) — both call this rather than keeping two copies
 * of the wording, which is #76's lesson: a sentence written twice drifts.
 */
export function ownerlessRefusal(project: string, recipe: Recipe): string | null {
  if (ticketSourceOf(recipe) !== 'db') {
    return `${project} has no owner and its recipe does not say source.tickets: db — write source.tickets: db, or re-run lingtai add <owner>/<repo> to record the owner`
  }
  if (remoteOf(recipe) === null) {
    return `${project} has no owner and its recipe names no repo.remote — re-run lingtai add --local`
  }
  return null
}

/**
 * One project's client and the recipe it resolved to, with the ticket verbs
 * already taken from `ticketsFor` (#382, #383).
 *
 * The same sequence `projectFilter` runs, below: build the client, resolve
 * the recipe against it, then ask `ticketsFor` where this project's tickets
 * actually live — `client` itself for `github`, `dbTickets` for `db`. Before
 * this, the commands that touch a ticket outside a pass — the board's
 * actions, `lingtai backlog`, `close`, `approve`, `end replay` and
 * `discuss` — built the first and stopped, so a `db` project's tickets were
 * read and written as GitHub issues that do not exist wherever those commands
 * touched them.
 *
 * `options.tickets` exists for the unit tests: handed a `:memory:` SQLite and
 * a fake log, `ticketsFor` never reaches `processTicketSqlEffect()`'s default,
 * which `HOME=/nonexistent pnpm test` cannot open.
 */
export function projectClientEffect(
  state: ProjectState,
  options: { clientFor?: ClientForEffect; recipeFor?: RecipeForEffect; tickets?: TicketsForOptions } = {},
): Effect.Effect<{ client: TicketedClient; resolved: ResolvedRecipe }, Error> {
  const clientFor = options.clientFor ?? ((s: ProjectState) => githubClientForEffect(s))
  const recipeFor = options.recipeFor ?? ((s: ProjectState, c: unknown) => currentRecipeEffect(s, c))
  return Effect.gen(function* () {
    const client = yield* clientFor(state)
    const resolved = yield* recipeFor(state, client)
    const tickets = yield* ticketsForEffect(state, resolved.recipe, client, options.tickets)
    return { client: ticketedClientOf(client, tickets), resolved }
  })
}

/** `projectClientEffect` over promise seams, as the promise the CLI and the board await (a listed face, #790). */
export function projectClient(
  state: ProjectState,
  options: { clientFor?: ClientFor; recipeFor?: RecipeFor; tickets?: TicketsForOptions } = {},
): Promise<{ client: TicketedClient; resolved: ResolvedRecipe }> {
  return Effect.runPromise(
    projectClientEffect(state, {
      clientFor: clientForSeam(options.clientFor),
      recipeFor: recipeForSeam(options.recipeFor),
      tickets: options.tickets,
    }),
  )
}

/**
 * Reads one project's recipe and reduces it to what it will take.
 *
 * Never throws. A caller asking "what will this project take" always gets an
 * answer, and "it could not be read, because …" is one of the answers rather
 * than an exception the caller may or may not remember to catch — which is the
 * shape of the empty catch this replaces.
 *
 * **A project with no owner (`state.owner === null`, #354) builds no
 * `GitHubClient`.** There is no App to build one from, so `clientFor` is
 * skipped and the recipe is resolved without one — safe, because
 * `currentRecipe` ignores its second argument (`projects.ts`). What such a
 * project will take still has to agree with `lingtai run`'s own refusal
 * (`ownerlessRefusal`, checked inside the `try` below so it comes out through
 * the same `ok: false` every other refusal here does) and, past that, with
 * `ticketsOf` — never asked for a `client` argument it does not have.
 */
export function projectFilterEffect(
  state: ProjectState,
  clientFor: ClientForEffect = (s) => githubClientForEffect(s),
  recipeFor: RecipeForEffect = (s, c) => currentRecipeEffect(s, c),
  ticketsOf: typeof ticketsForEffect = ticketsForEffect,
): Effect.Effect<ProjectFilter> {
  const project = state.project ?? '(unnamed)'
  return Effect.gen(function* () {
    let resolved: ResolvedRecipe
    let client: TicketSource
    let tickets: TicketSource
    let links: TicketLinks = null
    if (state.owner === null) {
      resolved = yield* recipeFor(state, undefined)
      const refusal = ownerlessRefusal(project, resolved.recipe)
      if (refusal) return yield* Effect.fail(new Error(refusal))
      // Never read: the refusal above already requires `source.tickets: db`,
      // `ticketsFor`'s only branch that does not pass its third argument
      // straight through.
      const dbTickets = yield* ticketsOf(state, resolved.recipe, undefined as unknown as Tickets)
      tickets = dbTickets
      client = dbTickets
      links = ticketLinksOf(project, dbTickets, null)
    } else {
      const ghClient = yield* clientFor(state)
      resolved = yield* recipeFor(state, ghClient)
      tickets = yield* ticketsOf(state, resolved.recipe, ghClient)
      client = ghClient
      links = ticketLinksOf(project, tickets, ghClient)
    }
    const filter: ProjectFilter = {
      project,
      ok: true,
      configHash: resolved.configHash,
      ref: resolved.ref,
      provenance: resolved.provenance ?? {},
      kinds: kindsOf(resolved.recipe),
      exclude: excludeOf(resolved.recipe),
      limits: {
        // the attempt's and the ticket's bounds are the ceiling's by
        // definition (0040); `turns` and `wall` are what `implement` may spend,
        // which is the ceiling unless a dispatch there narrowed it (`#314`).
        refusalFixes: ceilingOf(resolved.recipe).attempt.refusalFixes,
        conflictResolutions: ceilingOf(resolved.recipe).attempt.conflictResolutions,
        newAttempts: ceilingOf(resolved.recipe).ticket.newAttempts,
        turns: limitsFor(resolved.recipe, 'implement').turns,
        wall: limitsFor(resolved.recipe, 'implement').wall,
        wallMs: parseDuration(limitsFor(resolved.recipe, 'implement').wall),
        usd: ceilingOf(resolved.recipe).run.usd,
        steps: boundsBesides(resolved.recipe, 'implement'),
        ...(resolved.recipe.triage === undefined ? {} : { triage: resolved.recipe.triage.limits }),
      },
      backoffMs: parseDuration(backoffOf(resolved.recipe)),
      plan: stepPlan(resolved.recipe),
      recipe: resolved.recipe,
      client,
      tickets,
      links,
    }
    return filter
  }).pipe(
    // **The cause, not only the failure**: a throw in the store, the recipe
    // seam or `parseDuration` is a defect, and it is still an answer (#64, #134).
    Effect.catchCause((cause) => {
      const err = Cause.squash(cause) as Error
      return Effect.succeed<ProjectFilter>({
        project,
        ok: false,
        problem: oneLine(err.message),
        ...(err instanceof OldSpellingRefusedError ? { oldSpellings: err.spellings } : {}),
      })
    }),
  )
}

/** `projectFilterEffect` over promise seams, as the promise the CLI and the board await (a listed face, #790). */
export function projectFilter(
  state: ProjectState,
  clientFor?: ClientFor,
  recipeFor?: RecipeFor,
  ticketsOf?: TicketsFor,
): Promise<ProjectFilter> {
  return Effect.runPromise(
    projectFilterEffect(state, clientForSeam(clientFor), recipeForSeam(recipeFor), ticketsOfSeam(ticketsOf)),
  )
}

export function projectFiltersEffect(
  projects: readonly ProjectState[],
  clientFor: ClientForEffect = (s) => githubClientForEffect(s),
  recipeFor: RecipeForEffect = (s, c) => currentRecipeEffect(s, c),
): Effect.Effect<ProjectFilter[]> {
  return Effect.forEach(projects, (p) => projectFilterEffect(p, clientFor, recipeFor), { concurrency: 'unbounded' })
}

/**
 * `RecipeInvalidError` puts one problem per line, which reads well in a thrown
 * message and badly in a column. Reduced to one line here, keeping every problem.
 */
function oneLine(message: string): string {
  return message.replace(/\s*\n\s*/g, ' ').trim()
}

/** Wide enough for the project names this has, and stable so the block aligns. */
const NAME_WIDTH = 14

/**
 * The block a person reads: two or three lines per project, aligned.
 *
 *     lingtai        recipe 3f8a1c2b9d04 from main
 *       picks up     bug > tech-debt > feature   (in priority order)
 *       excludes     blocked, in-progress, lingtai:hold
 *
 * and, for one that will not resolve, the same slot rather than a gap:
 *
 *     lingtai        RECIPE INVALID — source.kinds.3: Invalid option …
 *                    nothing will be taken from this project
 *
 * Loud on purpose. The failure it names cost a whole queue and read, from
 * outside, exactly like a backlog nobody had labelled.
 */
export function describeFilter(filter: ProjectFilter, options: DescribeFilterOptions = {}): string[] {
  const name = filter.project.padEnd(NAME_WIDTH)
  const gap = ' '.repeat(NAME_WIDTH)
  if (!filter.ok) {
    return [`${name} RECIPE INVALID — ${filter.problem}`, `${gap} nothing will be taken from this project`]
  }
  const [recipe, ...rest] = filterFacts(filter)
  // `filterFacts` stays the whole count (`lingtai status` reads it); only this reader may shorten the row (#1579).
  const said = (key: string, value: string): string =>
    key === 'an attempt' && options.attempt === 'run' ? runBoundOf(filter) : value
  return [
    `${name} ${recipe![0]} ${recipe![1]}`,
    ...rest.map(([key, value]) => `  ${key.padEnd(FACT_KEY_WIDTH)}${said(key, value)}`),
  ]
}

/**
 * What stops one run in a resolved project: `runtime.limits.run`'s figures, **not** `filter.limits`' `wall` and `turns`,
 * which are what `implement` may spend and a dispatch there may have narrowed (#314). Another step can still run for
 * the whole of `run`.
 */
export function runBoundOf(filter: Extract<ProjectFilter, { ok: true }>): string {
  return runBound(ceilingOf(filter.recipe).run)
}

/**
 * How the `an attempt` row reads (#1579): `'whole'` is `attemptCeiling`'s count, the default; `'run'` is one line on
 * what bounds a run, for a start that is not verbose.
 */
export interface DescribeFilterOptions {
  attempt?: 'whole' | 'run'
}

const FACT_KEY_WIDTH = 13

/**
 * `describeFilter`'s content as key/value pairs, for a reader that lays it out
 * itself (`lingtai status`, #618) — the same words, so the two cannot disagree (#76).
 * An invalid recipe is one pair, `recipe`, and a second with no key.
 */
export function filterFacts(filter: ProjectFilter): readonly (readonly [string, string])[] {
  if (!filter.ok) {
    return [
      ['recipe', `INVALID — ${filter.problem}`],
      ['', 'nothing will be taken from this project'],
    ]
  }
  const order = filter.kinds.length > 1 ? '   (in priority order)' : ''
  return [
    ['recipe', `${filter.configHash.slice(0, 12)} from ${filter.ref}`],
    ['picks up', `${filter.kinds.join(' > ')}${order}`],
    ['excludes', filter.exclude.length > 0 ? filter.exclude.join(', ') : 'nothing'],
    // With the login in it, because a wrong login is the mistake this setting
    // can have, and it should be readable before it hands over somebody else's
    // tickets rather than only after (0046 §2, #181).
    ['assignee', describeAssignee(assigneeOf(filter.recipe), selectionOf(filter.recipe))],
    // Printed whether it buys anything or not, like a `skipped` gate point: a
    // default that only appears when it is doing something is a default nobody
    // can audit, and this one spends money (0025 §2). **The product, not the
    // three numbers**, because the product is what an operator is deciding about (0039 §3).
    ['an attempt', attemptCeiling(filter.limits)],
    // In the recipe's own words, for the same reason: the backoff decides when
    // this project spends money again (#95).
    ['retries', `after ${backoffOf(filter.recipe)}, unless a repair is pending`],
  ]
}

/** `queue:`'s `assignee` as a person reads it. Absent is `all`, and says so. */
export function describeAssignee(rule: AssigneeRule | undefined, selection?: Selection): string {
  // Team mode takes `mine` and nothing else (0130 §3); on the local store *mine* is every ticket.
  // The local store tracks no assignee, so on it any `take` selects every ticket (`assigneeSkip`).
  if (selection?.tickets === 'db' && (selection.mode === 'team' || (rule?.take ?? 'all') !== 'all')) {
    return 'every ticket — local tickets are yours'
  }
  if (selection?.mode === 'team') return `only issues assigned to ${rule?.login}`
  const as = rule?.login ? ` (this machine is ${rule.login})` : ''
  switch (rule?.take ?? 'all') {
    case 'mine':
      return `only issues assigned to ${rule?.login}`
    case 'unassigned':
      return `only issues assigned to nobody${as}`
    default:
      return `any issue, whoever it is assigned to${as}`
  }
}

export function describeFilters(filters: readonly ProjectFilter[], options: DescribeFilterOptions = {}): string[] {
  return filters.flatMap((filter) => describeFilter(filter, options))
}
