/**
 * 0.14's one sandbox policy, as data (#1146; plan: doc/milestone/0.14.0/0.14.md, measurements: experiment 017).
 *
 * Pure: every function takes the host's facts as an argument and none reads `process`, `HOME` or the disk,
 * so a test builds every path from a directory it made itself.
 */
import { createHash } from 'node:crypto'
import { posix } from 'node:path'

/** What this machine is. The live layer reads it once; a test hands one in. Every path is absolute. */
export interface HostFacts {
  /** `process.platform`. Only `darwin` and `linux` can sandbox; the check is ours because srt answers true on Windows. */
  readonly platform: string
  readonly home: string
  readonly tmpdir: string
  /** The real path of `tmpdir` where it differs (macOS: `/var/folders/…` is `/private/var/folders/…`). */
  readonly tmpdirReal?: string | undefined
  readonly stateDir: string
  readonly pnpmHome?: string | undefined
  /** The directories on the `PATH` this process started with. */
  readonly path: readonly string[]
  /**
   * The `PATH` exactly as the process started with it, relative entries included: `path` drops those,
   * but the wrapped command is spawned with the whole string, so it is what the fingerprint hashes.
   */
  readonly pathRaw?: string | undefined
}

/** What a project's recipe adds (S7 will pass it). Goes through the protected-path check. */
export interface ProjectAdditions {
  readonly network?: readonly string[] | undefined
  readonly write?: readonly string[] | undefined
  readonly deny?: readonly string[] | undefined
}

/** What a runtime adds for itself (S4, S5): `~/.codex`, a run's config directory. Lingtai's own, taken as given. */
export interface CallerAdditions {
  readonly write?: readonly string[] | undefined
  /** Readable and not writable: on `allowRead` and `denyWrite`, so a copy inside a `write` path stays read-only (#1150). */
  readonly read?: readonly string[] | undefined
  /** Not writable, still readable: on `denyWrite` only. */
  readonly denyWrite?: readonly string[] | undefined
  readonly deny?: readonly string[] | undefined
  readonly network?: readonly string[] | undefined
}

export interface PolicyInputs {
  readonly project: string
  readonly worktree: string
  readonly mirror: string
  readonly project_additions?: ProjectAdditions | undefined
  readonly caller_additions?: CallerAdditions | undefined
}

/** The directory in the temp dir that holds every run's hook socket: `packages/agent/src/hook-config.ts:63`. */
export const SOCKET_DIR_NAME = 'lingtai'

/** 017's list without `sentry.io` and `*.sentry.io`, which are telemetry (S8). */
export const BUILT_IN_DOMAINS: readonly string[] = [
  'api.anthropic.com',
  '*.anthropic.com',
  'claude.ai',
  '*.claude.ai',
  'api.openai.com',
  '*.openai.com',
  'chatgpt.com',
  '*.chatgpt.com',
  'registry.npmjs.org',
  '*.npmjs.org',
  'github.com',
  '*.github.com',
  '*.githubusercontent.com',
]

/** The vendor each built-in host belongs to: what the board groups *Reachable* by (#1196). A unit test holds the keys equal to `BUILT_IN_DOMAINS`. */
export const BUILT_IN_DOMAIN_VENDORS: Readonly<Record<string, 'Anthropic' | 'OpenAI' | 'npm' | 'GitHub'>> = {
  'api.anthropic.com': 'Anthropic',
  '*.anthropic.com': 'Anthropic',
  'claude.ai': 'Anthropic',
  '*.claude.ai': 'Anthropic',
  'api.openai.com': 'OpenAI',
  '*.openai.com': 'OpenAI',
  'chatgpt.com': 'OpenAI',
  '*.chatgpt.com': 'OpenAI',
  'registry.npmjs.org': 'npm',
  '*.npmjs.org': 'npm',
  'github.com': 'GitHub',
  '*.github.com': 'GitHub',
  '*.githubusercontent.com': 'GitHub',
}

const unique = (xs: readonly string[]): string[] => [...new Set(xs)]

