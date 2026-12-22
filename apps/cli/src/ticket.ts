/**
 * `lingtai ticket list` / `close` / `new` / `edit` — what a person does
 * against a project's own ticket table, once tickets live in the database
 * rather than on GitHub (`#385`, `#380`, `#386`).
 *
 * **Not `lingtai close`.** That command ends a work item on the log — the
 * `end` point runs and the queue stops offering the issue because the log
 * says it is over. This file only changes a row in `tickets`: nothing is
 * appended, no projector is held, and the daemon notices on its next sweep
 * rather than at once.
 *
 * **Not through `projectFilter`.** Its default `clientFor` is
 * `githubClientFor`, which throws with no GitHub App configured — exactly the
 * machine a `db`-ticketed project runs on. The recipe is read with
 * `currentRecipe` directly, the same call `apps/board/src/lib/task.ts` makes
 * for the same question, and no client is ever built.
 */
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { text as readAll } from 'node:stream/consumers'

import { kindLabelOf, kindOf } from '@lingtai/conductor'
import { FieldsChanged, makeDbTickets, type DbTicketsEffects } from '@lingtai/conductor/db-tickets'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import type { ProjectState } from '@lingtai/domain'
import { processTicketSqlEffect } from '@lingtai/event-store'
import { loadProjectsEffect } from '@lingtai/project'
import type { Recipe, ResolvedRecipe } from '@lingtai/recipe'
import { queueOf, ticketSourceOf } from '@lingtai/recipe/settings'
import { Cause, Effect } from 'effect'

import { jsonDocument, jsonErrorDocument, section, symbol, table } from './output.ts'
import { projectPorts } from './pr.ts'

/**
 * A failure of any kind — typed or defect — settled into the sentence a person
 * reads; an interruption passes. What a `try { await … } catch` was: a store
 * failure is a defect here (0101 §6), so `Effect.catch` alone would let a
 * rejected driver past the lines that say *your text is kept at …*.
 */
type Attempt<A> = { ok: true; value: A } | { ok: false; why: string }
const attempt = <A, E>(self: Effect.Effect<A, E>): Effect.Effect<Attempt<A>> =>
  Effect.matchCauseEffect(self, {
    onSuccess: (value) => Effect.succeed<Attempt<A>>({ ok: true, value }),
    onFailure: (cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause as Cause.Cause<never>)
        : Effect.succeed<Attempt<A>>({ ok: false, why: (Cause.squash(cause) as Error).message }),
  })

const asError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

/** `status.ts`'s own `oneLine`, copied rather than exported for one caller. */
function oneLine(text: string, n = 140): string {
  const said = text.replace(/\s+/g, ' ').trim()
  return said.length > n ? `${said.slice(0, n - 1)}…` : said
}

/** What `edit` hands back: the saved text, where it was kept, and how to clean it up once it is no longer needed. */
export interface EditedForm {
  text: string
  path: string
  discard(): Effect.Effect<void>
}

/**
 * How a project's recipe and its ticket store are found — defaulted, and
 * injectable so a test can hand `dbTickets` a `:memory:` SQLite and a literal
 * `ResolvedRecipe` without touching the log or the filesystem.
 *
 * **`env` and `edit` are the seam `ticketNew`/`ticketEdit` open `$EDITOR`
 * through.** 0060 §1 makes a temporary file integration just as much as a
 * spawned process, so `edit` owns both: a unit test fakes it to return a
 * scripted `text` at a fixed `path` and records whether `discard` ran,
 * without touching the filesystem or starting a process.
 */
export interface TicketReading {
  projects?: () => Effect.Effect<ProjectState[]>
  /** Of the registered names, those matching the caller's checkout; `projectPorts.here` by default. A test fakes it so no `git` runs. */
  here?: (names: readonly string[]) => Effect.Effect<readonly string[]>
  recipeFor?: (state: ProjectState) => Effect.Effect<ResolvedRecipe, Error>
  ticketsFor?: (project: string) => Effect.Effect<DbTicketsEffects>
  env?: Record<string, string | undefined>
  edit?: (command: string, initial: string, name: string) => Effect.Effect<EditedForm, Error>
  /** What `--body -` reads; `process.stdin` by default. */
  stdin?: NodeJS.ReadableStream & { isTTY?: boolean }
  /** What `--body-file <path>` reads; `fs.readFile` by default. */
  readFile?: (path: string) => Effect.Effect<string, Error>
}

const defaultReadFile = (path: string): Effect.Effect<string, Error> =>
  Effect.tryPromise({ try: () => readFile(path, 'utf8'), catch: asError })

const defaultTicketsFor = (project: string): Effect.Effect<DbTicketsEffects> =>
  Effect.map(processTicketSqlEffect(), (sql) => makeDbTickets(sql, project))

const defaultHere = (names: readonly string[]): Effect.Effect<readonly string[]> => projectPorts.here(names)
const defaultProjects = (): Effect.Effect<ProjectState[]> => loadProjectsEffect()
const defaultRecipeFor = (state: ProjectState): Effect.Effect<ResolvedRecipe, Error> => currentRecipeEffect(state)

/** The first non-blank of `$VISUAL` and `$EDITOR` — the house rule (`restart.ts`'s `$USER`), never a guessed default like `vi`. */
function editorCommand(env: Record<string, string | undefined>): string | null {
  const visual = env['VISUAL']
  if (visual && visual.trim() !== '') return visual
  const editor = env['EDITOR']
  if (editor && editor.trim() !== '') return editor
  return null
}

