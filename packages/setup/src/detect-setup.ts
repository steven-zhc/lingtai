/**
 * Detects a repository's install and build commands (#397, #391) — the
 * seam a newcomer's setup reads before asking `--install`/`--build` at
 * `setup-build.ts`'s questions.
 *
 * **An Effect over the `SetupReader` port; nothing is run.** Everything here
 * is a function of what `SetupReader` answers; nothing else is asked. A command this detects is a
 * suggestion, never a silent guess — `DetectedSetup.notes` and `.skipped`
 * carry every reason a thing was not suggested, for `setup-build.ts` to
 * print before it asks.
 */

import { Effect } from 'effect'
import { parse as parseToml } from 'smol-toml'
import { parse as parseYaml } from 'yaml'

import { messageOf, SetupFailed } from './failure.ts'
import { portCause } from './port-cause.ts'

/** The file seam: a local directory or a GitHub default branch. */
export interface SetupReader {
  /**
   * Whether `path` exists at the root. Separate from `read`, because the
   * GitHub contents API leaves `content` empty for a file between 1 and
   * 100 MB — a monorepo's `pnpm-lock.yaml` is often that size, and a `has`
   * built on `read` alone would call the biggest lockfiles absent.
   */
  has(path: string): Effect.Effect<boolean, unknown>
  read(path: string): Effect.Effect<string | null, unknown>
}

/**
 * Suggests nothing: `has` fails rather than answering `false`, so
 * `detectInstall`/`detectSetup` below read every path through it as "could
 * not tell" rather than a confirmed absence — resolving `false` the way a
 * real check's negative does would print a lockfile or a `package.json` as
 * missing from a repository that has both (#431 fix round, finding 2).
 * `read` stays `null`, already every reader's "could not get this content"
 * answer.
 */
export const EMPTY_SETUP_READER: SetupReader = {
  has: () => Effect.fail(new Error('nothing can be read here')),
  read: () => Effect.succeed(null),
}

export interface DetectedSetup {
  /** `tool` as on `build`: a wrapper's is `java`, since `./mvnw` is never on PATH. */
  install: { run: string; because: string; tool?: string } | null
  /** `tool` is what to look for on PATH when the command's first word is not it (`test -z …`), or is a launcher for a separately installed component (`cargo clippy` → `cargo-clippy`). */
  build: { name: string; run: string; because: string; tool?: string }[]
  /** `run` is the command a person would tick it with, where the detector knows it. */
  skipped: { script: string; why: string; run?: string }[]
  /** Every other script the repository defines (neither a detected check nor skipped), offered unticked. */
  others?: { script: string; run: string }[]
  notes: string[]
}

/** What one stack's detector says: whether it is at the root, and what it would run. */
export type StackFinding = { presence: 'present' | 'absent' | 'unknown' } & DetectedSetup

export interface StackDetector {
  /** The word a note names this stack by. */
  stack: string
  detect(reader: SetupReader): Effect.Effect<StackFinding, SetupFailed>
}

type Manager = 'pnpm' | 'yarn' | 'npm'

const LOCKFILES: { path: string; manager: Manager; install: string }[] = [
  { path: 'pnpm-lock.yaml', manager: 'pnpm', install: 'pnpm install --frozen-lockfile' },
  { path: 'yarn.lock', manager: 'yarn', install: 'yarn install --frozen-lockfile' },
  { path: 'package-lock.json', manager: 'npm', install: 'npm ci' },
]

/** In the order the ticket's table asks for: format, lint, typecheck, test, build. `check` is a second name for typecheck, after `typecheck` itself. */
const BUILD_ORDER: { key: string; names: readonly string[] }[] = [
  { key: 'format', names: ['fmt:check', 'format:check'] },
  { key: 'lint', names: ['lint'] },
  { key: 'typecheck', names: ['typecheck', 'check'] },
  { key: 'test', names: ['test'] },
  { key: 'build', names: ['build'] },
]

/** A script name that says, by itself, "this does not fit inside a pass" (CLAUDE.md, 803s). */
const INTEGRATION_NAME = /integration|e2e/i

