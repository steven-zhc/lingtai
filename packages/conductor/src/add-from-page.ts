import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

import type { ProjectState } from '@lingtai/domain'
import { githubApp, githubClientAuth } from '@lingtai/env'
import { createFileLocker, type Locker } from '@lingtai/env/lock'
import type { EventStore } from '@lingtai/event-store/store'
import { GitHubFailed, ghStatusEffect, makeGitHub, type GitHub } from '@lingtai/github'
import { HOST_FOR_SAVING, draftRecipe, loadAllProjects, loadProject, recipePath } from '@lingtai/project'
import { branchOf, resolveSource } from '@lingtai/recipe'
import { gitEffect } from '@lingtai/repo'
import {
  alreadyAdded,
  alreadyAddedSentence,
  removedRefusal,
  discussAgentsOf,
  applySetup,
  personalFix,
  personalRefusal,
  askRuntimesEffect,
  keptSentence,
  LINGTAI_BASE,
  previewSetup,
  proposeSetup,
  readLocalRepository,
  refusalOf,
  type Proposal,
  type ProposalReaders,
  type SetupForm,
  setupAnswers,
  type SetupReader,
  type SetupTarget,
  SetupWriteError,
  triageNote,
} from '@lingtai/setup'
import { Effect } from 'effect'

import { addEffect, addLocalEffect } from './onboard.ts'
/**
 * What the board's step 2 of "add a repository" reads and writes (#971): the
 * proposal behind the form, the preview beside it, and the one write.
 *
 * **The page's server half is these Effects and nothing else.** The proposal is
 * `proposeSetup` over live readers; the preview is `previewSetup` over the
 * answers built by `setupAnswers`; the write is `applySetup` with a registration
 * that is the one `lingtai add` makes (`add` for a GitHub repository, `addLocal`
 * for a directory). The page hands in plain form answers and never a
 * `RecipeChange[]`.
 *
 * **Every read is an Effect.** The ports `@lingtai/setup` types are Effects, so
 * each member here is one.
 */
import { ensurePersonalBranch } from './personal-branch.ts'
import { asFailure } from './port-face.ts'
import { sandboxHostHere } from './projects.ts'
import { signedInHere } from './projects.ts'
import { liveHistoryEffect } from './ticket-history.ts'

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** `git <args>` in `cwd`: never fails, `ok: false` carries git's own words. */
const gitIn = (cwd: string, args: readonly string[]) =>
  gitEffect([...args], { cwd }).pipe(
    Effect.match({
      onSuccess: (out) => ({ ok: true, out: out.trim() }),
      onFailure: (err) => ({ ok: false, out: err.detail }),
    }),
  )

/** The directory a typed path names — re-read on the server, never taken from the query string. */
export function readLocalTarget(input: string) {
  return readLocalRepository(input, {
    home: homedir(),
    stat: (path) =>
      Effect.tryPromise(() => stat(path)).pipe(
        Effect.match({
          onSuccess: (s) => (s.isDirectory() ? ('directory' as const) : ('file' as const)),
          onFailure: () => 'missing' as const,
        }),
      ),
    git: gitIn,
  })
}

/** The Effect client over a GitHub repository: the saved `gh` login, or the App's installation on it. */
const githubFor = (owner: string, repo: string) =>
  Effect.try({ try: () => githubClientAuth(), catch: asFailure }).pipe(
    Effect.flatMap((auth) =>
      'kind' in auth && auth.kind === 'gh'
        ? makeGitHub({ auth: { kind: 'gh' }, owner, repo })
        : Effect.try({ try: () => githubApp(), catch: asFailure }).pipe(
            Effect.flatMap((app) => makeGitHub({ auth: app, owner, repo })),
          ),
    ),
  )

/** Files in a checkout on this machine. */
const diskReader = (dir: string): SetupReader => ({
  has: (path) =>
    Effect.tryPromise(() => stat(join(dir, path))).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    ),
  read: (path) =>
    Effect.tryPromise(() => readFile(join(dir, path), 'utf8')).pipe(Effect.orElseSucceed((): string | null => null)),
})

/**
 * Files in a GitHub repository at its default branch; a 404 is an absence,
 * anything else is "could not tell". `client` and `ref` are cached Effects: one
 * installation lookup and one default-branch read serve every member call.
 */
