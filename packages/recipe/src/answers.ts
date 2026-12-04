/**
 * Turning a setup answer into `RecipeChange[]` (#399, `emit.ts:64`).
 *
 * Pure — no terminal, no file — so `@lingtai/conductor`'s own test can apply a
 * change set with `setRecipe` and run a pass against it, pinning the claim
 * that what the CLI writes actually holds (or lands) a pass, and not only
 * that it resolves. `apps/cli/src/landing.ts` asks the questions and calls
 * `setRecipe`; this is the one place both of those tests import.
 */
import { SETUP_HOLD_TEXT } from '@lingtai/domain'

import { UNBOUNDED } from './duration.ts'
import type { RecipeChange } from './emit.ts'
import { isImplementOnlyAgent, type TicketSource } from './recipe.ts'

function isHumanEntry(entry: unknown): boolean {
  return typeof entry === 'object' && entry !== null && 'human' in entry
}

function isQueueEntry(entry: unknown): entry is Record<string, unknown> & { queue: Record<string, unknown> } {
  return typeof entry === 'object' && entry !== null && 'queue' in entry
}

export { SETUP_HOLD_TEXT }

/** `--land hold`, or `--land <branch>` (#392's seam). */
export type LandingAnswer = { land: 'hold' } | { land: string }

/**
 * The changes `--land` writes, from the answer and `currentProposed`/
 * `currentAdmit` — this function does not care whether either list is what
 * the file literally writes (`readRecipeKey`) or the resolved, schema-filled
 * version, only that it is a step neither of those is lost: the caller picks
 * the raw list where the file writes one of its own, and the resolved list
 * where it does not (a step inherited whole from a preset), so that an entry
 * already in the file is carried back exactly as written rather than pinned
 * with every schema default filled in (`apps/cli/src/landing.ts`). `null`
 * means `[]`.
 *
 * **`hold` never writes `steps.merge`, empty or otherwise.** An absent or
 * empty `merge:` still runs the default lane (`conduct.ts`'s `defaultsAt`),
 * and `humanPlugin` has not been legal there since `#270` — 0058 §3b gives
 * `merge` three ways out and only `proposed` may send one to a person. So a
 * hold is one entry appended to `steps.proposed`, and if one is there
 * already — the setup's own or a person's — nothing is added: a second hold
 * beside the first would be a second question about the same thing, and the
 * empty change set here is what makes `setRecipe` report `written: false`.
 *
 * **`<branch>` removes every `human:` entry at `steps.proposed`**, not only
 * the one this function would have written — a hand-written hold left behind
 * is still a hold every pass meets. `judge:` and `watch:` entries at the same
 * step are untouched.
 *
 * **`<branch>` writes `branch.main`, and only there** (0104 §5): `branchOf` is
 * the one reader. An old spelling of the base the file still carries
 * (`repo.base`, `worktree.base`) is removed by `editRecipe` in the same write,
 * so the file never holds two homes for the setting.
 */
export function landingChanges(answer: LandingAnswer, currentProposed: readonly unknown[] | null): RecipeChange[] {
  const proposed = currentProposed ?? []
  if (answer.land === 'hold') {
    if (proposed.some(isHumanEntry)) return []
    return [
      { path: ['steps', 'proposed'], value: [...proposed, { name: 'hold every attempt', human: SETUP_HOLD_TEXT }] },
    ]
  }
  return landOnBranchChanges(answer.land, proposed)
}

export function isFindingsJudge(entry: unknown): boolean {
  return (
    typeof entry === 'object' && entry !== null && 'judge' in entry && (entry as { when?: unknown }).when === 'findings'
  )
}

/**
 * The `judge:` a new recipe declares for `findings` (#1448): the writing
 * runtime reads the reviewer's findings and sends them back. Appended to
 * `currentProposed`, after any hold. Empty where nobody is signed in, where the
 * writer runs only at `implement` (a `judge:` naming it is refused when the
 * recipe resolves), or where a `findings` judge is already there.
 */
export function findingsJudgeChanges(
  writer: string | null,
  currentProposed: readonly unknown[] | null,
): RecipeChange[] {
  const proposed = currentProposed ?? []
  if (writer === null || writer.trim() === '' || isImplementOnlyAgent(writer)) return []
  if (proposed.some(isFindingsJudge)) return []
  return [
    {
      path: ['steps', 'proposed'],
      value: [...proposed, { name: 'send findings back to the writer', judge: writer, when: 'findings' }],
    },
  ]
}

/** What `triageFor` decided: the block a new recipe declares, or the sentence saying why it declares none. */
export type TriageDecision = { value: { agent: 'claude-code' } | { agent: 'codex'; tools: 'full' } } | { none: string }

