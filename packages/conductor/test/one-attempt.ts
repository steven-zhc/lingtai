import type { Runtime } from '@lingtai/agent'
/**
 * A whole pass against fakes — the scaffolding, and no test in it.
 *
 * **It is its own module so that the claims built on it run in the `build`
 * gate.** The old engine's fakes test said this itself and named the way:
 * it was *mostly unit and reached out once* — one `describe` writing a
 * `recipe.yml` into a temporary `LINGTAI_HOME`, which is the filesystem and so
 * is integration ([0060](../../../doc/decisions-archive/0060-the-gate-runs-unit-tests.md)
 * §1) — and #225 moved the whole file for that one `describe`. Nineteen
 * assertions about a pass therefore sat in the half nobody runs while doing a
 * ticket, which `#251` is: every claim it makes about the wall would have been
 * guarded by nothing the gate executes.
 *
 * So the fixtures are here, in the `test/` a package keeps for what is not
 * itself a test, and the two halves import them — `unit/` for everything that
 * needs no world, `integration/` for the one that needs a `$HOME`.
 *
 * Nothing here imports `pg`, `@lingtai/repo` or `@lingtai/agent`, and nothing
 * here opens a connection, spawns a process or touches a disk. That is the
 * property that makes the unit half unit, and it is the property to check
 * before adding to this file.
 *
 * What the tests on top of it assert is the *decision*: which events a held run
 * appends, in order, and that the worktree is removed on the way out. Not the
 * git, not the socket — those have their own tests, in the packages that own
 * them.
 */
import type { Envelope, ToAppend } from '@lingtai/domain'
import type { ProjectState } from '@lingtai/domain'
import { ConcurrencyError, type EventStore } from '@lingtai/event-store'
import type { GitHubClient, Issue } from '@lingtai/github'
import { resolveRecipe } from '@lingtai/recipe'
import { RepoFailed } from '@lingtai/repo'
import { Effect, Fiber, Layer } from 'effect'
import { TestClock } from 'effect/testing'

import { runOnce } from '../src/conduct.ts'
import { AgentHost, Repo, type RunPorts } from '../src/ports.ts'

/**
 * The two tags, from the plain shape.
 *
 * `runOnce` asks for `Repo` and `AgentHost` rather than taking a `RunPorts`
 * parameter ([0026](../../../doc/decisions-archive/0026-the-conversion-past-the-seam.md)),
 * so a test provides them the way a host does. `RunPorts` survives as exactly
 * this: the shape a `Layer` is built from.
 */
export const withPorts = (ports: RunPorts) =>
  Layer.merge(Layer.succeed(Repo, ports.repo), Layer.succeed(AgentHost, ports.agent))

/**
 * A thin wrapper over `runOnce`, with the recipe resolved through the fake
 * GitHub's `fileAt` so each test keeps the recipe it wrote.
 *
 * **The write-your-own-adapter check `#461`'s fixture used to run here is
 * gone (#502).** `StepEnded{outcome}` is `run-attempt.ts`'s own `StepOutcome`
 * written straight to the log now — there is no second, independently-built
 * copy of the per-action events for a mismatch to show up between, so the
 * cross-check this function used to run against `eventOf` would only ever
 * compare an object to itself.
 */
export const once = async (
  options: Parameters<typeof runOnce>[0] & { client: GitHubClient },
  ports: RunPorts,
  /** What a host provides beside the ports: the tracer, where one is installed (#791). */
  beside: Layer.Layer<never> = Layer.empty,
) => {
  return Effect.runPromise(
    runOnce({
      // The recipe through the fake GitHub's `fileAt`, so each test keeps the
      // recipe it wrote. Where a real run reads it from is `local.test.ts`'s.
      recipe: () => resolveRecipe((p, r) => options.client.fileAt(p, r), options.project.base ?? 'main'),
      // A redo waits minutes (0108 §12, #1245) and `ask-again` is one: this walk is on the real clock, so
      // it waits none. `onceOnTestClock` keeps the real waits, on a clock that costs nothing.
      stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
      ...options,
    }).pipe(Effect.provide(Layer.merge(withPorts(ports), beside))),
  )
}

/**
 * `once` on a `TestClock`, advanced past every wait a walk could take (#1201): a rerun in place sleeps
 * minutes, and a test must not.
 */
export const onceOnTestClock = (options: Parameters<typeof once>[0], ports: RunPorts) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(
        runOnce({
          recipe: () => resolveRecipe((p, r) => options.client.fileAt(p, r), options.project.base ?? 'main'),
          ...options,
        }).pipe(Effect.provide(withPorts(ports))),
      )
      for (let i = 0; i < 8; i++) yield* TestClock.adjust('20 minutes')
      return yield* Fiber.join(fiber)
    }).pipe(Effect.provide(TestClock.layer())),
  )