function githubReader(
  client: Effect.Effect<GitHub, Error>,
  ref: Effect.Effect<string, Error>,
  owner: string,
  repo: string,
): SetupReader {
  return {
    has: (path) =>
      Effect.gen(function* () {
        const g = yield* client
        const branch = yield* ref
        return yield* g
          .request('GET', `/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`)
          .pipe(
            Effect.as(true),
            Effect.catchIf(
              (err) => err instanceof GitHubFailed && err.status === 404,
              () => Effect.succeed(false),
            ),
          )
      }),
    read: (path) =>
      Effect.gen(function* () {
        const g = yield* client
        const branch = yield* ref
        return yield* g.fileAt(path, branch)
      }).pipe(Effect.orElseSucceed((): string | null => null)),
  }
}

/** The readers a proposal reads through, for one target. */
export function liveReaders(
  target: SetupTarget,
  options: { recipeIsNew?: boolean } = {},
): Effect.Effect<ProposalReaders> {
  // The sandbox step's host is handed to the proposal only for a recipe that is new (#1160); the discussion's reader below
  // reads it for every recipe, so an existing project can still load srt there.
  const hostRead = sandboxHostHere()
  const host = options.recipeIsNew === true ? { host: hostRead } : {}
  // One read of which discussion runtimes are usable, shared by the line and the write (#1616). A discussion decides its
  // sandbox by the host check whatever the recipe is, so this reads it even where `host` is left out: an omitted check
  // is not proof the host can sandbox, and offering what the discussion then refuses is what #1616 is there to stop.
  const discuss = Effect.map(Effect.cached(discussAgentsOf(hostRead)), (cached) => ({
    discussAgents: () => cached,
  }))
  if (target.kind === 'github') {
    const { owner, repo } = target
    return Effect.gen(function* () {
      const client = yield* Effect.cached(githubFor(owner, repo))
      const ref = yield* Effect.cached(Effect.flatMap(client, (g) => g.defaultBranch()))
      return {
        ...(yield* discuss),
        setupReader: githubReader(client, ref, owner, repo),
        defaultBranch: () => ref,
        runtimes: askRuntimesEffect,
        history: liveHistoryEffect,
        origin: () => Effect.succeed(null),
        ...host,
      }
    })
  }
  return Effect.map(discuss, (discussReader) => ({
    ...discussReader,
    setupReader: diskReader(target.path),
    // A directory lands on `lingtai-base`, made from the branch it is on (0104 §15), not on the branch checked out.
    defaultBranch: () => Effect.succeed(LINGTAI_BASE),
    runtimes: askRuntimesEffect,
    history: liveHistoryEffect,
    origin: (path) =>
      gitIn(path, ['remote', 'get-url', 'origin']).pipe(Effect.map((r) => (r.ok && r.out !== '' ? r.out : null))),
    ...host,
  }))
}

/** Every line step 2 shows, read once; a failed read is a `known: false` line and not an error. */
export function proposalFor(
  target: SetupTarget,
  readers?: ProposalReaders,
  options: { recipeIsNew?: boolean } = {},
): Effect.Effect<Proposal, never> {
  return readers
    ? proposeSetup(target, readers)
    : Effect.flatMap(liveReaders(target, options), (live) => proposeSetup(target, live))
}

/**
 * Whether the project has no recipe on disk yet, so the sandbox step is asked (#1160). A read that throws counts as
 * *new*: the step is still offered, on by default, and the write decides again — `setupChanges` drops the block over
 * a recipe that turns out to exist, so offering it never touches an existing project.
 */
export function recipeIsNew(project: string, ports: { home?: string } = {}) {
  return draftRecipe(project, ports.home === undefined ? {} : { home: ports.home }).pipe(
    Effect.map((draft) => draft.text() === null),
    Effect.orElseSucceed(() => true),
  )
}

/** The recipe text the form would write, or why it would not resolve — nothing is written. */
export function previewOf(
  form: SetupForm,
  ports: { home?: string } = {},
): Effect.Effect<{ text: string; notes: string[] } | { refused: string }, never> {
  const refused = refusalOf(form)
  if (refused !== null) return Effect.succeed({ refused })
  return draftRecipe(form.project, ports.home === undefined ? {} : { home: ports.home }).pipe(
    Effect.mapError((err) => new SetupWriteError(`could not read the recipe: ${reasonOf(err)}`)),
    Effect.flatMap((draft) => {
      const claim = draft.get(['steps', 'claim'])
      const rewrite = draft.text() !== null
      return previewSetup(ports, setupAnswers(form, rewrite, Array.isArray(claim) ? claim : null)).pipe(
        // Why the file carries no `triage:`, said beside it (#1684): the block's absence alone explains nothing.
        Effect.map((text) => {
          const note = triageNote(form, rewrite)
          return { text, notes: note === null ? [] : [note] }
        }),
      )
    }),
    Effect.match({ onSuccess: (done) => done, onFailure: (err) => ({ refused: err.message }) }),
  )
}