/** A command that needs a browser or a running app — found, never picked. */
const NEEDS_A_WORLD = /(e2e|playwright|cypress|puppeteer|selenium|webdriver)/i

/** Script names Yarn 1 answers with its own built-in, so `yarn <name>` never reaches the script. */
const YARN_BUILT_INS: ReadonlySet<string> = new Set(['check'])

function runFor(manager: Manager | null, name: string): string {
  if (manager === 'pnpm') return `pnpm ${name}`
  if (manager === 'yarn') return YARN_BUILT_INS.has(name) ? `yarn run ${name}` : `yarn ${name}`
  return `npm run ${name}`
}

/** Why a script, found by name or by its command, is skipped rather than suggested. */
function skipReasonFor(name: string, command: string): string | null {
  if (INTEGRATION_NAME.test(name)) {
    return `"${name}" looks like an integration or end-to-end check — those do not fit inside an attempt (CLAUDE.md, ~803s)`
  }
  if (INTEGRATION_NAME.test(command) || NEEDS_A_WORLD.test(command)) {
    return `"${name}" runs "${command}", which looks like an integration or end-to-end check — needing a browser or a running app, a worktree has neither`
  }
  return null
}

const failed = (e: unknown): SetupFailed => new SetupFailed({ operation: 'detect', message: messageOf(e), cause: e })

/** A read through the port; a rejection is `SetupFailed`. */
const readPath = (reader: SetupReader, path: string): Effect.Effect<string | null, SetupFailed> =>
  portCause(() => reader.read(path)).pipe(Effect.mapError(failed))

/** A read a detector survives: a rejection is "could not get this content". */
const readOrNull = (reader: SetupReader, path: string): Effect.Effect<string | null> =>
  readPath(reader, path).pipe(Effect.catch(() => Effect.succeed(null)))

/** Tri-state: `has` rejecting is "could not tell", never absent. */
const hasOrUnknown = (reader: SetupReader, path: string): Effect.Effect<boolean | 'unknown'> =>
  portCause(() => reader.has(path)).pipe(Effect.catch(() => Effect.succeed('unknown' as const)))

const detectInstall = (
  reader: SetupReader,
): Effect.Effect<{
  install: DetectedSetup['install']
  manager: Manager | null
  notes: string[]
  uncertain: boolean
}> =>
  Effect.gen(function* () {
    const notes: string[] = []
    const present: typeof LOCKFILES = []
    // A lockfile whose `has` rejected is neither present nor confirmed absent
    // — the note below says so instead of claiming the root has none (#431
    // fix round, finding 2).
    let uncertain = false
    for (const lockfile of LOCKFILES) {
      const found = yield* hasOrUnknown(reader, lockfile.path)
      if (found === 'unknown') uncertain = true
      else if (found) present.push(lockfile)
    }
    if (present.length === 0) {
      notes.push(uncertain ? 'could not tell whether a lockfile is at the root' : 'no lockfile at the root')
      return { install: null, manager: null, notes, uncertain }
    }
    const [chosen, ...rest] = present
    for (const other of rest) {
      notes.push(`${other.path} is also at the root; ${chosen!.path} was used`)
    }
    return {
      install: { run: chosen!.install, because: `${chosen!.path} is at the root` },
      manager: chosen!.manager,
      notes,
      uncertain,
    }
  })