export const PROJECT = 'purecheck'

/**
 * The log, in a Map.
 *
 * Enough of `EventStore` to be one: append refuses on a stale version, exactly
 * as `UNIQUE (stream_id, version)` does, because the conductor's whole mutual
 * exclusion rests on that refusal and a fake that always says yes would test
 * the opposite of what runs.
 */
/** The fake store's own map, for the fakes that need to see it. */
export function streams(store: EventStore): Map<string, Envelope[]> {
  return (store as EventStore & { streams: Map<string, Envelope[]> }).streams
}

export function memoryStore(): EventStore & { streams: Map<string, Envelope[]> } {
  const streams = new Map<string, Envelope[]>()
  let seq = 0n
  const store: EventStore & { streams: Map<string, Envelope[]> } = {
    streams,
    async append(streamId: string, expectedVersion: number, events: readonly ToAppend[]) {
      const held = streams.get(streamId) ?? []
      if (held.length !== expectedVersion) {
        throw new ConcurrencyError(
          streamId,
          expectedVersion,
          events.map((_, i) => expectedVersion + i),
        )
      }
      const written = events.map((e, i) => {
        seq += 1n
        return {
          seq,
          streamId,
          version: expectedVersion + i + 1,
          type: e.type,
          actor: e.actor,
          data: e.data,
          at: new Date(),
        } as unknown as Envelope
      })
      streams.set(streamId, [...held, ...written])
      return written
    },
    async read(streamId: string, fromVersion = 1) {
      return (streams.get(streamId) ?? []).filter((e) => e.version >= fromVersion)
    },
    async head(streamId: string) {
      return (streams.get(streamId) ?? []).length
    },
    async readTypes(streamId: string, types: readonly string[], fromVersion = 1) {
      return (streams.get(streamId) ?? []).filter((e) => e.version >= fromVersion && types.includes(e.type))
    },
    /** Every batch's version is checked before any is written, in the order given: all or nothing. */
    async appendAll(batches) {
      for (const b of batches) {
        if ((streams.get(b.streamId) ?? []).length !== b.expectedVersion) {
          throw new ConcurrencyError(
            b.streamId,
            b.expectedVersion,
            b.events.map((_, i) => b.expectedVersion + i),
          )
        }
      }
      const written: Envelope[][] = []
      for (const b of batches) written.push(await store.append(b.streamId, b.expectedVersion, b.events))
      return written
    },
    async readAll() {
      return []
    },
  }
  return store
}

export const RECIPE = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps: {}
runtime: { agent: claude-code, limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 2, conflictResolutions: 2 }, ticket: { newAttempts: 0 } } }
`

/**
 * **The block `#268` tells a person to paste**, and the `[]` it replaces.
 *
 * `worktreePlugin` serves `admit` since `#268`, so the cut is a declaration a
 * recipe can carry — and the two recipes on this machine both write `admit: []`,
 * which is what an operator would be pasting over. Both shapes have to cut the
 * same tree from the same base or the migration is 0065 §6's silent failure with
 * this repository as the subject.
 */
export const cutAtAdmit = (declared: string) => `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  admit: ${declared}
runtime: { agent: claude-code, limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 2, conflictResolutions: 2 }, ticket: { newAttempts: 0 } } }
`

/**
 * **The block `#270` tells a person to paste**, and the `[]` it replaces.
 *
 * `mergePlugin` serves `merge` since `#270`, so the landing is a declaration a
 * recipe can carry — and the two recipes on this machine both write `merge: []`,
 * which is what an operator would be pasting over. Both shapes have to land the
 * same branch onto the same base or the migration is 0065 §6's silent failure with
 * this repository as the subject, and that one is loud: it stops merging.
 */
export const landAtMerge = (declared: string) => `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  merge: ${declared}
runtime: { agent: claude-code, limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 2, conflictResolutions: 2 }, ticket: { newAttempts: 0 } } }
`

/**
 * The same, with a cold reviewer at `proposed` and no round to patch with.
 *
 * `rounds: 0` and a non-zero `restarts` is the configuration
 * [0040](../../../doc/decisions-archive/0040-rounds-bound-depth-restarts-bound-breadth.md)
 * makes legible — *never patch, start over twice* — and it is also the shortest
 * path to the branch under test: one review, refused, and the depth ceiling
 * spent by the recipe rather than by three agent runs.
 */
export const restartRecipe = (restarts: number) => `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  proposed:
    - name: review
      agent: claude-code
      prompt: look at it coldly
runtime:
  agent: claude-code
  limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 0, conflictResolutions: 0 }, ticket: { newAttempts: ${restarts} } }
`

