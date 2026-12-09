/**
 * The recipe the board renders from, and the one a run was given.
 *
 * There was a cache here, keyed on the commit `origin/<base>` pointed at, so a
 * board re-rendering on every append (#112) did not fetch the recipe from
 * GitHub for every render. Since #180 the recipe is this machine's file
 * (0046 §3) and `currentRecipe` makes no request, so the board calls it like
 * everything else and there is nothing left to key.
 *
 * A run's *own* recipe is still read at its base commit below: a run recorded
 * before the move was given the repository's copy, and that commit is where it
 * still is.
 */
import { homedir } from 'node:os'

import { runnableEnv } from '@lingtai/agent-env'
import { codexAuth } from '@lingtai/agent/auth'
import { attemptCeiling, type CeilingLimits } from '@lingtai/conductor/ceiling'
import { MAX_READ_ROUNDS } from '@lingtai/conductor/discuss'
import { describeAssignee, ownerlessRefusal } from '@lingtai/conductor/filter'
import { currentRecipe } from '@lingtai/conductor/projects'
import { STEPS, type ProjectState, type Step } from '@lingtai/domain'
import type { GitHubClient } from '@lingtai/github'
import { machinePath, recipePath, recipeText } from '@lingtai/project'
import {
  LIMIT_DEFAULTS,
  MachineConfigInvalidError,
  PLUGINS,
  PROVENANCE_ARROW,
  RecipeInvalidError,
  RecipeMissingError,
  assigneeOf,
  backoffOf,
  boundsBesides,
  disclose,
  DESIGN_FILE,
  discloseSteps,
  folderWritten,
  excludeOf,
  kindOfAction,
  kindsOf,
  ceilingOf,
  FIRST_USABLE_DISCUSS,
  limitsFor,
  parseDuration,
  provenanceSource,
  resolveRecipe,
  selectionOf,
  type Selection,
  type StepAction,
  type PluginSecrets,
  type Recipe,
} from '@lingtai/recipe'
import { Context, Effect } from 'effect'

/**
 * The limits `a pass` is made of, from the recipe rather than listed again here.
 *
 * `usd` is appended rather than read off `LIMIT_DEFAULTS`: it has no default
 * (recipe.ts), so `Object.keys(LIMIT_DEFAULTS)` never contains it.
 */
const LIMIT_KEYS = [
  ...Object.entries(LIMIT_DEFAULTS).flatMap(([group, keys]) => Object.keys(keys).map((key) => `${group}.${key}`)),
  'run.usd',
]

/**
 * `ResolvedRecipe`, named off the function that returns one.
 *
 * Inferred rather than imported, so it is always exactly what `currentRecipe`
 * returns — this file holds one and hands it back.
 */
type Resolved = Awaited<ReturnType<typeof currentRecipe>>

/**
 * Which recipe the task page is showing beside an attempt, and whether it can
 * prove that is the one the attempt was given (#190).
 *
 * **"The project's recipe" is two documents on that page.** The one at the head
 * of the base branch is what the *next* run gets; `StepsResolved.configHash`
 * says which one *this* run got. A page that drew head's `build` under
 * yesterday's gates would be confidently wrong about what ran — `2d3353b` took
 * `pnpm test:db` out of `build`, and every run before it ran it. So a recipe
 * is either proved, or it is named as something else, and never shown bare.
 *
 * - `run` — its hash is the one this run recorded. `at` says where the text
 *   came from: the run's own base commit, or head's recipe that happens to hash
 *   the same (which is the same document, and so equally proved).
 * - `head` — the recipe at the head of the base branch, shown **because** this
 *   run's could not be proved, and `why` is the reason, for the page to print
 *   beside it.
 * - `none` — neither could be read, and `why` says so.
 */
export type AttemptRecipe =
  | {
      of: 'run'
      recipe: Resolved['recipe']
      configHash: string
      source: string
      at: { base: string } | { head: string }
      /**
       * How this recipe stands against the one at head (#217).
       *
       * On the `run` variant only, because it is the only one where the
       * question means anything: a `head` recipe *is* head's, and a `none` has
       * nothing to compare.
       */
      from: FromHead
    }
  | {
      of: 'head'
      recipe: Resolved['recipe']
      configHash: string
      source: string
      ref: string
      why: string
    }
  | { of: 'none'; why: string }

/**
 * One value this attempt was given that the recipe at head does not have (#217).
 *
 * Both sides are strings because both sides are shown: `null` is *not set at
 * all*, which is a different fact from a value that changed and reads
 * differently on the page.
 */
export interface Change {
  /** Its path in the recipe, keyed by name where a list has names — `steps.proposed.build.run`. */
  path: string
  run: string | null
  head: string | null
}

/**
 * What differs between the recipe this attempt got and the one at head.
 *
 * **`same` is an answer and not an absence**, which is the whole of why this is
 * a value rather than a list that happens to be empty (#217). Most of the time
 * nothing differs, and *nothing differs* is the useful reading: this attempt
 * ran under what you have now. A page that printed a list and showed nothing
 * when it was empty would say the same thing as a page that never looked.
 *
 * `unknown` is the third: head could not be read, so the comparison was not
 * made, and that is not the same as there being nothing in it.
 *
 * **`changed` is settled by the hash, and `changes` is only what a walk of the
 * two documents could name.** The two are not the same question: the walk
 * renders every leaf as a string, so two documents the hash tells apart can
 * still read alike all the way down (`[a, b]` and `["a, b"]` do), and the list
 * comes back empty. `changed` stands — the hash is the proof — and the page
 * says the difference is not in a value it can name, never *0 values differ*.
 */
