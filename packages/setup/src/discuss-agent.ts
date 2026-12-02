/**
 * Which runtime answers a discussion, for a recipe that names none (#1615, 0106 §6) — and the same rule
 * setup asks its question by (#1616), so setup never offers an agent the discussion then refuses.
 * Lives here, the lowest package the daemon, the CLI and the board can all reach.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { AuthStatus } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import { AUTH_PROBES } from '@lingtai/agent/auth'
import {
  claudeTokenState,
  copilotGithubToken,
  copilotTokenState,
  stateDir,
  type ClaudeTokenState,
  type CopilotTokenState,
} from '@lingtai/env'
import { DiscussionAgent, verdictOf, type HostAnswer } from '@lingtai/recipe'
import { Effect, Redacted } from 'effect'

/** What `firstUsableDiscussAgent` walks over; each is a read and none of them fails the Effect. */
export interface FirstUsablePorts {
  /** Whether the discussion will be inside the sandbox (#1614); false is a host that cannot sandbox. */
  sandboxed: boolean
  /** The runtime's sign-in probe. `env` is added to what a run gets, e.g. `COPILOT_GITHUB_TOKEN`. */
  probe(id: DiscussionAgent, env?: Record<string, string>): Effect.Effect<AuthStatus>
  claudeToken(): ClaudeTokenState
  copilotToken(): CopilotTokenState
  /** The Copilot token itself, for the probe a sandboxed run's credential is checked by. */
  copilotSecret?(): string | undefined
}

export type FirstUsable = { agent: DiscussionAgent } | { none: 'none-usable' | 'unreadable'; reasons: string[] }

/**
 * What setup reads of the discussion rule (#1616): every runtime a discussion can run on, why each other cannot, and
 * whether any of those reasons is a failed read (`unreadable`) rather than a settled *no*. Where none is usable and a
 * read failed, the answer is unknown and never *none usable*, exactly as `firstUsableDiscussAgent`'s `'unreadable'`.
 */
export interface DiscussOffers {
  usable: DiscussionAgent[]
  reasons: string[]
  unreadable: boolean
}

export type Verdict = { usable: true } | { usable: false; unreadable: boolean; why: string }

const no = (why: string): Verdict => ({ usable: false, unreadable: false, why })
const cannotRead = (why: string): Verdict => ({ usable: false, unreadable: true, why })

const probed = (id: DiscussionAgent, status: AuthStatus): Verdict => {
  if (status.state === 'signed-in') return { usable: true }
  if (status.state === 'not-installed') return no(`${id} is not installed`)
  if (status.state === 'signed-out') return no(`${id} is signed out`)
  return cannotRead(`${id} did not start, so whether it is signed in cannot be read`)
}

/**
 * Whether a discussion can run on one runtime. Never fails: a port that throws is that runtime's *unreadable*
 * reason, and unknown is not usable. The credential is read before the probe, so a runtime with none costs no spawn.
 */
export const discussVerdict = (id: DiscussionAgent, ports: FirstUsablePorts): Effect.Effect<Verdict> =>
  Effect.gen(function* () {
    const probe = (env?: Record<string, string>): Effect.Effect<Verdict> =>
      Effect.suspend(() => ports.probe(id, env)).pipe(
        Effect.map((status) => probed(id, status)),
        Effect.catchCause(() => Effect.succeed(cannotRead(`${id} could not be probed`))),
      )
    const token = <T>(read: () => T, name: string): { value: T } | { why: string } => {
      try {
        return { value: read() }
      } catch {
        return { why: `${name} could not be read` }
      }
    }
    if (id === 'claude-code') {
      if (!ports.sandboxed) return yield* probe()
      const read = token(ports.claudeToken, 'claude.oauth_token')
      const state = 'value' in read ? read.value : { unreadable: read.why }
      if ('unreadable' in state) return cannotRead(state.unreadable)
      if (!state.usable) return no('claude.oauth_token is not set')
      return yield* probe()
    }
    if (!ports.sandboxed) return no(`${id} is refused on a host that cannot sandbox`)
    if (id === 'codex') return yield* probe()
    const read = token(ports.copilotToken, 'copilot.github_token')
    const state = 'value' in read ? read.value : { unreadable: read.why }
    if ('unreadable' in state) return cannotRead(state.unreadable)
    if (!state.usable) return no('copilot.github_token is not set')
    if (state.classic) return no('copilot.github_token is a classic ghp_ token, which Copilot ignores')
    // The state said the token is usable, so a secret that cannot be read now, or is gone, is a failed
    // read and never an absent one: probing without it would check the host login, not the run's credential.
    const secret = token(() => ports.copilotSecret?.(), 'copilot.github_token')
    if (!('value' in secret)) return cannotRead(secret.why)
    if (ports.copilotSecret === undefined) return yield* probe()
    if (secret.value === undefined) return cannotRead('copilot.github_token could not be read')
    return yield* probe({ COPILOT_GITHUB_TOKEN: secret.value })
  })