/**
 * Opens `command` on a fresh temporary file holding `initial`, waits for it
 * to exit, and reads the file back. Through `sh -c`, so `$EDITOR` carrying
 * its own arguments (`code -w`, `emacsclient -t`) still runs.
 *
 * Not unit-tested, by design (0060 §1) — `unit/ticket.test.ts` injects `edit`
 * instead.
 */
const defaultEdit = (command: string, initial: string, name: string): Effect.Effect<EditedForm, Error> =>
  Effect.gen(function* () {
    const dir = yield* Effect.tryPromise({
      try: () => mkdtemp(path.join(os.tmpdir(), 'lingtai-ticket-')),
      catch: asError,
    })
    const filePath = path.join(dir, `${name}.md`)
    yield* Effect.tryPromise({ try: () => writeFile(filePath, initial, 'utf8'), catch: asError })
    const result = yield* Effect.sync(() =>
      spawnSync('sh', ['-c', `${command} "$1"`, 'lingtai-editor', filePath], { stdio: 'inherit' }),
    )
    if (result.status !== 0) {
      return yield* Effect.fail(
        new Error(`the editor exited with status ${result.status ?? result.signal} — your text is kept at ${filePath}`),
      )
    }
    const text = yield* Effect.tryPromise({ try: () => readFile(filePath, 'utf8'), catch: asError })
    return {
      text,
      path: filePath,
      discard: () => Effect.promise(() => rm(dir, { recursive: true, force: true })),
    }
  })

/** Why a ticket verb could not start: a stable `code` for `--json`, and the sentence a person reads. */
export interface TicketRefusal {
  code:
    | 'no-project'
    | 'store-unreadable'
    | 'no-projects'
    | 'ambiguous-project'
    | 'recipe-unreadable'
    | 'tickets-on-github'
  message: string
}

type Picked<T> = { ok: true; value: T } | ({ ok: false } & TicketRefusal)

/**
 * The one project this call is about: `--project` named, else the only one
 * registered, else the one the caller's checkout is. Anything else is refused
 * rather than guessed — `close <n>` against the wrong project closes a
 * different ticket carrying the same number. A checkout match is not a guess;
 * none, or two, still are.
 */
const findProject = (
  named: string | undefined,
  projects: () => Effect.Effect<ProjectState[]>,
  here: (names: readonly string[]) => Effect.Effect<readonly string[]>,
): Effect.Effect<Picked<ProjectState>> =>
  Effect.gen(function* () {
    const all = yield* projects()
    if (named !== undefined) {
      const found = all.find((p) => p.project === named)
      if (!found) {
        return {
          ok: false as const,
          code: 'no-project' as const,
          message: `no project named "${named}" — run lingtai add <owner>/<repo> first`,
        }
      }
      return { ok: true as const, value: found }
    }
    if (all.length === 0) {
      return {
        ok: false as const,
        code: 'no-projects' as const,
        message: 'no projects registered — run lingtai add <owner>/<repo>',
      }
    }
    if (all.length === 1) return { ok: true as const, value: all[0]! }
    const names = all.flatMap((p) => p.project ?? [])
    const matched = yield* here(names)
    if (matched.length === 1) {
      const found = all.find((p) => p.project === matched[0])
      if (found) return { ok: true as const, value: found }
    }
    return {
      ok: false as const,
      code: 'ambiguous-project' as const,
      message: `more than one project is registered (${(matched.length > 1 ? matched : names).join(', ')}) — say which with --project <p>`,
    }
  })

/**
 * Refuses by name, before any store is opened, a project whose tickets are
 * not Lingtai's own. `dbTickets` creates its tables on first use, so asking
 * it anything on a `github` project would leave behind empty `tickets` and
 * `ticket_comments` tables for no reason — this check runs first so that
 * never happens.
 */
const findDbRecipe = (
  project: ProjectState,
  recipeFor: (state: ProjectState) => Effect.Effect<ResolvedRecipe, Error>,
): Effect.Effect<Picked<Recipe>> =>
  Effect.gen(function* () {
    const read = yield* attempt(recipeFor(project))
    if (!read.ok) return { ok: false as const, code: 'recipe-unreadable' as const, message: read.why }
    const resolved = read.value
    if (ticketSourceOf(resolved.recipe) !== 'db') {
      return {
        ok: false as const,
        code: 'tickets-on-github' as const,
        message: `${project.project}'s tickets are on GitHub (${project.owner}/${project.project}) — gh issue list reads them, not lingtai ticket`,
      }
    }
    return { ok: true as const, value: resolved.recipe }
  })

/** A refusal is a failure, so it carries the ✗ (0121 §2). */
function refuse(log: (line: string) => void, why: TicketRefusal | string): void {
  log(`${symbol.fail()} ${typeof why === 'string' ? why : why.message}`)
}

const pickProject = (
  named: string | undefined,
  projects: () => Effect.Effect<ProjectState[]>,
  here: (names: readonly string[]) => Effect.Effect<readonly string[]>,
  log: (line: string) => void,
): Effect.Effect<ProjectState | null> =>
  Effect.gen(function* () {
    const picked = yield* findProject(named, projects, here)
    if (picked.ok) return picked.value
    refuse(log, picked)
    return null
  })

const resolveDbRecipe = (
  project: ProjectState,
  recipeFor: (state: ProjectState) => Effect.Effect<ResolvedRecipe, Error>,
  log: (line: string) => void,
): Effect.Effect<Recipe | null> =>
  Effect.gen(function* () {
    const found = yield* findDbRecipe(project, recipeFor)
    if (found.ok) return found.value
    refuse(log, found)
    return null
  })