/**
 * The `triage:` a new recipe declares (#1684): the runtime that writes also triages, where it can. `DiscussAgent` is
 * `claude-code | codex`, so any other writer (`copilot`, an implement-only agent) falls back to `claude-code` where
 * that is in `signedIn`, and otherwise declares nothing — a block that does not resolve is never written, and a
 * fallback never goes to codex, whose `tools: full` is a cost only a codex project agreed to. Codex is written with
 * `tools: full`: its default `tools: none` needs `codex_text` configured, which a fresh project has not.
 * `limits`, `model` and `prompt` are never written; the schema's defaults stand.
 */
export function triageFor(writer: string | null, signedIn: readonly string[] | null): TriageDecision {
  if (writer === 'claude-code') return { value: { agent: 'claude-code' } }
  if (writer === 'codex') return { value: { agent: 'codex', tools: 'full' } }
  const who = writer === null || writer.trim() === '' ? 'the implement agent' : writer
  if (signedIn === null) {
    return {
      none: `no triage: ${who} cannot triage and which agents are signed in could not be read — every hold waits for you; add \`triage:\` once one is`,
    }
  }
  if (signedIn.includes('claude-code')) return { value: { agent: 'claude-code' } }
  return {
    none: `no triage: ${who} cannot triage and claude-code is not signed in — every hold waits for you; add \`triage:\` once one is`,
  }
}

/**
 * The index of the judge that follows the writer (#1523): the first `findings` judge, when it names `writer`.
 * It is the one `judgeDeclaredAt` reads, and the one init itself wrote (#1448, #1519); a judge naming any other
 * runtime is somebody's own and is left as written.
 */
export function followedJudgeIndex(currentProposed: readonly unknown[] | null, writer: string | null): number | null {
  if (writer === null) return null
  const proposed = currentProposed ?? []
  const index = proposed.findIndex(isFindingsJudge)
  if (index === -1) return null
  return (proposed[index] as { judge?: unknown }).judge === writer ? index : null
}

/**
 * The changes that make the findings judge follow the writer, on a new recipe and on a rerun alike (#1523):
 * - the new writer can judge and there is no `findings` judge: one is appended, naming it;
 * - the first `findings` judge names the old writer: it names the new one, or is removed where the new writer
 *   runs only at `implement` (`isImplementOnlyAgent`: a `judge:` naming it would not resolve);
 * - the judge names anything else: nothing, it is as a person wrote it.
 * Empty where the writer is unchanged, whether or not a judge is there.
 */
export function followWriterJudgeChanges(
  oldWriter: string | null,
  newWriter: string,
  currentProposed: readonly unknown[] | null,
): RecipeChange[] {
  const proposed = currentProposed ?? []
  const index = followedJudgeIndex(proposed, oldWriter)
  if (index !== null) {
    if (oldWriter === newWriter) return []
    if (isImplementOnlyAgent(newWriter)) {
      return [{ path: ['steps', 'proposed'], value: proposed.filter((_, i) => i !== index) }]
    }
    return [{ path: ['steps', 'proposed', index, 'judge'], value: newWriter }]
  }
  // An unchanged writer adds nothing: an absent judge is one an operator may have removed on purpose.
  if (oldWriter === newWriter) return []
  return findingsJudgeChanges(newWriter, proposed)
}

/**
 * `landingChanges` for a branch **named as a branch**: a branch literally called
 * `hold` is written as the base here, never read as the approval command that
 * `landingChanges({ land: 'hold' })` takes it for. The setup's choice goes
 * through this, because there the branch comes from a recipe or the repository
 * rather than from a person typing `--land`.
 */
export function landOnBranchChanges(branch: string, currentProposed: readonly unknown[] | null): RecipeChange[] {
  const removal = holdRemovalChanges(currentProposed ?? [])
  return [{ path: ['branch', 'main'], value: branch }, ...removal]
}

/** Removes every `human:` at `steps.proposed` and writes nothing else; empty where there is none. */
export function holdRemovalChanges(currentProposed: readonly unknown[] | null): RecipeChange[] {
  const proposed = currentProposed ?? []
  const withoutHold = proposed.filter((entry) => !isHumanEntry(entry))
  return withoutHold.length !== proposed.length ? [{ path: ['steps', 'proposed'], value: withoutHold }] : []
}

/** `runtime.limits.attempt.refusalFixes` — how many times an attempt sends the agent back after a refusal. */
export function refusalFixesChange(refusalFixes: number): RecipeChange {
  return { path: ['runtime', 'limits', 'attempt', 'refusalFixes'], value: refusalFixes }
}

/** `runtime.limits.attempt.conflictResolutions` — how many times an attempt sends the agent back to resolve a merge conflict. */
export function conflictResolutionsChange(conflictResolutions: number): RecipeChange {
  return { path: ['runtime', 'limits', 'attempt', 'conflictResolutions'], value: conflictResolutions }
}

