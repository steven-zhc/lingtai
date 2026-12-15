/**
 * Running one command in a worktree, and coming back with something a person
 * can act on.
 *
 * This was inside `process-action.ts`, and it is out here because the prepare
 * stage needs exactly the same execution and none of the same meaning. An action's
 * result is a **verdict about a commit**, bound to `onSha` and invalidated by a
 * force-push. A prepare step runs before the agent has written anything and
 * holds no verdict about anything. Sharing the runner is right; sharing the
 * result type would have quietly given prepare an `onSha` that means nothing.
 *
 * It lives in `@lingtai/actions` rather than in a package of its own because
 * the dependency already runs that way — the conductor imports the actions — and a
 * package with one file in it is a worse answer than a slightly wide name.
 *
 * It is also the extension that needs nothing declared. A plugin needs one — a
 * key, its fields, the steps it serves — and today every declaration lives in
 * `PLUGINS`;
 * [0067](../../../doc/decisions-archive/0067-a-plugin-is-a-declaration-and-an-implementation.md)
 * is what lets one come from elsewhere, and the code it names is still a
 * subprocess, run the way this file runs one.
 * [0037](../../../doc/decisions-archive/0037-an-extension-is-a-command.md) §4 fixes the
 * shape of the conversation with that command, and this file is where it is
 * spoken:
 * **context in on stdin, verdict out by the exit code and optionally a file.**
 * The constraint that shapes all of it is that every `run:` in every recipe
 * today reads no stdin and writes no file, and must go on behaving exactly as
 * it does — so both halves are opt-in by the caller and invisible without it.
 *
 * The three things this does that a bare `spawn` does not:
 *
 * **A failure carries its log tail.** The board's promise is that a card is
 * workable without leaving it, and "it failed" with no output is a link to
 * somewhere else wearing a disguise.
 *
 * **A timeout is a distinct outcome.** A command that ran out of time and one
 * that ran and refused are different problems with different fixes, and the
 * caller should not have to guess which it got.
 *
 * **The buffer is bounded, not just the evidence.** A runaway process can print
 * faster than anything reads it.
 */
import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import type { Readable, Writable } from 'node:stream'

import { Effect } from 'effect'

/** How much of the output a card gets. Enough to act on, bounded. */
export const EVIDENCE_LINES = 60
export const EVIDENCE_BYTES = 8_000

/** Above this, older output is dropped while the command is still running. */
const BUFFER_BYTES = 2_000_000

export interface CommandOutcome {
  ok: boolean
  /** What a person reads. On failure, the log tail. */
  evidence: string
  /** Distinguished from a non-zero exit, deliberately. */
  timedOut: boolean
  durationMs: number
  /** Null when the process never ran, or was killed before exiting. */
  exitCode: number | null
  /**
   * What the command wrote to `LINGTAI_RESULT`, parsed. Absent unless the
   * caller named a `resultPath` *and* the command wrote valid JSON to it —
   * which no plain `run:` does, and which never decides `ok` on its own.
   */
  result?: unknown
}

export interface RunCommandOptions {
  /** Through a shell: a recipe writes `pnpm lint && pnpm test`, and splitting
   *  that correctly is not this file's job. */
  run: string
  timeoutMs: number
  /**
   * Run the shell as the leader of its own process group, and send the abort's
   * signals to the group. `shell: true` makes the direct child a shell, and
   * `kill` on a shell leaves what it started running — a caller that removes
   * the tree after an abort needs those gone too. Off by default: a grouped
   * child no longer receives the terminal's own Ctrl+C.
   */
  ownGroup?: boolean
  /** How the timeout is written in the recipe, for the message. `15m`, not `900000`. */
  timeoutLabel?: string
  /** The worktree. Commands run where the agent worked, never anywhere else. */
  cwd: string
  /**
   * The child's **whole** environment — nothing is inherited from this process.
   *
   * For a prepare step or an action that means the names the recipe
   * declared beside it, plus `runnableEnv`'s six (0037 §1). The caller decides;
   * what this file guarantees is that it does not add to what it was given.
   */
  env: Record<string, string>
  signal?: AbortSignal
  /**
   * Handed to the command as JSON on stdin, which is then closed. Omitted, the
   * child gets `/dev/null` exactly as before.
   *
   * On stdin rather than in the environment because of size: a real
   * `RunPrompted` in this log carried `bytes: 4555`, and an environment is both
   * size-limited and legible to anyone running `ps` (0037 §4).
   */
  payload?: unknown
  /**
   * Where the command may write an answer richer than its exit code. Named to
   * the child in `LINGTAI_RESULT`, and read back into `result`.
   *
   * The path is the caller's to choose and must be one nothing else wrote:
   * this reads whatever is there when the command exits and cannot tell a stale
   * file from a fresh one. Absent, the child sees no `LINGTAI_RESULT` at all —
   * so a command cannot inherit a meaning from a run it was not part of.
   */
  resultPath?: string
  /**
   * A command already wrapped by the sandbox (`Sandbox.wrap`): spawned as this
   * argv with `shell: false` and this environment (plus `LINGTAI_RESULT` when a
   * `resultPath` is asked for), in place of `run` and `env`. `run` stays the
   * text a failure names. Absent, the spawn is the one every `run:` has always
   * had. The caller sets `ownGroup`: the group leader is srt's wrapper.
   */
  wrapped?: { argv: readonly string[]; env: Readonly<Record<string, string>> }
  /**
   * Told of every chunk of output as it arrives, in full: `evidence` keeps only a bounded tail, and a caller that points a
   * person at a log of the whole output has to write that log itself.
   */
  onOutput?: (chunk: string) => void
}