export type FromHead =
  | { of: 'same'; ref: string }
  | { of: 'changed'; ref: string; changes: readonly Change[] }
  | { of: 'unknown'; why: string }

/** A leaf of the recipe as a person reads it. `null` is a value; `undefined` canonical drops. */
function say(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '')
}

/**
 * The recipe flattened to `path → value`, which is what makes two of them
 * comparable.
 *
 * **A list of named things is keyed by its names, never by position.** An
 * action inserted at the top of `proposed` would otherwise read as every action
 * on that point having changed, and the one that was actually added would be
 * the one row that looked unremarkable.
 *
 * **And its order is a value of its own**, because keying by name is exactly
 * what loses it. `canonical` serialises a list in order, so two gates holding
 * the same actions in the other order hash differently — and without this line
 * the walk finds nothing, `changed` carries an empty list, and the page asserts
 * a difference it then shows none of. Order is not decoration at a gate point:
 * it decides which action runs first and so which refusal stops the pass.
 *
 * An empty list is a value (`(nothing)`) rather than an absence, for the reason
 * a `skipped` gate point is drawn: a point whose actions were all removed is a
 * change, and a path that merely stops existing does not read as one.
 */
function flatten(value: unknown, at: string, into: Map<string, string>): void {
  // `undefined` never reaches a reader: `canonical` drops it before the hash is
  // taken (0047 §2), so a path that is undefined here is a path the recipe the
  // run was decided by does not have.
  if (value === undefined) return
  if (Array.isArray(value)) {
    if (value.length === 0) into.set(at, '(nothing)')
    else if (value.every((v) => typeof (v as { name?: unknown })?.name === 'string')) {
      // The list's own path carries the names in the order they run, and each
      // one's values hang under it. A swap says so on this line and on no
      // other; an insertion says so here and names the new action below.
      into.set(at, value.map((v) => (v as { name: string }).name).join(' > '))
      for (const item of value) flatten(item, `${at}.${(item as { name: string }).name}`, into)
    } else into.set(at, value.map(say).join(', '))
    return
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) flatten(v, at === '' ? key : `${at}.${key}`, into)
    return
  }
  into.set(at, say(value))
}

/**
 * Every path the two recipes disagree on, in the recipe's own order of keys.
 *
 * **The one place an action's field values are rendered whatever they are**,
 * which is why the walk is over `discloseSteps` and not over the recipe: every
 * other reading on this page asks for a field by name. A field a plugin marked
 * `no_log` carries `withheld`'s digest of its value before `flatten` sees it
 * (0061 §9) — so a rotated credential is a row saying that field changed, and
 * no row says what it changed to. A recipe with none — which is every recipe
 * today — walks exactly what it walked before.
 */
export function changesFromHead(mine: Recipe, head: Recipe, plugins?: readonly PluginSecrets[]): Change[] {
  const a = new Map<string, string>()
  const b = new Map<string, string>()
  const shown = (recipe: Recipe) => ({ ...recipe, steps: discloseSteps(recipe.steps, plugins) })
  flatten(shown(mine), '', a)
  flatten(shown(head), '', b)
  return [...new Set([...a.keys(), ...b.keys()])]
    .sort()
    .filter((path) => a.get(path) !== b.get(path))
    .map((path) => ({ path, run: a.get(path) ?? null, head: b.get(path) ?? null }))
}

/**
 * This run's recipe against head's — **by hash first, and the diff only after
 * it says there is one**.
 *
 * Two documents with one hash are one document (0047 §2), so `same` is settled
 * by twelve characters rather than by walking two objects and finding nothing.
 *
 * Never throws, and a head that cannot be read costs the comparison and not the
 * recipe: an attempt whose own recipe is proved still shows it, and says the
 * comparison was not made rather than that nothing differs.
 */
async function fromHead(mine: Resolved, atHead: () => Promise<Resolved>): Promise<FromHead> {
  let head: Resolved
  try {
    head = await atHead()
  } catch (err) {
    return { of: 'unknown', why: (err as Error).message.replace(/\s*\n\s*/g, ' ').trim() }
  }
  if (head.configHash === mine.configHash) return { of: 'same', ref: head.ref }
  return { of: 'changed', ref: head.ref, changes: changesFromHead(mine.recipe, head.recipe) }
}

/**
 * The recipe at a commit, per repository and sha — **exact, and never stale**,
 * because a commit is immutable and a run's base commit never moves.
 *
 * Unlike `lastResolved` this keeps many entries, and needs no eviction policy to
 * be right: nothing it holds can go out of date, and a board has as many of
 * them as it has distinct base commits on the pages people open. A missing or
 * invalid recipe at a sha is kept too — that is also a fact about an immutable
 * commit. A failure to *ask* (a rate limit, a 502) is not, and is asked again.
 */
const atSha = new Map<string, Resolved | { problem: string }>()

/** Only for tests, which must not inherit another test's answer. */
export function forgetAttemptRecipes(): void {
  atSha.clear()
}

async function recipeAtSha(client: GitHubClient, sha: string): Promise<Resolved | { problem: string }> {
  const key = `${client.owner}/${client.repo}@${sha}`
  const seen = atSha.get(key)
  if (seen !== undefined) return seen
  try {
    const resolved = await resolveRecipe((path, ref) => client.fileAt(path, ref), sha)
    atSha.set(key, resolved)
    return resolved
  } catch (err) {
    const answer = { problem: (err as Error).message.replace(/\s*\n\s*/g, ' ').trim() }
    if (err instanceof RecipeMissingError || err instanceof RecipeInvalidError) atSha.set(key, answer)
    return answer
  }
}