/** The answers, written in full when a recipe is already on disk (`setupChanges`' `rewrite`). */
function answersFor(form: SetupForm, ports: { home?: string }) {
  return draftRecipe(form.project, ports.home === undefined ? {} : { home: ports.home }).pipe(
    Effect.mapError((err) => new SetupWriteError(`could not read the recipe: ${reasonOf(err)}`)),
    Effect.map((draft) => {
      const claim = draft.get(['steps', 'claim'])
      return setupAnswers(form, draft.text() !== null, Array.isArray(claim) ? claim : null)
    }),
  )
}

export interface AddPorts {
  home?: string
  /** Who adds: `human:<user>`, written on the recipe's event (0128 §3). */
  by: string
  /** The log the recipe's event goes to: the process's own when absent, a memory store in a test. */
  store?: EventStore
  /** Every project with a stream: the reads `lingtai add` refuses an add from. */
  projects: () => Promise<readonly ProjectState[]>
  /** Where the cross-process lock is taken; the machine's lock directory unless a test hands one in. */
  locker?: Locker
  /** The registration that follows the write. Fails with the sentence to show. */
  register: (form: SetupForm) => Effect.Effect<void, Error>
  /**
   * Makes a team project's personal branch, or finds it there: `made` or `exists`. Called inside the lock, after
   * *already added* and before the recipe is written, so a failure writes nothing. Absent where a test has no remote.
   */
  makePersonal?: (form: SetupForm) => Effect.Effect<'made' | 'exists', Error>
}

export type Added = { ok: true; project: string; path: string } | { ok: false; say: string }

/**
 * The one write: refuse a project already added, write the recipe once, then
 * register. A recipe written and not registered stays, and the next Add writes
 * over it and registers (`applySetup`'s own rule); a double-click is refused
 * because the first one's stream is there.
 */
export function addProject(form: SetupForm, ports: AddPorts): Effect.Effect<Added, never> {
  const path = recipePath(form.project, ports.home)
  const refused = refusalOf(form)
  if (refused !== null) return Effect.succeed({ ok: false, say: refused })
  // The check, the write and the registration are one critical section: see `exclusiveAdd`.
  return exclusiveAdd(form.project, checkAndWrite(form, ports, path), ports.locker).pipe(
    Effect.catch((busy) => Effect.succeed<Added>({ ok: false, say: busy.message })),
  )
}

/**
 * Another add of the same project holds the lock. A `SetupWriteError` so every
 * caller treats it as a refusal *before* any write: nothing is kept, and no
 * sentence may say a recipe is.
 */
export class AddBusy extends SetupWriteError {
  constructor(project: string) {
    super(`${project} is being added by another tab or process right now — wait for it, then reload`)
  }
}

/**
 * The critical section every add of a project runs in — the board's and
 * `lingtai add`'s both, because a lock only excludes writers that take it. It
 * is a file under `~/.lingtai/locks`, so it holds across processes; the
 * caller re-checks *already added* inside it, since the first add may have
 * finished between the caller's earlier read and the lock.
 */
export function exclusiveAdd<A, E>(
  project: string,
  body: Effect.Effect<A, E>,
  locker: Locker = createFileLocker(),
): Effect.Effect<A, E | AddBusy> {
  return Effect.acquireUseRelease(
    Effect.promise(() => locker.tryLock(`add:${project.toLowerCase()}`, 'lingtai-add')),
    (got): Effect.Effect<A, E | AddBusy> => (got.ok ? body : Effect.fail(new AddBusy(project))),
    (got) => (got.ok ? Effect.promise(() => got.lock.release()) : Effect.void),
  )
}