const nodeDetector: StackDetector = {
  stack: 'Node',
  detect: (reader) =>
    Effect.gen(function* () {
      const { install, manager, notes, uncertain } = yield* detectInstall(reader)
      // A lockfile alone is Node (the note below says the package.json is
      // missing), so presence is "anything confirmed", not "has package.json".
      const lockfileFound = install !== null
      const finding = (
        presence: StackFinding['presence'],
        build: DetectedSetup['build'],
        skipped: DetectedSetup['skipped'],
      ) => ({
        presence,
        install,
        build,
        skipped,
        notes,
      })
      const unsure = (): StackFinding['presence'] => (uncertain ? 'unknown' : 'absent')

      const build: DetectedSetup['build'] = []
      const skipped: DetectedSetup['skipped'] = []

      const hasPackageJson = yield* hasOrUnknown(reader, 'package.json')
      if (hasPackageJson === 'unknown') {
        notes.push('could not tell whether package.json is at the root')
        return finding(lockfileFound ? 'present' : 'unknown', build, skipped)
      }

      if (!hasPackageJson) {
        notes.push('no package.json at the root')
        return finding(lockfileFound ? 'present' : unsure(), build, skipped)
      }

      const text = yield* readPath(reader, 'package.json')
      if (text === null) {
        notes.push('package.json could not be read')
        return finding('present', build, skipped)
      }

      let scripts: Record<string, string>
      try {
        const parsed = JSON.parse(text) as { scripts?: Record<string, unknown> }
        scripts = Object.fromEntries(
          Object.entries(parsed.scripts ?? {}).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        )
      } catch {
        notes.push('package.json does not parse')
        return finding('present', build, skipped)
      }

      for (const [name, command] of Object.entries(scripts)) {
        const why = skipReasonFor(name, command)
        if (why !== null) skipped.push({ script: name, why, run: runFor(manager, name) })
      }
      const skippedNames = new Set(skipped.map((s) => s.script))

      const usedNames: string[] = []
      for (const { key, names } of BUILD_ORDER) {
        const name = names.find((n) => Object.hasOwn(scripts, n))
        if (name === undefined || skippedNames.has(name)) continue
        const command = scripts[name]!
        usedNames.push(name)
        build.push({ name: key, run: runFor(manager, name), because: `\`${name}\` runs \`${command}\`` })
      }

      const taken = new Set([...skippedNames, ...usedNames])
      const others = Object.keys(scripts)
        .filter((name) => !taken.has(name))
        .map((name) => ({ script: name, run: runFor(manager, name) }))
      return { ...finding('present', build, skipped), others }
    }),
}

type PythonManager = 'uv' | 'poetry'

const PYTHON_LOCKFILES: { path: string; manager: PythonManager; install: string }[] = [
  { path: 'uv.lock', manager: 'uv', install: 'uv sync --frozen' },
  { path: 'poetry.lock', manager: 'poetry', install: 'poetry install --no-interaction' },
]

/** The install for a requirements.txt with no lockfile; every command goes through `.venv/bin/`, never a bare pip. */
const PYTHON_VENV_INSTALL = 'python3 -m venv .venv && .venv/bin/pip install -r requirements.txt'
const PYTHON_VENV_DJANGO_BUILD = '.venv/bin/python manage.py test'

type PyTool = {
  key: string
  run: string
  /** The `[tool.*]` table in pyproject.toml that configures it, or null. */
  table: readonly string[] | null
  /** Standalone files (or a directory) that configure it. */
  files: readonly string[]
}

/** In the order the ticket asks for; only what the project configures is suggested. */
const PYTHON_TOOLS: readonly PyTool[] = [
  { key: 'format', run: 'ruff format --check .', table: ['ruff'], files: ['ruff.toml'] },
  { key: 'lint', run: 'ruff check --no-fix .', table: ['ruff'], files: ['ruff.toml'] },
  { key: 'typecheck', run: 'mypy .', table: ['mypy'], files: ['mypy.ini'] },
  { key: 'test', run: 'pytest', table: ['pytest', 'ini_options'], files: ['pytest.ini', 'tests'] },
]

function tableAt(root: unknown, path: readonly string[]): boolean {
  let node: unknown = root
  for (const key of path) {
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, key)) return false
    node = (node as Record<string, unknown>)[key]
  }
  return typeof node === 'object' && node !== null
}

/**
 * As configparser reads it: a `[section]` header opens a section, a
 * `key = value`/`key: value` line is only valid inside one, and a line
 * indented deeper than the key before it continues that key. Any other
 * indentation is a header or a key in its own right.
 */