/**
 * Whether an attempt's recipe is to be asked of GitHub. A project with an owner
 * does; one without does only when `ownerlessRefusal` has a sentence for it (a
 * GitHub project registered before owners were recorded). A local project —
 * `source.tickets: db` and a `repo.remote` — has no repository copy to read.
 */
export function attemptsAskGitHub(project: string, owner: string | null, recipe: Recipe): boolean {
  return owner !== null || ownerlessRefusal(project, recipe) !== null
}

/**
 * The recipe an attempt was given, proved by its hash — or head's, named.
 *
 * **The hash check comes first and the fetch sits behind it**, not the other
 * way round. A run with no `StepsResolved` has nothing to prove against, so its
 * base commit is not fetched at all; a run with one is proved against the
 * recipe at `baseSha` and, failing that, against head's — the same document
 * does not stop being the same because it was read from a later commit.
 *
 * **Since [0046 §3](../../../../doc/decisions-archive/0046-lingtai-is-personal.md)
 * (#180)** `atHead` is this machine's file, and a run is given that file — not
 * anything in the repository. `recipeAtSha` still reads `.lingtai/config.yaml`
 * at the run's base commit, and that is only ever a *candidate*: for a run
 * recorded before the move it is the document the run was given, and for one
 * after it a leftover copy that no run obeys. The hash is what decides between
 * them, never where the text was found — a stale copy that happens to hash the
 * same *is* the same document, and one that does not is passed over for the
 * machine's file, proved the same way, or named as `head` with the reason. So
 * whether a leftover copy exists changes which bytes are shown, never whether
 * the page claims they are the run's. A null `client` is a project with no
 * repository copy to treat as a candidate (a local project): the base commit
 * is skipped and the proof is against head alone.
 *
 * Never throws.
 */
export async function recipeOfAttempt(
  run: { baseSha: string | null; configHash: string | null },
  client: GitHubClient | null,
  atHead: () => Promise<Resolved>,
): Promise<AttemptRecipe> {
  let why: string
  if (run.configHash === null) {
    why = 'this attempt recorded no plan of its steps, so there is no hash to prove a recipe against'
  } else if (run.baseSha === null) {
    why = 'this attempt recorded no base commit to read its recipe at'
  } else if (client === null) {
    why = 'a local project keeps no recipe in its repository, so there is no base-commit copy to prove against'
  } else {
    const base = await recipeAtSha(client, run.baseSha)
    if ('problem' in base) {
      why = `the recipe at base ${run.baseSha.slice(0, 7)} could not be read: ${base.problem}`
    } else if (base.configHash === run.configHash) {
      return {
        of: 'run',
        recipe: base.recipe,
        configHash: base.configHash,
        source: base.source,
        at: { base: run.baseSha },
        // **Head is read even here, where nothing needs it to prove anything.**
        // It used not to be, and that was right while the only question was
        // *what did `proposed:build` do*. The other question — *what was this
        // attempt run under* — is answered by the difference, and the answer is
        // usually `same`: this attempt ran under what you have now (#217). It
        // costs no request; since 0046 §3 head is this machine's file, and the
        // caller reads it once however many attempts the page has.
        from: await fromHead(base, atHead),
      }
    } else {
      why =
        `the recipe at base ${run.baseSha.slice(0, 7)} hashes to ${base.configHash.slice(0, 12)}, ` +
        `and this attempt was given ${run.configHash.slice(0, 12)}`
    }
  }

  let head: Resolved
  try {
    head = await atHead()
  } catch (err) {
    return { of: 'none', why: `${why}; and the recipe at head could not be read either: ${(err as Error).message}` }
  }
  if (run.configHash !== null && head.configHash === run.configHash) {
    return {
      of: 'run',
      recipe: head.recipe,
      configHash: head.configHash,
      source: head.source,
      at: { head: head.ref },
      // The same document as head's by the hash that just proved it, so there
      // is nothing to walk and nothing that could differ.
      from: { of: 'same', ref: head.ref },
    }
  }
  return {
    of: 'head',
    recipe: head.recipe,
    configHash: head.configHash,
    source: head.source,
    ref: head.ref,
    why,
  }
}

/**
 * What a project's recipe says today, and where every value in it came from
 * (#218).
 *
 * **The board is the surface that carries this back.**
 * [0046](../../../../doc/decisions-archive/0046-lingtai-is-personal.md) §3 moved the
 * recipe to `~/.lingtai/<project>/recipe.yml` and wrote down what that cost:
 * nothing in the repository says Lingtai is in use, and a file under a home
 * directory is not discoverable by looking at a clone. Two files decide one
 * project — the recipe and `~/.lingtai/config.yml` — and `provenance` is the
 * only thing that says which of them won.
 *
 * **Refused is an answer, not an empty page.** A recipe that will not parse is
 * the failure that cost this project a whole queue with doctor green throughout
 * (#76), and the page that exists to say what is configured must say *that*
 * rather than render a page with no rows on it. `at` is a file either way, so
 * the refusal names something a person can open.
 *
 * **And it is not always the recipe's file.** Two files decide one project, so
 * three of the ways this resolve can fail leave `recipe.yml` perfectly
 * readable: `gates:` in the machine file, a `runtime.assignee` written
 * there since it moved to the recipe (`#373`), and two runtimes signed in
 * with nothing naming one — which 0046 §3 treats as an expected state and not
 * a mistake. A page that answered all three with *the recipe could not be
 * read* would send its reader to open the one file there is nothing wrong
 * with, so `fault` says which, and `at` is the file that fault is in.
 */