function checkAndWrite(form: SetupForm, ports: AddPorts, path: string): Effect.Effect<Added, never> {
  return Effect.tryPromise({ try: () => ports.projects(), catch: reasonOf }).pipe(
    Effect.flatMap((projects) =>
      // Removed is told first, whoever the owner (ADR 0128 §9): ahead of *already added*.
      removedRefusal(alreadyAdded(projects, form.project), ports.home) !== null
        ? Effect.succeed<Added>({ ok: false, say: removedRefusal(alreadyAdded(projects, form.project), ports.home)! })
        : alreadyAdded(projects, form.project) !== undefined
          ? Effect.succeed<Added>({ ok: false, say: alreadyAddedSentence(form.project, ports.home) })
          : makeBranch(form, ports).pipe(
              Effect.flatMap(() => answersFor(form, ports)),
              Effect.flatMap((answers) =>
                applySetup({ home: ports.home, by: ports.by, store: ports.store }, answers, ports.register(form)),
              ),
              Effect.map((done): Added => ({ ok: true, project: form.project, path: done.path })),
              Effect.catch((err) =>
                Effect.succeed<Added>({
                  ok: false,
                  say: err instanceof SetupWriteError ? err.message : `${err.message}. ${keptSentence(path)}`,
                }),
              ),
            ),
    ),
    Effect.catch((reason) =>
      Effect.succeed<Added>({ ok: false, say: `could not read the projects: ${reasonOf(reason)}` }),
    ),
  )
}

/** A team project's branch, made before anything is written; a failure is a refusal that kept nothing. */
function makeBranch(form: SetupForm, ports: AddPorts): Effect.Effect<void, SetupWriteError> {
  if (form.mode !== 'team' || ports.makePersonal === undefined) return Effect.void
  return ports.makePersonal(form).pipe(
    Effect.asVoid,
    Effect.mapError((err) => new SetupWriteError(err.message)),
  )
}

/** The person this machine's `gh` is signed in as; `null` on an App machine, which acts for nobody, and where it cannot be read. */
export const ghLoginHere: Effect.Effect<string | null> = Effect.try({
  try: () => githubClientAuth(),
  catch: asFailure,
}).pipe(
  Effect.flatMap((auth) =>
    'kind' in auth && auth.kind === 'gh'
      ? ghStatusEffect().pipe(Effect.map((status) => (status.ok && status.login !== '' ? status.login : null)))
      : Effect.succeed(null),
  ),
  Effect.orElseSucceed((): string | null => null),
)

/**
 * Whether `refs/heads/<name>` is a branch of the local directory: `absent` only where git lists no such ref, and
 * `unreadable` — with git's words — where the listing or the commit it names cannot be read. A failed read is never absence.
 */
const localBranchState = (dir: string, name: string) =>
  Effect.gen(function* () {
    const tip = yield* gitIn(dir, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}^{commit}`])
    if (tip.ok) return { state: 'exists' as const }
    // The ref resolving without its commit is a ref that is there and cannot be read — `for-each-ref` skips such a ref with a warning, which reads as absence.
    const ref = yield* gitIn(dir, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`])
    return ref.ok
      ? { state: 'unreadable' as const, why: tip.out || 'its commit is missing or unreadable' }
      : { state: 'absent' as const }
  })

/**
 * The port that makes a team project's personal branch, for one target (0130 §2). **Read first, then made**: an
 * existence read that fails makes nothing. GitHub's `createBranch` already reads *Reference already exists* as success.
 */
export function liveMakePersonal(target: SetupTarget): NonNullable<AddPorts['makePersonal']> {
  if (target.kind === 'github') {
    return (form) =>
      Effect.gen(function* () {
        const g = yield* githubFor(target.owner, target.repo)
        const ensured = yield* ensurePersonalBranch(g, form.personal, form.base)
        return 'exists' in ensured ? ('exists' as const) : ('made' as const)
      }).pipe(Effect.mapError((e) => (e instanceof Error ? e : new Error(reasonOf(e)))))
  }
  return (form) =>
    Effect.gen(function* () {
      const found = yield* localBranchState(target.path, form.personal)
      if (found.state === 'exists') return 'exists' as const
      if (found.state === 'unreadable') {
        return yield* Effect.fail(
          new Error(`could not read whether ${form.personal} exists — nothing was made: ${found.why}`),
        )
      }
      const made = yield* gitIn(target.path, ['branch', form.personal, form.base])
      if (!made.ok) {
        return yield* Effect.fail(new Error(`could not make ${form.personal} from ${form.base} — ${made.out}`))
      }
      return 'made' as const
    })
}