/**
 * **`restartRecipe`, with the `proposed` agent named `judge`** (`#503`).
 *
 * The conductor's own merge-anyway signoff is appended under `conductor:judge`
 * — before #503 it was plain `judge` — so a declared action sharing that name
 * is the fixture this ticket needs: same refused ending as `restartRecipe`
 * (`stopped.step === 'proposed'`, `judged`), but with a `proposed:judge` key
 * on the run for the signoff to collide with under the old naming.
 */
export const restartRecipeNamedJudge = (restarts: number) => `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  proposed:
    - name: judge
      agent: claude-code
      prompt: look at it coldly
runtime:
  agent: claude-code
  limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 0, conflictResolutions: 0 }, ticket: { newAttempts: ${restarts} } }
`

/**
 * The same recipe with the cold reviewer this repository actually runs.
 *
 * The reviewer alone, and no `run:` action beside it: a command would spawn a
 * subprocess in a worktree that does not exist, and the whole claim of this
 * file is that it needs no world. What `#133` is about is the *second* agent in
 * a pass, and this is the second agent.
 */
export const REVIEWED = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  proposed:
    - name: review
      agent: claude-code
      prompt: look for races
runtime: { agent: claude-code, limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 2, conflictResolutions: 2 }, ticket: { newAttempts: 0 } } }
`

/**
 * **The cold reviewer at `review:` and a judge at `proposed:`** — the shape this
 * repository's own recipe takes once `#274` has landed, with one round to spend.
 *
 * The two keys are the whole fixture. `a417908` moved the reviewer to `review:`
 * so that its findings *travel* to the router (`ARRIVE_AT_THE_ROUTER`), and
 * `judge: same-worktree / when: findings` is what the router then has to ask:
 * `findings` has no built-in, so without the entry the pass parks at `waiting`
 * with the round unspent, which is what `#267` and `#263` each cost $7 and $14 to
 * discover.
 *
 * `rounds: 1` is the shortest arrangement that shows both: the first refusal buys
 * the round the recipe asked for, and the second has nothing left and reaches a
 * person.
 */
export const JUDGED = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  review:
    - name: cold reviewer
      agent: claude-code
      prompt: look for races
  proposed:
    - name: the lines, until the rounds are spent
      judge: same-worktree
      when: findings
runtime:
  agent: claude-code
  limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 1, conflictResolutions: 1 }, ticket: { newAttempts: 0 } }
`

/**
 * **The same, with an agent judge** (`#277`) — `judge: claude-code` at
 * `findings`, which is the direction 0061 §3 calls the judgement.
 *
 * `rounds: 2` rather than `JUDGED`'s one, and that is the whole difference the
 * fixture exists for: two rounds means the judge is *dispatched twice on one
 * pass*, which is the arrangement where a session id built from the direction
 * alone collides and Claude Code refuses the second one by name (`#195`). One
 * round could not show it.
 *
 * The third arrival is left with `waiting` as the only step on offer, and nothing
 * is dispatched for a set of one: paying a model to pick the only item on a list
 * is a purchase, not a judgement.
 */
export const JUDGED_BY_AN_AGENT = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  review:
    - name: cold reviewer
      agent: claude-code
      prompt: look for races
  proposed:
    - name: the lines or the approach
      judge: claude-code
      when: findings
runtime:
  agent: claude-code
  limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 2, conflictResolutions: 2 }, ticket: { newAttempts: 0 } }
`

/**
 * **Two runtimes in one pass** (`#314`, 0070 §6) — `runtime.agent: claude-code`
 * writes the change, and `review:`'s own `agent: codex` reads it.
 *
 * The narrowing is deliberate and small: `turns: 4` against a ceiling of 10, and
 * no `wall`, so the substitution can be seen to be field by field. A `model:`
 * beside it, because *which runtime* and *which model* are two keys the group
 * carries together and a fixture that exercised one would leave the other to a
 * reader's imagination.
 *
 * **This recipe was refused before the claim until `#314`** — `agentRefusal`
 * returned `stage: "recipe"` for any step naming a second runtime — so it is the
 * fixture for the behaviour and for its absence at once.
 */
export const TWO_RUNTIMES = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  review:
    - name: the cold reviewer
      agent: codex
      model: gpt-5-codex
      limits: { turns: 4 }
      prompt: look for races
runtime: { agent: claude-code, limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 2, conflictResolutions: 2 }, ticket: { newAttempts: 0 } } }
`

/**
 * **`JUDGED_BY_AN_AGENT` with a cheap model on the judge** (`#314`).
 *
 * `rounds: 1` rather than two: one arrival, one dispatch, one model to read off
 * the request — the collision `JUDGED_BY_AN_AGENT`'s two rounds exist to show
 * (`#195`) is not what this one is about, and a second round would only make the
 * assertion a list.
 */