export interface TicketListOptions {
  project?: string
  all?: boolean
  /** One document on `log` instead of the table (0121 §5). */
  json?: boolean
  /** The terminal's width, for `table`; `undefined` is a redirected stream. */
  columns?: number | undefined
}

/** One ticket as the listing holds it: the facts, before either rendering chooses what to show. */
export interface ListedTicket {
  number: number
  kind: string | null
  /** The kind's own label as the ticket spells it, so the text does not repeat it among the others. */
  kindLabel: string | null
  title: string
  state: 'open' | 'closed'
  labels: string[]
  /** The open blockers, ascending — the rule the queue uses. */
  blockedBy: number[]
}

export interface TicketListing {
  project: string
  all: boolean
  tickets: ListedTicket[]
}

export type TicketListRead = { ok: true; listing: TicketListing } | ({ ok: false } & TicketRefusal)

/** Reads the listing; the two renderings below are pure over it. */
export const readTicketListing = (
  options: TicketListOptions = {},
  reading: TicketReading = {},
): Effect.Effect<TicketListRead> =>
  Effect.gen(function* () {
    const projects = reading.projects ?? defaultProjects
    const here = reading.here ?? defaultHere
    const recipeFor = reading.recipeFor ?? defaultRecipeFor
    const ticketsFor = reading.ticketsFor ?? defaultTicketsFor

    const project = yield* findProject(options.project, projects, here)
    if (!project.ok) return project
    const name = project.value.project!

    const recipe = yield* findDbRecipe(project.value, recipeFor)
    if (!recipe.ok) return recipe

    const kinds = queueOf(recipe.value).kinds
    const tickets = yield* ticketsFor(name)
    const issues = options.all
      ? [...(yield* tickets.listIssuesSince(new Date(0)))].sort((a, b) => a.number - b.number)
      : yield* tickets.listOpenIssues()

    // Only a ticket the store counts as blocked is asked for its links, so a
    // list with none makes no extra query. A failed read fails the listing
    // rather than showing `[]` (a null is not a zero).
    const listed = yield* attempt(
      Effect.forEach(issues, (t) =>
        Effect.gen(function* () {
          const open =
            (t.dependencies?.blockedBy ?? 0) > 0
              ? (yield* tickets.listBlockedBy(t.number)).filter((l) => l.state === 'open').map((l) => l.number)
              : []
          const matched = kindLabelOf(t, kinds)
          return {
            number: t.number,
            kind: kindOf(t, kinds) ?? null,
            kindLabel: matched?.label.name ?? null,
            title: t.title,
            state: t.state === 'closed' ? ('closed' as const) : ('open' as const),
            labels: t.labels.map((l) => l.name),
            blockedBy: open.sort((a, b) => a - b),
          }
        }),
      ),
    )
    if (!listed.ok) return { ok: false, code: 'store-unreadable', message: listed.why }
    return { ok: true, listing: { project: name, all: options.all === true, tickets: listed.value } }
  })