function parseIni(text: string): Map<string, Map<string, string>> | null {
  const sections = new Map<string, Map<string, string>>()
  let section: Map<string, string> | null = null
  let key: string | null = null
  let keyIndent = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#') || line.startsWith(';')) continue
    const indent = raw.length - raw.trimStart().length
    if (section !== null && key !== null && indent > keyIndent) {
      section.set(key, `${section.get(key) ?? ''}\n${line}`)
      continue
    }
    const header = /^\[([^\][]+)\]$/.exec(line)
    if (header !== null) {
      const name = header[1] ?? ''
      section = sections.get(name) ?? new Map<string, string>()
      sections.set(name, section)
      key = null
      continue
    }
    const entry = /^([^=:\s][^=:]*)[=:](.*)$/.exec(line)
    if (section === null || entry === null) return null
    key = (entry[1] ?? '').trim().toLowerCase()
    keyIndent = indent
    section.set(key, (entry[2] ?? '').trim())
  }
  return sections
}

function iniParses(text: string): boolean {
  return parseIni(text) !== null
}

/**
 * A standalone configuration file counts only if it reads and parses; either
 * failure is a note ("could not tell"), once per file, and nothing from it.
 */
const configParses = (
  reader: SetupReader,
  file: string,
  notes: string[],
  said: Set<string>,
): Effect.Effect<string | null> =>
  Effect.gen(function* () {
    const text = yield* readOrNull(reader, file)
    if (text === null) {
      if (!said.has(file)) notes.push(`${file} could not be read`)
      said.add(file)
      return null
    }
    let ok: boolean
    if (file.endsWith('.toml')) {
      try {
        parseToml(text)
        ok = true
      } catch {
        ok = false
      }
    } else if (file.endsWith('.yml') || file.endsWith('.yaml')) {
      try {
        parseYaml(text)
        ok = true
      } catch {
        ok = false
      }
    } else {
      ok = iniParses(text)
    }
    if (!ok && !said.has(file)) notes.push(`${file} does not parse`)
    if (!ok) said.add(file)
    return ok ? text : null
  })

function filesIsSet(value: unknown): boolean {
  if (typeof value === 'string') return value.trim() !== ''
  return Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'string' && v.trim() !== '')
}

/**
 * mypy reads a root mypy.ini (with a [mypy] section) before pyproject.toml, and
 * a path on its command line replaces `files`; so a bare `mypy` is suggested
 * only where the config mypy reads sets `files`, otherwise `mypy .`.
 */
const detectMypy = (
  reader: SetupReader,
  tool: unknown,
  notes: string[],
  said: Set<string>,
): Effect.Effect<{ run: string; because: string } | null> =>
  Effect.gen(function* () {
    const found = yield* hasOrUnknown(reader, 'mypy.ini')
    if (found === 'unknown') {
      if (!said.has('mypy.ini')) notes.push('could not tell whether mypy.ini is at the root')
      said.add('mypy.ini')
      return null
    }
    if (found) {
      const text = yield* configParses(reader, 'mypy.ini', notes, said)
      if (text === null) return null
      const section = parseIni(text)?.get('mypy')
      if (section !== undefined) {
        const named = (section.get('files') ?? '').split(/[,\n]/).some((f) => f.trim() !== '')
        return named
          ? { run: 'mypy', because: 'mypy.ini names files' }
          : { run: 'mypy .', because: 'mypy.ini is at the root' }
      }
      notes.push('mypy.ini has no [mypy] section; mypy does not read it')
    }
    if (!tableAt(tool, ['mypy'])) return null
    const table = (tool as { mypy: Record<string, unknown> }).mypy
    return filesIsSet(table.files)
      ? { run: 'mypy', because: '[tool.mypy] files is set in pyproject.toml, so mypy checks those' }
      : { run: 'mypy .', because: '[tool.mypy] is in pyproject.toml' }
  })

