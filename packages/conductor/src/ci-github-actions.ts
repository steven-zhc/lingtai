/**
 * The `github-actions` adapter of `CiProvider` (#1339): two reads on the `GitHub` Effect face for `observe`, and the
 * workflow files at the PR's head for `detect`. It decides nothing — the verdict is `ciVerdict`'s.
 */
import type { CiCheck, CiCheckState, CiFailure } from '@lingtai/domain'
import type { CheckRun, GitHub } from '@lingtai/github'
import { Effect } from 'effect'
import { parse as parseYaml } from 'yaml'

import { MAX_EXCERPT_CHARS, failureOfLog } from './ci-failure-log.ts'
import type { CiProviderShape } from './ci.ts'

const MAX_ANNOTATION_CHARS = 1000
const MAX_COMMAND_CHARS = 401
const MAX_NAME_CHARS = 200
const cut = (s: string): string => (s.length > MAX_NAME_CHARS ? `${s.slice(0, MAX_NAME_CHARS)}…` : s)

export interface GithubActionsDeps {
  readonly github: GitHub
  /** `git` in the project's mirror: an exit code is an answer, never a failure. */
  readonly git: (
    args: readonly string[],
  ) => Effect.Effect<{ readonly code: number | null; readonly stdout: string }, Error>
}

const asDate = (iso: string | null): Date | undefined => (iso === null ? undefined : new Date(iso))

/** A check run's state: only GitHub's documented `conclusion`s are read as themselves, anything else is `unknown`. */
export function checkRunState(run: Pick<CheckRun, 'status' | 'conclusion'>): CiCheckState {
  if (run.status === 'in_progress') return 'running'
  if (run.status !== 'completed') return 'queued'
  switch (run.conclusion) {
    case 'success':
    case 'failure':
    case 'neutral':
    case 'skipped':
    case 'cancelled':
      return run.conclusion
    case 'timed_out':
      return 'timed-out'
    default:
      return 'unknown'
  }
}

const statusState = (state: string): CiCheckState =>
  state === 'success'
    ? 'success'
    : state === 'pending'
      ? 'running'
      : state === 'failure' || state === 'error'
        ? 'failure'
        : 'unknown'

/** Whether a workflow file's top-level `on` names `pull_request` or `pull_request_target`: a string, a list or a map key. */
export function runsOnPullRequest(source: string): boolean {
  let doc: unknown
  try {
    // `yaml`'s default is YAML 1.2, where the key `on` is a string (1.1 reads it as `true`).
    doc = parseYaml(source)
  } catch {
    return true // a file that does not parse counts as configured: the safe side
  }
  if (typeof doc !== 'object' || doc === null) return true
  const on = (doc as Record<string, unknown>)['on']
  const names = ['pull_request', 'pull_request_target']
  if (typeof on === 'string') return names.includes(on)
  if (Array.isArray(on)) return on.some((e) => typeof e === 'string' && names.includes(e))
  if (typeof on === 'object' && on !== null) return names.some((name) => name in on)
  return true
}

