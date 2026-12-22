#!/usr/bin/env node
/**
 * `lingtai-hook` — the only hot path in the system.
 *
 * `PostToolUse` fires after every tool call an agent makes: thousands across a
 * run. So this is a **thin client** and nothing else. It reads JSON on stdin,
 * sends one line to a unix socket, reads one line back, and exits. No
 * dependencies, no configuration parsing, no decisions. Deciding and persisting
 * live in the long-running conductor, where they cost nothing per call
 * (doc/decisions-archive/0002-typescript.md).
 *
 * `PreToolUse` was the hot one and is not wired at all any more: Lingtai
 * refuses no tool call, so it had no job left ([ADR 0016 §6](../../../doc/decisions-archive/0016-the-settled-model.md)).
 *
 * **It fails closed.** Socket unreachable, timeout, unparseable payload,
 * malformed reply — every one of them exits 2, which both runtimes read as
 * "refuse this tool call". A hook that fails open is worse than no hook,
 * because it is trusted. The conductor proves this path with a smoke test at
 * startup and refuses to start if the binary does not deny when the socket is
 * gone.
 *
 * Exit codes are the contract:
 *   0  allow
 *   2  deny — the reason goes to stderr, which the runtime shows the agent
 */
import { connect } from 'node:net'

import { type Ending, answered, codeOf, finish, planOf, refusal } from './run-plan.ts'

const plan = planOf(process.argv, process.env)

/**
 * A hook that has not answered in this long is a hook that failed. A `run` request has its own bound
 * (`LINGTAI_HOOK_RUN_TIMEOUT_MS`) and never uses this one.
 */
const TIMEOUT_MS = plan.mode === 'hook' ? plan.timeoutMs : 2_000

const ALLOW = 0

function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let data = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk) => (data += chunk))
    process.stdin.on('end', () => resolve(data))
    // A runtime that opens the hook and never writes is a hang, not an allow.
    setTimeout(() => resolve(data), TIMEOUT_MS).unref?.()
  })
}

interface Reply {
  allow?: boolean
  reason?: string
  /** A `run` answer: the command ran, and this is how it ended. */
  ran?: boolean
  exitCode?: number | null
  timedOut?: boolean
  output?: string
}

async function ask(socketPath: string, line: string, timeoutMs = TIMEOUT_MS): Promise<Reply> {
  return new Promise<Reply>((resolve, reject) => {
    const socket = connect(socketPath)
    let buffer = ''
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error(`no answer from the conductor in ${timeoutMs}ms`))
    }, timeoutMs)

    socket.on('connect', () => socket.write(`${line}\n`))
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      const newline = buffer.indexOf('\n')
      if (newline === -1) return
      clearTimeout(timer)
      socket.end()
      try {
        resolve(JSON.parse(buffer.slice(0, newline)) as Reply)
      } catch {
        reject(new Error("the conductor's reply was not JSON"))
      }
    })
    socket.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    socket.on('close', () => {
      clearTimeout(timer)
      reject(new Error('the conductor closed the connection without answering'))
    })
  })
}

async function main(): Promise<Ending> {
  const socketPath = process.env['LINGTAI_HOOK_SOCKET']
  const runId = process.env['LINGTAI_HOOK_RUN_ID']
  if (!socketPath || !runId) {
    // The conductor renders this configuration itself, outside the worktree, so
    // its absence means the wiring is wrong rather than that this run is exempt.
    return refusal('lingtai-hook: LINGTAI_HOOK_SOCKET and LINGTAI_HOOK_RUN_ID are not set — refusing to allow anything')
  }

  if (plan.mode === 'refuse') return refusal(plan.reason)

  if (plan.mode === 'run') {
    // Chosen before stdin is read: the Bash tool's stdin is nothing this mode wants, and reading it would hold the client.
    let answer: Reply
    try {
      answer = await ask(socketPath, JSON.stringify({ runId, run: plan.name }), plan.timeoutMs)
    } catch (err) {
      return refusal(`lingtai-hook: ${(err as Error).message}`)
    }
    // A refusal, or a conductor that did not run it (an older one answers `allow` and nothing else): exit 2, and say why.
    if (answer.allow !== true || answer.ran !== true) {
      return refusal(answer.reason ?? 'lingtai-hook: the conductor did not run it')
    }
    const code = codeOf({ exitCode: answer.exitCode ?? null, timedOut: answer.timedOut === true })
    return answered(plan.name, answer.output ?? '', code)
  }

  const raw = await readStdin()
  let payload: unknown
  try {
    payload = JSON.parse(raw || '{}')
  } catch {
    return refusal('lingtai-hook: could not parse the hook payload')
  }

  let reply: Reply
  try {
    reply = await ask(socketPath, JSON.stringify({ runId, payload }))
  } catch (err) {
    return refusal(`lingtai-hook: ${(err as Error).message}`)
  }

  if (reply.allow === true) return { to: 'stdout', text: '', code: ALLOW }
  return refusal(reply.reason ?? 'lingtai-hook: the conductor refused this call and gave no reason')
}

const startedAt = Date.now()
const ending = await main()
// The hook path keeps its bound across the flush; a run request has none, its callback is the only way out.
const bound = plan.mode === 'run' ? undefined : Math.max(0, TIMEOUT_MS - (Date.now() - startedAt))
finish(process[ending.to], ending.text, ending.code, (code) => process.exit(code), bound)