const pythonDetector: StackDetector = {
  stack: 'Python',
  detect: (reader) =>
    Effect.gen(function* () {
      const notes: string[] = []
      const none = (presence: StackFinding['presence']): StackFinding => ({
        presence,
        install: null,
        build: [],
        skipped: [],
        notes,
      })

      const lockfiles: typeof PYTHON_LOCKFILES = []
      const unknownLockfiles: string[] = []
      let uncertain = false
      for (const lockfile of PYTHON_LOCKFILES) {
        const found = yield* hasOrUnknown(reader, lockfile.path)
        if (found === 'unknown') {
          uncertain = true
          unknownLockfiles.push(lockfile.path)
        } else if (found) lockfiles.push(lockfile)
      }
      const pyproject = yield* hasOrUnknown(reader, 'pyproject.toml')
      const requirements = yield* hasOrUnknown(reader, 'requirements.txt')
      if (pyproject === 'unknown' || requirements === 'unknown') uncertain = true

      const chosen = lockfiles[0]
      if (chosen === undefined && pyproject !== true && requirements !== true) {
        if (uncertain) {
          notes.push('could not tell whether a Python project is at the root')
          return none('unknown')
        }
        return none('absent')
      }

      let install: DetectedSetup['install'] = null
      let fromRequirements = false
      if (chosen !== undefined) {
        install = { run: chosen.install, because: `${chosen.path} is at the root` }
        for (const other of lockfiles.slice(1)) notes.push(`${other.path} is also at the root; ${chosen.path} was used`)
      } else if (unknownLockfiles.length > 0) {
        for (const path of unknownLockfiles) notes.push(`could not tell whether ${path} is at the root`)
        if (requirements === true) notes.push('requirements.txt is at the root: type the install command')
      } else if (requirements === true) {
        install = {
          run: PYTHON_VENV_INSTALL,
          because: 'requirements.txt is at the root with no uv.lock or poetry.lock',
        }
        fromRequirements = true
      } else {
        notes.push('no uv.lock or poetry.lock at the root')
      }

      // pyproject.toml: a table that is absent is "not configured"; a file that
      // cannot be read or parsed is "could not tell", and nothing comes from it.
      let toml: unknown = null
      if (pyproject === 'unknown') {
        notes.push('could not tell whether pyproject.toml is at the root')
      } else if (pyproject) {
        const text = yield* readPath(reader, 'pyproject.toml')
        if (text === null) {
          notes.push('pyproject.toml could not be read')
        } else {
          try {
            toml = parseToml(text)
          } catch {
            notes.push('pyproject.toml does not parse')
          }
        }
      }
      const tool = typeof toml === 'object' && toml !== null ? (toml as { tool?: unknown }).tool : undefined

      if (chosen === undefined) {
        if (fromRequirements) {
          const manage = yield* hasOrUnknown(reader, 'manage.py')
          if (manage === 'unknown') notes.push('could not tell whether manage.py is at the root')
          const build: DetectedSetup['build'] =
            manage === true
              ? [{ name: 'test', run: PYTHON_VENV_DJANGO_BUILD, tool: 'python3', because: 'manage.py is at the root' }]
              : []
          return { presence: 'present', install, build, skipped: [], notes }
        }
        notes.push('build commands are suggested only through uv or poetry, which need uv.lock or poetry.lock')
        return { ...none('present'), install }
      }

      const build: DetectedSetup['build'] = []
      const unreadable = new Set<string>()
      for (const { key, run, table, files } of PYTHON_TOOLS) {
        if (key === 'typecheck') {
          const mypy = yield* detectMypy(reader, tool, notes, unreadable)
          if (mypy !== null) build.push({ name: key, run: `${chosen.manager} run ${mypy.run}`, because: mypy.because })
          continue
        }
        let because: string | null = null
        if (table !== null && tableAt(tool, table)) because = `[tool.${table.join('.')}] is in pyproject.toml`
        for (const file of files) {
          if (because !== null) break
          const found = yield* hasOrUnknown(reader, file)
          if (found === 'unknown') {
            if (!unreadable.has(file)) notes.push(`could not tell whether ${file} is at the root`)
            unreadable.add(file)
          } else if (found) {
            if (file === 'tests') because = 'tests/ is at the root'
            else if ((yield* configParses(reader, file, notes, unreadable)) !== null) because = `${file} is at the root`
          }
        }
        if (because !== null) build.push({ name: key, run: `${chosen.manager} run ${run}`, because })
      }
      return { presence: 'present', install, build, skipped: [], notes }
    }),
}