export function githubActionsProvider(deps: GithubActionsDeps): CiProviderShape {
  const { github, git } = deps
  return {
    capabilities: { trigger: 'on-push', canRerun: true, canReadLogs: true },
    detect: (head) =>
      Effect.gen(function* () {
        const listed = yield* git(['ls-tree', '-z', '--name-only', head.sha, '.github/workflows/'])
        if (listed.code !== 0)
          return yield* Effect.fail(new Error(`git ls-tree answered exit ${listed.code ?? 'nothing'}`))
        const files = listed.stdout
          // `-z`: NUL-separated and unquoted, so a non-ASCII name is the raw path `git show` takes.
          .split('\0')
          .filter((l) => /\.ya?ml$/.test(l))
        for (const file of files) {
          const shown = yield* git(['show', `${head.sha}:${file}`])
          if (shown.code !== 0)
            return yield* Effect.fail(new Error(`git show ${file} answered exit ${shown.code ?? 'nothing'}`))
          if (runsOnPullRequest(shown.stdout)) return 'configured' as const
        }
        return 'none' as const
      }),
    start: () => Effect.void,
    runsUrl: (head) =>
      `https://github.com/${github.owner}/${github.repo}/actions?query=${encodeURIComponent(`branch:${head.branch}`)}`,
    observe: (sha) =>
      Effect.gen(function* () {
        const runs = yield* github.checkRunsAt(sha)
        const combined = yield* github.combinedStatusAt(sha)
        const checks: CiCheck[] = runs.map((r) => ({
          // A GitHub Actions check run's id is its job's id; another App's check run has no job to read.
          ...(r.app === 'github-actions' ? { id: String(r.id) } : {}),
          name: r.name,
          state: checkRunState(r),
          url: r.url,
          startedAt: asDate(r.startedAt),
          endedAt: asDate(r.completedAt),
          // Listing a run's uploaded artifacts is not built: the check's `details_url` is its log link only.
          artifacts: r.detailsUrl === '' ? [] : [{ kind: 'log' as const, name: 'log', url: r.detailsUrl }],
        }))
        // `total_count: 0` is *no statuses*: the combined state reads `pending` then, and that is not a check.
        if (combined.total > 0) {
          for (const s of combined.statuses) {
            checks.push({ name: s.context, state: statusState(s.state), url: s.url ?? '' })
          }
        }
        return { checks }
      }),
    rerun: (checks) =>
      Effect.gen(function* () {
        const ids = checks.flatMap((c) => (c.id === undefined ? [] : [Number(c.id)]))
        if (ids.length === 0) return yield* Effect.fail(new Error('nothing here can be re-run'))
        // Read every job first: a read that fails re-runs nothing.
        const jobs = yield* Effect.forEach(ids, (id) => github.job(id))
        const runs = new Set<number>()
        for (const j of jobs) {
          if (j.runId === 0) return yield* Effect.fail(new Error(`the job names no run (job ${j.id})`))
          runs.add(j.runId)
        }
        const accepted: number[] = []
        for (const run of runs) {
          yield* Effect.mapError(github.rerunFailedJobs(run), (e) =>
            accepted.length === 0
              ? e
              : new Error(`re-ran run ${accepted.join(', ')}; run ${run}: ${e.message}`, { cause: e }),
          )
          accepted.push(run)
        }
      }),
    failureOf: (check) =>
      Effect.gen(function* () {
        if (check.id === undefined) return null // no log for this check
        const id = Number(check.id)
        const job = yield* github.job(id)
        const failed = job.steps.find((s) => s.conclusion === 'failure') ?? null
        const wanted = (yield* github.annotations(id))
          .filter((a) => !a.message.startsWith('Process completed with exit code'))
          // GitHub's own notices on the workflow files (a deprecated runtime); a warning on a file of the project is its own.
          .filter((a) => !(a.level === 'warning' && a.path === '.github'))
        // One check's answer is at most 4 000 characters in all: annotations take at most 1 000 of them, the excerpt the rest.
        const annotations: { path: string; line: number; message: string }[] = []
        let used = 0
        for (const a of wanted) {
          const message = a.message.length > 300 ? `${a.message.slice(0, 300)}…` : a.message
          if (used + a.path.length + message.length > MAX_ANNOTATION_CHARS) break
          used += a.path.length + message.length
          annotations.push({ path: a.path, line: a.startLine, message })
        }
        // The command is a log line, cut at 400 characters (+ the cut mark): reserved before the excerpt is known.
        const jobName = cut(job.name)
        const stepName = failed === null ? null : cut(failed.name)
        const fixed = jobName.length + (stepName?.length ?? 0) + MAX_COMMAND_CHARS
        const read = failureOfLog(yield* github.jobLog(id), stepName, Math.max(1, MAX_EXCERPT_CHARS - used - fixed))
        if (read.excerpt === '') return yield* Effect.fail(new Error(`the log of job ${id} was empty`))
        return {
          job: jobName,
          step: stepName,
          command: read.command,
          annotations,
          excerpt: read.excerpt,
        } satisfies CiFailure
      }),
  }
}