export const JUDGED_BY_A_CHEAP_AGENT = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  review:
    - name: cold reviewer
      agent: claude-code
      prompt: look for races
  proposed:
    - name: the lines or the approach
      judge: claude-code
      model: haiku
      limits: { turns: 2 }
      when: findings
runtime:
  agent: claude-code
  limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 1, conflictResolutions: 1 }, ticket: { newAttempts: 0 } }
`

/**
 * **A drafting agent at `design:`** — the block `#265` tells a person to paste,
 * and the only way the step does anything.
 *
 * `agentPlugin` serves `design` since `#265` and `conduct.ts`'s `defaultsAt` has
 * no row for it, so an unconfigured `design` runs nothing and briefs `implement`
 * with `""` — every pass, as every pass already did. This fixture is the other
 * case, and it is the one nothing else in this file constructs: one `agent:` at
 * the step, which dispatches `createDraftAction` rather than the cold reviewer
 * (`actionsFromRecipe` is where the step picks).
 *
 * No `review:` or `proposed:` beside it, so that what a test on this fixture
 * fails on is the drafting and not a reviewer three steps later.
 */
export const DRAFTED = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  design:
    - name: draft
      agent: claude-code
      prompt: say what shape this takes
runtime: { agent: claude-code, limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 2, conflictResolutions: 2 }, ticket: { newAttempts: 0 } } }
`

/**
 * A person the recipe declared, and nothing else asking — the claim `#58` is
 * about, and **`proposed:` is where it is written since `#270`**.
 *
 * **The point of it is that no flag is passed.** `#58` merged two changes into
 * `main` with nobody's approval because `merge:` was resolved, printed by
 * `lingtai add` and drawn on the board without ever being built into a pipeline,
 * and the reason that stayed hidden for four days is that `--no-merge` was the
 * only thing that had ever held a run: every test held its run with the flag, and
 * the daemon does not pass it.
 *
 * **The step moved and the claim did not.** It was `merge:` until `mergePlugin`
 * took that step (`#270`): the landing is an action in `merge`'s own list now, so
 * a hold declared beside it would be asked about a merge already made, and
 * `humanPlugin.at` refuses the pair by name. 0058 §3b is the rule — `merge` has
 * three ways out and only `proposed` may send one to a person — and `proposed` is
 * on the spine, so a hold there is reached by every pass that got past `review`
 * and is still before the lane. What this fixture holds is what it always held:
 * *a person the recipe asked for stops the branch reaching the base, with no flag
 * anywhere.*
 */
export const HUMAN_BEFORE_THE_LANE = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  proposed:
    - name: approval
      human: "Merge this? It is Lingtai's own code."
runtime: { agent: claude-code, limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 2, conflictResolutions: 2 }, ticket: { newAttempts: 0 } } }
`

export const issue: Issue = {
  number: 7,
  title: 'a race in the importer',
  body: 'fix it',
  labels: [{ name: 'bug', color: '#d73a4a' }],
  state: 'open',
  url: 'https://example.invalid/7',
  dependencies: { blockedBy: 0, totalBlockedBy: 0 },
  assignees: [],
  milestone: null,
  parent: null,
  subIssues: null,
}

export const project: ProjectState = {
  project: PROJECT,
  owner: 'nobody',
  base: 'main',
  configHash: 'seeded',
  fromSha: '0'.repeat(40),
  refused: null,
  paused: null,
  removed: null,
  recipe: null,
  sandboxObserved: null,
  highestPr: null,
  hosted: new Map(),
  version: 2,
  lastSeq: null,
}

/** GitHub, as a record of what it was told. */
export function fakeGitHub(said: string[], recipe = RECIPE): GitHubClient {
  return {
    owner: 'nobody',
    repo: PROJECT,
    installation: { id: 1, permissions: {}, account: 'nobody', repositorySelection: 'selected', htmlUrl: null },
    request: async () => {
      throw new Error('not used')
    },
    token: async () => 'not-a-real-token',
    defaultBranch: async () => 'main',
    fileAt: async (path: string, ref: string) => (path === '.lingtai/config.yaml' && ref === 'main' ? recipe : null),
    refSha: async () => '0'.repeat(40),
    listOpenIssues: async () => [issue],
    getIssue: async () => issue,
    comment: async (n: number) => {
      said.push(`comment #${n}`)
      return { id: 1 }
    },
    editComment: async () => {},
    setLabels: async (n: number, labels: readonly string[]) => {
      said.push(`labels #${n} ${[...labels].sort().join(',')}`)
    },
    closeIssue: async (n: number) => {
      said.push(`close #${n}`)
    },
  } as unknown as GitHubClient
}

/**
 * An agent that says it committed something, without a subprocess.
 *
 * The capabilities are the real shape, not a stub: `missingToFailClosed` reads them
 * and refuses the dispatch if they do not carry the recipe's tier, and a fake
 * that skipped them would skip the refusal this run has to get past.
 */