/** The heading and a table; the empty case stays one line (0121 §1). */
export function renderTicketList(listing: TicketListing, options: { columns?: number | undefined } = {}): string[] {
  const { project, all, tickets } = listing
  if (tickets.length === 0) return [all ? `no tickets for ${project}` : `no open tickets for ${project}`]
  const rows = tickets.map((t) => {
    // Every label except the one `kindOf` matched — matched by `kindLabelOf`'s
    // own rule, so a label differing only in case or whitespace is not shown
    // twice (`discover.ts:102-105`).
    const others = t.labels.filter((n) => n !== t.kindLabel)
    const blocked = t.blockedBy.length > 0 ? [`blocked by ${t.blockedBy.map((n) => `#${n}`).join(', ')}`] : []
    const tags = [...(t.state === 'closed' ? ['closed'] : []), ...blocked, ...others].map((s) => `[${s}]`).join(' ')
    return [`#${t.number}`, t.kind ?? '—', oneLine(t.title) + (tags ? `  ${tags}` : '')]
  })
  // The table is drawn inside a section, which indents it two columns: the width it may take is the terminal's less those.
  const columns = options.columns === undefined ? undefined : Math.max(0, options.columns - 2)
  return section(project, table(['ID', 'KIND', 'TITLE'], rows, { columns })).split('\n')
}

/** The `--json` body: the full title, every label, and the kind or `null` (0121 §4, §5). */
export function ticketListJson(listing: TicketListing): Record<string, unknown> {
  return {
    project: listing.project,
    all: listing.all,
    tickets: listing.tickets.map((t) => ({
      number: t.number,
      kind: t.kind,
      title: t.title,
      state: t.state,
      labels: t.labels,
      blockedBy: t.blockedBy,
    })),
  }
}

export const ticketList = (
  options: TicketListOptions = {},
  log: (line: string) => void = console.log,
  reading: TicketReading = {},
): Effect.Effect<number> =>
  Effect.gen(function* () {
    const read = yield* readTicketListing(options, reading)
    if (!read.ok) {
      if (options.json) log(jsonErrorDocument('ticket list', read.code, read.message))
      else refuse(log, read)
      return 1
    }
    if (options.json) log(jsonDocument('ticket list', ticketListJson(read.listing)))
    else for (const line of renderTicketList(read.listing, { columns: options.columns })) log(line)
    return 0
  })

export interface TicketCloseOptions {
  project?: string
  issue: number
}

export const ticketClose = (
  options: TicketCloseOptions,
  log: (line: string) => void = console.log,
  reading: TicketReading = {},
): Effect.Effect<number> =>
  Effect.gen(function* () {
    const projects = reading.projects ?? defaultProjects
    const here = reading.here ?? defaultHere
    const recipeFor = reading.recipeFor ?? defaultRecipeFor
    const ticketsFor = reading.ticketsFor ?? defaultTicketsFor

    const project = yield* pickProject(options.project, projects, here, log)
    if (!project) return 1
    const name = project.project!

    const recipe = yield* resolveDbRecipe(project, recipeFor, log)
    if (!recipe) return 1

    const tickets = yield* ticketsFor(name)
    const got = yield* attempt(tickets.getIssue(options.issue))
    if (!got.ok) {
      refuse(log, got.why)
      return 1
    }
    const ticket = got.value
    // A second close reads as a first one otherwise — `closeIssue` on an
    // already-closed row succeeds silently (`db-tickets.ts`'s `UPDATE … RETURNING`).
    if (ticket.state === 'closed') {
      log(`#${ticket.number} is already closed`)
      return 0
    }
    // Not caught, as before: a failure here reaches the handler (message, exit 1).
    yield* Effect.orDie(tickets.closeIssue(options.issue))
    log(`${symbol.pass()} closed #${ticket.number}  ${ticket.title}`)
    return 0
  })

/** The fields a person can change through the form — never the number or the state, which the store owns. */
export interface TicketFormFields {
  title: string
  labels: readonly string[]
  /** Ascending and unique. */
  blockedBy: readonly number[]
  body: string
}

export type ParsedTicketForm = { ok: true; form: TicketFormFields } | { ok: false; why: string }

/**
 * `renderTicketForm` and `parseTicketForm` must round-trip:
 * `parseTicketForm(renderTicketForm(t))` equals `{ ok: true, form: t }` for a
 * `t` whose title has no surrounding whitespace and does not start `#!` or
 * `labels:` or `blocked by:`, whose labels contain no comma, whose `blockedBy` is
 * ascending and unique, and whose body has no trailing
 * whitespace (`unit/ticket.test.ts` holds this). Breaking it means every
 * `edit` rewrites the ticket even when the person touched nothing.
 *
 * `instructions` are whole lines, each already carrying its own leading
 * `#!` — `renderTicketForm` does not add the marker, so a caller writes
 * `#! …` once rather than this function inventing the convention a second
 * time. `parseTicketForm` drops any header line starting `#!` wherever it
 * falls, which is how they survive being handed back unread.
 */
export function renderTicketForm(form: TicketFormFields, instructions: readonly string[] = []): string {
  const labelsLine = `labels: ${form.labels.join(', ')}`
  const blockedLine = `blocked by: ${form.blockedBy.join(', ')}`
  return [form.title, labelsLine, blockedLine, ...instructions, '', form.body].join('\n')
}

/**
 * The header is everything before the first blank line; the body is
 * everything after it, `trimEnd()`ed. `#!` lines are dropped from the header
 * wherever they fall, except line 0 — never recognised in the body, because
 * the first blank line has already ended the header by the time one could
 * appear there.
 *
 * **The first nonblank line is the title slot when it is not `labels:` or
 * `#!`.** This accepts blank lines pasted before a title while retaining the
 * empty title in `new`'s initial form. The `#!` filter below runs only over
 * the header lines after the title. Were it run over the title too, a typed
 * title starting `#!` would be dropped and the rendered
 * `labels:` line would be promoted into the title slot — the labels silently
 * come back empty and the real text is gone the moment the caller discards
 * the file (#386 round 4). Refusing a line 0 starting `labels:` guards the
 * same failure from the other direction: delete the empty line above
 * `labels:` in `new`'s form and that line becomes the title, just as
 * silently. Both are refused by name instead.
 *
 * **Emptiness is not this function's refusal.** An empty title parses fine —
 * `form.title === ''` — because the caller compares the parsed form against
 * the ticket's unedited form to decide "no change" before it decides "no
 * title": reducing the empty-title case in here would make that comparison
 * collapse two different saves (same blank title, different body) into one,
 * discarding whichever body the first comparison looked at. The other ways
 * this returns `ok: false` are the title slot reading as an instruction or a labels
 * line, and a header line below it that is neither the title, the optional
 * `labels:` line, nor dropped as an instruction — text that belongs in the
 * body but landed above the blank line instead.
 */
export function parseTicketForm(text: string): ParsedTicketForm {
  const rawLines = text.split('\n')
  const firstContent = rawLines.findIndex((line) => line.trim() !== '')
  const firstLine = rawLines[firstContent]
  // Keep the blank title slot when the next line is a form field or an
  // instruction; otherwise discard blank lines pasted before a real title.
  const lines =
    firstContent > 0 &&
    firstLine !== undefined &&
    !firstLine.startsWith('labels:') &&
    !firstLine.startsWith('blocked by:') &&
    !firstLine.startsWith('#!')
      ? rawLines.slice(firstContent)
      : rawLines
  // Search after the title slot, so an intentionally blank title does not
  // become the separator and move labels: into the body.
  const blankAt = lines.indexOf('', 1)
  const headerLines = blankAt === -1 ? lines : lines.slice(0, blankAt)
  const bodyLines = blankAt === -1 ? [] : lines.slice(blankAt + 1)

  const titleLine = headerLines[0] ?? ''
  if (titleLine.startsWith('#!')) {
    return { ok: false, why: `the first line is the title, and a title starting #! reads as an instruction` }
  }
  if (titleLine.startsWith('labels:')) {
    return { ok: false, why: `the first line is the title, and a title starting labels: reads as the labels line` }
  }
  if (titleLine.startsWith('blocked by:')) {
    return {
      ok: false,
      why: `the first line is the title, and a title starting blocked by: reads as the blocked by line`,
    }
  }
  const title = titleLine.trim()
  const rest = headerLines.slice(1).filter((l) => !l.startsWith('#!'))

  let labels: readonly string[] = []
  let afterLabels = rest
  if (rest[0]?.startsWith('labels:')) {
    labels = splitLabels(rest[0].slice('labels:'.length))
    afterLabels = rest.slice(1)
  }
  let blockedBy: readonly number[] = []
  let afterBlocked = afterLabels
  if (afterLabels[0]?.startsWith('blocked by:')) {
    const split = splitBlockers(afterLabels[0].slice('blocked by:'.length))
    if (!split.ok) return { ok: false, why: split.why }
    blockedBy = split.numbers
    afterBlocked = afterLabels.slice(1)
  }
  if (afterBlocked.length > 0) {
    return {
      ok: false,
      why: `a line in the header is neither the title, labels: nor blocked by: — ${JSON.stringify(afterBlocked[0])}`,
    }
  }

  return { ok: true, form: { title, labels, blockedBy, body: bodyLines.join('\n').trimEnd() } }
}

/** A comma-separated labels value as the form reads it; `--label` uses the same rule. */
export function splitLabels(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
}

/**
 * A comma-separated ticket-number list as the form and `--blocked-by` read it:
 * an optional `#` before each, positive integers only, ascending and unique.
 */
export function splitBlockers(value: string): { ok: true; numbers: number[] } | { ok: false; why: string } {
  const numbers = new Set<number>()
  for (const item of value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')) {
    const digits = item.startsWith('#') ? item.slice(1) : item
    if (!/^[1-9][0-9]*$/.test(digits) || !Number.isSafeInteger(Number(digits))) {
      return { ok: false, why: `blocked by: ${JSON.stringify(item)} is not a ticket number` }
    }
    numbers.add(Number(digits))
  }
  return { ok: true, numbers: [...numbers].sort((a, b) => a - b) }
}

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i])
}