/**
 * A terminal's control sequences: CSI (`ESC [ … final`, which is every colour),
 * OSC (`ESC ] … BEL`, `ESC ] … ESC \` or `ESC ] … ST`, a hyperlink), and every
 * other escape (`ESC ( B` from `tput sgr0`, `ESC 7`/`ESC 8` from progress).
 *
 * An OSC is taken whole only when its terminator is on the same line. One with
 * none — cut off by a kill, or split across chunks — loses just its `ESC ]`
 * and leaves its body showing, rather than swallowing the output after it. A
 * lone C1 ST byte reaches here as U+FFFD, since the chunk is decoded as UTF-8.
 */
// The control characters are the subject, not an accident: this is what strips
// an ANSI escape, and the docblock above is about which bytes reach it (#366).
// oxlint-disable-next-line no-control-regex
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x00-\x1f\x9c�]*(?:\x07|\x1b\\|\x9c|�)|[ -/]*[0-~])/g

/**
 * The output as text, with the terminal's escape sequences taken out
 * ([0043](../../../doc/decisions-archive/0043-evidence-is-plain-text.md), #156).
 *
 * An action's stdout is a pipe, and colour arrives anyway: `pnpm` sets
 * `FORCE_COLOR` for what it runs, so `pnpm test` hands vitest's red
 * `Caused by` to the card as `[31m[1mCaused by: Error[22m: …`. Stripped here,
 * at capture, rather than rendered on the page, because the evidence is not
 * only read on the page — the fix prompt quotes it and `budget.evidence` is
 * counted in it, and a fifth of that window was going to bytes nobody can read.
 */
export function plain(text: string): string {
  return text.replace(ESCAPES, '')
}

/**
 * The last N lines, capped — a build log can be megabytes. Plain text, so the
 * budget is spent on words rather than colour codes.
 *
 * **And the start, when it does not all fit** (#171): whole lines from the top,
 * up to N of them and a quarter of `bytes`, then a line counting what was
 * elided, then the end. The end is exactly what this kept before it kept a
 * start — the last N lines, capped at `bytes` — and the start comes on top of
 * it rather than out of it, so the payload bound is `bytes` and a quarter. Out
 * of it would have been a second failure in place of the first: the last 60
 * lines of a vitest run with two diffs are 6000 bytes, its first `FAIL` is in
 * them, and a start of `✓` lines pushed it out. A start and an end that meet
 * are the output whole, and carry no marker for a cut that did not happen. The
 * end alone is right for vitest, which prints its `FAIL` last, and wrong for
 * `tsc`, which prints its first error first: under `pnpm -r typecheck` in this
 * repository that error is line 32, 1125 bytes in, and 200 errors after it put
 * it far outside the last 60 lines.
 */
export function tail(text: string, lines = EVIDENCE_LINES, bytes = EVIDENCE_BYTES): string {
  const trimmed = plain(text).trimEnd()
  if (!trimmed) return ''
  const all = trimmed.split('\n')
  if (all.length <= lines && trimmed.length <= bytes) return trimmed

  const last = all.slice(-lines).join('\n')
  const end = last.length <= bytes ? last : last.slice(-bytes)
  const from = trimmed.length - end.length
  let first = 0
  for (let used = 0; first < lines && used + all[first]!.length + 1 <= Math.min(bytes / 4, from); first++) {
    used += all[first]!.length + 1
  }
  if (first === 0) return last.length <= bytes ? last : `…${end}`
  const head = all.slice(0, first).join('\n')
  // Between the two: the newline after the start, and the one before the end
  // when the end begins at a line.
  const elided = from - head.length - 1 - (trimmed[from - 1] === '\n' ? 1 : 0)
  if (elided <= 0) return trimmed
  return [head, `…${elided} characters elided here; the start and the end are kept…`, end].join('\n')
}