export const runtime: Runtime = {
  capabilities: {
    id: 'claude-code',
    hooks: ['PreToolUse', 'PostToolUse', 'Stop'],
    canFailClosed: true,
    canRewriteToolCall: false,
    enforces: ['turns', 'wall'],
  },
  run: () =>
    Effect.succeed({
      exitCode: 0,
      turns: 3,
      durationMs: 1234,
      costUsd: 0.42,
      failure: null,
      text: 'done\n```outcome\n{"outcome": "Implemented"}\n```',
      sessionId: 'sess-1',
    }),
}

/**
 * A runtime that refuses whatever it is shown, in the reviewer's own contract.
 *
 * One runtime for every agent in the pass, which is what `runOnce` has: the
 * implementer's `text` is only ever read as a decline message, so a
 * runtime that answers findings to both is the cheapest way to get a cold
 * review to refuse without a subprocess. `blocker` is what makes `verdictFor`
 * say `failed`, and the scenario is what makes the finding survive
 * `parseFindings` — a finding without one is dropped rather than repaired.
 */
export const refusingRuntime: Runtime = {
  ...runtime,
  // What is not a review is an implementer or a fixer, and it declares it did the work (#1250).
  run: (request) =>
    !request.runId.includes(':review:') && !request.runId.includes(':judge:')
      ? runtime.run(request)
      : Effect.succeed({
          exitCode: 0,
          turns: 5,
          durationMs: 2_000,
          costUsd: 1.25,
          failure: null,
          text: JSON.stringify({
            findings: [
              {
                file: 'src/fix.ts',
                line: 12,
                severity: 'blocker',
                claim: 'the approach cannot work',
                failureScenario: 'call it twice and the second call deadlocks on the lock the first took',
              },
            ],
          }),
          sessionId: 'sess-review',
        }),
}

/**
 * The reviewer of `pass-9e510ffc`: exit 1 in a second, nothing on the stream.
 *
 * `crash` and not `never-started`, which is the whole distinction `#196` turns
 * on. The three facts 0031 §1 names are not all here — zero turns and zero cost,
 * yes, but the cause is a session id this binary has already been given
 * (`#195`), a settings path that does not exist, a binary that is not there.
 * The adapter says `crash`; nothing downstream re-reads the message to disagree
 * ([0057](../../../doc/decisions-archive/0057-a-gate-that-did-not-finish.md)).
 *
 * `tried.n` counts the reviewer's attempts, and the assertion on it is that
 * there is exactly one: the pipeline runs the action once (`#234`). It took
 * `after` — how many attempts crash before it starts answering — while 0057 §4's
 * retry existed, and the arm that arrangement needed, a reviewer a retry
 * rescues, is a shape nothing can produce now.
 */
export function reviewerThatCrashes(tried: { n: number }): Runtime {
  return {
    ...runtime,
    run: (request) => {
      if (!request.runId.includes(':review:')) {
        return Effect.succeed({
          exitCode: 0,
          turns: 3,
          durationMs: 1234,
          costUsd: 0.42,
          failure: null,
          text: 'done\n```outcome\n{"outcome": "Implemented"}\n```',
          sessionId: 'sess-1',
        })
      }
      tried.n += 1
      return Effect.succeed({
        exitCode: 1,
        turns: 0,
        durationMs: 1_000,
        costUsd: null,
        failure: {
          kind: 'crash',
          detail: `Error: Session ID ${request.runId} is already in use.`,
        },
        text: null,
        sessionId: 'sess-review',
      })
    },
  }
}

/**
 * The six runs of ninety-two seconds, as one runtime.
 *
 * Zero turns, zero cost, an error — the three facts
 * [0031](../../../doc/decisions-archive/0031-a-run-that-never-started.md) §1 names, and
 * the prose it refuses to classify on, kept whole as the detail.
 */
export const quotaRuntime: Runtime = {
  ...runtime,
  run: () =>
    Effect.succeed({
      exitCode: 1,
      turns: 0,
      durationMs: 25_000,
      costUsd: 0,
      failure: {
        kind: 'never-started',
        detail: "You've hit your session limit \u00b7 resets 11pm (America/Chicago)",
      },
      text: null,
      sessionId: 'sess-quota',
    }),
}

/**
 * The implementer works and is paid for it; the reviewer meets the wall.
 *
 * The shape `#133` is about, and the reason 0031's tests pass while it happens:
 * the run itself never goes near `never-started`, because the run started, took
 * turns and spent money. It is the *second* agent in the pass — the one the
 * `agent` gate asks — that arrives at the account limit, and until `d4fbd1a`
 * that agent had never once run.
 *
 * Told apart by the run id, exactly as the reviewer's own comment says it must
 * be: `agent-gate.ts` runs under `${runId}:review:${name}:${sha}` so that the
 * session id derived from it cannot resume the implementer's — nor, since
 * `#195`, the previous round's reviewer's.
 */