/** `<stateDir>/cache/<project>`: the policy's own (plan decision 11). */
export const cacheDir = (host: HostFacts, project: string): string => posix.join(host.stateDir, 'cache', project)

/** `<stateDir>/repos/<project>.git`: where `@lingtai/repo`'s `mirrorPathFor` puts it. Not imported, because that package reaches the event store; a unit test holds the two equal. */
export const mirrorDir = (host: HostFacts, project: string): string =>
  posix.join(host.stateDir, 'repos', `${project}.git`)

/** The hook-socket directory, under every temp spelling the host has. */
export const socketDirs = (host: HostFacts): string[] =>
  unique([host.tmpdir, ...(host.tmpdirReal ? [host.tmpdirReal] : [])].map((d) => posix.join(d, SOCKET_DIR_NAME)))

/** The built-in deny list. `stateDir` whole covers `config.yml` and every backup beside it. */
export const denyRead = (host: HostFacts): string[] => [
  posix.join(host.home, '.ssh'),
  posix.join(host.home, '.aws'),
  posix.join(host.home, '.config', 'gh'),
  posix.join(host.home, '.gnupg'),
  posix.join(host.home, '.netrc'),
  posix.join(host.home, '.docker', 'config.json'),
  posix.join(host.home, '.kube'),
  posix.join(host.home, '.npmrc'),
  host.stateDir,
  posix.join(host.home, '.claude', '.credentials.json'),
  ...(host.platform === 'darwin' ? [posix.join(host.home, 'Library', 'Keychains')] : []),
  ...(host.platform === 'linux' ? ['/var/run/docker.sock'] : []),
]

/** The temp directories a run may write: `/tmp`, `/private/tmp` on macOS, and `$TMPDIR`. */
export const tempRoots = (host: HostFacts): string[] =>
  unique([
    '/tmp',
    ...(host.platform === 'darwin' ? ['/private/tmp'] : []),
    host.tmpdir,
    ...(host.tmpdirReal ? [host.tmpdirReal] : []),
  ])

/** The mirror's own `config`, `hooks/` and `info/`: what a run could use to make git run its code. */
export const mirrorWriteDenies = (mirror: string): string[] => [
  posix.join(mirror, 'config'),
  posix.join(mirror, 'hooks'),
  posix.join(mirror, 'info'),
]

/** srt's per-command `filesystem`: complete, because a command's lists replace the instance's. */
export const filesystemFor = (host: HostFacts, input: PolicyInputs) => {
  const cache = cacheDir(host, input.project)
  const project = input.project_additions
  const caller = input.caller_additions
  return {
    denyRead: unique([...denyRead(host), ...(project?.deny ?? []), ...(caller?.deny ?? [])]),
    // allowRead overrides denyRead (017). A caller's writable path under `stateDir` has to be readable too.
    allowRead: unique([input.worktree, input.mirror, cache, ...(caller?.write ?? []), ...(caller?.read ?? [])]),
    allowWrite: unique([
      input.worktree,
      input.mirror,
      ...tempRoots(host),
      cache,
      ...(project?.write ?? []),
      ...(caller?.write ?? []),
    ]),
    denyWrite: unique([
      ...mirrorWriteDenies(input.mirror),
      ...socketDirs(host),
      ...(project?.deny ?? []),
      ...(caller?.deny ?? []),
      // srt's denyWrite overrides allowWrite, which is what makes a `read` path inside a `write` path read-only.
      ...(caller?.read ?? []),
      ...(caller?.denyWrite ?? []),
    ]),
  }
}

/** Whether srt reads `p` as a glob: such a path is handed over as named, never resolved (`staticPrefix`, `protect.ts`). */
const isGlob = (p: string): boolean => /[*?[\]{}]/.test(p)

/** Every path of `filesystemFor`'s lists that `withRealPaths` would look up: absolute and not a glob. */
export const pathsToResolve = (fs: ReturnType<typeof filesystemFor>): string[] =>
  unique([...fs.denyRead, ...fs.allowRead, ...fs.allowWrite, ...fs.denyWrite]).filter(
    (p) => p.startsWith('/') && !isGlob(p),
  )