/**
 * **The same bound, for an action whose output a model wrote** (`#298`).
 *
 * A `run:` action's evidence has been clipped to `EVIDENCE_LINES` and
 * `EVIDENCE_BYTES` since this file was written — *enough to act on, bounded*.
 * An `agent:` action's was not: at `design` it is the whole document, at
 * `review` and at `proposed` it is whatever the answer was, and the only thing
 * holding any of it down was a sentence in a prompt asking for brevity. One
 * action kind knew to bound what it put on the log and the other did not, and
 * the one that did not is the one whose length a model chose.
 *
 * An event is read far more often than it is written: `task_view` and
 * `finding_backlog` are reduces, so an unbounded string is carried again on every
 * rebuild.
 *
 * **These numbers and not `runtime.budget.evidence`**, which is a different
 * limit wearing a similar name — *how much of one earlier failure's output the
 * next prompt carries*, a prompt budget. Reusing that one here would tie two
 * unrelated limits together; reusing this one reuses the one that already means
 * the same thing, which is why the function lives beside it rather than in a
 * home of its own.
 *
 * **It is called in the action and never where the event is written**
 * ([0031](../../../doc/decisions-archive/0031-the-adapter-classifies.md) §1): the layer
 * that knows what the text is is the layer that trims it. `tail` keeping the
 * start *and* the end is what makes that safe — a turn count appended after a
 * document survives, a quota message's reset time is not cut out from under
 * `standDown`, and an answer that broke one brace short of valid JSON still
 * shows where it broke.
 *
 * **And a clipped evidence says it was clipped.** `tail` marks its own cut in
 * the ordinary case; the line below is what makes that a guarantee rather than
 * a usual outcome, since `tail` has one shape — a first line longer than a
 * quarter of the budget — where it drops whole lines and says nothing. A person
 * reading a card must not come away thinking they have the whole answer.
 */
export function boundedEvidence(text: string): string {
  const clipped = tail(text)
  if (clipped === plain(text).trimEnd()) return clipped
  return `${clipped}\n\n…clipped to ${EVIDENCE_LINES} lines and ${EVIDENCE_BYTES} bytes; this is not the whole answer…`
}

/**
 * Run the command and wait for it, as an Effect (#1042). An action's exit code
 * is a verdict, so this is what an action uses. The error channel is `never`:
 * a command that fails, times out or cannot be spawned is a `CommandOutcome`
 * with `ok: false`.
 *
 * **Interrupting it does what aborting `options.signal` does, and completes
 * only when that path's report would have gone out** — the child's `exit`, or
 * the six-second bound — as the runtime adapters' interruption waits for its
 * process group (`claude-code.ts`). A caller that cleans the tree right after
 * this returns (`kept-run-action.ts`) relies on the command no longer writing.
 */
export const commandEffect = (options: RunCommandOptions): Effect.Effect<CommandOutcome> =>
  Effect.gen(function* () {
    const end = yield* Effect.callback<CommandEnd>((resume) => {
      const handle = spawnCommand(options, (e) => resume(Effect.succeed(e)))
      return Effect.suspend(() => {
        if (handle.settled()) return Effect.void
        handle.interrupt()
        return Effect.callback<void>((done) => handle.onSettled(() => done(Effect.void)))
      })
    })
    if (end.kind === 'outcome') return end.outcome

    const { code, endedAt, started, run, out } = end
    // Measured to when the process ended, so reading the result file is not billed to it.
    const took = `${((endedAt - started) / 1000).toFixed(1)}s`
    const { result, problem } = yield* readResultEffect(options.resultPath)
    const note = problem ? `\n\n${problem}` : ''
    const durationMs = endedAt - started
    if (code === 0) {
      return {
        ok: true,
        timedOut: false,
        exitCode: 0,
        result,
        evidence: `${run} exited 0 in ${took}${note}`,
        durationMs,
      } satisfies CommandOutcome
    }
    return {
      ok: false,
      timedOut: false,
      exitCode: code,
      result,
      // stdout is still what a person reads, unchanged. The result file is the
      // structured channel precisely so that taking one does not cost the other.
      evidence: `${run} exited ${code} after ${took}${note}\n\n${tail(out)}`,
      durationMs,
    } satisfies CommandOutcome
  })

/** How `spawnCommand` ends: an exit code to be read, or an outcome already built. */
type CommandEnd =
  | { kind: 'exited'; code: number | null; endedAt: number; started: number; run: string; out: string }
  | { kind: 'outcome'; outcome: CommandOutcome }