function sameLabels(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((l, i) => l === b[i])
}

function formsEqual(a: TicketFormFields, b: TicketFormFields): boolean {
  return (
    a.title === b.title && a.body === b.body && sameLabels(a.labels, b.labels) && sameNumbers(a.blockedBy, b.blockedBy)
  )
}

/**
 * A ticket's own fields, normalised the same way a saved form is —
 * `parseTicketForm(renderTicketForm(…))`'s `trimEnd()` on the body — so that
 * comparing against what the editor hands back never reads a stored row's
 * trailing whitespace as a change nobody made.
 */
function formFromTicket(
  ticket: {
    title: string
    labels: readonly { name: string }[]
    body: string
  },
  blockedBy: readonly number[],
): TicketFormFields {
  const raw: TicketFormFields = {
    title: ticket.title,
    labels: ticket.labels.map((l) => l.name),
    blockedBy,
    body: ticket.body,
  }
  const parsed = parseTicketForm(renderTicketForm(raw))
  return parsed.ok ? parsed.form : raw
}

/**
 * Whether `ticket`'s title and labels survive `renderTicketForm` /
 * `parseTicketForm` unchanged — the round-trip property's own precondition,
 * stated above. When they do not — a title starting `#!`, a title carrying a
 * newline, a label containing a comma — the form `ticketEdit` would render
 * shows the person something other than the ticket's real title or labels,
 * and `formFromTicket`'s fallback to `raw` only covers `parse` returning
 * `ok: false`, never a title or labels that parsed fine but changed. Saving
 * that degraded form still matches `expected`'s `WHERE` clause in
 * `updateFields` below — `expected` is the untouched row, not the form, so
 * the UPDATE would commit the degraded title or labels silently (#386 round
 * 3). `ticketEdit` must refuse before opening the editor on one of these,
 * rather than let that save land.
 */
function titleAndLabelsRoundTrip(ticket: { title: string; labels: readonly { name: string }[] }): string | null {
  const raw: TicketFormFields = {
    title: ticket.title,
    labels: ticket.labels.map((l) => l.name),
    blockedBy: [],
    body: '',
  }
  const parsed = parseTicketForm(renderTicketForm(raw))
  if (!parsed.ok) return parsed.why
  if (parsed.form.title !== raw.title) return `its title would not come back unchanged from this form`
  if (!sameLabels(parsed.form.labels, raw.labels)) return `its labels would not come back unchanged from this form`
  return null
}

/** The first number in `numbers` that is no ticket here, as the sentence a refusal says; `null` when all exist. */
const firstMissing = (tickets: DbTicketsEffects, numbers: readonly number[]): Effect.Effect<string | null> =>
  Effect.gen(function* () {
    for (const n of numbers) {
      const got = yield* attempt(tickets.getIssue(n))
      if (!got.ok) return got.why
    }
    return null
  })

/** Links `issue` to each blocker in turn; stops at the first refusal. `landed` is every link written before it. */
const linkAll = (
  tickets: DbTicketsEffects,
  issue: number,
  blockers: readonly number[],
): Effect.Effect<{ why: string; landed: number[] } | null> =>
  Effect.gen(function* () {
    const landed: number[] = []
    for (const b of blockers) {
      const added = yield* attempt(tickets.addBlockedBy(issue, b))
      if (!added.ok) return { why: added.why, landed }
      landed.push(b)
    }
    return null
  })