/**
 * `runtime.limits.run.turns: unbounded` — the recipe saying it promises no turn
 * ceiling (#547). Written for a runtime whose `enforces` omits `turns`, so a
 * project it starts does not open on a doctor failure about a bound the
 * schema's default of 300 made up; the caller checks the file does not
 * already declare one, because a number somebody wrote must stay a number.
 */
export function unboundedTurnsChange(): RecipeChange {
  return { path: ['runtime', 'limits', 'run', 'turns'], value: UNBOUNDED }
}

/** `runtime.limits.run.wall` — what one agent run may take. */
export function wallChange(wall: string): RecipeChange {
  return { path: ['runtime', 'limits', 'run', 'wall'], value: wall }
}

/**
 * `runtime.limits.run.usd` — never `runtime.budget`, which is 0029's prompt
 * budget (characters of evidence quoted), a different key this flag does not
 * touch (`recipe.ts:3194`). `null` removes the key — `value: undefined` is
 * `editRecipe`'s own spelling for that (`emit.ts:128`) — which is the write
 * `--budget none` makes: absent means no dollar ceiling, said rather than
 * assumed (`recipe.ts:3144-3146`).
 */
export function budgetChange(usd: number | null): RecipeChange {
  return { path: ['runtime', 'limits', 'run', 'usd'], value: usd === null ? undefined : usd }
}

/** `source.tickets` — written only by the caller's own differs-from-current check, same as the other builders here. */
export function ticketsChange(value: TicketSource): RecipeChange {
  return { path: ['source', 'tickets'], value }
}

/**
 * #396's default for "which labels are work" — asked once, at setup, and
 * asked for here rather than read off a repository's existing labels.
 */
export const SETUP_KINDS = ['bug', 'feature', 'tech-debt', 'documentation'] as const

/**
 * The changes `--kinds` writes, from the parsed, ordered label list and
 * `rawClaim` — the `steps.claim` entries as the file literally writes them
 * (`readRecipeKey`), or `null` where it writes none.
 *
 * **Writes where `kindsOf` reads**, for `landingChanges`' reason: `kindsOf`
 * (`settings.ts:283-285`) takes `takeAt(recipe)?.kinds ?? recipe.source.kinds`,
 * so a recipe that declares its queue at `claim` would take a `source.kinds`
 * write and keep running on the old list without a word. When one of
 * `rawClaim`'s entries carries a `queue:`, this rewrites that entry's
 * `kinds` in place and leaves every other entry and field untouched;
 * otherwise it writes `source.kinds`.
 */
export function kindsChanges(kinds: readonly string[], rawClaim: readonly unknown[] | null): RecipeChange[] {
  const claim = rawClaim ?? []
  const queueIndex = claim.findIndex(isQueueEntry)
  if (queueIndex === -1) return [{ path: ['source', 'kinds'], value: [...kinds] }]
  return [
    {
      path: ['steps', 'claim'],
      value: claim.map((entry, i) =>
        i === queueIndex && isQueueEntry(entry) ? { ...entry, queue: { ...entry.queue, kinds: [...kinds] } } : entry,
      ),
    },
  ]
}

/**
 * The queue's assignee rule, written where `assigneeOf` reads it (`settings.ts`:
 * `takeAt(recipe)?.assignee ?? recipe.source.assignee`), for `kindsChanges`'
 * reason: a recipe that declares its queue at `claim` would take a
 * `source.assignee` write and keep taking every issue without a word. A queue
 * entry at `claim` has its `assignee` rewritten in place; otherwise it is
 * `source.assignee`.
 */
export function assigneeChanges(
  rule: { login?: string; take: 'mine' | 'all' },
  rawClaim: readonly unknown[] | null,
): RecipeChange[] {
  const claim = rawClaim ?? []
  const queueIndex = claim.findIndex(isQueueEntry)
  if (queueIndex === -1) return [{ path: ['source', 'assignee'], value: { ...rule } }]
  return [
    {
      path: ['steps', 'claim'],
      value: claim.map((entry, i) =>
        i === queueIndex && isQueueEntry(entry)
          ? { ...entry, queue: { ...entry.queue, assignee: { ...rule } } }
          : entry,
      ),
    },
  ]
}

/** `runtime.limits.run.turns` — what one agent run may take in turns; `unbounded` is the recipe saying it promises none (#971). */
export function turnsChange(turns: number | typeof UNBOUNDED): RecipeChange {
  return { path: ['runtime', 'limits', 'run', 'turns'], value: turns }
}

/** `runtime.limits.ticket.newAttempts` — how many times a ticket is started over from the base (#971). */
export function newAttemptsChange(newAttempts: number): RecipeChange {
  return { path: ['runtime', 'limits', 'ticket', 'newAttempts'], value: newAttempts }
}