const GOLANGCI_CONFIGS = ['.golangci.yml', '.golangci.yaml', '.golangci.toml'] as const

const goDetector: StackDetector = {
  stack: 'Go',
  detect: (reader) =>
    Effect.gen(function* () {
      const notes: string[] = []
      const mod = yield* hasOrUnknown(reader, 'go.mod')
      if (mod === 'unknown') {
        notes.push('could not tell whether a Go module is at the root')
        return { presence: 'unknown', install: null, build: [], skipped: [], notes }
      }
      if (!mod) return { presence: 'absent', install: null, build: [], skipped: [], notes }

      const vendor = yield* hasOrUnknown(reader, 'vendor')
      if (vendor === 'unknown') notes.push('could not tell whether vendor/ is at the root')
      else if (vendor) {
        notes.push(
          'vendor/ is at the root; go mod download still fetches the module cache, and gofmt -l . checks vendor/ too',
        )
      }

      // The first config present decides, as golangci-lint itself looks them up;
      // one that is present but does not parse is not skipped past.
      let chosen: string | null = null
      let lint: string | null = null
      const said = new Set<string>()
      for (const file of GOLANGCI_CONFIGS) {
        const found = yield* hasOrUnknown(reader, file)
        if (found === 'unknown') {
          notes.push(`could not tell whether ${file} is at the root`)
          // An earlier file that may exist decides, so a later one cannot stand in for it.
          if (chosen === null) break
        } else if (found) {
          if (chosen !== null) {
            notes.push(`${file} is also at the root; ${chosen} was used`)
            continue
          }
          chosen = file
          if ((yield* configParses(reader, file, notes, said)) !== null) lint = file
        }
      }

      const build: DetectedSetup['build'] = [
        { name: 'format', run: 'out=$(gofmt -l .) && test -z "$out"', because: 'go.mod is at the root', tool: 'gofmt' },
        { name: 'vet', run: 'go vet ./...', because: 'go.mod is at the root' },
      ]
      if (lint !== null) build.push({ name: 'lint', run: 'golangci-lint run', because: `${lint} is at the root` })
      build.push({ name: 'test', run: 'go test ./...', because: 'go.mod is at the root' })
      return {
        presence: 'present',
        install: { run: 'go mod download', because: 'go.mod is at the root' },
        build,
        skipped: [],
        notes,
      }
    }),
}

const GRADLE_FILES = ['build.gradle', 'build.gradle.kts'] as const

/**
 * Balanced tags only, which is all this checks: every start tag is closed by an
 * end tag of the same name, in order, and nothing is left open. It is one scan
 * with no pre-pass, so comments, CDATA, processing instructions and a DOCTYPE
 * (internal subset included) are skipped whole by their own end marker, and a
 * quoted attribute value may hold `>`. Entities, attributes and the single root
 * are not checked: a file this accepts may still be invalid XML, and #436's
 * one-time try is what finds it. No XML parser is a dependency of apps/cli.
 */
