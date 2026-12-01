import { isUnsandboxableRuntime, type RuntimeId } from '@lingtai/domain'

/**
 * What each runtime declares about running inside the sandbox (#1329), as data. A leaf module behind its own subpath:
 * the board reads it, so it imports nothing that reaches `@lingtai/env` or `node:*`.
 */

/** The hosts a Copilot run reaches that the built-in list does not hold. */
export const COPILOT_NETWORK = ['*.githubcopilot.com'] as const

/** The folder under `$HOME` a Copilot run writes. */
export const COPILOT_HOME_FOLDER = '.copilot'

export interface RuntimeSandboxFacts {
  readonly name: string
  /** `own token`: a token of the project's own; `login readable`: the person's login stays readable to the run. */
  readonly login: 'own token' | 'login readable' | null
  readonly tokenCommand?: string
  /** Hosts the runtime adds for itself. */
  readonly network: readonly string[]
  /** The folder under `$HOME` the runtime writes, when it writes one the built-ins do not hold. */
  readonly homeFolder?: string
  /** How a person gets this runtime's credential, written once (ADR 0125 §9); `lingtai token <runtime>` prints it first. */
  readonly credentialSteps?: {
    /** The page the steps start at, for a command that offers to open it. */
    readonly url?: string
    readonly lines: readonly string[]
  }
}

export const RUNTIME_SANDBOX_FACTS: Record<RuntimeId, RuntimeSandboxFacts> = {
  'claude-code': {
    name: 'Claude Code',
    login: 'own token',
    tokenCommand: 'lingtai token claude',
    network: [],
    credentialSteps: {
      lines: [
        '`claude setup-token` opens a browser to sign in, and needs a Claude subscription (Pro or Max).',
        'Lingtai reads the token from what it prints and saves it; it is never shown.',
      ],
    },
  },
  codex: {
    name: 'Codex',
    login: 'login readable',
    network: [],
    credentialSteps: {
      lines: ['`codex login` opens a browser to sign in. The login is Codex’s own: Lingtai keeps no copy.'],
    },
  },
  copilot: {
    name: 'GitHub Copilot',
    login: 'own token',
    tokenCommand: 'lingtai token copilot',
    network: COPILOT_NETWORK,
    homeFolder: COPILOT_HOME_FOLDER,
    credentialSteps: {
      url: 'https://github.com/settings/personal-access-tokens/new',
      lines: [
        '1. Open https://github.com/settings/personal-access-tokens/new (Lingtai offers to open it).',
        '2. The owner is your own account (a token owned by an organisation cannot sign you in to Copilot).',
        '3. Give it no repository permission: in Permissions the Repositories tab stays at 0. A run never reads a repository with this token.',
        '4. In Permissions, press Add permissions, type `cop` in Select account permissions and tick Copilot Requests (not Copilot Chat or Copilot Editor Context). Its row shows Access: Read-only, the only level offered.',
        '5. Pick an expiry. When it passes, sandboxed Copilot runs are refused before they start and `lingtai doctor` still says `set`; run `lingtai token copilot` again with a new one.',
        '6. Generate, copy the github_pat_… value, and paste it at the hidden prompt below. A classic ghp_ token is refused.',
      ],
    },
  },
  antigravity: { name: 'Antigravity', login: null, network: [] },
}

/** The facts for an id, or undefined for one this build does not know. */
export const sandboxFactsOf = (id: string): RuntimeSandboxFacts | undefined =>
  (RUNTIME_SANDBOX_FACTS as Record<string, RuntimeSandboxFacts | undefined>)[id]

export const runsSandboxed = (id: string): boolean => !isUnsandboxableRuntime(id)