/** What a refused `linkAll` says about the links: which landed and which did not. */
const linkState = (issue: number, blockers: readonly number[], landed: readonly number[]): string =>
  landed.length === 0
    ? `#${issue} exists without its blocked by links`
    : `#${issue} is blocked by ${landed.map((n) => `#${n}`).join(', ')} but not ${blockers
        .filter((n) => !landed.includes(n))
        .map((n) => `#${n}`)
        .join(', ')}`

export interface TicketNewOptions {
  project?: string
  title?: string
  /** Raw, comma-separated. */
  label?: string
  /** Raw, comma-separated ticket numbers. */
  blockedBy?: string
  /** The body, or `-` for stdin. */
  body?: string
}

/** `ticket new` from flags: no editor, no form file. Returns the exit code. */
const newFromFlags = (
  options: TicketNewOptions,
  log: (line: string) => void,
  reading: TicketReading,
): Effect.Effect<number> =>
  Effect.gen(function* () {
    const projects = reading.projects ?? defaultProjects
    const here = reading.here ?? defaultHere
    const recipeFor = reading.recipeFor ?? defaultRecipeFor
    const ticketsFor = reading.ticketsFor ?? defaultTicketsFor
    const stdin = reading.stdin ?? process.stdin

    if (options.title === undefined) {
      const stray =
        options.label !== undefined ? '--label' : options.blockedBy !== undefined ? '--blocked-by' : '--body'
      refuse(log, `${stray} needs --title; without it the editor opens and these flags would be dropped`)
      return 1
    }
    const title = options.title.trim()
    if (title === '') {
      refuse(log, 'a ticket needs a title')
      return 1
    }
    const labels = splitLabels(options.label ?? '')
    const unreadable = titleAndLabelsRoundTrip({ title, labels: labels.map((name) => ({ name })) })
    if (unreadable !== null) {
      refuse(log, `${unreadable} — ticket edit could not read it back`)
      return 1
    }

    const blockers = splitBlockers(options.blockedBy ?? '')
    if (!blockers.ok) {
      refuse(log, blockers.why)
      return 1
    }

    const project = yield* pickProject(options.project, projects, here, log)
    if (!project) return 1
    const name = project.project!
    const recipe = yield* resolveDbRecipe(project, recipeFor, log)
    if (!recipe) return 1
    const kinds = queueOf(recipe).kinds

    let body = options.body ?? ''
    if (options.body === '-') {
      if (stdin.isTTY) {
        refuse(log, '--body - reads stdin — pipe the body in')
        return 1
      }
      const read = yield* Effect.tryPromise({ try: () => readAll(stdin), catch: (err) => err }).pipe(
        Effect.map((t) => ({ ok: true as const, t })),
        Effect.catch((err) => Effect.succeed({ ok: false as const, why: (err as Error).message })),
      )
      if (!read.ok) {
        refuse(log, `could not read the body from stdin (--body -) — ${read.why}`)
        return 1
      }
      body = read.t
    }

    const opened = yield* attempt(ticketsFor(name))
    if (!opened.ok) {
      refuse(log, opened.why)
      return 1
    }
    const tickets = opened.value
    const missing = yield* firstMissing(tickets, blockers.numbers)
    if (missing !== null) {
      refuse(log, missing)
      return 1
    }
    const made = yield* attempt(tickets.createIssue({ title, body: body.trimEnd(), labels }))
    if (!made.ok) {
      refuse(log, made.why)
      return 1
    }
    const created = made.value
    log(`${symbol.pass()} created #${created.number}  ${created.title}`)
    const linked = yield* linkAll(tickets, created.number, blockers.numbers)
    if (linked !== null) {
      refuse(log, `${linked.why} — ${linkState(created.number, blockers.numbers, linked.landed)}`)
      return 1
    }
    if (kindOf(created, kinds) === null) {
      log(`#${created.number} carries no kind label — the queue will not take it`)
    }
    return 0
  })

export const ticketNew = (
  options: TicketNewOptions = {},
  log: (line: string) => void = console.log,
  reading: TicketReading = {},
): Effect.Effect<number> =>
  options.title !== undefined ||
  options.label !== undefined ||
  options.blockedBy !== undefined ||
  options.body !== undefined
    ? newFromFlags(options, log, reading)
    : newFromEditor(options, log, reading)

/** `ticket new` with no flags: the editor opens on a form. Returns the exit code. */
const newFromEditor = (
  options: TicketNewOptions,
  log: (line: string) => void,
  reading: TicketReading,
): Effect.Effect<number> =>
  Effect.gen(function* () {
    const projects = reading.projects ?? defaultProjects
    const here = reading.here ?? defaultHere
    const recipeFor = reading.recipeFor ?? defaultRecipeFor
    const ticketsFor = reading.ticketsFor ?? defaultTicketsFor
    const env = reading.env ?? process.env
    const edit = reading.edit ?? defaultEdit

    const command = editorCommand(env)
    if (!command) {
      refuse(log, 'no editor to open — set $VISUAL or $EDITOR')
      return 1
    }

    const project = yield* pickProject(options.project, projects, here, log)
    if (!project) return 1
    const name = project.project!

    const recipe = yield* resolveDbRecipe(project, recipeFor, log)
    if (!recipe) return 1

    const kinds = queueOf(recipe).kinds
    const empty: TicketFormFields = { title: '', labels: [], blockedBy: [], body: '' }
    const instructions = [
      `#! kinds: ${kinds.join(', ')} — one belongs in labels:, or the queue never sees this ticket`,
      '#! blocked by: takes ticket numbers, e.g. 3, 5 — this ticket waits until they close',
    ]
    const rendered = renderTicketForm(empty, instructions)

    const opened = yield* attempt(edit(command, rendered, `${name}-new`))
    if (!opened.ok) {
      refuse(log, opened.why)
      return 1
    }
    const edited = opened.value

    const after = parseTicketForm(edited.text)
    if (!after.ok) {
      refuse(log, `${after.why} — your text is kept at ${edited.path}`)
      return 1
    }
    if (formsEqual(empty, after.form)) {
      // Not discarded: an editor that does not block (`spawnSync` returning
      // before the person has actually finished, #386 round 2) would have this
      // CLI delete the directory the person is still typing into. Only a
      // write that actually landed earns the discard.
      log(`no change — nothing written, your text is kept at ${edited.path}`)
      return 0
    }
    if (after.form.title === '') {
      refuse(log, `a ticket needs a title — your text is kept at ${edited.path}`)
      return 1
    }

    const store = yield* attempt(ticketsFor(name))
    if (!store.ok) {
      refuse(log, `${store.why} — your text is kept at ${edited.path}`)
      return 1
    }
    const tickets = store.value
    const missing = yield* firstMissing(tickets, after.form.blockedBy)
    if (missing !== null) {
      refuse(log, `${missing} — your text is kept at ${edited.path}`)
      return 1
    }
    const made = yield* attempt(
      tickets.createIssue({ title: after.form.title, body: after.form.body, labels: after.form.labels }),
    )
    if (!made.ok) {
      refuse(log, `${made.why} — your text is kept at ${edited.path}`)
      return 1
    }
    const created = made.value
    log(`${symbol.pass()} created #${created.number}  ${created.title}`)
    const linked = yield* linkAll(tickets, created.number, after.form.blockedBy)
    if (linked !== null) {
      refuse(
        log,
        `${linked.why} — ${linkState(created.number, after.form.blockedBy, linked.landed)}; your text is kept at ${edited.path}`,
      )
      return 1
    }
    yield* edited.discard()
    if (kindOf(created, kinds) === null) {
      log(`#${created.number} carries no kind label — the queue will not take it`)
    }
    return 0
  })