function xmlTagsBalanced(text: string): boolean {
  const stack: string[] = []
  let opened = false
  let i = 0
  const skipTo = (end: string, from: number): number => {
    const at = text.indexOf(end, from)
    return at === -1 ? -1 : at + end.length
  }
  while (i < text.length) {
    const lt = text.indexOf('<', i)
    if (lt === -1) break
    if (text.startsWith('<!--', lt)) i = skipTo('-->', lt + 4)
    else if (text.startsWith('<![CDATA[', lt)) i = skipTo(']]>', lt + 9)
    else if (text.startsWith('<?', lt)) i = skipTo('?>', lt + 2)
    else if (text.startsWith('<!', lt)) {
      let depth = 0
      let j = lt + 2
      for (; j < text.length; j++) {
        const c = text[j]
        if (c === '[') depth++
        else if (c === ']') depth--
        else if (c === '>' && depth <= 0) break
      }
      i = j < text.length ? j + 1 : -1
    } else {
      const closing = text[lt + 1] === '/'
      const nameAt = lt + (closing ? 2 : 1)
      const m = /^[^\s/>]+/.exec(text.slice(nameAt, nameAt + 200))
      if (m === null) return false
      let j = nameAt + m[0].length
      let quote = ''
      for (; j < text.length; j++) {
        const c = text[j]!
        if (quote !== '') {
          if (c === quote) quote = ''
        } else if (c === '"' || c === "'") quote = c
        else if (c === '>') break
      }
      if (j >= text.length) return false
      if (closing) {
        if (stack.pop() !== m[0]) return false
      } else {
        opened = true
        if (text[j - 1] !== '/') stack.push(m[0])
      }
      i = j + 1
    }
    if (i === -1) return false
  }
  return opened && stack.length === 0
}

/**
 * Maven or Gradle from the build file's existence. pom.xml is read and its tags
 * checked for balance (and nothing more; see xmlTagsBalanced). A Gradle script
 * is neither read nor checked, per the operator's answer on #698: it is a
 * program only Gradle can parse, and #436's one-time try catches a broken one,
 * so this departs from the ticket's "does not parse" edge for Gradle on
 * purpose. Gradle wins when both are present.
 */
const javaDetector: StackDetector = {
  stack: 'Java',
  detect: (reader) =>
    Effect.gen(function* () {
      const notes: string[] = []
      const none = (presence: 'absent' | 'unknown'): StackFinding => ({
        presence,
        install: null,
        build: [],
        skipped: [],
        notes,
      })
      let gradle: string | null = null
      let gradleUnknown: string | null = null
      for (const file of GRADLE_FILES) {
        const found = yield* hasOrUnknown(reader, file)
        if (found === 'unknown') gradleUnknown ??= file
        else if (found && gradle === null) gradle = file
      }
      const pom = yield* hasOrUnknown(reader, 'pom.xml')

      let tool: 'Maven' | 'Gradle'
      let because: string
      if (gradle !== null) {
        tool = 'Gradle'
        because = `${gradle} is at the root`
        if (pom === true) notes.push(`pom.xml is also at the root; ${gradle} was used`)
      } else if (gradleUnknown !== null) {
        // A Gradle file that may exist would decide, so pom.xml cannot stand in for it.
        notes.push(`could not tell whether ${gradleUnknown} is at the root`)
        return pom === true ? { ...none('absent'), presence: 'present' } : none('unknown')
      } else if (pom === 'unknown') {
        notes.push('could not tell whether pom.xml is at the root')
        return none('unknown')
      } else if (pom) {
        tool = 'Maven'
        because = 'pom.xml is at the root'
      } else return none('absent')

      if (tool === 'Maven') {
        const text = yield* readOrNull(reader, 'pom.xml')
        if (text === null) {
          notes.push('pom.xml could not be read')
          return { ...none('absent'), presence: 'present' }
        }
        if (!xmlTagsBalanced(text)) {
          notes.push('pom.xml has unbalanced tags')
          return { ...none('absent'), presence: 'present' }
        }
      }

      const wrapperName = tool === 'Maven' ? 'mvnw' : 'gradlew'
      const wrapper = yield* hasOrUnknown(reader, wrapperName)
      if (wrapper === 'unknown') {
        notes.push(`could not tell whether ${wrapperName} is at the root`)
        return { ...none('absent'), presence: 'present' }
      }
      const cmd = wrapper ? `./${wrapperName}` : tool === 'Maven' ? 'mvn' : 'gradle'
      const java = wrapper ? { tool: 'java' } : {}
      // `test`, never `verify` or `check`: those often run integration tests.
      const build = [
        {
          name: 'test',
          run: tool === 'Maven' ? `${cmd} -B test` : `${cmd} test`,
          because,
          ...java,
        },
      ]
      if (tool === 'Gradle') notes.push(`Gradle has no separate install; ${cmd} test resolves dependencies itself`)
      notes.push(
        `a cold ${tool} build downloads its dependencies first and can exceed a run's default timeout of 15m — set timeout: on the command in the recipe if the trial runs out`,
      )
      return {
        presence: 'present',
        install: tool === 'Maven' ? { run: `${cmd} -B -q dependency:go-offline`, because, ...java } : null,
        build,
        skipped: [],
        notes,
      }
    }),
}