/** What the page's check as typed answers (advisory: `trusted` runs the refusal again at Add). */
export type PersonalCheck =
  | { ok: false; say: string; fix: string | null }
  | { ok: true; exists: boolean | 'unreadable' }

/** Reads only: git's rules, then the exact ref. A read that fails is `unreadable`, never absent. */
export function checkPersonalEffect(target: SetupTarget, name: string, main: string): Effect.Effect<PersonalCheck> {
  const why = personalRefusal(name, main)
  if (why !== null) return Effect.succeed({ ok: false, say: why, fix: personalFix(name) })
  if (target.kind === 'local') {
    return localBranchState(target.path, name).pipe(
      Effect.map((r): PersonalCheck => ({
        ok: true,
        exists: r.state === 'unreadable' ? 'unreadable' : r.state === 'exists',
      })),
    )
  }
  return githubFor(target.owner, target.repo).pipe(
    Effect.flatMap((g) => g.branchExists(name)),
    Effect.map((exists) => ({ ok: true, exists }) as const),
    Effect.orElseSucceed((): PersonalCheck => ({ ok: true, exists: 'unreadable' })),
  )
}

/** The registration `lingtai add` makes, for the target the form was built for. */
export function liveRegister(target: SetupTarget, home?: string): AddPorts['register'] {
  if (target.kind === 'github') {
    return (form) => {
      const lines: string[] = []
      return addEffect({ slug: `${target.owner}/${target.repo}` }, (line) => lines.push(line)).pipe(
        Effect.mapError((e) => new Error(reasonOf(e))),
        Effect.flatMap((added) =>
          added.ok
            ? Effect.void
            : Effect.fail(new Error(lines.length > 0 ? lines.join('\n') : `${form.project} was not registered`)),
        ),
      )
    }
  }
  return (form) =>
    Effect.gen(function* () {
      const dir = target.path
      // A team project works on its personal branch, made before the write; solo's `lingtai-base` is made here, after it.
      const branch = form.mode === 'team' ? form.personal : form.base
      const exists = yield* gitIn(dir, ['rev-parse', '--verify', `refs/heads/${branch}^{commit}`])
      if (!exists.ok && form.mode === 'solo' && branch === LINGTAI_BASE) {
        const head = yield* gitIn(dir, ['symbolic-ref', '--short', '-q', 'HEAD'])
        if (!head.ok || head.out === '') {
          return yield* Effect.fail(
            new Error(`${dir} has no branch checked out, and ${LINGTAI_BASE} is made from the one that is`),
          )
        }
        const made = yield* gitIn(dir, ['branch', branch, head.out])
        if (!made.ok) return yield* Effect.fail(new Error(`could not make ${branch} from ${head.out} — ${made.out}`))
      } else if (!exists.ok) {
        return yield* Effect.fail(new Error(`${branch} is not a branch in ${dir} — ${exists.out}`))
      }
      const tip = yield* gitIn(dir, ['rev-parse', '--verify', `refs/heads/${branch}^{commit}`])
      if (!tip.ok) return yield* Effect.fail(new Error(`could not read ${branch} in ${dir} — ${tip.out}`))
      const { recipe: resolved } = yield* loadProject(form.project, {
        home,
        signedIn: signedInHere,
        ...HOST_FOR_SAVING,
      }).pipe(Effect.mapError((e) => new Error(reasonOf(e))))
      yield* addLocalEffect(
        {
          project: form.project,
          base: branchOf(resolved.recipe),
          configHash: resolved.configHash,
          fromSha: tip.out,
        },
        resolved,
      ).pipe(Effect.mapError((e) => new Error(reasonOf(e))))
    })
}

/** The live ports for one target. */
export function livePorts(target: SetupTarget, by: string, home?: string): AddPorts {
  return {
    home,
    by,
    projects: () => loadAllProjects(),
    register: liveRegister(target, home),
    makePersonal: liveMakePersonal(target),
  }
}

/** The name a directory is added as: its top level's last segment (0104 §15). */
export const projectNameOf = (target: SetupTarget): string =>
  target.kind === 'github' ? target.repo : basename(target.path)

/** `resolveSource` over the preview's text, for the sentence that sits beside it. */
export function resolveText(text: string, project: string) {
  return resolveSource(text, recipePath(project), recipePath(project))
}