interface SpawnHandle {
  /** What aborting `options.signal` does. */
  interrupt(): void
  settled(): boolean
  /** Calls back once the end has been reported (immediately if it already was). */
  onSettled(cb: () => void): void
}

/** The spawning, reporting the raw end once. */
function spawnCommand(options: RunCommandOptions, report: (end: CommandEnd) => void): SpawnHandle {
  const started = Date.now()
  const child = spawnChild(options)

  let out = ''
  let settled = false
  /** When the process ended, so reading the result file is not billed to it. */
  let endedAt: number | null = null
  const collect = (chunk: Buffer) => {
    options.onOutput?.(chunk.toString())
    out += chunk.toString()
    if (out.length > BUFFER_BYTES) out = out.slice(-BUFFER_BYTES / 2)
  }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)

  const settledCallbacks: (() => void)[] = []
  const settle = (end: () => CommandEnd) => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
    report(end())
    for (const cb of settledCallbacks.splice(0)) cb()
  }
  const finish = (outcome: Omit<CommandOutcome, 'durationMs'>) =>
    settle(() => ({
      kind: 'outcome',
      outcome: { ...outcome, durationMs: (endedAt ?? Date.now()) - started },
    }))

  /**
   * **A timeout is reported once the command itself has exited, and never
   * later than six seconds after it fired.** A caller that cleans the tree
   * right after this resolves (`kept-run-action.ts`) relies on the command no
   * longer writing, and `SIGTERM` alone is not that. So the report waits for
   * the direct child's `exit`, not for `close`: `close` waits for every holder
   * of the inherited stdio pipes, and a background process the command left
   * behind would hold them forever. A child that ignores `SIGTERM` gets
   * `SIGKILL` at five seconds, and the report goes out a second after that
   * whatever has happened, so the timeout stays a bound on every `run:`.
   */
  let timedOutEvidence: string | null = null

  // With `ownGroup` the signals go to the whole group, for a timeout as for an abort.
  const signalTree = (signal: NodeJS.Signals) => {
    try {
      if (options.ownGroup && child.pid !== undefined) process.kill(-child.pid, signal)
      else child.kill(signal)
    } catch {
      // Nothing left in the group to signal.
    }
  }

  const timer = setTimeout(() => {
    timedOutEvidence = `timed out after ${options.timeoutLabel ?? `${options.timeoutMs}ms`}\n\n${tail(out)}`
    const evidence = timedOutEvidence
    const reportTimeout = () => {
      // The shell is gone; what it started may not be.
      if (options.ownGroup) signalTree('SIGKILL')
      endedAt ??= Date.now()
      finish({ ok: false, timedOut: true, exitCode: null, evidence })
    }
    child.once('exit', reportTimeout)
    signalTree('SIGTERM')
    // A process that ignores SIGTERM still has to go, or the run leaks it.
    setTimeout(() => {
      signalTree('SIGKILL')
      setTimeout(reportTimeout, 1_000)
    }, 5_000).unref?.()
  }, options.timeoutMs)

  /**
   * **An abort is reported once the command itself has exited**, on the
   * timeout's terms above: a caller that removes the tree right after this
   * resolves (`trial-build.ts`) relies on the command no longer writing, and
   * `SIGTERM` sent is not `SIGTERM` obeyed. `SIGKILL` at five seconds, and the
   * report goes out a second after that whatever has happened.
   */
  const onAbort = () => {
    clearTimeout(timer)
    const reportAbort = () => {
      // The shell is gone; what it started may not be.
      if (options.ownGroup) signalTree('SIGKILL')
      endedAt ??= Date.now()
      finish({ ok: false, timedOut: false, exitCode: null, evidence: `aborted\n\n${tail(out)}` })
    }
    if (child.exitCode !== null || child.signalCode !== null) {
      reportAbort()
      return
    }
    child.once('exit', reportAbort)
    signalTree('SIGTERM')
    setTimeout(() => {
      signalTree('SIGKILL')
      setTimeout(reportAbort, 1_000).unref?.()
    }, 5_000).unref?.()
  }
  options.signal?.addEventListener('abort', onAbort, { once: true })

  child.on('error', (err) =>
    finish({
      ok: false,
      timedOut: false,
      exitCode: null,
      // The command not existing is the most common version of this, and
      // saying which command is the whole difference from "spawn ENOENT".
      evidence: `could not run "${options.run}": ${err.message}`,
    }),
  )

  child.on('close', (code) => {
    if (settled) return
    endedAt = Date.now()
    // The clock stops when the process does: a slow disk is not a timeout.
    clearTimeout(timer)
    if (timedOutEvidence !== null) {
      finish({ ok: false, timedOut: true, exitCode: null, evidence: timedOutEvidence })
      return
    }
    const ended = endedAt
    settle(() => ({ kind: 'exited', code, endedAt: ended, started, run: options.run, out }))
  })

  return {
    interrupt: onAbort,
    settled: () => settled,
    onSettled: (cb) => {
      if (settled) cb()
      else settledCallbacks.push(cb)
    },
  }
}