/**
 * Rust from `Cargo.toml` (#697). A package and a workspace get the same
 * commands: from the root they cover every member. `--locked` only when
 * `Cargo.lock` is at the root. `clippy` and `rustfmt` are rustup components that
 * may be missing while `cargo` is present, so their entries name the launcher to
 * probe. Last in DETECTORS, so a napi or Tauri repository keeps Node's commands.
 */
const rustDetector: StackDetector = {
  stack: 'Rust',
  detect: (reader) =>
    Effect.gen(function* () {
      const notes: string[] = []
      const none = (presence: 'absent' | 'unknown' | 'present'): StackFinding => ({
        presence,
        install: null,
        build: [],
        skipped: [],
        notes,
      })
      const manifest = yield* hasOrUnknown(reader, 'Cargo.toml')
      if (manifest === 'unknown') {
        notes.push('could not tell whether a Cargo project is at the root')
        return none('unknown')
      }
      if (!manifest) return none('absent')

      const text = yield* readOrNull(reader, 'Cargo.toml')
      if (text === null) {
        notes.push('Cargo.toml could not be read')
        return none('present')
      }
      try {
        parseToml(text)
      } catch {
        notes.push('Cargo.toml does not parse')
        return none('present')
      }

      const lock = yield* hasOrUnknown(reader, 'Cargo.lock')
      if (lock === 'unknown') {
        notes.push('could not tell whether Cargo.lock is at the root; --locked was left off')
      }
      const locked = lock === true ? ' --locked' : ''
      const because = 'Cargo.toml is at the root'
      notes.push(
        "a cold Cargo build compiles every dependency in each new worktree and can exceed a run's default timeout of 15m — set timeout: on the command in the recipe if the trial runs out",
      )
      return {
        presence: 'present',
        install: { run: `cargo fetch${locked}`, because },
        build: [
          { name: 'format', run: 'cargo fmt --check', because, tool: 'rustfmt' },
          { name: 'lint', run: 'cargo clippy --all-targets -- -D warnings', because, tool: 'cargo-clippy' },
          { name: 'test', run: `cargo test${locked}`, because },
        ],
        skipped: [],
        notes,
      }
    }),
}

export const DETECTORS: readonly StackDetector[] = [
  nodeDetector,
  pythonDetector,
  goDetector,
  javaDetector,
  rustDetector,
]

/**
 * Asks each detector in order, over the same reader. The first stack present
 * supplies `install` and `build`; every later one is only named in a note, so
 * nothing is merged into a command nobody was shown. A stack that could not
 * tell keeps its notes — its "could not tell" is never turned into silence.
 */
export const detectSetupEffect = Effect.fn('setup.detect')(function* (
  reader: SetupReader,
  detectors: readonly StackDetector[] = DETECTORS,
) {
  const findings: { stack: string; found: StackFinding }[] = []
  for (const detector of detectors) findings.push({ stack: detector.stack, found: yield* detector.detect(reader) })

  const first = findings.find((f) => f.found.presence === 'present')
  if (first === undefined) {
    return { install: null, build: [], skipped: [], notes: findings.flatMap((f) => f.found.notes) } as DetectedSetup
  }
  const notes = [...first.found.notes]
  for (const other of findings) {
    if (other === first) continue
    if (other.found.presence === 'present') {
      notes.push(`${other.stack} is also at the root; ${first.stack} was used`)
    } else if (other.found.presence === 'unknown') {
      notes.push(...other.found.notes)
    }
  }
  const { install, build, skipped, others } = first.found
  return { install, build, skipped, ...(others === undefined ? {} : { others }), notes } as DetectedSetup
})