export const reviewerAtTheWall: Runtime = {
  ...runtime,
  run: (request) =>
    Effect.succeed(
      request.runId.includes(':review:')
        ? {
            exitCode: 1,
            turns: 0,
            durationMs: 8_000,
            costUsd: 0,
            failure: {
              kind: 'never-started',
              detail: "You've hit your session limit \u00b7 resets 2pm (America/Chicago)",
            },
            text: null,
            sessionId: 'sess-review',
          }
        : {
            exitCode: 0,
            turns: 3,
            durationMs: 1234,
            costUsd: 0.42,
            failure: null,
            text: 'done\n```outcome\n{"outcome": "Implemented"}\n```',
            sessionId: 'sess-1',
          },
    ),
}

/**
 * **The first agent a pass can buy meets the wall** (`#265`).
 *
 * The drafting agent runs one step after `admit` and before anything else has
 * been dispatched, so this is the one wall that is met inside a run that started
 * and has paid for **no** agent — which is why `standDown` has a fourth variant
 * for it rather than reusing `{of: "run"}`'s *no turns taken, nothing spent* or
 * `{of: "step"}`'s *nothing judged the diff*.
 *
 * Told apart by the run id like `reviewerAtTheWall`, and for the same reason:
 * `createDraftAction` runs under `${runId}:design:${name}` so that the session id
 * derived from it cannot be the implementer's.
 */
export const designerAtTheWall: Runtime = {
  ...runtime,
  run: (request) =>
    Effect.succeed(
      request.runId.includes(':design:')
        ? {
            exitCode: 1,
            turns: 0,
            durationMs: 6_000,
            costUsd: 0,
            failure: {
              kind: 'never-started',
              detail: "You've hit your session limit \u00b7 resets 4pm (America/Chicago)",
            },
            text: null,
            sessionId: 'sess-design',
          }
        : {
            exitCode: 0,
            turns: 3,
            durationMs: 1234,
            costUsd: 0.42,
            failure: null,
            text: 'done\n```outcome\n{"outcome": "Implemented"}\n```',
            sessionId: 'sess-1',
          },
    ),
}

/**
 * The world, as a list of what was asked of it.
 *
 * The hook server takes the store because the real one does something a stub
 * cannot fake away: it appends the hook's own events to the run stream, and
 * `runOnce` reads `get(runId).version` afterwards to know where the stream got
 * to. A `get` that returned nothing would send the next append in at the wrong
 * version and the store would refuse it — which is exactly what happened when
 * this fake was a stub, and is the fake being right about the design rather
 * than the design being awkward.
 */
/**
 * **What the fake worktree's `rev-parse HEAD` answers**, and who moved it
 * (`#265`).
 *
 * It was the constant `b`*40, from the first call to the last — so a freshly cut
 * worktree answered a head its own `provision` had not put there, and *nothing
 * has been committed yet* was a state this fake could not be in. That was
 * invisible while `implement` was the only step that could commit and the receipt
 * was read as `HEAD !== tree.baseSha`; `firstDispatch` measures against the head
 * *it* found now, because a `design:` agent may commit too, and a fake answering
 * one sha on both sides of the dispatch says every agent committed nothing.
 *
 * `at` starts where `provision` cuts, and `implementerCommits` says whether the
 * implementing agent leaves one — recorded at `wire`, which is the one port only
 * that dispatch calls and is called before the run, so the sequence is the real
 * one. **Both are knobs because the interesting case is neither default**: a tree
 * already past the base when `implement` starts, and an implementer that commits
 * nothing, is *a step before `implement` committed and the implementer did not*,
 * which is the pass the receipt rule has to refuse.
 */
export interface FakeTree {
  /** What `rev-parse HEAD` answers now. `provision` cuts at `a`*40. */
  at: string
  /** Whether the implementing agent commits — `b`*40, recorded at `wire`. */
  implementerCommits: boolean
  /**
   * Opt-in (#1119): the lane refuses every landing as a merge conflict on these
   * paths. Absent, `integrate` always lands — every other test relies on that.
   */
  conflicts?: { paths: string[]; baseSha: string; headSha: string }
  /**
   * Opt-in (#1120): answers git the way a worktree with a conflicting base does, where the
   * default answers every call with success. `merge --no-commit` fails and leaves a merge
   * standing (`MERGE_HEAD` resolves until `merge --abort`) when `conflicts` is non-empty,
   * `diff --diff-filter=U -z` answers the paths NUL-joined, and `merge-base --is-ancestor`
   * fails when `ancestor` is false. Also makes `did` record each call's full arguments.
   */
  inTree?: { conflicts: string[]; ancestor: boolean; failing?: string; log?: string }
  /**
   * Opt-in (#1647): what `diff --name-only --no-renames <from>...HEAD` answers when the head has moved past
   * `from` — the paths, or `'fail'` for a list git cannot produce; `undefined` falls through to `src/fix.ts`.
   */
  changed?: (from: string) => string[] | 'fail' | undefined
  /** Opt-in (#1712): every git call's full argv is pushed here. */
  gitArgs?: string[][]
}