/**
 * Each list with every path's real spelling added right after it where the two differ (#1741). macOS's sandbox
 * matches the real path, so a grant or a deny written on a symlink — `~/.codex` linked to another volume — does not
 * reach what it points to. `real` answers for the paths `pathsToResolve` named; a path it has no answer for stays as named.
 */
export const withRealPaths = (
  fs: ReturnType<typeof filesystemFor>,
  real: ReadonlyMap<string, string>,
): ReturnType<typeof filesystemFor> => {
  const add = (xs: readonly string[]): string[] =>
    unique(
      xs.flatMap((p) => {
        const r = real.get(p)
        return r !== undefined && r !== p ? [p, r] : [p]
      }),
    )
  return {
    denyRead: add(fs.denyRead),
    allowRead: add(fs.allowRead),
    allowWrite: add(fs.allowWrite),
    denyWrite: add(fs.denyWrite),
  }
}

/** srt's per-command `customConfig`. The three instance-only settings are never here: srt does not read them from it. */
export const customConfigFor = (host: HostFacts, input: PolicyInputs) => ({
  filesystem: filesystemFor(host, input),
})

/** Copilot's telemetry hosts (0127 §17, #1301): `*.githubcopilot.com` admits them unless the instance denies them. The last two are not measured. */
export const KNOWN_TELEMETRY_DOMAINS: readonly string[] = [
  'telemetry.individual.githubcopilot.com',
  'telemetry.business.githubcopilot.com',
  'telemetry.enterprise.githubcopilot.com',
]

/** The domains one run registers under its id: the project's, and the caller's. Never in the instance's list. */
export const runDomains = (input: PolicyInputs): string[] =>
  unique([...(input.project_additions?.network ?? []), ...(input.caller_additions?.network ?? [])])

/** The `initialize` configuration: the built-in allowlist and the instance-only settings, nothing of a project's. */
export const instanceConfig = (host: HostFacts) => ({
  network: {
    allowedDomains: [...BUILT_IN_DOMAINS],
    deniedDomains: [...KNOWN_TELEMETRY_DOMAINS],
    ...(host.platform === 'linux' ? { allowAllUnixSockets: true } : { allowUnixSockets: socketDirs(host) }),
  },
  filesystem: { denyRead: [] as string[], allowWrite: [] as string[], denyWrite: [] as string[] },
  ...(host.platform === 'darwin' ? { enableWeakerNetworkIsolation: true } : {}),
})

/** What the shell of a `given:` line runs in (0132 §12): the run's own directory, the ports it declared, and nothing else. */
export interface SeedShellInputs {
  /** The ticket's checkout: readable, never writable. */
  readonly worktree: string
  /** `{run:dir}`: the one place the shell may write. */
  readonly runDir: string
  /** The real path of `runDir` where it differs (macOS: `/var/folders/…` is `/private/var/folders/…`). */
  readonly runDirReal?: string | undefined
  /** The run's declared ports, as `startEnvironment` took them. */
  readonly ports: Readonly<Record<string, { readonly port: number; readonly tcp: boolean }>>
}

/** What srt adds to the write allowlist whatever is configured (`getDefaultWritePaths`, pinned at `SRT_VERSION`): shared between runs. */
const SRT_OWN_WRITE_DIRS: readonly string[] = ['/tmp/claude', '/private/tmp/claude']
/** The convenience directories srt makes writable under HOME (`HOME_CONVENIENCE_WRITE_DIRS`), relative to it. */
const SRT_HOME_WRITE_DIRS: readonly string[] = ['.npm/_logs', '.claude/debug']