export interface TicketEditOptions {
  project?: string
  issue: number
  /** The flag form — any of these means no editor. */
  title?: string
  append?: string
  bodyFile?: string
}

/** The flag form of `ticket edit`: no editor, no form, no links — the title and the body, through `updateFields`' guard. */
const ticketEditFromFlags = (
  options: TicketEditOptions,
  log: (line: string) => void,
  reading: TicketReading,
): Effect.Effect<number> =>
  Effect.gen(function* () {
    const projects = reading.projects ?? defaultProjects
    const here = reading.here ?? defaultHere
    const recipeFor = reading.recipeFor ?? defaultRecipeFor
    const ticketsFor = reading.ticketsFor ?? defaultTicketsFor
    const stdin = reading.stdin ?? process.stdin
    const readFileOf = reading.readFile ?? defaultReadFile

    if (options.append !== undefined && options.bodyFile !== undefined) {
      refuse(log, '--append and --body-file both claim the body — give one')
      return 1
    }
    const project = yield* pickProject(options.project, projects, here, log)
    if (!project) return 1
    const name = project.project!
    const recipe = yield* resolveDbRecipe(project, recipeFor, log)
    if (!recipe) return 1

    const title = options.title?.trim()
    if (title === '') {
      refuse(log, 'a ticket needs a title')
      return 1
    }
    const appended = options.append?.trim()
    if (appended === '') {
      refuse(log, '--append needs some text')
      return 1
    }

    let replacement: string | undefined
    if (options.bodyFile === '-') {
      if (stdin.isTTY) {
        refuse(log, '--body-file - reads stdin — pipe the body in')
        return 1
      }
      const read = yield* Effect.tryPromise({ try: () => readAll(stdin), catch: (err) => err }).pipe(
        Effect.map((t) => ({ ok: true as const, t })),
        Effect.catch((err) => Effect.succeed({ ok: false as const, why: (err as Error).message })),
      )
      if (!read.ok) {
        refuse(log, `could not read the body from stdin (--body-file -) — ${read.why}`)
        return 1
      }
      replacement = read.t.trimEnd()
    } else if (options.bodyFile !== undefined) {
      const read = yield* attempt(readFileOf(options.bodyFile))
      if (!read.ok) {
        refuse(log, `could not read --body-file ${options.bodyFile} — ${read.why}`)
        return 1
      }
      replacement = read.value.trimEnd()
    }

    const tickets = yield* ticketsFor(name)
    const got = yield* attempt(tickets.getIssue(options.issue))
    if (!got.ok) {
      refuse(log, got.why)
      return 1
    }
    const ticket = got.value

    const body =
      appended !== undefined
        ? ticket.body.trimEnd() === ''
          ? appended
          : `${ticket.body.trimEnd()}\n\n${appended}`
        : (replacement ?? ticket.body)
    const next = { title: title ?? ticket.title, labels: ticket.labels.map((l) => l.name), body }
    if (next.title === ticket.title && next.body === ticket.body) {
      log('no change — nothing written')
      return 0
    }
    const changed: string[] = []
    if (next.title !== ticket.title) changed.push('title')
    if (next.body !== ticket.body) changed.push('body')

    const expected = { title: ticket.title, labels: ticket.labels.map((l) => l.name), body: ticket.body }
    const written = yield* tickets.updateFields(options.issue, expected, next).pipe(
      Effect.map(() => ({ ok: true as const })),
      Effect.catch((err) =>
        Effect.succeed({
          ok: false as const,
          why: err instanceof FieldsChanged ? `#${err.issue} changed since it was read` : err.message,
        }),
      ),
      Effect.catchDefect((d) => Effect.succeed({ ok: false as const, why: asError(d).message })),
    )
    if (!written.ok) {
      refuse(log, written.why)
      return 1
    }
    log(`${symbol.pass()} updated #${ticket.number} — ${changed.join(', ')}`)
    return 0
  })