export type ProjectRecipe =
  | {
      ok: true
      project: string
      /** The file the recipe was read from. */
      at: string
      /** Of the resolved recipe — what an attempt's is matched against (#217). */
      configHash: string
      /** The base branch this recipe governs. */
      ref: string
      /** The resolved recipe, for `recipeLines` to read. */
      recipe: Recipe
      /** The file's own text, as it was resolved (`ResolvedRecipe.source`). */
      text: string
      rows: readonly Reading[]
      provenance: Readonly<Record<string, string>>
    }
  | {
      ok: false
      project: string
      /** The file to open: the recipe, or this machine's `config.yml` when the fault is there. */
      at: string
      /** Which of the two files `at` is, so the page can name the fault it actually has. */
      fault: 'recipe' | 'machine' | 'refused'
      problem: string
      /**
       * The recipe file's own text when the fault is the recipe's and the file
       * is there, so the page can open the editor on it (#980); null otherwise.
       */
      text: string | null
    }

/**
 * Which file a refusal is about (#218).
 *
 * The machine file refuses `steps:`, `runtime:` and `projects:` by name — each
 * is the recipe's (`#372`, `#373`, `#375`) — and is fixed by editing the
 * machine file. `AgentUnresolvedError` is answered in the recipe, by writing
 * `runtime.agent`, or by signing a runtime out — so it is the recipe's fault.
 * Each names its own remedy in its message; what a caller must not do is wrap
 * them in a sentence about the other file.
 */
export function faultOf(err: unknown, recipe: string): { at: string; fault: 'recipe' | 'machine' | 'refused' } {
  if (err instanceof MachineConfigInvalidError) return { at: machinePath(), fault: 'machine' }
  // By the tag and never by the sentence (#1306): a refusal reworded later must not change paragraph.
  if (typeof err === 'object' && err !== null && '_tag' in err && err._tag === 'RecipeRefused')
    return { at: recipe, fault: 'refused' }
  return { at: recipe, fault: 'recipe' }
}

/** Run outside any fiber, uncounted — the board's edge (as `locks.ts`). */
const runEffect = Effect.runPromiseWith(Context.empty())

/** The file's text, or null when it is not there or cannot be read — `projectRecipe` never throws. */
async function textIfReadable(project: string): Promise<string | null> {
  try {
    return await runEffect(recipeText(project))
  } catch {
    return null
  }
}

/**
 * One project's recipe, resolved from this machine — **no request, and nothing
 * read from the repository**.
 *
 * `currentRecipe` and not `projectFilter`: the filter builds a GitHub client
 * first, and since #180 a recipe needs none, so a board with no App would be
 * told about its App by the one page that has nothing to do with GitHub.
 *
 * Never throws, for `projectFilter`'s reason: a caller asking what a project is
 * configured to do always gets an answer, and "it could not be read, because …"
 * is one of the answers.
 *
 * **The resolve is what the `try` is around, and nothing else.** `faultOf`
 * sorts the errors the *resolve* raises; anything else thrown under the same
 * `try` is sorted by its `else` branch and comes out as `fault: "recipe"`,
 * naming a file that need not hold the offending value at all. `readRecipe` is
 * outside it for that reason, and may be: the one value it parses rather than
 * prints is `runtime.limits.run.wall`, and since #218 (and `#375`, now that it is
 * the recipe's own key) the schema that carries a `wall` refuses one that is
 * not a duration — so the file that holds it says so, under its own key,
 * before a resolve ever succeeds.
 */
export async function projectRecipe(
  state: ProjectState,
  // The same probe `lingtai doctor` asks, handed in so a test spawns nothing.
  codexLogin: () => Promise<{ loggedIn: boolean; detail: string }> = () => codexAuth('codex', codexProbeEnv()),
): Promise<ProjectRecipe> {
  const project = state.project ?? '(unnamed)'
  const at = recipePath(project)
  let resolved: Resolved
  try {
    resolved = await currentRecipe(state)
  } catch (err) {
    const fault = faultOf(err, at)
    return {
      ok: false,
      project,
      ...fault,
      text: fault.fault !== 'machine' ? await textIfReadable(project) : null,
      problem:
        fault.fault === 'refused' && Array.isArray((err as { problems?: unknown }).problems)
          ? (err as { problems: readonly string[] }).problems.join(' ').trim()
          : (err as Error).message.replace(/\s*\n\s*/g, ' ').trim(),
    }
  }
  return {
    ok: true,
    project,
    at,
    configHash: resolved.configHash,
    ref: resolved.ref,
    recipe: resolved.recipe,
    text: resolved.source,
    rows: await readRecipeWithReadiness(resolved.recipe, codexLogin),
    provenance: resolved.provenance ?? {},
  }
}

/**
 * The environment the probe runs in: the filtered one plus the `CODEX_HOME` a
 * triage run is given (`triageCheckoutEnv`), so the login asked about is the
 * login the wait will use rather than `~/.codex` when another is configured.
 */