/**
 * The settings file of one seed shell, for the one-shot srt a seed's command runs under (`seed-shell-child.ts`): a fresh srt with its own
 * proxy per command, because `allowLocalBinding` is read from the configuration srt was initialised with and one
 * instance serves every pass of a process (`sandbox-manager.js`, `getAllowLocalBinding`). The shared instance also
 * carries `BUILT_IN_DOMAINS`, which this shell must not reach.
 *
 * - network: exactly `127.0.0.1:<p>` and `localhost:<p>` for each declared port. With a `/tcp` port srt's
 *   `allowLocalBinding` is on, which opens every local port to a direct connection (measured 2026-12-06).
 * - write: `{run:dir}` only. The configured `allowWrite` is not the effective one: srt adds `/tmp/claude`,
 *   `/private/tmp/claude` and HOME's convenience directories itself, and `denyWrite` overrides `allowWrite`, so the
 *   worktree, `HOME`, those two and those directories are all denied. A deny that covers `{run:dir}` (`HOME`, when the
 *   run is under it) is left out; the convenience directories are still denied by name then. A `{run:dir}` inside one of
 *   srt's own directories throws, because no deny can leave it writable and close the rest of that directory.
 * - read: the host's deny list, with the worktree and `{run:dir}` let back in.
 */
export const seedShellSettings = (host: HostFacts, input: SeedShellInputs) => {
  const domains = Object.values(input.ports).flatMap((p) => [`127.0.0.1:${p.port}`, `localhost:${p.port}`])
  const tcp = Object.values(input.ports).some((p) => p.tcp)
  const runDirs = unique([input.runDir, ...(input.runDirReal ? [input.runDirReal] : [])])
  const { allowedDomains: _shared, ...kept } = instanceConfig(host).network
  void _shared
  const coversRunDir = (p: string): boolean => runDirs.some((d) => d === p || d.startsWith(`${p}/`))
  // srt adds `SRT_OWN_WRITE_DIRS` and, under HOME, `SRT_HOME_WRITE_DIRS` to the allowlist whatever was configured
  // (`getDefaultWritePaths`), so the effective write set is wider than `allowWrite`; `denyWrite` is what closes it.
  // `denyWrite` wins over `allowWrite`, so a run directory inside one of those cannot be carved out of it: the deny
  // would take `{run:dir}` too, and leaving it out would leave every sibling run's files under it writable. That
  // run directory is refused. HOME itself is not in srt's allowlist, so a run under it only leaves HOME's deny out.
  const shared = [...SRT_OWN_WRITE_DIRS, ...SRT_HOME_WRITE_DIRS.map((rel) => posix.join(host.home, rel))].find(
    coversRunDir,
  )
  if (shared !== undefined) {
    throw new Error(
      `{run:dir} ${input.runDir} is inside ${shared}, which the sandbox runtime makes writable for every run: ` +
        'another run\u2019s files there would be writable from the seed shell. Set TMPDIR to a directory outside them',
    )
  }
  const denyWrite = unique([
    input.worktree,
    ...(coversRunDir(host.home) ? [] : [host.home]),
    ...SRT_OWN_WRITE_DIRS,
    ...SRT_HOME_WRITE_DIRS.map((rel) => posix.join(host.home, rel)),
  ])
  return {
    network: {
      ...kept,
      allowedDomains: unique(domains),
      ...(tcp ? { allowLocalBinding: true } : {}),
    },
    filesystem: {
      denyRead: denyRead(host),
      allowRead: unique([input.worktree, ...runDirs]),
      allowWrite: runDirs,
      denyWrite,
    },
    ...(host.platform === 'darwin' ? { enableWeakerNetworkIsolation: true } : {}),
  }
}

/** The variables added after the caller's filtered environment: caches in the project's cache, no telemetry. */
export const policyVariables = (host: HostFacts, project: string): Record<string, string> => {
  const cache = cacheDir(host, project)
  return {
    XDG_CACHE_HOME: posix.join(cache, 'xdg-cache'),
    XDG_DATA_HOME: posix.join(cache, 'xdg-data'),
    npm_config_store_dir: posix.join(cache, 'pnpm-store'),
    pnpm_config_store_dir: posix.join(cache, 'pnpm-store'),
    npm_config_cache: posix.join(cache, 'npm'),
    PIP_CACHE_DIR: posix.join(cache, 'pip'),
    DO_NOT_TRACK: '1',
    NEXT_TELEMETRY_DISABLED: '1',
  }
}