export function fakePorts(
  did: string[],
  store: EventStore,
  merges = false,
  tree: FakeTree = { at: 'a'.repeat(40), implementerCommits: true },
): RunPorts {
  // Only read under `tree.inTree`: whether a `merge --no-commit` has left a merge standing.
  let standing = false
  return {
    repo: {
      provision: (o) =>
        Effect.sync(() => {
          did.push(`provision ${o.runId}`)
          // What it was asked to cut, on its own line so the `provision <runId>`
          // assertions above stay exact matches: since `#268` the base and the
          // submodules come off the `worktree:` action rather than off `repo:`,
          // and *which values reached the cut* is the claim a pasted block needs.
          did.push(`cut from origin/${o.base}${o.submodules ? ' with submodules' : ''}`)
          // `o.at` is a continuation's own re-cut (#465, `provisionWorktree`'s
          // own option) — honoured here so a test can tell a worktree cut at
          // the base apart from one cut at an approved sha.
          return {
            path: `/tmp/fake/${o.runId}`,
            branch: `agent/${o.runId}`,
            baseSha: o.at ?? 'a'.repeat(40),
          } as never
        }),
      remove: (o) => Effect.sync(() => void did.push(`remove ${o.runId}`)),
      git: (args) =>
        Effect.suspend(() => {
          const refuse = (detail: string, exitCode = 1) =>
            Effect.fail(new RepoFailed({ operation: `git ${args[0]}`, detail, command: args, exitCode }))
          const inTree = tree.inTree
          tree.gitArgs?.push([...args])
          // The refspecs too, for a push and only for a push: *which refs* is
          // the whole of what the restart path needs from it, since the branch
          // the next attempt is told to fetch and the branch this arm keeps
          // for the card are two different names. Everything else is
          // assertable by its verb.
          did.push(
            args[0] === 'push'
              ? `git push ${args.filter((a) => a.includes(':refs/heads/')).join(' ')}`
              : inTree !== undefined
                ? `git ${args.join(' ')}`
                : `git ${args[0]}`,
          )
          if (inTree !== undefined) {
            // A read that fails for a reason other than the answer being no (exit 128, not 1).
            if (inTree.failing !== undefined && args.join(' ').includes(inTree.failing)) return refuse('injected', 128)
            if (args[0] === 'merge' && args[1] === '--abort') {
              standing = false
              return Effect.succeed('')
            }
            if (args[0] === 'merge' && args.includes('--no-commit')) {
              if (inTree.conflicts.length === 0) {
                standing = true
                return Effect.succeed('')
              }
              standing = true
              return refuse(`CONFLICT in ${inTree.conflicts.join(', ')}`)
            }
            if (args[0] === 'rev-parse' && args.includes('MERGE_HEAD')) {
              return standing ? Effect.succeed(tree.at) : refuse('not a valid ref')
            }
            if (args[0] === 'diff' && args.includes('--diff-filter=U') && args.includes('-z')) {
              return Effect.succeed(inTree.conflicts.join('\0'))
            }
            if (args[0] === 'diff' && args.includes('--name-only') && args.includes('-z'))
              return Effect.succeed('src/fix.ts\0')
            if (args.includes('log') && inTree.log !== undefined) return Effect.succeed(inTree.log)
            if (args[0] === 'merge-base' && args[1] === '--is-ancestor') {
              return inTree.ancestor ? Effect.succeed('') : refuse('not an ancestor')
            }
            if (args[0] === 'merge-base') return Effect.succeed('e'.repeat(40))
          }
          // A merge-base the fake can read: the landing's TICKET.md refuses to list files from a base it could not
          // read (#1724), so an unanswered one would refuse every landing these tests make.
          if (args[0] === 'merge-base' && args[1] !== '--is-ancestor') return Effect.succeed('e'.repeat(40))
          // `rev-parse HEAD` decides the sha every verdict is bound to; `numstat`
          // is what the diff summary is counted from. See `FakeTree` for why this
          // is a variable rather than the constant it was.
          if (args[0] === 'rev-parse') return Effect.succeed(tree.at)
          if (args[0] === 'diff' && args[1] === '--numstat') return Effect.succeed('3\t1\tsrc/fix.ts\n')
          // Sha-aware, unlike the two below it: a `from...HEAD` range whose
          // `from` is the current head is an empty diff, same as real git —
          // which is exactly the range a continuation computes when it diffs
          // against the sha it was approved at rather than the run's own base
          // (#465).
          if (args[0] === 'diff' && args[1] === '--name-only') {
            const [from] = (args.at(-1) ?? '').split('...')
            const asked = from === tree.at ? undefined : tree.changed?.(from!)
            if (asked === 'fail') return refuse('injected', 128)
            if (asked !== undefined) return Effect.succeed(asked.join('\n') + '\n')
            return Effect.succeed(from === tree.at ? '' : 'src/fix.ts\n')
          }
          // `base...HEAD`, which is what a reviewer is shown. Non-empty on
          // purpose: an `agent:` gate short-circuits to `passed` on an empty
          // diff, so a fake that answered "" would make every review pass and
          // the refusal under test unreachable.
          if (args[0] === 'diff')
            return Effect.succeed(
              'diff --git a/src/fix.ts b/src/fix.ts\n--- a/src/fix.ts\n+++ b/src/fix.ts\n@@ -10,3 +10,4 @@\n a\n b\n c\n+  return ok;\n',
            )
          return Effect.succeed('')
        }),
      integrate: () =>
        Effect.sync(() => {
          did.push('integrate')
          if (!merges) throw new Error('a held run must not reach the integrator')
          if (tree.conflicts)
            return {
              ok: false,
              reason: 'conflict',
              detail: `conflict in ${tree.conflicts.paths.join(', ')}`,
              conflict: tree.conflicts,
            } as never
          return { ok: true, mergeCommit: 'c'.repeat(40) } as never
        }),
      // The look reads the mirror only for a red base (#1208); a test that wants it hands its own.
      baseHead: () => Effect.succeed({ unreadable: 'this fake has no mirror' }),
    },
    agent: {
      wire: () =>
        Effect.sync(() => {
          did.push('wire')
          // The implementing agent is about to run in that tree, so this is where
          // its commit lands — where the fixture says it makes one (`FakeTree`).
          if (tree.implementerCommits) tree.at = 'b'.repeat(40)
          return { settingsPath: '/tmp/fake/settings.json', socketPath: '/tmp/fake/sock', env: {} } as never
        }),
      smokeTest: (_bin, where) =>
        Effect.sync(() => {
          did.push('smokeTest')
          did.push(`smokeTest in ${where.cwd}${where.wrap === undefined ? '' : ' wrapped'}`)
          return { ok: true, detail: 'refuses when it cannot reach the socket' }
        }),
      // Acquired and released, because that is what the port now says it is.
      // The `close` this records is the one the old engine used to make in a
      // `finally`; here nothing calls it, and it still happens.
      serve: () =>
        Effect.acquireRelease(
          Effect.sync(() => {
            did.push('serve')
            return {
              socketPath: '/tmp/fake/sock',
              register: (runId: string, version: number) => ({ runId, version }) as never,
              unregister: () => undefined,
              get: ((runId: string) => ({
                runId,
                // Where the stream actually is. The real server knows because it
                // wrote the events itself.
                version: (streams(store).get(runId) ?? []).length,
              })) as never,
              flush: async () => {},
              listen: async () => {},
              close: async () => {},
            } as never
          }),
          () => Effect.sync(() => void did.push('close')),
        ),
      /**
       * The step agents' settings file, as a path and no file.
       *
       * The real one `mkdir -p`s and writes under the `home` it is handed, so
       * while the conductor called it directly every pass that reached `review`
       * wrote `<home>/runs/<runId>/<runId>.review.settings.json` to a real disk
       * — from the unit half, into a `/tmp/fake-home` nothing ever cleans, which
       * is the filesystem and so is integration (0060 §1). It is a port now, and
       * this is the fake: the path is what the reviewer is handed, and what the
       * tests assert is that it was asked for.
       */
      unhookedSettings: (o) =>
        Effect.sync(() => {
          did.push(`unhookedSettings ${o.label}`)
          return `/tmp/fake/${o.runId}.${o.label}.settings.json`
        }),
      resolveEnv: () => Effect.succeed({ values: {}, names: [], refusal: null }) as never,
      /**
       * The run's log, as a list of what was written to it and how it ended.
       *
       * Nothing is opened: the point of the fake is that the *fate* is
       * assertable — landed → delete, did not land → keep
       * ([0034](../../../doc/decisions-archive/0034-the-run-log.md) §4) — and a real
       * file would put that decision behind a `stat` in a test whose whole
       * claim is that it needs no world to run in.
       */
      runLog: (o) =>
        Effect.sync(() => {
          did.push(`runLog ${o.path}`)
          return {
            path: o.path,
            note: (label: string, detail = '') => void did.push(`note ${label} ${detail}`.trimEnd()),
            close: (fate: 'keep' | 'delete') => Effect.sync(() => void did.push(`runLog ${fate}`)),
          }
        }),
    },
  }
}