export function codexProbeEnv(
  processEnv: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string> {
  const codexHome = processEnv['CODEX_HOME']
  return { ...runnableEnv({}), ...(codexHome ? { CODEX_HOME: codexHome } : {}) }
}

/** `readRecipe` plus the CLI route's readiness — what every page that shows a recipe's reading says. */
export async function readRecipeWithReadiness(
  recipe: Recipe,
  codexLogin: () => Promise<{ loggedIn: boolean; detail: string }> = () => codexAuth('codex', codexProbeEnv()),
): Promise<Reading[]> {
  return withTriageReadiness(readRecipe(recipe), recipe, codexLogin)
}

/**
 * The CLI route's readiness, said beside the route (#568).
 *
 * `triage.tools: full` runs on the Codex login alone, and the board's other
 * health surfaces say nothing about it: a machine with no login reads healthy
 * while every wait fails. Asked only for that route, so no other recipe spawns
 * anything on a render — the same spawn `currentRecipe` already makes for its
 * sign-in detection.
 */
export async function withTriageReadiness(
  rows: Reading[],
  recipe: Recipe,
  codexLogin: () => Promise<{ loggedIn: boolean; detail: string }>,
): Promise<Reading[]> {
  if (recipe.triage?.agent !== 'codex' || recipe.triage.tools !== 'full') return rows
  const status = await codexLogin().catch((err: Error) => ({ loggedIn: false, detail: err.message }))
  const readiness = status.loggedIn
    ? `Codex login ready (${status.detail})`
    : `NOT READY — Codex is not signed in (${status.detail}), so triage cannot run; run codex login`
  return rows.map((row) => (row.name === 'triage' ? { ...row, says: `${row.says} · ${readiness}` } : row))
}

/**
 * `#471`'s seven `JudgeWhen` values — a `judge:` may legally name one of
 * these since the schema widened to take the whole enum, but nothing
 * proposes them until `#472` wires `nextOf` to do it (`tickets/471/design.md`,
 * `BUILT_IN_FOR` in `packages/domain/src/failure/respond.ts`). The `judge` case
 * below reads this set so the panel never describes a call that cannot fire.
 */
const NOT_YET_ROUTED: ReadonlySet<string> = new Set([
  'setup-refused',
  'check-refused',
  'answer-unreadable',
  'fixer-disagrees',
  'merge-refused',
  'budget-exhausted',
])

/**
 * What an action does, and what bounds it, as one line each.
 *
 * Only a command carries a clock of its own (`stepPlan` reads the same
 * `timeout`), so every other kind says what holds it instead of inventing one.
 */
export function describeAction(
  action: StepAction,
  plugins: readonly PluginSecrets[] = PLUGINS,
  /**
   * **Which step it was declared at, because an `agent:` does a different job at
   * each of five** (`#266`). `agentPlugin.at` carries `design`, `implement`,
   * `review`, `proposed` and `merge`, so the one kind covers drafting a design,
   * writing the change and reading it cold. Optional, and absent says *an agent*
   * rather than guessing: a caller that does not know the step would otherwise
   * have this function invent a job for it, which is how the old wording came to
   * call an implementer a cold reviewer on the task page.
   */
  step?: Step,
  /** The mode and ticket source the queue selects on (#1310): `queue:` alone does not say whose tickets it takes. */
  selection?: Selection,
): { does: string; bound: string } {
  // Every `no_log` value gone before a word of this is written (0061 §9). It
  // reads named fields, so today it could not print one by accident — the point
  // is that it does not have to be relied on not to.
  action = disclose(action, plugins)
  switch (kindOfAction(action)) {
    case 'run': {
      const a = action as Extract<StepAction, { run: string }>
      return { does: a.run, bound: `timeout ${a.timeout}` }
    }
    // **Three fields since `#245`, and the prose is `prompt:`** (0063 §2).
    // `agent:` used to carry it, so reading `a.agent` still compiled and drew
    // a reviewer whose `does` was the name of a runtime — two review actions
    // differing only in what they tell the reviewer read identically. What an
    // operator is deciding from here is what this reviewer is told and what it
    // costs, so all three are on the line and the prompt is last: it is the
    // long one, and the two short facts would be lost after it.
    case 'agent': {
      const a = action as Extract<StepAction, { agent: string }>
      // Absent `model:` is the runtime's own default, which is a thing to say
      // rather than a blank — and not a name invented here, because the
      // runtime is the one that knows it.
      const on = `${a.agent}, ${a.model ?? 'its default model'}`
      // What it is *for*, by the step. `review`, `proposed` and `merge` are the
      // three that read a diff somebody else wrote, so they share a word.
      const job =
        step === 'design'
          ? 'an agent drafting a design'
          : step === 'implement'
            ? 'an agent writing the change'
            : step === undefined
              ? 'an agent'
              : 'a cold reviewer'
      /**
       * **What this entry declared, and the ceiling where it declared nothing**
       * (`#314`, 0070 §5).
       *
       * `no timeout in the recipe` was true while an `agent:` had no bound of
       * its own to name, and this is the one column whose job is to say what
       * bounds an action — so an operator who has just written
       * `limits: { wall: 30m }` and reads that sentence back concludes the
       * narrowing did not take, or goes raising `runtime.limits.run.wall` looking
       * for the bound the page says is missing.
       *
       * Field by field, because the narrowing is: an absent one is the
       * ceiling's, which is what the second half of each sentence says rather
       * than this row reaching for a recipe it is not handed. `does` names
       * `a.model` for the same reason — what this reviewer costs is what an
       * operator is deciding from here.
       */
      const own = [
        a.limits?.wall === undefined ? null : a.limits.wall,
        a.limits?.turns === undefined ? null : `${a.limits.turns} turns`,
      ].filter((each): each is string => each !== null)
      const bound =
        own.length === 0
          ? 'runtime.limits, with no bound of its own'
          : `${own.join(' and ')} on this one call, narrowing runtime.limits`
      return { does: `${job} on ${on}: ${a.prompt}`, bound }
    }
    // **The one row that says where an answer *went*** (`#300`, 0066 §5). Every
    // other line here is a check, a dispatch or an effect on the issue; this one
    // is a destination, and what a person reading the recipe wants off it is
    // that the note is in the change — which is the whole of why `bound` says
    // where it goes rather than saying *no clock* and stopping.
    case 'ticket': {
      const a = action as Extract<StepAction, { ticket: unknown }>
      return {
        does: `keeps the design at ${folderWritten(a.ticket)}/${DESIGN_FILE}, with the ticket's cases beside it, committed to the branch`,
        bound: 'no clock — the note rides the branch through build, review and the merge',
      }
    }
    // **And the row that says where an answer *came from*** (`#301`), which is
    // the same destination read at the other end. It names no path, because the
    // path is the locator the `design` step produced rather than anything in
    // this block — so what a reader wants off the line is which agent it is in
    // front of, and the recipe's own order is where they see that.
    case 'file-brief':
      return {
        does: 'reads the design back from where a `ticket:` kept it, and briefs the actions after it',
        bound: 'no clock — one read of the worktree',
      }
    case 'watch': {
      const a = action as Extract<StepAction, { watch: string[] }>
      return { does: `watches ${a.watch.join(', ')}, then ${a.then}`, bound: 'no clock — a match against the diff' }
    }
    case 'human': {
      const a = action as Extract<StepAction, { human: string }>
      return { does: `asks a person: ${a.human}`, bound: 'waits on a person, with no timeout' }
    }
    case 'close': {
      const a = action as Extract<StepAction, { close: true }>
      return { does: `closes the issue when ${a.when}`, bound: 'runs for effect' }
    }
    case 'labels': {
      const a = action as Extract<StepAction, { labels: string[] }>
      return { does: `sets labels ${a.labels.join(', ')} when ${a.when}`, bound: 'runs for effect' }
    }
    // **The effect that deletes** (`#240`), and the row says so in those words:
    // the other two write to an issue and can be written again, and this one
    // takes refs off `origin`. `when:` is not on the line because it cannot
    // vary — the schema admits `landed` and nothing else — so *when it lands*
    // is said as prose rather than read off a field an operator might think
    // they could change here.
    case 'refs': {
      const a = action as Extract<StepAction, { refs: true; branch: boolean }>
      const what = a.branch ? 'agent/<n> and every agent/<n>-attempt-<k>' : 'every agent/<n>-attempt-<k>'
      return { does: `deletes ${what} from origin when it lands`, bound: 'runs for effect, and cannot be undone' }
    }
    // **Two rows a recipe can now hold, and they were the pass's own calls until
    // 2026-09-27**: `worktree:` at `admit` (`#268`) and `merge:` at `merge`
    // (`#270`), so `whyNoKindAt` answers `null` for both of those pairs and the
    // board draws these lines off a live file rather than keeping them for a
    // future ticket. They were written before either was wired, which is why they
    // were here to be drawn on the day it happened — the closed set is read here,
    // so the set is what this answers, and a reading with no case for a kind is a
    // `switch` that returns `undefined` on a page nobody would think to re-test.
    case 'acceptance': {
      const a = action as Extract<StepAction, { acceptance: string }>
      return {
        does: `${a.acceptance} writes the ticket's acceptance cases from its body, and it is committed alone`,
        bound: "one redo if the cases do not parse; a person's cases already at the path are kept",
      }
    }
    case 'verify': {
      const a = action as Extract<StepAction, { verify: string }>
      return {
        does: `runs the ticket's acceptance cases in the \`${a.verify}\` environment`,
        bound: "the environment's own timeout; a broken environment goes to a person",
      }
    }
    case 'worktree': {
      const a = action as Extract<StepAction, { worktree: { submodules: boolean } }>
      return {
        does: `cuts the branch from origin/<the landing branch>${a.worktree.submodules ? ', submodules and all' : ''}`,
        bound: 'no clock — it is the directory the work happens in',
      }
    }
    case 'merge': {
      const a = action as Extract<StepAction, { merge: { strategy: string } }>
      return {
        does: `lands the branch by ${a.merge.strategy}, onto the base it was cut from`,
        bound: 'no clock — the base moving under it is a recomputation, not a refusal',
      }
    }
    // And the one `claim` will hold, on the same footing and for the same
    // reason: the queue calls it itself today, so no step can hold one and
    // this reading is here so that the day one can, the page already says what
    // it does rather than returning `undefined`.
    //
    // **Its `assignee` field is read here and not in a case of its own** (0063
    // §3, `#244`): it used to be a plugin beside this one, and the two rows the
    // page drew for it were two rows about one decision.
    case 'queue': {
      const a = action as Extract<
        StepAction,
        { queue: { kinds: string[]; exclude: string[]; backoff: string; assignee?: { login?: string; take: string } } }
      >
      const exclude = a.queue.exclude.length === 0 ? '' : `, never ${a.queue.exclude.join(', ')}`
      const me = a.queue.assignee?.login ?? "this machine's login"
      const take = selection?.mode === 'team' ? 'mine' : a.queue.assignee?.take
      const whose =
        selection?.tickets === 'db'
          ? selection.mode === 'team'
            ? ', every ticket — local tickets are yours'
            : ''
          : take === 'mine'
            ? `, only where assigned to ${me}`
            : take === 'unassigned'
              ? ', only where assigned to nobody'
              : ''
      return {
        does: `takes ${a.queue.kinds.join(' before ')}${exclude}${whose}`,
        bound: `a failed attempt waits ${a.queue.backoff} before its own ticket is offered again`,
      }
    }
    // And the one `proposed` will hold, whose `bound` is the whole of why it is
    // worth naming: the *pass's* ceilings — rounds and restarts — are the
    // workflow's and a judge never sees them, so that half of what this row says
    // about money is true of any judge a project writes, including one that is
    // somebody else's code (0061 §3).
    //
    // **What bounds the one call is the entry's, since `#314`** (0070 §3, §5).
    // A runtime `judge:` may name a `model:` and a `limits:`, and this row names
    // both the way the `agent:` row does — an operator who has just written
    // `model: haiku` and `limits: { turns: 5 }` and reads back only the rounds
    // concludes neither key took.
    case 'judge': {
      const a = action as Extract<
        StepAction,
        { judge: string; when: string; model?: string; limits?: { turns?: number; wall?: string } }
      >
      const counts = 'the workflow counts the rounds and restarts, and offers only the steps still left'
      if (a.judge === 'same-worktree') {
        return {
          does: `decides a ${a.when} refusal with a built-in: back to implement, spending nothing`,
          bound: counts,
        }
      }
      const own = [
        a.limits?.wall === undefined ? null : a.limits.wall,
        a.limits?.turns === undefined ? null : `${a.limits.turns} turns`,
      ].filter((each): each is string => each !== null)
      const call =
        own.length === 0
          ? 'runtime.limits, with no bound of its own'
          : `${own.join(' and ')} on this one call, narrowing runtime.limits`
      // `#471`'s seven resolve but nothing proposes them until `#472` wires
      // `nextOf` to do it — the recipe panel must say that rather than
      // describe a wiring that cannot fire (`apps/cli/src/run.ts:218` hedges
      // the same gap for a runtime judge generally; this is the specific case).
      if (NOT_YET_ROUTED.has(a.when)) {
        return {
          does: `names ${a.judge}, ${a.model ?? 'its default model'}, for a ${a.when} refusal — but nothing routes one there yet, so it is never asked`,
          bound: `would be ${call}; ${counts} — if it were ever asked`,
        }
      }
      return {
        does: `asks ${a.judge}, ${a.model ?? 'its default model'}, which step is next, for a ${a.when} refusal`,
        bound: `${call}; ${counts}`,
      }
    }
    // And the one that sits beside it and decides nothing about where the pass
    // goes: `backlog:` is an effect, so its `bound` is *nothing* — the reading
    // a person budgets from, since at or below the bar is the half of a
    // reviewer's output that costs no agent at all (`#237`).
    case 'backlog': {
      const a = action as Extract<StepAction, { backlog: string }>
      return {
        does: `files every finding at ${a.backlog} or below for a person, instead of refusing`,
        bound: 'no clock, and no round — a finding that did not refuse buys nothing',
      }
    }
  }
}

/** One row of the reading: the recipe's own word for a section, and what it says. */
export interface Reading {
  name: string
  says: string
  /**
   * The paths in `provenance` this row's value is made of, so the page that has
   * one can say where the row came from (#218).
   *
   * Paths and not a source, because the reading is the same reading whether it
   * was resolved on this machine or read out of a run's record: an attempt's
   * recipe has no provenance at all, and `sourceOf` answers null for it rather
   * than this function having two shapes.
   *
   * Several for a row that is several values — `a pass` is four limits and each
   * can come from a different file, which is exactly the fact worth showing.
   */
  keys: readonly string[]
}

/**
 * Where a row's value came from, as the source column reads it (#218).
 *
 * **Distinct sources, in the row's own order, and every one of them.** `a pass`
 * is four limits: with `turns` written in the recipe and the rest defaulted, one
 * source printed there would be a sentence that is true of a number it is not
 * made of — the failure the-bar.md records for `rounds ×N`. Null when nothing
 * is known, which is what an attempt's recorded recipe always answers.
 */
export function sourceOf(row: Reading, provenance?: Readonly<Record<string, string>>): string | null {
  if (provenance === undefined) return null
  const wheres: string[] = []
  for (const key of row.keys) {
    const where = provenanceSource(provenance[key])
    if (where !== null && !wheres.includes(underHome(where))) wheres.push(underHome(where))
  }
  return wheres.length === 0 ? null : wheres.join(', ')
}

/**
 * A path under this machine's home as its owner writes it — `~/.lingtai/…`.
 *
 * The source column is read across a row, and an absolute path spends most of
 * its width on the part every row shares. Only the prefix is touched, so a
 * source that is not a path (`default`, `detected — the only runtime signed
 * in`) and a path with a section after it (`…/config.yml (projects.lingtai)`)
 * both come back saying exactly what they said.
 */
export function underHome(where: string): string {
  const home = homedir()
  return home !== '' && where.startsWith(`${home}/`) ? `~${where.slice(home.length)}` : where
}

/** One line of `lingtai doctor`'s provenance block, split into its columns. */
export interface Provenance {
  /** Its path in the recipe — `runtime.limits.run.turns`. */
  key: string
  value: string
  /** The file, `detected …`, or `default`. */
  from: string
}

/**
 * Every value the resolve knows the origin of, as three columns (#218).
 *
 * **The whole map and not the rows' keys.** `branch.main` and `env.required` are
 * in it and in no reading, and a page whose exhaustive list was assembled from
 * what the reading above already showed would be exhaustive of the wrong thing.
 * This is `provenanceLines`' block, which `lingtai doctor` has printed since
 * #180 and no surface with a screen ever has.
 */
export function provenanceRows(provenance: Readonly<Record<string, string>>): Provenance[] {
  return Object.entries(provenance).map(([key, entry]) => {
    const at = entry.indexOf(PROVENANCE_ARROW)
    return {
      key,
      value: at === -1 ? entry : entry.slice(0, at),
      from: underHome(provenanceSource(entry) ?? '(not said)'),
    }
  })
}

/** The arguments `attemptCeiling` and `ceilingReading` take for a recipe's `implement` — one list for the row and the card. */
export function ceilingLimitsOf(recipe: Recipe): CeilingLimits {
  const limits = limitsFor(recipe, 'implement')
  const ceiling = ceilingOf(recipe)
  return {
    ...ceiling.attempt,
    ...ceiling.ticket,
    ...limits,
    wallMs: parseDuration(limits.wall),
    steps: boundsBesides(recipe, 'implement'),
  }
}

/**
 * The recipe an attempt was given, as a person reads it (#217).
 *
 * **`lingtai status`'s rows, in `lingtai status`'s words**, and two of them are
 * that command's own sentences rather than a second wording of them —
 * `describeAssignee` and `attemptCeiling`. There is one recipe and there should be
 * one vocabulary for it; a page that invented its own would be a second place
 * for the sentence about `restarts` to go stale, which is the whole of what
 * `attemptCeiling` exists to stop (0039 §3).
 *
 * **Grouped rather than dumped.** `canonical` is 3.5KB of sorted JSON and
 * printing it whole is honest and unreadable — the whole document is still one
 * disclosure below, for a reader who wants exactly that.
 *
 * All ten steps are counted, including the empty ones, for the reason the
 * rail draws them: a step that is merely absent looks like one that was
 * configured and silently did not run (0016 §4, 0061 §5).
 */
export function readRecipe(recipe: Recipe): Reading[] {
  const budget = recipe.runtime.budget
  return [
    {
      name: 'picks up',
      says: kindsOf(recipe).join(' > ') + (kindsOf(recipe).length > 1 ? ' (in priority order)' : ''),
      keys: ['source.kinds'],
    },
    {
      name: 'excludes',
      says: excludeOf(recipe).length > 0 ? excludeOf(recipe).join(', ') : 'nothing',
      keys: ['source.exclude'],
    },
    {
      name: 'assignee',
      says: describeAssignee(assigneeOf(recipe), selectionOf(recipe)),
      keys: ['source.assignee.take', 'source.assignee.login'],
    },
    {
      name: 'the steps',
      says: STEPS.map((step) => `${step} ${recipe.steps[step].length}`).join(' · '),
      keys: ['steps'],
    },
    {
      name: 'an attempt',
      says: attemptCeiling(ceilingLimitsOf(recipe)),
      keys: LIMIT_KEYS.map((key) => `runtime.limits.${key}`),
    },
    // **Beside the limits, because it is the other half of the same answer.**
    // Which CLI runs the work and what it may spend are the two the machine
    // decides (0046 §3), and a reading that named the spend and not the runtime
    // would leave the one value a machine can silently detect unattributed.
    { name: 'agent', says: recipe.runtime.agent, keys: ['runtime.agent'] },
    {
      name: 'retries',
      says: `after ${backoffOf(recipe)}, unless a repair is pending`,
      keys: ['source.backoff'],
    },
    {
      name: 'budget',
      says:
        `evidence ${budget.evidence} · attempts ${budget.attempts} · ` +
        `findings ${budget.findings} · diff ${budget.diff}`,
      // Four numbers with four origins, like `a pass`: a recipe that sets
      // `attempts` and leaves the rest to the schema has one source for one of
      // them and `default` for three, and the row says both.
      keys: Object.keys(budget).map((key) => `runtime.budget.${key}`),
    },
    {
      name: 'discussions',
      // One `ask` call is one round, and `holdDiscussion` may make up to
      // `MAX_READ_ROUNDS + 1` of them for one question (`#243`).
      says:
        `${recipe.discuss.agent ?? FIRST_USABLE_DISCUSS}, ${recipe.discuss.model ?? 'its default model'}, ` +
        `${recipe.discuss.limits.turns} turns and ${recipe.discuss.limits.wall} per round, ` +
        `up to ${MAX_READ_ROUNDS + 1} rounds per question`,
      keys: ['discuss.agent', 'discuss.model', 'discuss.limits.turns', 'discuss.limits.wall'],
    },
    // Shown whether or not it is declared, as the rail draws an empty step
    // (0016 §4): a `triage:` that is merely absent should not read as one
    // that was configured and silently did not run.
    recipe.triage === undefined
      ? {
          name: 'triage',
          says: 'not declared — no decision is triaged',
          keys: ['triage'],
        }
      : {
          name: 'triage',
          says:
            recipe.triage.agent === 'codex' && recipe.triage.tools === 'full'
              ? `Codex CLI with tools, in a disposable checkout, ${recipe.triage.model ?? 'its default model'}, ` +
                `${recipe.triage.limits.wall} per decision enforced; ` +
                `${recipe.triage.limits.turns} turns and $${recipe.triage.limits.usd} declared, not enforced`
              : `${recipe.triage.agent === 'codex' ? 'Codex model-only API, separately billed' : recipe.triage.agent}, ` +
                `${recipe.triage.model ?? 'its default model'}, ` +
                `${recipe.triage.limits.turns} turns, ${recipe.triage.limits.wall} and ` +
                `$${recipe.triage.limits.usd} per decision`,
          keys: [
            'triage.agent',
            'triage.tools',
            'triage.model',
            'triage.limits.turns',
            'triage.limits.wall',
            'triage.limits.usd',
          ],
        },
  ]
}