/**
 * The child, and the one decision that changes its shape: whether there is a
 * payload for it.
 *
 * Two spawns rather than one with a computed `stdio`, because the shape of that
 * array is what tells the caller whether `stdout` exists. A ternary inside it
 * collapses the tuple to a union, `spawn` falls back to the signature that
 * promises nothing, and every read of `child.stdout` below becomes a possible
 * null the compiler is right to refuse. Said as two literals, each branch keeps
 * its streams — and the no-payload branch stays byte-for-byte the spawn every
 * `run:` in every recipe already gets, which is the constraint (0037 §4).
 */
function spawnChild(options: RunCommandOptions): ChildProcessByStdio<Writable | null, Readable, Readable> {
  const { wrapped } = options
  const env = options.resultPath
    ? { ...(wrapped?.env ?? options.env), LINGTAI_RESULT: options.resultPath }
    : (wrapped?.env ?? options.env)

  if (wrapped !== undefined) {
    const [file, ...args] = wrapped.argv
    if (file === undefined) throw new Error('a wrapped command has no argv')
    if (options.payload === undefined) {
      return spawn(file, args, {
        shell: false,
        detached: options.ownGroup,
        cwd: options.cwd,
        env: env as NodeJS.ProcessEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    }
    const wrappedChild = spawn(file, args, {
      shell: false,
      detached: options.ownGroup,
      cwd: options.cwd,
      env: env as NodeJS.ProcessEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    return withPayload(wrappedChild, options.payload)
  }

  if (options.payload === undefined) {
    // stdin is `/dev/null`, as it has always been: a reader gets EOF, not a hang.
    return spawn(options.run, {
      shell: true,
      detached: options.ownGroup,
      cwd: options.cwd,
      // Cast for a compiler that widens `ProcessEnv` — Next's does, and the
      // board reaches this through the `@lingtai/actions` barrel. This
      // child's environment is still `options.env` exactly, chosen whole
      // (the doc comment above): the cast changes nothing it runs with.
      env: env as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  }

  const child = spawn(options.run, {
    shell: true,
    detached: options.ownGroup,
    cwd: options.cwd,
    env: env as NodeJS.ProcessEnv,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  return withPayload(child, options.payload)
}

/** Hands the payload to the child's stdin and closes it. */
function withPayload(
  child: ChildProcessByStdio<Writable, Readable, Readable>,
  payload: unknown,
): ChildProcessByStdio<Writable, Readable, Readable> {
  // A command that never reads stdin closes the pipe under us — that is every
  // `run:` in every recipe today, and it is not a failure of anything. The exit
  // code is still the exit code.
  child.stdin.on('error', () => {})
  child.stdin.end(`${JSON.stringify(payload)}\n`)
  return child
}

/**
 * 0037 §4's second half. The exit code carries pass/fail; anything richer —
 * findings, `request-approval` — is JSON at the path the core named, because
 * taking stdout for structured output would take the failure output of every
 * `pnpm test` with it.
 *
 * Nothing there is the ordinary case and says nothing. Garbage there is a bug
 * in an extension, so it is reported as evidence rather than swallowed. Neither
 * changes the verdict: the exit code already gave one, and falling back to it
 * is what keeps a broken writer from turning a passing command into a failing
 * one.
 */
export function parseResult(text: string, path: string): { result?: unknown; problem?: string } {
  if (!text.trim()) return {}

  try {
    return { result: JSON.parse(text) as unknown }
  } catch (err) {
    return {
      problem: `LINGTAI_RESULT (${path}) is not JSON, so the exit code decides: ${
        err instanceof Error ? err.message : String(err)
      }`,
    }
  }
}

/** Never fails: a file never written is the normal case, and reads as `{}`. */
export const readResultEffect = (path?: string): Effect.Effect<{ result?: unknown; problem?: string }> =>
  path
    ? Effect.tryPromise(() => readFile(path, 'utf8')).pipe(
        Effect.map((text) => parseResult(text, path)),
        Effect.orElseSucceed(() => ({})),
      )
    : Effect.succeed({})