/**
 * The first of `DiscussionAgent.options` a discussion can run on, for a recipe that names none (#1615,
 * 0106 §6). Never fails; nothing here answers `claude-code` without a usable answer. The walk stops at the
 * first usable one.
 */
export const firstUsableDiscussAgent = (ports: FirstUsablePorts): Effect.Effect<FirstUsable> =>
  Effect.gen(function* () {
    const reasons: string[] = []
    let failedRead = false
    for (const id of DiscussionAgent.options) {
      const verdict = yield* discussVerdict(id, ports)
      if (verdict.usable) return { agent: id }
      if (verdict.unreadable) failedRead = true
      reasons.push(verdict.why)
    }
    return { none: failedRead ? 'unreadable' : 'none-usable', reasons } as const
  })

/**
 * Every runtime a discussion can run on, in `DiscussionAgent.options` order, with why each other one cannot
 * (#1616). The same rule as `firstUsableDiscussAgent`, read whole: setup offers the list and defaults to its head.
 */
export const usableDiscussAgents = (ports: FirstUsablePorts): Effect.Effect<DiscussOffers> =>
  Effect.gen(function* () {
    const usable: DiscussionAgent[] = []
    const reasons: string[] = []
    let unreadable = false
    for (const id of DiscussionAgent.options) {
      const verdict = yield* discussVerdict(id, ports)
      if (verdict.usable) usable.push(id)
      else {
        if (verdict.unreadable) unreadable = true
        reasons.push(verdict.why)
      }
    }
    return { usable, reasons, unreadable }
  })

/** Where nothing is usable and a read failed, the sentence that says so: the same words setup and the board refuse in. */
export const unreadableOffersSentence = (offers: DiscussOffers): string =>
  `could not read which agents can answer a discussion — ${offers.reasons.join('; ')}`

/** The refusal a turn records when `firstUsableDiscussAgent` found nothing (#1615). */
export const unrunnableSentence = (found: Extract<FirstUsable, { none: unknown }>): string =>
  found.none === 'unreadable'
    ? `unavailable: could not read which runtime is signed in — ${found.reasons.join('; ')}`
    : `unavailable: no discussion runtime is usable on this machine — ${found.reasons.join('; ')}; ` +
      'run lingtai token claude, codex login, or lingtai token copilot'

const machineText = (): { path: string; text: string | null } => {
  const path = join(stateDir(), 'config.yml')
  try {
    return { path, text: readFileSync(path, 'utf8') }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { path, text: null }
    throw err
  }
}

/** The production ports: one probe for the one id asked, credentials read from `~/.lingtai/config.yml`. */
export const discussionFirstUsablePorts = (sandboxed: boolean): FirstUsablePorts => ({
  sandboxed,
  probe: (id, env) => AUTH_PROBES[id]({ ...runnableEnv({}), ...env }),
  claudeToken: () => {
    try {
      const { path, text } = machineText()
      return claudeTokenState(process.env, path, text)
    } catch {
      return { unreadable: 'config.yml could not be read, so claude.oauth_token is unknown' }
    }
  },
  copilotToken: () => {
    try {
      const { path, text } = machineText()
      return copilotTokenState(process.env, path, text)
    } catch {
      return { unreadable: 'config.yml could not be read, so copilot.github_token is unknown' }
    }
  },
  copilotSecret: () => {
    const read = copilotGithubToken()
    return read === undefined ? undefined : Redacted.value(read)
  },
})

/**
 * The runtimes a discussion can run on, for setup (#1616). Whether the discussion will be sandboxed is the host
 * reader's verdict, the same one `answerDiscussion` decides by, so the host is always handed in: a missing check is
 * never read as *able*. A caller that does not otherwise read the host (a recipe that already exists, #1160) reads it
 * for this alone. `ports` is injected so a test spawns no runtime.
 */
export const discussAgentsOf = (
  host: { answer: HostAnswer },
  ports: (sandboxed: boolean) => FirstUsablePorts = discussionFirstUsablePorts,
): Effect.Effect<DiscussOffers> =>
  Effect.gen(function* () {
    const sandboxed = (yield* verdictOf(host.answer)).can
    return yield* usableDiscussAgents(ports(sandboxed))
  })