export const ticketEdit = (
  options: TicketEditOptions,
  log: (line: string) => void = console.log,
  reading: TicketReading = {},
): Effect.Effect<number> =>
  Effect.gen(function* () {
    const projects = reading.projects ?? defaultProjects
    const here = reading.here ?? defaultHere
    const recipeFor = reading.recipeFor ?? defaultRecipeFor
    const ticketsFor = reading.ticketsFor ?? defaultTicketsFor
    const env = reading.env ?? process.env
    const edit = reading.edit ?? defaultEdit

    if (options.title !== undefined || options.append !== undefined || options.bodyFile !== undefined) {
      return yield* ticketEditFromFlags(options, log, reading)
    }

    const command = editorCommand(env)
    if (!command) {
      refuse(log, 'no editor to open — set $VISUAL or $EDITOR')
      return 1
    }

    const project = yield* pickProject(options.project, projects, here, log)
    if (!project) return 1
    const name = project.project!

    const recipe = yield* resolveDbRecipe(project, recipeFor, log)
    if (!recipe) return 1

    const tickets = yield* ticketsFor(name)
    const got = yield* attempt(tickets.getIssue(options.issue))
    if (!got.ok) {
      refuse(log, got.why)
      return 1
    }
    const ticket = got.value

    const roundTripIssue = titleAndLabelsRoundTrip(ticket)
    if (roundTripIssue) {
      refuse(log, `#${ticket.number} — ${roundTripIssue}, so lingtai ticket edit refuses to open it`)
      return 1
    }

    const links = yield* attempt(tickets.listBlockedBy(options.issue))
    if (!links.ok) {
      refuse(log, links.why)
      return 1
    }
    const original = formFromTicket(
      ticket,
      links.value.map((l) => l.number),
    )
    const rendered = renderTicketForm(original)

    const opened = yield* attempt(edit(command, rendered, `${name}-${ticket.number}`))
    if (!opened.ok) {
      refuse(log, opened.why)
      return 1
    }
    const edited = opened.value

    const after = parseTicketForm(edited.text)
    if (!after.ok) {
      refuse(log, `${after.why} — your text is kept at ${edited.path}`)
      return 1
    }
    if (formsEqual(original, after.form)) {
      // Not discarded — see the matching comment in `ticketNew`.
      log(`no change — nothing written, your text is kept at ${edited.path}`)
      return 0
    }
    if (after.form.title === '') {
      refuse(log, `a ticket needs a title — your text is kept at ${edited.path}`)
      return 1
    }

    // What the CLI can predict is refused before the first write, so the
    // common mistake leaves nothing half done.
    const wanted = new Set(after.form.blockedBy)
    const had = new Set(original.blockedBy)
    const toAdd = after.form.blockedBy.filter((n) => !had.has(n))
    const toRemove = original.blockedBy.filter((n) => !wanted.has(n))
    if (toAdd.includes(ticket.number)) {
      refuse(log, `#${ticket.number} cannot block itself — your text is kept at ${edited.path}`)
      return 1
    }
    const missing = yield* firstMissing(tickets, toAdd)
    if (missing !== null) {
      refuse(log, `${missing} — your text is kept at ${edited.path}`)
      return 1
    }

    const changed: string[] = []
    if (after.form.title !== original.title) changed.push('title')
    if (!sameLabels(original.labels, after.form.labels)) changed.push('labels')
    if (after.form.body !== original.body) changed.push('body')
    const fieldsChanged = changed.length > 0

    // The row this form was opened against may have moved while the editor had
    // it open — a second `edit` on the same ticket, saved first. `updateFields`
    // writes only if the row still holds exactly what `ticket` read, so the
    // check and the write are one statement and nothing can land in between.
    const expected = { title: ticket.title, labels: ticket.labels.map((l) => l.name), body: ticket.body }
    if (fieldsChanged) {
      const written = yield* attempt(
        tickets.updateFields(options.issue, expected, {
          title: after.form.title,
          labels: after.form.labels,
          // `original.body` is `ticket.body` run through `formFromTicket`'s
          // trim, so a save that did not touch the body must write the row's own
          // bytes back rather than that trimmed form — otherwise an untouched
          // body's trailing whitespace is silently stripped on every edit, while
          // the success line below names only the field the person changed.
          body: changed.includes('body') ? after.form.body : ticket.body,
        }),
      )
      if (!written.ok) {
        refuse(log, `${written.why} — your text is kept at ${edited.path}`)
        return 1
      }
    }
    // The links have no guard of their own: removes, then adds, stopping at
    // the first refusal and saying exactly what landed.
    const moved: string[] = []
    const refused = yield* Effect.gen(function* () {
      for (const n of toRemove) {
        const done = yield* attempt(tickets.removeBlockedBy(options.issue, n))
        if (!done.ok) return { why: done.why, verb: '-', n }
        moved.push(`-#${n}`)
      }
      for (const n of toAdd) {
        const done = yield* attempt(tickets.addBlockedBy(options.issue, n))
        if (!done.ok) return { why: done.why, verb: '+', n }
        moved.push(`+#${n}`)
      }
      return null
    })
    const landed = [...changed, ...(moved.length > 0 ? [`blocked by ${moved.join(' ')}`] : [])]
    if (refused !== null) {
      const said = landed.length > 0 ? `updated #${ticket.number} — ${landed.join(', ')}` : 'nothing written'
      refuse(
        log,
        `${said}; refused blocked by ${refused.verb}#${refused.n}: ${refused.why} — your text is kept at ${edited.path}`,
      )
      return 1
    }
    yield* edited.discard()
    log(`${symbol.pass()} updated #${ticket.number} — ${landed.join(', ')}`)
    return 0
  })