/** The `@anthropic-ai/sandbox-runtime` version this package pins; a unit test holds it equal to `package.json`. */
export const SRT_VERSION = '0.0.83'

/** The policy one invocation runs under, as a value: built from the functions `wrap` hands srt, so the two cannot disagree. */
export const resolvedPolicy = (host: HostFacts, input: PolicyInputs) => {
  const fs = filesystemFor(host, input)
  return {
    allowedDomains: unique([...BUILT_IN_DOMAINS, ...runDomains(input)]),
    // What was added over the built-in list at this moment: the record keeps where each domain came from.
    recipeDomains: runDomains(input).filter((d) => !BUILT_IN_DOMAINS.includes(d)),
    allowRead: fs.allowRead,
    allowWrite: fs.allowWrite,
    denyRead: fs.denyRead,
    denyWrite: fs.denyWrite,
    weakerNetworkIsolation: host.platform === 'darwin',
    srtVersion: SRT_VERSION,
  }
}

/** What `policyFingerprint` puts in place of the run's own worktree, so a throwaway path never reaches the hash. */
export const WORKTREE_PLACEHOLDER = '<worktree>'

const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** Object keys in sorted order, every array sorted: two lists in a different order are one policy. */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical).sort((a, b) => byCodeUnits(JSON.stringify(a), JSON.stringify(b)))
    : value !== null && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value as Record<string, unknown>)
            .sort(([a], [b]) => byCodeUnits(a, b))
            .map(([k, v]) => [k, canonical(v)]),
        )
      : value

/** `p` with the run's worktree, as a prefix, replaced by the placeholder. A caller's relative deny resolves under it. */
const unrooted = (worktree: string, p: string): string =>
  p === worktree
    ? WORKTREE_PLACEHOLDER
    : p.startsWith(`${worktree}/`)
      ? `${WORKTREE_PLACEHOLDER}${p.slice(worktree.length)}`
      : p

const unrootedLists = <T extends object | undefined>(worktree: string, lists: T): T =>
  lists === undefined
    ? lists
    : (Object.fromEntries(
        Object.entries(lists).map(([k, v]) => [k, Array.isArray(v) ? v.map((p) => unrooted(worktree, String(p))) : v]),
      ) as T)

/**
 * What `policyFingerprint` hashes: the pinned srt version, the host's facts, the instance configuration, the run's
 * `customConfig`, and the run's domains (which are in neither configuration). The run's own worktree is replaced by a
 * placeholder everywhere it is a path prefix, including in the additions a profile resolved against it.
 */
export const fingerprintSource = (host: HostFacts, input: PolicyInputs) => {
  const stable: PolicyInputs = {
    ...input,
    worktree: WORKTREE_PLACEHOLDER,
    ...(input.project_additions === undefined
      ? {}
      : { project_additions: unrootedLists(input.worktree, input.project_additions) }),
    ...(input.caller_additions === undefined
      ? {}
      : { caller_additions: unrootedLists(input.worktree, input.caller_additions) }),
  }
  return canonical({
    srtVersion: SRT_VERSION,
    // The PATH is an ordered search list, so it goes in as one string and is not sorted like the policy's sets.
    host: { ...host, path: host.pathRaw ?? host.path.join(':'), pathRaw: undefined },
    instance: instanceConfig(host),
    custom: customConfigFor(host, stable),
    domains: runDomains(stable),
  })
}

/** A stable fingerprint of the policy a run would be wrapped in; the run's own worktree is not part of it. */
export const policyFingerprint = (host: HostFacts, input: PolicyInputs): string =>
  createHash('sha256')
    .update(JSON.stringify(fingerprintSource(host, input)))
    .digest('hex')
