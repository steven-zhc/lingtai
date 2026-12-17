import {
  SEVERITIES,
  RuntimeId,
  isUnsandboxableRuntime,
  JudgeWhen,
  RETIRED_JUDGE_WHEN,
  type Step,
  isEventType,
  isRetiredEventType,
} from '@lingtai/domain'
import { PREFIX } from '@lingtai/env'
/**
 * The recipe: `~/.lingtai/<project>/recipe.yml`, on this machine, its
 * `runtime.agent` included (`#372`)
 * ([0046](../../../doc/decisions-archive/0046-lingtai-is-personal.md) §3, #180).
 * `local.ts` reads it; this file is its schema.
 *
 * **It is not in the managed repository any more.** A `.lingtai/config.yaml`
 * committed there is an ordinary file: nothing reads it to run anything, and
 * editing it changes nothing. Before #180 it was, and the rule that made that
 * safe was 0005's — *read from `origin/<base>`, never from the agent's branch*,
 * with `tamper` catching an edit to it. That rule now holds by location: an
 * agent's blast radius is its worktree, and `~/.lingtai/` is not in it.
 *
 * Nothing sits above this file. The workflow is the recipe's to define, and
 * Lingtai does not second-guess it — what Lingtai owns is *where the file is
 * read from*.
 */
import { z } from 'zod'

import { UNBOUNDED, parseDuration } from './duration.ts'
import { THE_PLACEHOLDER, positiveDuration, whyThePathEscapes } from './path-rules.ts'
import {
  type Plugin,
  type PluginFields,
  type PluginSecrets,
  definePlugin,
  disclose,
  notBuiltYet,
  pluginNaming,
  pluginsNamed,
  REDO_STEPS,
  readFields,
  servesStep,
} from './plugin.ts'
import { SandboxBlock } from './sandbox-block.ts'
import { VerifyBlock } from './verify-block.ts'

/**
 * `runtime.limits.run.turns`: a count, or the word `unbounded` (#547).
 *
 * The refusal names the word because the three spellings somebody reaches for
 * (`null` from a bare `turns:`, `0`, `none`) each mean *no ceiling* to a person
 * and none of them is a choice the file states: the first is a deleted number,
 * the second is already refused, the third is a string.
 */
const TurnLimitSchema = z.custom<number | typeof UNBOUNDED>(
  (value) => value === UNBOUNDED || (typeof value === 'number' && Number.isInteger(value) && value > 0),
  { error: () => `must be a whole number above 0, or \`${UNBOUNDED}\` for no turn ceiling` },
)

/**
 * The names an **extension** may read, declared beside the extension itself
 * ([0037](../../../doc/decisions-archive/0037-an-extension-is-a-command.md) §1).
 *
 * `run:` is the extension point that needs nothing declared — a plugin needs a
 * key, its fields and the steps it serves, and today every declaration lives in
 * `PLUGINS` (0067). Its code is not trusted (0037 §1), and this is where it says
 * which of this machine's credentials it needs. The
 * values are 0021's — `~/.lingtai/env/<project>.env` over the machine's own
 * file — so this file stays a list of names and stays safe to commit, exactly
 * as `env.required` does. **This is 0021's second consumer, not a second
 * mechanism.**
 *
 * **Absent means nothing, not everything.** A command used to be handed the
 * environment the *agent* was given, which is how a Telegram bot token put in
 * one place would reach every extension at once. The declared set is the whole
 * set, and an extension that declares nothing gets only what
 * `runnableEnv` gives any process — `PATH`, `HOME` and the four beside them,
 * which are how a binary is found rather than credentials.
 *
 * **`LINGTAI_*` is refused, and the refusal names the variable.** 0037 §1's
 * reason for distrusting an extension's code is, in as many words, that it
 * "can hang, exit, leak, or read `LINGTAI_DATABASE_URL`" — this system's own
 * log. It is a *prefix* and not a list because `#63` made every name Lingtai
 * reads for itself begin `LINGTAI_`, which is the same reason `isMachineOwn`
 * in `@lingtai/agent-env` is one rule: 0021 deleted `RESERVED` because a
 * denylist is a thing to keep up to date, and a prefix is not.
 *
 * Refused *here*, at the recipe, rather than at the point of use: `lingtai
 * doctor` and `lingtai add` both resolve a recipe without running anything, so
 * a declaration that cannot be honoured is red before a run rather than during
 * one.
 *
 * It costs Lingtai's own recipe nothing, and that is worth writing down because
 * it looks like it should: since #275 the suite runs on a SQLite file by
 * default and needs no variable at all, and where a file on
 * `@lingtai/event-store/test/postgres`'s list still needs
 * `LINGTAI_TEST_DATABASE_URL`, `pnpm typecheck && pnpm test` reads it from the
 * `.env.local` this run planted in the worktree (`env.plantAt`), not from its
 * environment. A project's own file keeps its own names, so no other
 * repository has a `LINGTAI_` name to declare in the first place.
 */
export const ExtensionEnvNames = z
  .array(z.string())
  .default([])
  .superRefine((names, ctx) => {
    for (const name of names) {
      if (!name.startsWith(PREFIX)) continue
      ctx.addIssue({
        code: 'custom',
        message:
          `"${name}" is one of Lingtai's own names and cannot be declared for an extension — ` +
          `every name Lingtai reads for itself begins "${PREFIX}" (#63), and an extension's code ` +
          "is not trusted with them (0037 §1). A project's own variable keeps its own name.",
      })
    }
  })

/** The outcomes `end` fires on, which is what `close:` and `labels:` filter by. */
const WHEN = z.enum(['landed', 'blocked', 'failed', 'closed', 'satisfied', 'any'])

/**
 * A command. Its exit code is the verdict, and `env` is every credential it
 * gets — see `ExtensionEnvNames`. This is the extension point that needs
 * nothing declared: a plugin declares a key, its fields and the steps it
 * serves, and today every declaration lives in `PLUGINS` — 0067 is what lets
 * one come from elsewhere, and it supersedes 0037 §2's *there is no plugin
 * system*. Needing no declaration is also why this is the only one of the
 * thirteen declaring an `env` field at all: `agent`, `watch` and `human` are the
 * core's own and run in the core's own process, so a recipe writing `env:`
 * under one of them is refused by name (0061 §9) rather than having it accepted
 * and ignored.
 *
 * **`replay: 'safe'` because Lingtai cannot see into a person's command**: a `run:` written at
 * `prepared`, `implement` or another redo step must be safe to run twice (0108 §23). Nothing checks that.
 */
export const runPlugin = definePlugin('run', {
  replay: 'safe',
  fields: {
    run: z.string(),
    timeout: z.string().default('15m'),
    env: ExtensionEnvNames,
  },
  /**
   * **Three steps written out rather than `"*"`, and the reason is `end`.**
   *
   * `"*"` is 0064 §3's second true thing and the shape this plugin wants the
   * day its body moves here: a command at `build` and a command at `proposed`
   * are the same work with the same inputs. What stops it being written today
   * is that `"*"` includes `end`, and `end` runs no pipeline — its consumer is
   * `resolveEndActions`, which carries out three effects and would throw on a
   * command. A cell the schema accepts and the step throws out is `#61` with
   * the throw in a different file, and *accepted ⇒ runs* is the invariant
   * `conductor/unit/step-matrix.test.ts` walks every cell to hold.
   *
   * **`build` is open since 2026-09-27, and it was one key.** Nothing else
   * stood in the way: `runAttempt` resolves `actionsAt(step, actions)` at all ten
   * and runs them through `runActionPipeline` *before* the body
   * (`conductor/src/run-attempt.ts:1443`), and `run-attempt.ts:166` makes every step but
   * `end` a `"verdicts"` step. `prepared` is the proof rather than the
   * argument — its body is `async () => ({ ending: "passed" })`, character for
   * character what `build`'s is, and a failing `pnpm install` refuses there all
   * the same, because `run-attempt.ts:1460` returns the pipeline's ending and never
   * reaches the body.
   *
   * **`review` is deliberately not opened beside it.** `build` is in
   * `REFUSING_STEPS` and `review` is not — *`review` returns findings and
   * judges nothing* (0058 §3b, `run-attempt.ts:109`) — so a command that fails at
   * `review` has nowhere to put the failure until `proposed` has a judge to
   * read it. That judge is `judgePlugin.at.proposed`, open since `#274`, which
   * is where the rest of [T5d](../../../doc/design/the-pipeline.md) went.
   *
   * **`implement` is open since `#390`, and a red command there cannot cost
   * what one at `build` does.** Written after the agent (`implement: [agent,
   * run]`), it runs after every agent run — the first and each fix round's —
   * in the agent's own worktree, and **whatever it changed is committed onto
   * the attempt's branch** before `build` sees it: `createKeptRunAction` in
   * `@lingtai/actions` is the wrapper, and the commit is the conductor's own —
   * the same shape `filePlugin`'s `keep` already has at `design`, *`file:`
   * keeps what the action before it made* (above). A project that wants
   * `pnpm fmt` applied rather than merely checked writes it here instead of
   * asking the implementing agent to remember it, or paying a whole fix round
   * for what a formatter does in a second.
   *
   * **The command's own exit code cannot refuse, and that is `implement`'s own
   * rule and not a weaker one written for this key.** `implement` is not one of
   * `REFUSING_STEPS` (`run-attempt.ts:108`), so a command that exits non-zero here has
   * nowhere to put a refusal the way `build`'s copy of the same command does.
   * The wrapper never turns that exit code into a `failed` verdict: a command
   * that fails leaves the worktree put back to the agent's own `HEAD`, the step
   * still passes, and the failure sits first in its evidence — `build`'s own
   * `pnpm fmt:check` is the backstop that catches it, at the cost of the one
   * fix round 0057 §2 already prices. Nothing here is a second gate; it is a
   * second chance for the first one to never fire.
   *
   * **A `failed` verdict is still how the wrapper answers when its own git
   * plumbing cannot put the tree back** — a stale `.git/index.lock`, most
   * often — because that is not the command's diff failing, it is the step
   * having no way to tell `build` what tree it is judging. `endingOf` turns
   * that into `did-not-finish` the same way any other step that may not refuse
   * would, and the pass stops for a person rather than letting `build` judge a
   * tree nobody can vouch for.
   */
  at: {
    prepared: notBuiltYet,
    implement: notBuiltYet,
    build: notBuiltYet,
    proposed: notBuiltYet,
    merge: notBuiltYet,
  },
})

/**
 * **A number that bounds the pass and not one call**, declared inside a
 * dispatch's `limits:` in order to be **refused by name** there
 * ([0040](../../../doc/decisions-archive/0040-rounds-bound-depth-restarts-bound-breadth.md),
 * [0070](../../../doc/decisions-archive/0070-a-dispatch-is-one-shape-and-the-ceiling-is-stated-once.md) §5).
 *
 * Left undeclared, `z.strictObject` answers *Unrecognized key: "rounds"*, which
 * says the key is not allowed and not why — and *why* is the whole of what is
 * being said here: `turns` and `wall` bound one agent run and may move to a
 * step; `rounds` and `restarts` count **how many** runs a pass and a ticket buy,
 * which is not a thing one action can have an opinion about. `z.never()` under
 * an `.optional()` passes an absent key and refuses a present one in the
 * recipe's own voice, which is 0061 §9's rule — *a plugin refuses a field it
 * does not understand* — applied one level down, to a field of a field.
 */
function boundsThePass(
  field: 'rounds' | 'restarts' | 'refusalFixes' | 'conflictResolutions' | 'newAttempts',
): z.ZodType {
  const where: Record<typeof field, string> = {
    rounds: '`runtime.limits.attempt.refusalFixes` and `runtime.limits.attempt.conflictResolutions`',
    restarts: '`runtime.limits.ticket.newAttempts`',
    refusalFixes: '`runtime.limits.attempt.refusalFixes`',
    conflictResolutions: '`runtime.limits.attempt.conflictResolutions`',
    newAttempts: '`runtime.limits.ticket.newAttempts`',
  }
  return z
    .never({
      error:
        `\`${field}\` bounds the attempt or the ticket and not one call (0040, 0108 §8): it counts how many ` +
        'runs there are, which is a fact about the attempt rather than about one dispatch. Write it at ' +
        `${where[field]}, where the ceiling is stated once (0070 §5)`,
    })
    .optional()
}

/**
 * **What one paid call is**, as three fields any plugin that buys a model embeds
 * (0070 §3).
 *
 *     model   which model, and absent means the runtime's own default
 *     prompt  what it is handed
 *     limits  what that one call may spend — `turns` and `wall`, and nothing else
 *
 * **A spread of field schemas and not a nested object**, because 0063 §2 settled
 * that `model:` and `prompt:` sit *beside* the key rather than under it, so the
 * scalar a recipe writes stays a single value. What is shared is each field's
 * schema and the paragraph on it; **which** runtime or judge the call is for
 * stays the plugin's own key, because only `judge:` knows that *not a runtime at
 * all* is a legal answer (0070 §3).
 *
 * **Each plugin picks which of the three it pays for**, and a spread of all
 * three would decide a question 0070 leaves open: `judge:`'s prompt is
 * `judgePrompt`'s, the one question a judge exists to be asked, and a `prompt:`
 * key beside `judge:` would be a way to rewrite it. So `agentPlugin` embeds all
 * three and `judgePlugin` embeds two.
 *
 * **Nothing here is defaulted, and that is load-bearing.** `configHash` is the
 * hash of the *resolved* recipe (0047 §2), so a `.default({})` on `limits` would
 * change the hash of every project's recipe — including the one stored on every
 * `RunStarted` and `StepsResolved` — for a file nobody edited. Absent is not
 * empty (0064 §5), and here absent means `runtime.limits`, exactly as before this
 * group existed.
 */
const DISPATCH = {
  /**
   * The recipe's `model:`, handed to the runtime as-is — and **absent means the
   * runtime's own default** (0063 §2).
   *
   * Lingtai carries no table of what each runtime defaults to: naming one here
   * would be a second place for it to be wrong, and the runtime already knows.
   */
  model: z.string().optional(),
  /** The prose this call is handed. Appended to the fixed brief, never substituted for it. */
  prompt: z.string(),
  /**
   * **What this one call may spend, and it may only narrow `runtime.limits`**
   * (0070 §5).
   *
   * Two numbers and not four: `turns` and `wall` bound one agent run, which is
   * what this is; `rounds` and `restarts` count calls and are refused above by
   * name. Both optional, and an absent one takes the pass's — so `limits: {
   * turns: 50 }` narrows the turns and keeps the wall.
   *
   * **The widening refusal is on `Recipe`** and not here, because `steps` and
   * `runtime` are sibling keys and zod parses them independently: nothing at
   * this depth can see the ceiling it would have to compare against.
   */
  limits: z
    .strictObject({
      turns: z.number().int().positive().optional(),
      /**
       * A duration, checked where it is written for `runtime.limits.run.wall`'s own
       * reason: `parseDuration` throws, and a throw out of something *reading* a
       * resolved recipe names neither the key nor the file (#218). The
       * narrowing rule never meets a malformed one, because this refuses first.
       */
      wall: z
        .string()
        .refine((text) => positiveDuration(text), { message: 'must be a positive duration, like 30m' })
        .optional(),
      rounds: boundsThePass('rounds'),
      restarts: boundsThePass('restarts'),
      refusalFixes: boundsThePass('refusalFixes'),
      conflictResolutions: boundsThePass('conflictResolutions'),
      newAttempts: boundsThePass('newAttempts'),
    })
    .optional(),
} as const

/**
 * A cold reviewer, given the diff: **which runtime runs it**, optionally which
 * model, and the prompt it is handed
 * ([0063](../../../doc/decisions-archive/0063-every-setting-is-the-recipes.md) §2).
 *
 * `agent:` carried the prompt until `#245`. It is the runtime now, because
 * [0053](../../../doc/decisions-archive/0053-the-recipe-chooses-the-agent-for-each-role.md)
 * has said since 2026-09-17 that *which* CLI does a project's work is the
 * recipe's decision and not the machine's — and a prompt kept in one file with
 * its runtime in another splits one decision across two sources. `model:` and
 * `prompt:` sit beside the key rather than under it, so the scalar stays a
 * single value (0063 §2).
 *
 * **The enum is the whole safety of that reinterpretation, not a style
 * choice.** A `z.string()` here would take the paragraph of prose a file
 * written before `#245` puts under `agent:`, parse it cleanly, and hand it on
 * as the *name of a runtime* — failing at spawn, in a worktree, a long way from
 * the line that is wrong. `z.enum` refuses it where it is written, by name, at
 * resolve: that is 0016 §4, and it is the shape
 * [#230](https://github.com/steven-zhc/lingtai/issues/230) hit when a leftover
 * a retired key was dropped by a `z.object` with the suite green.
 *
 * `model` is optional, and **absent means the runtime's own default** — which
 * is a thing a reader can be shown rather than a blank. Lingtai does not carry
 * a table of each runtime's default here: naming one would be a second place
 * for it to be wrong, and the runtime already knows. Present, it is carried by
 * `actionsFromRecipe` onto `AgentActionSpec` and by `createAgentAction` onto
 * `RunRequest.model`, so the key changes what is spawned rather than only what
 * is hashed.
 *
 * **This field is what picks the runtime for this step, since `#314`** (0070 §7).
 * It is not a check against `runtime.agent`: `actionsFromRecipe` hands the
 * action `runtimeFor(action.agent)` and `implement`'s dispatch builds the same
 * name with `runtimeNamed`, so `agent: codex` beside `runtime.agent:
 * claude-code` runs on Codex. What is still refused before the claim, by
 * `agentRefusal` (`conductor/src/conduct.ts`), is a runtime **nothing on this
 * machine is signed in to** — it reads every `agent:` in the file rather than
 * `runtime.agent` alone. The enum is what a *name* has to be in; the refusal is
 * what makes the name one this machine can run.
 */
export const agentPlugin = definePlugin('agent', {
  replay: 'safe',
  /**
   * **`agent:` is the *which*, and the other three are `DISPATCH`'s** (0070 §3).
   *
   * `model:` and `prompt:` were written out here and `limits:` did not exist;
   * they are the group now, so the second plugin that buys a model gets the same
   * three fields with the same meanings rather than a subset somebody chose.
   */
  fields: {
    agent: RuntimeId,
    ...DISPATCH,
  },
  /** Not `prepared`: nothing has been committed there, so there is no diff to read. */
  /**
   * **`design` since `#265`, and it is the one key here that is not a reviewer.**
   *
   * Nothing has been committed at `design` either, which is `prepared`'s reason
   * for being absent — and it is not this step's, because what an `agent:` does
   * here is *write* the thing rather than read one: a document before any code
   * (0058 §3), or nothing, which is an answer. So the same key builds a different
   * action, `createDraftAction`, and `actionsFromRecipe` is where the step picks;
   * a `design:` built out of the reviewer would return `passed` on the empty diff
   * without dispatching anything, which is the `#61` shape 0065 §5 removes.
   *
   * **The default at this step is still nothing**, and that is the whole of what
   * *nothing depends on `design` today* means: `conduct.ts`'s `defaultsAt` has no
   * row for it, an unconfigured `design` runs no action and its body passes, and
   * `implement` is briefed with `""` and works from the issue — every pass, as
   * every pass already did. This key is new capability rather than a swap, which
   * is why it is the only one of 0065 §4's openings that can be read without
   * re-reading a recipe first.
   */
  /**
   * **`review` since 2026-09-27, and `run-attempt.ts` was already written for it.**
   * `run-attempt.ts:1589` reads `if (spec.step === "review") return { ending:
   * "passed" }` — a reviewer's `failed` is its findings and not a verdict about
   * the step (0058 §3b), so they ride out on `results` and `proposed` reads them
   * to decide there is a `findings` direction to judge at all. Declaring the
   * cold reviewer here rather than at `proposed` is what makes that arrival a
   * *routing* arrival instead of `proposed` refusing on its own behalf.
   *
   * `merge` stays for the re-verify after a moved base. `build` is not here: a
   * `run:` belongs there, and an agent asked to build would be paid to read.
   */
  /**
   * **`implement` since `#266`, and it is the key that closes 0065 §1's
   * asymmetry.**
   *
   * The cold reviewer has been an `agent:` a person can read and edit since this
   * schema existed; the agent that *writes the code* was `runtime.agent`, read
   * from the machine file then, reached through a port, with no line at
   * `implement` naming it. Both are here now, and a recipe that declares nothing at
   * `implement` gets `conduct.ts`'s `defaultsAt` row — which reads
   * `runtime.agent`, so nothing changes for a file nobody edited.
   *
   * **A third action off this one key** (`from-recipe.ts`), for the reason
   * `design` is a second: the reviewer opens by asking for the diff and returns
   * `passed` when there is none, and at `implement` there is none *yet* — the
   * diff is what this step produces. So the same block builds `createWorkAction`,
   * which is handed the dispatch rather than a runtime and a diff.
   */
  at: {
    design: notBuiltYet,
    implement: notBuiltYet,
    review: notBuiltYet,
    proposed: notBuiltYet,
    merge: notBuiltYet,
  },
})

/**
 * **Why *that* placeholder is not the one** — the second half of the refusal
 * `filePlugin` prints, chosen by what the operator actually wrote.
 *
 * One clause per spelling somebody reaches for, because a refusal's whole job
 * here is to answer *why not this one*, and a reason about a field the recipe
 * does not mention reads as though the parser misread the line. That is the
 * *worse than no reason* `whyThatPair`'s docblock is about and `#268`'s `admit`
 * branch was added to stop, and it is what this refusal printed when it first
 * landed: every `{{…}}` was answered with a sentence about slugs — including
 * `{{ref}}`, which 0036 names as this field's own later spelling, and
 * `{{ issue }}`, which is a stray space rather than a second field at all.
 *
 * The default clause says what is true of every name not listed and of no name
 * in particular, so it is never a sentence about somebody else's field.
 */
function whyNotThatPlaceholder(each: string): string {
  const name = each.slice(2, -2).trim()
  if (name === 'issue') {
    return (
      'The spelling is exact — `{{issue}}`, with no spaces inside the braces — because a path is ' +
      'matched on the whole of what is written between them and never on a name trimmed out of it'
    )
  }
  if (name === 'title') {
    return (
      'A `{{title}}` in a filename is a slug problem — spaces, slashes, length, two tickets under ' +
      'one title — so it is left out on purpose rather than forgotten'
    )
  }
  if (name === 'ref') {
    return (
      "`{{ref}}` is this one's own later spelling rather than a second placeholder: 0036 names the " +
      "rename and nothing has made it yet, so a ticket's reference is `{{issue}}` until it does"
    )
  }
  return (
    'The list is one name long on purpose — what may go in a filename is a decision somebody makes ' +
    'and writes down — so a second placeholder is a line added beside `{{issue}}` rather than a ' +
    'name a path can ask for'
  )
}

/**
 * **What a `file:` path is for one ticket, or why that answer escapes the
 * worktree** — the substitution `#310` buys, and the second half of 0066 §6.
 *
 * A fixed path keeps **one** document, the newest, under a name the log hands
 * out to every pass: ticket A's locator on a `StepEnded` action's `evidence`
 * opens ticket B's design a week later, with nothing anywhere saying so. So the path is
 * per-ticket, and `{{issue}}` is how a recipe says which part of it.
 *
 * ## Why this runs when the action runs, and not when the recipe resolves
 *
 * [0071](../../../doc/decisions-archive/0071-a-templated-field-is-judged-twice.md) is
 * the decision, and it is the one that narrows 0061 §9's *a recipe has no
 * templating* to the string a person wrote. The argument, in full:
 *
 * `resolveRecipe` has no ticket and must not acquire one: it produces
 * `configHash`, *of the resolved form rather than the file's bytes*, so that a
 * replay asking *did results change after I edited the pipeline?* can answer
 * from it. A path expanded at resolve would make an unedited recipe hash
 * differently on every ticket, and that hash is on every `RunStarted` and on
 * `ProjectConfigured`. The recipe resolves once per daemon; the path is one per
 * pass. `createFileAction` is where this is called from, and its header carries
 * the same paragraph for a reader who arrives there first.
 *
 * ## Substitute first, refuse second
 *
 * `whyThePathEscapes` reads the string it is given, so asking it before the
 * substitution would let a ticket reference containing `..` or a leading `/`
 * walk out of the worktree past a check that already said yes. It is asked
 * **here**, about the expansion. A GitHub number cannot do that today — 0036's
 * named evolution to `{{ref}}`, and a store whose refs read `PROJ-123`, is what
 * the check is for, and it is reachable from a test without one.
 */
export type ThePathForThisTicket =
  /** Where this pass's document goes, expanded, and already judged. */
  | { readonly path: string }
  /** The clause `whyThePathEscapes` answered about the expansion (0043). */
  | { readonly escapes: string }

export function thePathForThisTicket(written: string, ref: string): ThePathForThisTicket {
  const path = written.replaceAll(THE_PLACEHOLDER, ref)
  const why = whyThePathEscapes(path)
  return why === null ? { path } : { escapes: why }
}

/**
 * **Keeps what an earlier action at the step made, as a file in the worktree** —
 * the first destination 0066 §5 asks for, and the whole of what makes a design
 * survive the pass that bought it.
 *
 * A design was *bought, used once and could not be kept*
 * ([0066](../../../doc/decisions-archive/0066-a-large-answer-is-a-locator-on-the-log.md)
 * §1): the document lived on `WroteTheDesign.design` until the pass ended, in
 * `implement`'s prompt for one dispatch, and on a `StepEnded` action's `evidence` uncapped.
 * This writes it to a path and returns that path as the **locator** — a string,
 * and nothing above this plugin reads it (§4,
 * [0069](../../../doc/decisions-archive/0069-both-the-document-and-the-locator-cross-the-step-boundary.md)
 * §3). `createFileAction` in `packages/actions/src/file-action.ts` is the work.
 *
 * ## The file is committed, and there is no field for the other answer
 *
 * 0066 leaves *whether it is committed* to this plugin and asks for the reason
 * rather than a silent default (`#300`). The reason is that **the other answer
 * keeps nothing**, so it is not a second product to offer — it is §1 again.
 *
 * Committed, the note rides the branch through `build` and `review` and the lane
 * merges it. Uncommitted, it lives exactly as long as the worktree: `runOnce`
 * adds one finalizer that removes the tree on every ending, and the only thing
 * that survives it is what `publishWhatIsCommitted` pushed — which is commits.
 * So an uncommitted note is gone at the end of the pass that bought it, **and so
 * is everything the locator points at**: a path on `evidence` naming a file
 * nobody can open is 0066 §1's *bought, used once, and cannot be kept* with a
 * new spelling, and this plugin exists to end that.
 *
 * **And a `commit: false` could not be honoured from inside the worktree
 * anyway.** `implement` works in the same tree and is told *Fix it and commit*
 * with no staging instruction (`prompt.ts`), so an untracked note is swept onto
 * the branch by its `git add -A` and merged — the hazard this repository already
 * designed the run log out of the worktree to avoid (0034 §2,
 * `packages/agent/src/runtime.ts`). Keeping it out would mean writing an exclude
 * into the clone every pass shares, which is a second mechanism, outside the
 * blast radius of the pass, that 0066 §9 did not price. One product, no field,
 * no exclude.
 *
 * It is **not** a safety question — `#265`'s receipt is `head === startedAt`,
 * read when `implement` starts, so a commit `design` made cannot stand in for
 * work the implementer did not do.
 *
 * ## It keeps what the step made and never what it was handed
 *
 * The document comes from an earlier action in **this step's own list**, which
 * `runActionPipeline` hands forward (`ActionContext.design`). So a `file:` is
 * written after the action that drafts, and one written first is refused when the
 * recipe resolves — there is nothing before it to have made anything, and an
 * action that quietly kept nothing would be `#61` wearing a destination's name.
 *
 * ## The path is per ticket, and the substitution is not at resolve
 *
 * `{{issue}}` in the path becomes the ticket's number, because a fixed path
 * keeps **one** document — the newest — under a name the log handed to every
 * pass, and a locator kept for ticket A then opens ticket B's design with
 * nothing saying so (`#310`, 0066 §1 again under a new spelling).
 *
 * **It expands when the action runs and not here**, and that is the one place a
 * later reader will be tempted to move it to, *earlier, where the other refusal
 * is*. It cannot go there: `resolveRecipe` has no ticket, and acquiring one
 * would put a per-ticket string into `configHash` — which is *of the resolved
 * form rather than the file's bytes* precisely so that a replay asking *did
 * results change after I edited the pipeline?* can answer from it, and which is
 * on every `RunStarted` and on `ProjectConfigured`. A recipe nobody edited would
 * hash differently on every ticket. The recipe resolves once per daemon; the
 * path is one per pass.
 *
 * So the refusal is made twice, on two strings, at two times: the field above
 * refuses what a person wrote, at resolve and before any money (0066 §6), and
 * `thePathForThisTicket` refuses what the ticket made of it, when it runs.
 */
export const ticketPlugin = definePlugin('ticket', {
  replay: 'safe',
  fields: {
    /**
     * The ticket's folder, relative to the worktree: `<folder>/design.md` is where the design note is kept and
     * `<folder>/cases.md` is where acceptance writes the cases (#1722, ADR 0132 §1). **Optional**: no value at
     * all (`ticket:`) or `{}` is the default folder, `tickets/{{issue}}`. A string is held to the rules `file:`
     * was: `whyThePathEscapes`, and `{{issue}}` as the one placeholder — and it must carry that, because a folder
     * with no `{{issue}}` is one folder for every ticket, whose cases file every ticket would share
     * (the rule `verify.cases` had, and which now guards the folder).
     */
    ticket: z.union([z.null(), z.strictObject({}), z.string()]).superRefine((written, ctx) => {
      if (typeof written !== 'string') return
      // A trailing `/` names the same folder (`tickets/{{issue}}/`), and `ticketFolderOf` strips it.
      const why = whyThePathEscapes(written.replace(/\/+$/, ''))
      if (why !== null) {
        ctx.addIssue({
          code: 'custom',
          message:
            `"${written}" is not a path inside the worktree — ${why}. A \`ticket:\` writes into the tree ` +
            'this attempt owns and nowhere else, so the folder is relative to it, with no `..` in it',
        })
        return
      }
      // A placeholder this field does not take is refused rather than written, for `file:`'s reason (`#310`):
      // `tickets/{{title}}` escapes nothing and a pass would commit a folder literally named `{{title}}`.
      const unknown = [...written.matchAll(/\{\{[^{}]*\}\}/g)]
        .map((match) => match[0])
        .find((each) => each !== THE_PLACEHOLDER)
      if (unknown !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message:
            `"${written}" names \`${unknown}\`, which a \`ticket:\` folder does not take — \`${THE_PLACEHOLDER}\` ` +
            "is the one placeholder, and it becomes the ticket's number when the attempt runs. " +
            whyNotThatPlaceholder(unknown),
        })
        return
      }
      if (!written.includes(THE_PLACEHOLDER)) {
        ctx.addIssue({
          code: 'custom',
          message:
            `"${written}" has no ${THE_PLACEHOLDER}, so every ticket would share one folder — and one cases file. ` +
            'Write `ticket: tickets/{{issue}}`, or leave the value out for that default',
        })
      }
    }),
  },
  /**
   * **`design`, and it is the only step that makes something large today** (0066 §3). What crosses the boundary is
   * `TheDesign` — the document and the locator beside it (0069 §2) — and this is the plugin that puts the second
   * of those two on it, as `file:` did.
   */
  at: { design: notBuiltYet },
})

/**
 * **Reads the design back from the path a `file:` kept it at, and briefs the
 * implementing agent with what it read** — the other end of the same
 * destination, and the first thing anywhere that reads a locator (0066 §4,
 * [0069](../../../doc/decisions-archive/0069-both-the-document-and-the-locator-cross-the-step-boundary.md)
 * §4, `#301`).
 *
 * `createFileBriefAction` in `packages/actions/src/file-brief-action.ts` is the
 * work. It takes `ActionContext.design.locator`, reads the file the locator
 * names, and answers with the text — so `runActionPipeline` advances the design
 * and the `agent:` written after it in the same list is dispatched with what
 * came off disk.
 *
 * ## Why this is a second key and not a field on `file:`
 *
 * 0066 §5 makes a destination a plugin rather than a `destination:` field, and
 * the same argument makes its two *ends* two keys rather than one key that
 * means a path at one step and nothing at another. `file:` takes the path the
 * document goes to; there is no path to take here, because the locator is what
 * says where it went — so a shared key would carry a field only one of its two
 * steps uses, which is `worktree.submodules` (`#268`) and `queue:`'s three
 * shared fields (`#269`) for a third time.
 *
 * **So the key names the destination and the end**, and a Confluence pair is
 * `confluence:` and `confluence-brief:` with nothing here changing — which is
 * 0066 §9's own test of whether §4 held.
 *
 * ## `true` and nothing else
 *
 * `close:` and `refs:`' shape, and for their reason: what this reads is decided
 * by the locator the `design` step produced, never by a value written here. A
 * path in this block would be a second answer to *where is the design*, and the
 * one that disagreed with the locator would win silently.
 */
export const fileBriefPlugin = definePlugin('file-brief', {
  replay: 'safe',
  fields: {
    /** `true` and nothing else: the locator says where, and the recipe does not. */
    'file-brief': z.literal(true),
  },
  /**
   * **`implement`, and it is the one step that works from a design** (0058 §3).
   *
   * `design` makes the document and `implement` is what it was made for, so the
   * step that reads one back is the step that uses it. Every other step either
   * has no design to be about or has already been briefed.
   */
  at: { implement: notBuiltYet },
})

/** Globs against the diff's file list; a match holds or fails. */
export const watchPlugin = definePlugin('watch', {
  replay: 'safe',
  fields: {
    watch: z.array(z.string()).min(1),
    then: z.enum(['request-approval', 'fail']).default('request-approval'),
  },
  /**
   * Not `prepared`: the globs would be matched against no file list.
   *
   * **And not `merge` since `#270`**, for the reason `humanPlugin` loses it:
   * `then: request-approval` is the default, so a watch is a way of reaching a
   * person, and 0058 §3b's three ways out of `merge` end *anything else →
   * `proposed`, and only `proposed` may send it to a person*. A glob over the
   * diff's file list is a question about a change already built, which is the
   * step `whyThatPair` sends every other misplaced `watch:` to.
   */
  at: { proposed: notBuiltYet },
})

/** Waits for a person. The string is the question they are asked. */
export const humanPlugin = definePlugin('human', {
  replay: 'external',
  fields: { human: z.string() },
  /**
   * Not `prepared`: a hold there is a release, so the question re-asks itself
   * every pass.
   *
   * **And not `merge` since `#270`, which is a subtraction 0058 asked for and
   * `mergePlugin`'s own key is what made urgent.** While the landing happened in
   * `merge`'s *body*, after the whole pipeline, an approval declared here held it:
   * that is `#58`'s fix and CLAUDE.md described it. Since the lane is an action in
   * the same list, an approval written after it would be run after it — the
   * pipeline merging the branch and then asking a person whether to, which is
   * `#58` again with the order reversed. `ONLY_PROPOSED_ASKS_A_PERSON` is the
   * refusal, and it is the rule rather than the workaround: 0058 §3b gives `merge`
   * three ways out and **only `proposed` may send it to a person**, so the step
   * where a proposed change is inspected is `proposed` — which is where that ADR's
   * own open question already puts the `human:` approval and the `watch:`.
   *
   * The injected holds are untouched and are not this key's business:
   * `alsoHeldAtMerge` in `conduct.ts` puts a `human:` at `merge` for a pending
   * repair and for `--no-merge`, built by `createHumanAction` rather than read off
   * a recipe. Those are the caller's, they compose ahead of the lane
   * (`heldBeforeTheLane`), and `whyNoKindAt` never sees them.
   */
  at: { proposed: notBuiltYet },
})

/**
 * Closes the issue. Only meaningful at `end`, which is the one point that
 * cannot refuse — these run for effect.
 *
 * `when` filters on the outcome, because `end` fires on *every* terminal
 * state. "Close it when it lands, label it when it is blocked" is then one
 * configuration rather than two mechanisms.
 *
 * `closed` is the fourth, and `any` includes it (0044): a ticket a person
 * ended is a ticket whose issue this action is the right way to close. It is
 * also the pairing that removes a manual step — `lingtai close` used to
 * append a terminal and leave the GitHub issue open, so somebody still had
 * to run `gh issue close` by hand afterwards.
 */
export const closePlugin = definePlugin('close', {
  replay: 'external',
  fields: {
    close: z.literal(true),
    when: WHEN.default('landed'),
  },
  /** An effect, and `end` is the one step that carries out effects. */
  at: { end: notBuiltYet },
})

/** Sets labels. Lingtai's own are replaced; everybody else's are kept. */
export const labelsPlugin = definePlugin('labels', {
  replay: 'external',
  fields: {
    labels: z.array(z.string()),
    when: WHEN.default('any'),
  },
  at: { end: notBuiltYet },
})

/**
 * **Deletes the history refs a landed ticket left on `origin`** — the
 * `agent/<n>-attempt-<k>` siblings `armBranch` pushes
 * ([0062](../../../doc/decisions-archive/0062-what-a-claim-leaves-behind.md) §2), one
 * per approach the item tried.
 *
 * Nothing else deletes a branch, so the count is monotone in how many issues a
 * repository has had: this one carried **150 `agent/*` refs**, thirteen of them
 * abandoned arms, and every clone, `ls-remote` and fetch pays for all of them.
 * An effect, like `close:` and `labels:` beside it, so `end` is the only point
 * that carries it out and it cannot refuse.
 *
 * **It is declinable by not being declared, and that is the whole reason it is
 * a plugin** (0061 §2). A team that keeps every branch for audit says so by
 * leaving this out; a pass that deleted refs on its own would give them no way
 * to say no.
 *
 * ## `when:` is `landed` and the schema admits no other value
 *
 * **This is the safety argument, not a default somebody may override.** For an
 * item that did *not* land, those refs are the only surviving account of what
 * was tried — `#239` exists to create them precisely so a later attempt can
 * fetch them, and `attemptBrief` tells the next agent to. A cleanup on any
 * other ending destroys the thing the ticket before it was written to preserve,
 * and a value nobody can write is a mistake nobody can make. So this is a
 * `z.literal` where the other two effects carry `WHEN`: `when: any` here is
 * refused by name when the recipe resolves, which is the same argument
 * `agent:`'s enum makes one plugin up — *the enum is what makes a destructive
 * reading safe*. It is written rather than inferred because the file should say
 * out loud which ending it is cleaning up after.
 *
 * `branch:` is the one thing left to decide, and it is **`false`**. After a
 * merge `agent/<n>`'s commits are reachable from `main`, so deleting it loses
 * no history — but it is the ref a person follows from the merge commit, and
 * the default a cleanup ships with should be the one that keeps what somebody
 * might read. `branch: true` takes it too.
 */
export const refsPlugin = definePlugin('refs', {
  replay: 'external',
  fields: {
    /** `true` and nothing else: what it deletes is decided by `branch:`, not by a value here. */
    refs: z.literal(true),
    /** `agent/<n>` itself, on top of its arms. Off, so the merge commit's ref still resolves. */
    branch: z.boolean().default(false),
    /** `landed`, and only `landed` — see above. Written out, so the file says which ending. */
    when: z.literal('landed').default('landed'),
  },
  at: { end: notBuiltYet },
})

/**
 * **The branch a pass owns, cut** — a name for `provisionWorktree` in
 * `packages/repo/src/worktree.ts`, which is what has always done this
 * ([0061](../../../doc/decisions-archive/0061-the-recipe-is-the-pipeline.md) §3).
 *
 * A map rather than a scalar, which is 0061 §2's rule — *a scalar where one
 * reads well and a map where it does not* — applied to a plugin that carries
 * two settings and no obvious principal one. It is also the shape
 * [`the-v2-recipe.md`](../../../doc/design/the-v2-recipe.md) §1 writes, and
 * that file is the target T3 is checked against.
 *
 * **`worktree:` carries `submodules` only** (0104 §5): the branch is
 * `branch.main`/`branch.personal`, read through `branchOf` in
 * [`settings.ts`](settings.ts) by every reader — the merge lane, `lingtai
 * doctor`, `lingtai add`, the board, the wizard — and handed to this action as
 * `deps.base`. A declaration here cannot disagree with what the merge lane
 * lands on: the lane goes on being *handed* the base rather than declaring one
 * of its own (§4). The v1 spellings (`repo.base`, `worktree.base`) are
 * refused by name before the parse (`oldSpellingsIn`, #1308).
 *
 * **`submodules` is required and is not defaulted**, which is the one way this
 * declaration differs from the `repo:` block it replaces. `git worktree add`
 * leaves submodule directories empty, and the tests that import one then fail in
 * a way that reads as the agent's fault — so a `worktree:` that named only its
 * base and took `false` from a schema would be that failure arriving *because*
 * somebody configured the step, with `repo.submodules: true` sitting unread two
 * blocks up. A recipe that does not say is refused by name instead (`#268`).
 */
export const worktreePlugin = definePlugin('worktree', {
  replay: 'safe',
  fields: {
    worktree: z.strictObject({
      /** Whether the tree gets them. Written out on purpose — see above. */
      submodules: z.boolean(),
    }),
  },
  /**
   * **`admit`, and it is the first of 0061 §3's five names to become a key**
   * ([0065](../../../doc/decisions-archive/0065-the-default-is-a-plugin.md) §4, `#268`).
   *
   * What runs is `createWorktreeAction` in `@lingtai/actions`, over the cut
   * `conduct.ts` hands it — and a recipe that declares nothing at `admit` runs
   * the same action off `branchOf`/`submodulesOf`, because 0065 §2 makes the
   * default an entry in the plugin system rather than a body beside it. So
   * `CALLED_DIRECTLY.worktree` is gone with this key, in the one diff its own
   * comment asked for.
   */
  at: { admit: notBuiltYet },
})

/**
 * **The same branch, landed** — a name for the integrator,
 * `packages/repo/src/integrate.ts`: the branch into the base, verify, push.
 *
 * **It declares no `base:`, and that is deliberate rather than an omission**
 * (0061 §4). `base` is one value that flows: `worktree.ts:133` and
 * `integrate.ts:73` both take it as a parameter and exactly one place writes
 * it. Giving this plugin one of its own would manufacture a disagreement
 * between what a pass cut and what it lands — a failure that cannot happen
 * today and that no amount of checking would be as good as not having.
 *
 * `strategy` has one legal value because `integrate.ts` offers one: `git merge
 * --no-ff` of the branch into the base, so every landing makes a merge
 * commit, then a push that is always a fast-forward of the remote base. A
 * second value here would be a behaviour this repository does not have,
 * declared as though it did — `#61` one level down — so the enum says what
 * the code does and grows when the code does.
 */
export const mergePlugin = definePlugin('merge', {
  replay: 'external',
  fields: {
    merge: z.strictObject({
      strategy: z.enum(['merge-commit']).default('merge-commit'),
    }),
  },
  /**
   * **`merge`, and it is the second of 0061 §3's five names to become a key**
   * ([0065](../../../doc/decisions-archive/0065-the-default-is-a-plugin.md) §2, `#270`).
   *
   * What runs is `createMergeAction` in `@lingtai/actions`, over the lane
   * `conduct.ts` hands it — and a recipe that declares nothing at `merge` runs
   * the same action off the same base, because 0065 §2 makes the default an
   * entry in the plugin system rather than a body beside it. So
   * `CALLED_DIRECTLY.merge` is gone with this key, in the one diff its own
   * comment asked for.
   *
   * **It reports and it does not decide.** A refused merge carries the lane's own
   * `reason` and `detail` and goes to `proposed`, which is where a `conflict` is
   * weighed and where a `verify-failed` buys the mechanical round — so opening
   * this key moves where the lane is *called from* and nothing about what its
   * answer costs.
   */
  at: { merge: notBuiltYet },
})

/**
 * **The three of `queue:`'s four fields whose v1 spelling is `source:`** —
 * written here once, and read by two shapes: `source:` in the v1 file, and
 * `QUEUE_FIELDS` below, which adds the fourth.
 *
 * A plain record of schemas rather than a `z.object`, because the two shapes
 * differ in one way that matters and in no other: `source:` is a `z.object`,
 * which is what it has always been, and a plugin's fields go through
 * `z.strictObject` because the contract makes every plugin strict (0061 §9).
 * Sharing the *fields* rather than the object keeps both true without either
 * borrowing the other's strictness.
 *
 * **Not a migration and not a second home.** `queue:` serves `claim` since
 * `#269`, so there are two places a person can write these and they are one
 * setting each: `settings.ts` is what knows which spelling a file used, exactly
 * as it does for the base. What this sharing removes is the copy that would
 * otherwise exist: a `kinds` the plugin required and `source:` did not would be
 * two answers to *what is a kind*, and the one list doing three jobs below is
 * the reason that must not happen twice.
 *
 * **What is shared is the field and not its default**, and that is the one way
 * the two shapes differ in substance (`#269`). `source:` defaults `exclude` to
 * `[]` and `backoff` to `1h`, because a v1 file that says neither has always
 * meant those; a `queue:` block must **name all four**, for `submodules`'
 * reason one plugin up — a block that named only its kinds would replace the
 * hold list with `[]` and the backoff with `1h` while `source:` sat two blocks
 * up unread, which is a held ticket claimed and an agent dispatched on work a
 * person was holding. So the schemas below are declared without their defaults
 * and `SOURCE_FIELDS` adds them; `QUEUE_FIELDS` takes them bare.
 *
 * **`assignee` is not in `SOURCE_FIELDS`, because `QUEUE_FIELDS` shares them
 * and a `queue:` must name its own.** The top-level `source:` object adds it
 * below as `source.assignee`, optional; `queue.assignee` is the step's spelling,
 * and `runtime.assignee` is an old spelling that `oldSpellingsIn` refuses
 * (#1356) — there is no alias, since two spellings read would need a precedence
 * nobody decided.
 */
/**
 * Labels of yours that mark an issue as work, **most wanted first**.
 *
 * One list doing three jobs, and that is the design rather than an
 * economy: it is the vocabulary (a label outside it is not a kind at all),
 * the filter (`kindOf` matches against exactly this), and the priority
 * order (earlier wins).
 *
 * Free-form since #76, and `exclude` always was. There used to be a
 * `WorkKind` enum in the core — `bug` · `feature` · `enhancement` ·
 * `tech-debt` — and a recipe naming any other label failed to resolve,
 * which took *every* issue in the project down with it rather than the one
 * label. It also contained `enhancement`, which no recipe had ever used,
 * and omitted `documentation`, which one wanted. Which of a repository's
 * labels name work is a fact that repository has and this schema does not,
 * which is 0016 §7 exactly.
 *
 * **Required in both shapes**, and the only one of the three that always was: a
 * recipe that names no kind takes nothing at all.
 */
const KINDS = z.array(z.string()).min(1)

/**
 * Labels of yours that must keep the agent off a ticket, matched
 * case-insensitively by whole name.
 *
 * **Apart from one built-in, this is the only reason an issue is passed over
 * for its labels.** The built-in is Lingtai's own `lingtai:hold`, skipped in
 * `discover.ts` on every project whatever this list says (0109 §3); this list
 * adds a repository's own labels on top of it. There was a rule in `discover.ts` too, skipping anything labelled `agent:*` as
 * belonging to another system; it is gone. A namespace is not a meaning —
 * `lingtai:hold` and `lingtai:followup` share a prefix and mean opposite
 * things — so the one built-in is a single whole name, never a prefix, and
 * which of a repository's *other* labels are holds is a fact that repository
 * has and this schema does not.
 *
 * Whole names rather than patterns, deliberately: `agent:*` would have to
 * be spelled with an exception for the one label in it that means "ready",
 * and an exclude list with negation in it is a small language. List them.
 *
 * **Declared without its default**, which `SOURCE_FIELDS` adds and
 * `QUEUE_FIELDS` does not: a `queue:` block that named only its kinds would
 * take `[]` here and drop the hold list, which is a ticket the repository's own
 * hold label sits on claimed and an agent dispatched on work a person was
 * holding.
 */
const EXCLUDE = z.array(z.string())

/**
 * How long a failed attempt keeps its own ticket out of the queue
 * ([0028](../../../doc/decisions-archive/0028-the-backoff-is-the-recipes.md)).
 *
 * A failed run releases its task, a release is a completion event, and a
 * completion event is what tells the conductor to look again — so without
 * this the top of the queue is the ticket that just failed, forever, at
 * agent prices. The old harness re-ran #58 and #59 five times for roughly
 * $29 exactly that way.
 *
 * Here rather than compiled into Lingtai for the reason `repair` is: how
 * long a failure of *this* repository's is worth waiting out depends on
 * what its failures usually are, and that is a thing the repository knows
 * and the core cannot see (0016 §7). One hour by default under `source:`,
 * flat — the wait does not grow with attempts, because what changes between
 * attempts is what the next one is told (#82) and not how long it sat.
 *
 * A duration like `runtime.limits.run.wall`, and it must be a positive one:
 * zero is not a shorter backoff, it is the absence of the guard, and the
 * thing a person wants when they reach for it is `lingtai now`.
 *
 * **Declared without its default, for `EXCLUDE`'s reason**: an hour silently
 * replacing a configured `45m` is quieter than the hold list and no more
 * correct.
 */
const BACKOFF = z
  .string()
  // Checked here rather than left to throw at the point of use: a recipe
  // that will not resolve names the key it failed on, and an exception out
  // of the middle of a queue pass names nothing.
  .refine((text) => positiveDuration(text), { message: 'must be a positive duration, like 1h' })

/**
 * Where this project's tickets live. `github`: the repository's GitHub
 * issues, as every project before this field assumed. `db`: the `tickets`
 * table on whichever store this machine chose (`#379`/`5517e86`,
 * `ensureTicketTables`).
 *
 * The board reads it (#384), for whether a card's or a ticket page's
 * reference points at GitHub.
 *
 * **Wired into the pass by `ticketSourceOf` and `ticketsFor`** (`#382`) —
 * discovery, the queue, the board's Queued column and the daemon's
 * convergence all take their tickets from there rather than from a
 * `GitHubClient` directly. Since #383, so does `lingtai backlog accept`
 * (`apps/cli/src/backlog.ts`'s `projectClient`) — though it still needs a
 * GitHub App to reach that point, same as `ticketsFor` itself does. The
 * board's task page (`apps/board/src/lib/task.ts`) reads this field
 * directly instead, to decide whether to ask GitHub at all, and never
 * calls `ticketsFor`.
 */
export const TicketSource = z.enum(['github', 'db'])
export type TicketSource = z.infer<typeof TicketSource>

const SOURCE_FIELDS = {
  /**
   * Labels of yours that mark an issue as work, **most wanted first** — `KINDS`.
   */
  kinds: KINDS,
  /** The labels that keep the agent off a ticket — `EXCLUDE`, and none is none. */
  exclude: EXCLUDE.default([]),
  /**
   * How long a failed attempt keeps its own ticket out of the queue — `BACKOFF`,
   * and an hour where a v1 file says nothing, which is what it has always meant.
   */
  backoff: BACKOFF.default('1h'),
  /**
   * Where this project's tickets live — `TicketSource`.
   *
   * **Declared without its default, for `EXCLUDE`'s and `AssigneeRule`'s
   * reason**: `ticketSourceOf` in `settings.ts` returns `recipe.source.tickets
   * ?? 'github'` rather than this field defaulting to `'github'`, because a
   * schema default would put `tickets: 'github'` into every recipe's parsed
   * body and change every project's `configHash` the moment a restarted
   * daemon loaded this code, with no edit to any recipe file
   * (`resolveRecipe`'s `hashRecipe(parsed.data)`, `0047` §2). A recipe that
   * does not write the key hashes exactly as it did before this field
   * existed.
   *
   * **_Code, restart, paste_** ([the-plugin-body.md](../../../doc/design/the-plugin-body.md)):
   * `source:` is `z.object`, not `z.strictObject`, so an older daemon handed
   * `tickets: db` does not refuse it — it silently drops the key and keeps
   * running the project from GitHub. There is no refusal to notice that by;
   * a `db` project on an old daemon just reads as a `github` one.
   *
   * **Switching a project with history is unsupported.** Work items are the
   * streams `ticket-<project>-<number>` (`packages/domain/src/streams.ts:14`). A
   * DB ticket numbered from 1 would append into the stream of the GitHub
   * issue that happens to share its number. Refusing that by name is #382's
   * job; this field only carries the value.
   *
   * **Not `repo.remote` (#351).** That field says where this project's code
   * is pushed; this one says where its tickets live — independent axes, and
   * a project may set either, both, or neither.
   */
  tickets: TicketSource.optional(),
} satisfies PluginFields

/**
 * `mine`: only issues assigned to `login`. `unassigned`: only issues assigned
 * to nobody. `all`: every issue, whoever it is assigned to — today's queue.
 */
export const AssigneeTake = z.enum(['all', 'mine', 'unassigned'])
export type AssigneeTake = z.infer<typeof AssigneeTake>

/**
 * The machine's GitHub login and what it takes by assignee.
 *
 * The login is not proof of anything, and does not need to be: a wrong one
 * hands this machine somebody else's tickets on the next pass, which is a
 * mistake that shows itself (0046 §2).
 */
export const AssigneeRule = z.strictObject({
  login: z.string().min(1).optional(),
  take: AssigneeTake.default('all'),
})
// `mine` with nobody named would match no issue at all on GitHub, and an empty queue reads exactly
// like a repository with nothing to do. The local store needs no login, so the schema cannot know:
// the refusal is `refuseOnMeaning`'s (#1310), where the ticket source is known.
export type AssigneeRule = z.infer<typeof AssigneeRule>

/**
 * **`queue:`'s four fields**: `source:`'s three, and `assignee` beside them
 * ([0063](../../../doc/decisions-archive/0063-every-setting-is-the-recipes.md) §3).
 *
 * `assignee` used to be a plugin of its own, and 0061 §§2–3 used the pair as
 * the worked example of *a step's plugins run in the order written*. 0063 §3
 * revises that: **they answer one question.** `kinds` orders the listing,
 * `exclude` filters it, `assignee` filters it, and all four are applied in one
 * pass over one GitHub response in `discover.ts`. Two plugins that must both
 * be present and must agree is 0053's *one decision across two sources*, one
 * level down.
 *
 * **`AssigneeRule` itself, and not a copy of it**, so its one refinement stays
 * one refusal: `take: mine` without a `login` matches no issue at all, and an
 * empty queue reads exactly like a repository with nothing to do. That is why
 * the rule is a `strictObject` rather than two loose fields; the `mine`
 * needs a login refusal is made when the recipe resolves (`refuseOnMeaning`), for each of the two places
 * it can be written.
 *
 * **All four are required, and none of them defaults** — which is the one way
 * this differs from the `source:` shape it shares its fields with, and it is
 * `submodules`' rule on `worktree:` kept rather than restated (`#268`, `#269`).
 * A block is *the four values this step selects on*, so a person who writes one
 * to narrow the kinds cannot silently lose the hold list to a `[]`, the backoff
 * to an hour, or `source.assignee` to `all`: the three that would have been
 * quiet are refused by name instead, and the refusal names the key to add.
 * `assignee: { take: all }` is how a machine with nobody named writes what an
 * absent `source.assignee` has always meant — spelled out, because the whole
 * failure this step can have is being quietly wrong about which ticket it took.
 */
const QUEUE_FIELDS = {
  kinds: KINDS,
  exclude: EXCLUDE,
  backoff: BACKOFF,
  assignee: AssigneeRule,
} satisfies PluginFields

/**
 * **The four values, as one object** — what a `queue:` block is, and what the
 * code that picks a ticket is handed (`#269`).
 *
 * Named rather than left inline because two things now read the same shape and
 * neither may drift from the other: the plugin's own field below, and
 * `queueOf(recipe)` in [`settings.ts`](settings.ts), which is how every reader
 * that has only a recipe gets one. `considerIssue` and `runnableNow` in
 * `packages/conductor/src/discover.ts` take *this* rather than a whole recipe,
 * so a `queue:` declared at `claim` and the `source:`/`runtime:` spelling reach
 * the selection down one path instead of two.
 */
export const QueueSettings = z.strictObject(QUEUE_FIELDS)
export type QueueSettings = z.infer<typeof QueueSettings>

/**
 * **Which ticket is taken, and whether this machine may take it** — a name for
 * `runnableNow`, `considerIssue` and `assigneeSkip` in
 * `packages/conductor/src/discover.ts`, which is what has always decided this
 * ([0061](../../../doc/decisions-archive/0061-the-recipe-is-the-pipeline.md) §3,
 * [0063](../../../doc/decisions-archive/0063-every-setting-is-the-recipes.md) §3), and
 * for what `claimTicket` in `packages/conductor/src/claim.ts` then does with
 * the one that survives.
 *
 * A map, by §2's rule — four settings and no principal one — and three of them
 * are `source:`'s own fields, shared rather than copied: `SOURCE_FIELDS` above
 * is the single declaration both read.
 *
 * **What it does *not* declare is the more useful half.**
 *
 * - **No `blocked-by` field, because it is not a setting.** The queue passes
 *   over an issue GitHub still reports an open blocker for, always, and there
 *   is no recipe that turns that off (`discover.ts:174`). Two facts about it
 *   are load-bearing and neither is configuration: `blockedBy` counts the
 *   blockers still **open**, not the total, so a chain whose groundwork has
 *   landed reads `total_blocked_by: 2, blocked_by: 0` and runs; and **null is
 *   not zero** — a GitHub that says nothing about dependencies degrades to the
 *   behaviour from before this existed rather than passing everything over,
 *   which is what `Offered.dependenciesUnread` says out loud.
 * - **No `restarts`.** It is a universal key sitting beside this plugin rather
 *   than a field of it (0061 §2 and §3): *this item may be claimed twice* is
 *   the workflow's bound on the step, and `runtime.limits.ticket.newAttempts` is where a
 *   person writes it today.
 * - **No `env:`.** Nothing here spawns a process — the queue runs in the
 *   conductor's own process — so a recipe writing one is refused by name
 *   (0061 §9) rather than having it accepted and ignored.
 */
export const queuePlugin = definePlugin('queue', {
  replay: 'external',
  fields: { queue: QueueSettings },
  /**
   * **`claim`, and it is the last of 0061 §3's five names to become a key**
   * ([0065](../../../doc/decisions-archive/0065-the-default-is-a-plugin.md) §2, `#269`).
   *
   * What runs is `createQueueAction` in `@lingtai/actions`, over the four values
   * the action carries — and a recipe that declares nothing at `claim` runs the
   * same action off `queueOf(recipe)`, because 0065 §2 makes the default an entry
   * in the plugin system rather than a body beside it. So `CALLED_DIRECTLY.queue`
   * is gone with this key, in the one diff its own comment asked for.
   *
   * **It cannot refuse, and that is the pipeline's rule rather than this
   * plugin's** (0058 §2). A refusal buys a fix round, holds the work item and
   * reaches a person, and a `claim` that took nothing is holding nothing: so the
   * three declines are `failed` verdicts at a step `REFUSING_STEPS` does not
   * carry, which `endingOf` reports as `did-not-finish` carrying the action's own
   * `because` — `passed-over`, `not-claimed`, `claim-unconfirmed`.
   *
   * **One take per step, and the reduction 0061 §2 promised here is not what
   * happens.** `FIRST_YIELDS` used to say a `claim` list would take the first
   * plugin that yielded an item; the pipeline stops at the first action that did
   * *not* pass, so two `queue:` entries would be *both must agree* and not *first
   * wins*. `StepMap` refuses the second by name rather than resolving a list
   * whose order reads as a priority it does not have.
   *
   * **What is still called directly is the queue pass**, and it is a different
   * question rather than the same one twice: `selectRunnable` in
   * `packages/conductor/src/queue.ts` asks GitHub which issues are on offer
   * *before a pass exists to have steps*, and `source.backoff` is only read
   * there. This key is the pass's own re-read of that answer for the one issue it
   * was pointed at — which is why a label edited between the two takes effect,
   * and why `backoff` rides on the block without being read at `claim` (0063 §3:
   * the four answer one question, and the block is the unit).
   */
  at: { claim: notBuiltYet },
})

/**
 * **The five reasons a pass arrives at `proposed`**, which is what a `judge:`
 * entry's `when:` names. Moved into `@lingtai/domain` by #439 — see
 * `packages/domain/src/proposal.ts` for the type and its doc comment — because
 * `Judgement.Routed` there is typed over it and `@lingtai/recipe` depends on
 * `@lingtai/domain`, not the other way round. Re-exported here under the same
 * name so nothing importing it from `@lingtai/recipe` changes.
 */
export { JudgeWhen }

/**
 * A `judge:`'s `when:`, refused by name where the reason is one that no longer exists (0108 §21,
 * #1250): `nothing-produced` was a run that committed nothing, and that is `AgentFailed` now — redone by
 * rule, with no judge asked. Said before zod's own *invalid option*, which would not say why.
 */
const NamedJudgeWhen = z
  .string()
  .superRefine((name, ctx) => {
    if ((RETIRED_JUDGE_WHEN as readonly string[]).includes(name)) {
      ctx.addIssue({
        code: 'custom',
        message:
          `"${name}" is a retired reason — an implement that committed nothing is AgentFailed now (0108 §21), ` +
          'redone by rule, so no judge is asked about it',
      })
    }
    // #1827: the same judge rules once more, so a second entry could make "the same judge" a different one.
    if (name === 'implementer-disagrees' || name === 'cases-disagrees') {
      ctx.addIssue({
        code: 'custom',
        message: `"${name}" is answered by the judge declared at acceptance-red (0108 §25), so a recipe does not declare one for it`,
      })
    }
  })
  .pipe(JudgeWhen)

/**
 * **The judges that spend nothing**, and the list is shorter than 0061 §3's
 * example on purpose.
 *
 * `same-worktree` is the mechanical answer — *back to `implement` with the
 * error* — and it is a function in `packages/conductor/src/judge.ts`. A
 * **synchronous** one, which is what makes *spends no agent* a fact about its
 * type rather than a promise in prose: nothing that dispatches an agent can
 * answer without awaiting.
 *
 * 0061 §3's yaml also names `ask-or-assume` for `needs-input`, and it is **not
 * here, because nothing implements it**. A name the schema accepts and no code
 * answers is `#61` arriving through the one door this repository has decided it
 * will not leave open — the same rule that gives `merge:` one `strategy`: the
 * enum says what the code does, and grows when the code does.
 */
export { BUILT_IN_JUDGES, type BuiltInJudge, isBuiltInJudge } from './judges.ts'
import { BUILT_IN_JUDGES, isBuiltInJudge } from './judges.ts'

/**
 * Who decides a direction — **the built-ins, and the runtimes beside them**
 * (`#277`).
 *
 * It was this list while the plugin served no step, where the wider enum cost
 * nothing because every cell was refused; `#274` opened `at.proposed` and took the
 * runtimes out, on the one rule that governs both lists — *the enum says what the
 * code does, and grows when the code does* — because a `judge: claude-code` would
 * have resolved into a cell nothing dispatched. **The code does it now**, so the
 * list grows back: `judgeDeclaredAt` (`packages/conductor/src/judge.ts`) answers a
 * runtime as a runtime, and `conduct.ts`'s `ports.judge` is the seam where the
 * `Runtime` and the prompt are ([the-plugin-body.md](../../../doc/design/the-plugin-body.md) §5).
 *
 * **The two halves of the enum are two kinds of decider and not two spellings.**
 * A `BuiltInJudge` is a synchronous function and spends nothing, which is what its
 * own list promises; a `RuntimeId` here is **an agent, paid for a judgement**, and
 * a pass that declares one buys a dispatch every time that direction arrives.
 * `isBuiltInJudge` below is how a reader tells them apart, and nothing else should
 * be comparing a name to `"same-worktree"` by hand.
 *
 * **What it buys is the direction 0061 §3 calls the judgement.** `findings` was
 * seen 231 times in fourteen days and no built-in answers it — every one of those
 * reached a person with the rounds unspent — and it is the one arrival where *the
 * lines are wrong* and *the approach is wrong* are different answers. `red` and
 * `verify-failed` were seen sixty times between them and are mechanical, which is
 * what `BUILT_IN_JUDGES`'s one name is for: declaring a runtime for either is
 * paying an agent to reach a conclusion a `switch` reaches.
 *
 * `ask-or-assume` from 0061 §3's example is still out, and for the reason this
 * list has always had: nothing implements it.
 */
/**
 * The agents a recipe may name at `implement` and nowhere else yet (#1298): the mandatory ACP hook
 * (LINGTAI_HOOK_SOCKET, LINGTAI_HOOK_RUN_ID) is wired only on the implement path, so review and judges would fail
 * at dispatch, triage is excluded by `DiscussAgent`, and it is not sandboxed yet. The ACP runtime does ask for an
 * output schema in prose (#1300); wiring the hook at review and judges is the follow-up.
 * The recipe refuses each by name when it resolves, and the setup wizard never proposes one.
 */
export const IMPLEMENT_ONLY_AGENTS: readonly RuntimeId[] = ['copilot', 'antigravity']
export const isImplementOnlyAgent = (agent: string): boolean =>
  (IMPLEMENT_ONLY_AGENTS as readonly string[]).includes(agent)

export const JudgeName = z.enum([...BUILT_IN_JUDGES, ...RuntimeId.options])
export type JudgeName = z.infer<typeof JudgeName>

/**
 * **Which step is next when something refuses** — a name for the decision
 * `onOffer` and `Ceilings` make in `packages/conductor/src/run-attempt.ts`, which no
 * recipe can see, name or replace today (0061 §3).
 *
 * **One entry per `when:`, and that is the schema rather than a convention.**
 * `when:` is required and has no default, so no entry can answer for all five
 * directions. One judge for all of them pays an agent sixty times to reach a
 * mechanical conclusion — and worse, anyone replacing it has to reimplement the
 * mechanical branches correctly or the loop never terminates.
 *
 * **It declares no `rounds:` and no `restarts:`, and that is the safety
 * property rather than an omission** (0061 §3):
 *
 *     a misconfiguration that fails    is cheap — it errors, you fix it
 *     a misconfiguration that loops    is not — it never errors, it only spends
 *
 * A judge that could carry its own ceilings could answer *back to `implement`*
 * for ever, at ~31 turns and ~$3.40 a round
 * ([012 §3](../../../doc/experiments/012-where-the-turns-go.md)), and nothing
 * anywhere would report a fault. So the two bounds are universal keys on the
 * steps they bound — `rounds` on `implement`, `restarts` on `claim`, written
 * today as `runtime.limits` — and a recipe writing either under a judge is
 * refused by name, listing what this plugin does declare (0061 §9).
 *
 * > **`judge:` decides which step is next. The workflow decides which steps it
 * > may choose from.**
 *
 * The workflow's half is `stepsOnOffer` in
 * `packages/conductor/src/judge.ts`: it counts what is spent, works out the set
 * of steps on offer, and hands the judge that set as a fact. A judge answers
 * *which of these*, never *what is legal*.
 */
export const judgePlugin = definePlugin('judge', {
  replay: 'safe',
  /**
   * **Two of `DISPATCH`'s three, and leaving `prompt:` out is a decision** (0070 §3).
   *
   * A runtime `judge:` is *an agent, paid for a judgement*, and until `#314` it
   * was the only paid call in the pass with no way to name a model: measured on
   * `#300`, it answered in one turn for $0.42 beside an `implement` of 150 turns
   * and $22.56, and it is the cheap one that could not ask for a cheap model.
   * `model:` and `limits:` are the group's, with the group's meanings.
   *
   * `prompt:` is not spread in. What a judge is handed is `judgePrompt`'s — the
   * offered set and the reason the last step gave — and a key beside `judge:`
   * that could replace it would be a way to ask something other than the one
   * question this plugin exists to ask. 0070 leaves it open; this is it left open.
   *
   * **A built-in takes neither**, and that is refused on `Recipe` rather than by
   * a second schema: `same-worktree` is a synchronous function the router
   * applies, so it spends nothing and has no model to name.
   */
  fields: {
    /** A built-in, which spends nothing, or a runtime, which is a dispatch (`JudgeName`). */
    judge: JudgeName,
    /** The direction it answers. Required, undefaulted: one entry per `when:`. */
    when: NamedJudgeWhen,
    model: DISPATCH.model,
    limits: DISPATCH.limits,
  },
  /**
   * **`proposed` since `#274`, and it is the one step that routes** (0058 §3b).
   *
   * The key is the whole of what makes it legal there, and the reader is the
   * router rather than the pipeline: `judgeDeclaredAt`
   * (`packages/conductor/src/judge.ts`) takes the entry whose `when:` matches the
   * reason the last step gave, `conduct.ts` hands it `recipe.steps.proposed` at
   * `ports.judge`, and the pass applies its answer. So a `judge:` here never
   * becomes an `Action` — `actionsFromRecipe` passes it by for the reason `close:`
   * at `end` is resolved rather than run — and that is why opening the key is not
   * `#61`: the cell resolves *and* something calls it.
   *
   * **Nowhere else, and the reason is `nextOf`** (`packages/domain/src/attempt-next.ts`,
   * `#467`). A refusal at `build`, `review` or `merge` that falls to `nextOf`'s
   * `Propose` cell *travels* to `proposed` carrying its reason; the judge is
   * asked once, there, about wherever the pass got to. A
   * `judge:` declared at the refusing step would be a second router at a step that
   * has not finished deciding what its own ending is.
   */
  at: { proposed: notBuiltYet },
})

/**
 * **The bar: the severity at or below which a finding is filed instead of
 * refusing.** `minor` is what the code does today, and the default says so.
 *
 * Read off `SEVERITIES` in `packages/domain/src/events.ts` rather than spelled
 * out, because *at or below* is a comparison of two positions in that list and
 * a copy of the list here would be a second ladder to keep in order. A fourth
 * severity arrives in the enum, the schema and `decideBacklog` at once.
 */
export const BacklogBar = z.enum(SEVERITIES)
export type BacklogBar = z.infer<typeof BacklogBar>

/**
 * **Where a severity stops being an opinion and becomes an outcome** — a name
 * for `decideBacklog` and for `acceptFinding` / `declineFinding` in
 * `packages/conductor/src/backlog.ts` (`#137`,
 * [0038](../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md) §5).
 *
 * A reviewer returns findings with a severity and **no verdict**
 * ([0058](../../../doc/decisions-archive/0058-lingtai-is-a-development-pipeline.md) §3).
 * Something downstream has to say what a severity costs, and today that is two
 * somethings nobody can name, configure or replace: `verdictFor`
 * (`packages/actions/src/agent-action.ts`), which says what refuses, and a
 * literal `minor` in the reducer (`packages/projector/src/backlog.ts`), which says
 * what is filed. The value this plugin carries has to reach both, and
 * `CALLED_DIRECTLY.backlog` below is where that is said to whoever wires it.
 * Nearly half of what a reviewer says arrives at or below the bar —
 * **316 minor and 281 major of 660 findings across 231 refusals in 14 days**
 * ([012 §4](../../../doc/experiments/012-where-the-turns-go.md)) — so the
 * plugin that decides what happens to them is not a footnote.
 *
 * **It routes nothing, and that is the shape of it rather than a limitation.**
 * A step may hold plugins that route and plugins that only act; `judge:` is
 * the one that says which step is next, and `proposed` is still the only step
 * that routes at all. This one is an effect, like `end`'s two: it says which
 * findings are filed, and a filed finding **buys no round** because it never
 * refused. So it declares no `when:` — there is no direction for it to answer
 * — and a recipe writing one is refused by name, listing what it does declare
 * (0061 §9).
 *
 * **And it declares no `kinds:`.** `acceptFinding` is handed the recipe's
 * `source.kinds` so that an accepted entry cannot open an issue of a kind the
 * queue never sees; a second list here would be two answers to *what is a
 * kind*, which is exactly the copy `queuePlugin` shares `QUEUE_FIELDS` to
 * avoid. One list, in one place, doing the job it already does.
 *
 * **No `dedup:` either, because there is nothing to configure.** The same
 * minor raised in round 2 is the same entry: `findingKey`
 * (`packages/domain/src/backlog.ts:24`) is over the ticket, the step, the
 * action, the file and the normalised claim — **no run, no round, no sha** —
 * and the reducer writes `on conflict (project, key) do nothing`
 * (`packages/projector/src/backlog.ts:162`). A knob over a property that
 * already holds is a knob whose only reachable value is the one it has.
 */
export const backlogPlugin = definePlugin('backlog', {
  replay: 'safe',
  fields: {
    /** At or below this, a finding is filed and buys no round. `minor` today. */
    backlog: BacklogBar.default('minor'),
  },
  /** No step reads it — the bar is a literal in two reduces. `CALLED_DIRECTLY.backlog` says where. */
  at: {},
})

/**
 * **The closed set**, and the only list of plugins anywhere.
 *
 * It lists the plugins and not their fields: each of the thirteen above declares
 * what it accepts, and this array is what the resolve walks to find out *which*
 * of them an action names (0061 §9). Every declaration there is lives here, so
 * a key is a bare word and a word that is not one of these is refused. **A
 * declaration arriving from elsewhere does not change that** — 0067 §5 asks for
 * *a key, and a word already taken is refused*, which is this rule with a wider
 * set, not a namespace. What opening it costs is §6's three, and none of them
 * is here: `ActionKind` stops being read off this array, the step × kind matrix
 * becomes two, and a refusal has to name whose fault it is.
 *
 * **`refs:` is the first member that 0061 §3 did not name** (`#240`). The set
 * is not closed against *new* work: §3's list is the names the v2 file gives
 * code that already runs, and a plugin doing something no code did before joins
 * the same set by the same rules — a key, a schema, and an `at` saying which
 * steps it serves. **`file:` is the second** (`#300`): the first destination
 * 0066 §5 asks for, and the first member whose whole job is where an answer
 * *goes* rather than what a step checks.
 *
 * **Two of them serve no step, and they say so themselves** (0064 §4). `queue:`
 * and `backlog:` are
 * names for code the pass calls directly today, so their `at` is `{}` and
 * every step refuses them, by a sentence that says where that code is called
 * instead. That is the same two-valued rule a step nothing implements is held
 * to — **naming a thing is not wiring it** — read down the other axis.
 *
 * **It was five, and three of them have left.** `worktree:` went first (`#268`,
 * `at: { admit }`), `judge:` second (`#274`, `at: { proposed }`) and `merge:`
 * third (`#270`, `at: { merge }`) — each of them a key opened, a default
 * registered in `conduct.ts`'s `defaultsAt`, a body emptied and a
 * `CALLED_DIRECTLY` entry deleted in the one diff, which is what that rule
 * promised would happen and what makes the other two a statement about today
 * rather than a permanent shape.
 *
 * The twelfth was `assignee:`, and it is not missing: 0063 §3 makes it a field
 * of `queue:` rather than a plugin beside it, because the two answer one
 * question and `discover.ts` applies them in one pass over one GitHub response.
 *
 * `as const`, so `ActionKind` and `StepAction` are read off it rather than
 * written down a second time.
 */
/**
 * **Runs the ticket's acceptance cases in a named environment** (0132, #1648).
 *
 * `verify: web` reads the cases at `<ticket folder>/cases.md` for this ticket from the worktree, starts the
 * environment `verify.environments.web` declares, and has a model do each use case's steps. Green passes; red
 * is a refusal at `build` and buys a fix round whose brief quotes the failing step; **an environment that did
 * not work is not a refusal** — it goes to a person and buys no round (`environment`, 0108 §18).
 *
 * **Not a `run:`, on purpose.** A refused `run:` is rerun on the base to see whether the base was red too
 * (`baseIsRed`), and cases are red on the base by design. And it runs **outside the sandbox**: the
 * environment was listening before its command started, and a sandboxed command may not connect to a service
 * that was (#1819: it may start and reach its own local services, never one already listening) — which is why
 * `sandbox.required: true` refuses it at resolve (the environment's `setup` and `start` are the project's own
 * code).
 *
 * `replay: 'safe'`: each run writes only into a results directory and a `{tmp}` of its own (0108 §23).
 */
export const verifyPlugin = definePlugin('verify', {
  replay: 'safe',
  fields: {
    /** The name of an environment in the recipe's own `verify.environments`. */
    verify: z.string(),
  },
  /** After the `run:` checks: the pipeline stops at the first action that does not pass, so write it last. */
  at: { build: notBuiltYet },
})

/**
 * **Has an agent write the ticket's acceptance cases from its body, and commits them alone** (0132 §7, #1646, #1752).
 *
 * `acceptance: claude-code` at `implement`, beside the implementer's `agent:`, starts with it: it hands the ticket's
 * body, the design note, the recipe's `verify.example` and the seed frontmatter to the runtime (never the code),
 * parses its answer as cases, and once the implementer has finished and passed commits them at
 * `<ticket folder>/cases.md`, after the implementer's last commit. **Cases a person already wrote are kept as they
 * are** and no agent runs. It needs a `verify:` block: without one there is no path to commit to.
 *
 * It yields a design for `Asked` and for an unreadable answer, but **never returns a `document`**: the
 * drafter's is what `implement` is briefed with. `replay: 'safe'`: a redone `implement` writes the same path.
 */
export const acceptancePlugin = definePlugin('acceptance', {
  replay: 'safe',
  fields: {
    /** The runtime that writes the cases — the same enum as `agent:`. */
    acceptance: RuntimeId,
  },
  at: { implement: notBuiltYet },
})

export const PLUGINS = [
  runPlugin,
  agentPlugin,
  ticketPlugin,
  fileBriefPlugin,
  watchPlugin,
  humanPlugin,
  closePlugin,
  labelsPlugin,
  refsPlugin,
  worktreePlugin,
  mergePlugin,
  queuePlugin,
  judgePlugin,
  backlogPlugin,
  verifyPlugin,
  acceptancePlugin,
] as const

/**
 * One thing that runs at a step.
 *
 * The shape is GitHub Actions' — a `name`, exactly one key saying *which plugin
 * this is*, and that plugin's fields beside it. Copied rather than invented
 * because [ADR 0005](../../../doc/decisions-archive/0005-config-in-target-repo.md)
 * already frames a recipe as a workflow file, and a second dialect for the same
 * idea is a second thing to learn for no gain.
 *
 * A union rather than a discriminated union: the discriminator is *which key is
 * present*, which zod cannot switch on. **What that used to cost is gone**: a
 * malformed action gave the union's own unreadable error, because zod had tried
 * six schemas and could not say which one the writer meant. `actionsAt` asks
 * which key is present first and the plugin that owns it second, so the refusal
 * is that plugin's and names the field. This union is now only what gives the
 * closed set a single type.
 */
export const StepAction = z.union([
  runPlugin.schema,
  agentPlugin.schema,
  ticketPlugin.schema,
  fileBriefPlugin.schema,
  watchPlugin.schema,
  humanPlugin.schema,
  closePlugin.schema,
  labelsPlugin.schema,
  refsPlugin.schema,
  worktreePlugin.schema,
  mergePlugin.schema,
  queuePlugin.schema,
  judgePlugin.schema,
  backlogPlugin.schema,
  verifyPlugin.schema,
  acceptancePlugin.schema,
])
export type StepAction = z.infer<typeof StepAction>

/** The action's kind, for an event and for dispatch. Exactly one key decides it. */
export type ActionKind = (typeof PLUGINS)[number]['key']

/** The plugin an action names, against the closed set. */
export function pluginOf(action: unknown, plugins: readonly Plugin[] = PLUGINS): Plugin | null {
  return pluginNaming(action, plugins)
}

export function kindOfAction(action: StepAction): ActionKind {
  // The loop rather than `pluginOf`, which answers `null` for an action naming
  // two plugins: a resolved recipe can hold no such thing, and this is read on
  // the board's path where the first key is a better answer than none.
  for (const plugin of PLUGINS) if (plugin.key in action) return plugin.key
  return 'human'
}

/**
 * The resolved steps as anything outside a plugin may see them — every field a
 * plugin marked `noLog` standing in for itself (0061 §9).
 *
 * One function for the log, the board and a refusal, so all three learn a
 * secret field from the one declaration. It answers the object it was given
 * where there is nothing to withhold, which is every recipe today. What a
 * withheld field becomes, and why it is not simply dropped, is `withheld` in
 * `plugin.ts`: a value taken out of the hash would make two recipes that differ
 * in a credential one document (0047 §2).
 */
export function discloseSteps<Steps extends Readonly<Record<string, readonly StepAction[]>>>(
  steps: Steps,
  plugins: readonly PluginSecrets[] = PLUGINS,
): Steps {
  const shown: Record<string, unknown> = {}
  for (const [step, actions] of Object.entries(steps)) {
    shown[step] = actions.map((action) => disclose(action, plugins))
  }
  return shown as Steps
}

/**
 * **Which plugins serve this step**, read off their own declarations (0064 §4).
 *
 * This is what `KINDS_AT` was, and the difference is where it is written. The
 * table was a hundred and twenty cells answering two questions at once — *is
 * this plugin's output read here* and *has this step been built yet* — and
 * could not tell them apart, which is how `#231` died: it put configuration on
 * steps whose rows were empty for a reason that had nothing to do with what it
 * was asking for. A plugin's `at` can only answer the first.
 *
 * **The guard `#61` bought survives the move, and only its source changed.**
 * Ten cells were once accepted here, resolved into `StepsResolved`, printed by
 * `lingtai add`, drawn on the board — and never called; `merge` was a
 * sixteenth until `#58` built its pipeline. *A control the log claims and the
 * code does not have is worse than an unimplemented one, because every signal
 * an operator has says it is there.*
 */
function pluginsAt(step: Step, plugins: readonly Plugin[]): readonly Plugin[] {
  return plugins.filter((plugin) => servesStep(plugin, step))
}

/**
 * **`WHERE_INSTEAD` is gone, and `#266` is the diff its own rule named.**
 *
 * It held one sentence per step nothing implemented — *today `conduct.ts`
 * dispatches the implementing agent directly* — because *no plugin implements
 * this step* leaves an operator with a key and no next move. The rule beside it
 * was that an entry goes and an `at` key arrives in the same diff, and the entry
 * that outlived every other one was `implement`'s: `build` and `review` went on
 * 2026-09-27 (`a417908`), `admit` with `#268`, `claim` with `#269`, `design`
 * with `#265`, and `agentPlugin` serves `implement` since `#266`.
 *
 * So the table is empty rather than one row long, which is the same fact said
 * once: **every one of 0058 §3's ten steps has a plugin**. The branch below that
 * would have read it is still there and still reachable — `whyNoKindAt` takes a
 * plugin set, and a caller may hand it one that serves nothing — but nothing in
 * `PLUGINS` reaches it, and a sentence about where the work happens instead has
 * no step left to be about.
 */

/**
 * **Why a `judge:` belongs at `proposed` and nowhere else**, and what `proposed`
 * does with the ones it is given.
 *
 * `FILES_AND_ROUTES_NOTHING`'s sibling with the tense changed: `proposed` **reads** its
 * judges since `#274`, so this is no longer a promise about a step that does not
 * do it yet — it is the sentence somebody who wrote one at the wrong step is
 * answered with, and the reduction is what they get when they move it. `#269`
 * took the third sibling away, and took the promise with it: `FIRST_YIELDS` said
 * a `claim` list would reduce to *the first plugin that yields an item*, and what
 * `claim` actually runs is the pipeline — so the list is refused past one entry
 * rather than ordered by a priority it does not have (`queuePlugin`'s `at`).
 *
 * The clause that is not a reduction is the one worth the sentence. **The
 * workflow counts and the judge chooses** (0061 §3) — a judge is handed the set
 * of steps on offer and answers *which of these*, so no replaced judge can
 * widen a ceiling, and a judge that answers outside the set is refused by name
 * rather than obeyed. That is §8's rule once more: *a step refuses a plugin it
 * cannot run* becomes *a step refuses a destination it did not offer*.
 */
const ONLY_PROPOSED_ROUTES =
  '`proposed` is the only step that routes (0058 §3b), and a judge is asked there once about ' +
  'wherever the attempt got to: a refusal at this step *travels* to it carrying its reason ' +
  '(`nextOf` in `packages/domain/src/attempt-next.ts`), so a `judge:` here would be a ' +
  'second router at a step that has not finished deciding what its own ending is. Written at ' +
  '`proposed` it is read — `proposed` takes the one entry whose `when:` matches the reason the ' +
  'last step gave, one judge per direction, and only the `findings` one is a judgement worth an ' +
  'agent — and **the workflow counts, the judge chooses** (0061 §3): the workflow reads `rounds` ' +
  'and `restarts`, works out which steps are on offer, and hands the judge that set. The set ' +
  'depends on how far the attempt got and not only on what is left to spend, so a judge answers ' +
  'which of these and never what is legal, and one that returns a step it was not offered is ' +
  'refused by name'

/**
 * **Why a `merge:` belongs at `merge` and nowhere else**, and what the step does
 * with the one it is given.
 *
 * `ONLY_PROPOSED_ROUTES`'s sibling, and it is the *kind* that answers rather than
 * the step for the same reason that one is: every other branch of `whyThatPair`
 * says *what this step asks of an action*, and none of them can say this. A
 * `merge:` at `prepared` would otherwise fall through to a sentence about a hold
 * that cannot be answered — false where it is printed, which is the failure
 * opening `build` and `review` walked into on 2026-09-27 and the reason
 * `step-matrix.test.ts` pins sentences rather than keywords.
 *
 * The clause worth the sentence is the one that is not about placement:
 * **landing is the last thing a pass does and the only one that changes `main`**,
 * so it happens once, after every other step has passed, and a `merge:` earlier
 * on the spine would land a change the steps after it were about to judge.
 */
const ONLY_THE_LANE_LANDS =
  '`merge` is the last step before `end` and the only one that changes the base branch (0058 §3), ' +
  'so a `merge:` is read there and a pass lands once: every step before it has passed by the time ' +
  'it runs, which is what makes the merge the one the review was of, and a lane declared earlier on ' +
  'the spine would put a change on `main` while the steps after it were still deciding about it. ' +
  'Written at `merge` it is read — `integrate` in `packages/repo/src/integrate.ts` merges the branch ' +
  'into the base in a throwaway worktree, re-verifies against what landed in the meantime, and ' +
  'pushes — and **it reports a ' +
  "reason and decides nothing** (0058 §3c): a refusal carries the lane's own `conflict` or " +
  '`verify-failed` to `proposed`, which is where a round is bought for it. It declares no `base:` ' +
  'either, and that is deliberate rather than missing (0061 §4): the base is one value that flows, ' +
  'and a second home for it would let what an attempt lands disagree with what it was cut from'

/**
 * **Why a `worktree:` belongs at `admit` and nowhere else** — `ONLY_THE_LANE_LANDS`'s
 * sibling at the other end of the spine, and the fourth sentence answered by the
 * *kind*.
 *
 * It is here for the reason that one is, and `#306` is where the cost of its
 * absence was read off the code rather than guessed at: with no branch, a
 * `worktree:` at `proposed` or at `merge` fell past every step branch to
 * `whyThatPair`'s last paragraph and was refused with *a hold at `prepared`
 * cannot be answered* — a sentence about a **hold**, naming a step the operator
 * did not write, for a plugin that is neither. That is the *worse than no
 * reason* this function's docblock is about, and it had been printed at two
 * cells since `#270` gave `merge` a plugin, under a matrix that asserted only
 * that a refusal happened.
 *
 * The clause worth the sentence is the one that is not about placement: **the
 * cut is what every later step runs inside**, so it happens once and before
 * anything, and a `worktree:` further down the spine would move the ground under
 * work already written.
 */
const ONLY_ADMIT_CUTS =
  '`worktree:` is what `admit` does, and `admit` is the only step that does it (0058 §3): an attempt is ' +
  'cut one branch, before anything has been claimed against it or written in it, and every step ' +
  'after that one works inside what the cut made — so a `worktree:` further down the spine would ' +
  'move the ground under a change already written, and one before `admit` would ask for a tree while ' +
  'the item is still in the queue. Written at `admit` it is read — `createWorktreeAction` in ' +
  '`packages/actions/src/worktree-action.ts` provisions it, and a recipe that declares nothing there ' +
  'runs that same action off `branchOf`/`submodulesOf` (0065 §2) — and **the branch is `branch.main` ' +
  '(`branch.personal` in team mode) and nowhere else** (0104 §5): the base is one value that flows to ' +
  'the merge lane rather than a setting with two homes, so what an attempt lands cannot disagree with ' +
  'what it was cut from'

/** Why a `verify:` is not legal anywhere but `build` (#1648). */
const ONLY_BUILD_RUNS_THE_SCRIPT =
  "the ticket's acceptance cases are run against the change as built, once the `run:` checks beside it have " +
  'passed, and that is `build` — a refusal there buys a fix round, which no other step does for cases'

/**
 * Why an `acceptance:` is not legal anywhere but `implement` (#1752). One sentence at every step, `design` too: it
 * moved from there, and a recipe that still declares it there is told where it went.
 */
const ONLY_IMPLEMENT_WRITES_THE_SCRIPT =
  "the ticket's acceptance cases are written by an agent that starts beside the implementer and never sees " +
  'its code, so that what they check is what the ticket asked for rather than what was built — `acceptance:` ' +
  'moved from `design` to `implement:`, where it is declared beside the `agent:` and both start together'

/**
 * **Why a `queue:` belongs at `claim` and nowhere else** — `ONLY_ADMIT_CUTS`'s
 * sibling one step earlier, and the fifth sentence answered by the *kind*.
 *
 * The same two cells and the same paragraph: a `queue:` at `proposed` or at
 * `merge` was refused with *a hold at `prepared` cannot be answered* until
 * `#306`. And the accident that hid it is worth recording, because it is the one
 * a keyword assertion cannot see — that paragraph ends by offering `proposed` as
 * the remedy, so the refusal printed at `proposed` *contained the step name* and
 * read as though it were about the step it was asked about.
 *
 * The clause worth the sentence is the one about what a take is: **a pass is
 * about one item**, and the step that decides which is the first, so a second
 * take anywhere later would be a pass working one ticket while holding another.
 */
const ONLY_CLAIM_TAKES =
  '`queue:` is what `claim` does, and `claim` is the only step that does it (0058 §3): an attempt is ' +
  'about one work item, `claim` is where it is decided which, and every step after it is about that ' +
  'one — so a `queue:` further down the spine would have an attempt working one ticket while holding ' +
  'another. Written at `claim` it is read — `createQueueAction` in ' +
  '`packages/actions/src/queue-action.ts` re-reads the offer for the issue the attempt was pointed at, ' +
  'and a recipe that declares nothing there runs that same action off `queueOf(recipe)` (0065 §2) — ' +
  'and **it cannot refuse** (0058 §2): a claim that took nothing is holding nothing, so its three ' +
  'declines are reported as `did-not-finish` carrying `passed-over`, `not-claimed` or ' +
  '`claim-unconfirmed`, and never as a refusal that buys a round. What is *not* this plugin is the ' +
  'queue turn — `selectRunnable` in `packages/conductor/src/queue.ts` asks GitHub which issues are ' +
  'on offer before an attempt exists to have steps, and `backoff` is only read there'

/**
 * **Why a `file:` belongs at `design` and nowhere else** — `ONLY_CLAIM_TAKES`'s
 * sibling, and the sixth sentence answered by the *kind* (`#300`).
 *
 * It is here for the reason the other five are, and `#306` is what makes the
 * reason cheap to state rather than something to rediscover: with no branch, a
 * `file:` at `proposed` or at `merge` would fall past every step branch to
 * `whyThatPair`'s last paragraph and be refused with *a hold at `prepared`
 * cannot be answered* — a sentence about a **hold**, for a plugin that writes a
 * file, naming a step the operator did not write. Five openings shipped that and
 * each was caught by a reviewer; this one lands with the key.
 *
 * The clause worth the sentence is the one that is not about placement: **a
 * destination keeps what a step made, so it can only be written where something
 * is made.** `design` is the one step that produces a document
 * ([0066](../../../doc/decisions-archive/0066-a-large-answer-is-a-locator-on-the-log.md)
 * §3), and every other step's answer is a verdict, which is a sentence on the
 * log already and has nowhere to be kept.
 */
const ONLY_DESIGN_KEEPS =
  '`ticket:` keeps what a step *made*, and `design` is the one step that makes something large ' +
  '(0066 §3): the document goes to a path in the worktree and the path comes back as the locator, ' +
  'which is the fact `evidence` carries instead of the whole document. Every other step answers ' +
  'with a verdict — a sentence the log already holds — so there is nothing at one for a destination ' +
  'to keep. Written at `design` it is read — `createFileAction` in ' +
  '`packages/actions/src/file-action.ts` writes the file and commits it to the branch, which is the ' +
  'only way it outlives the worktree — and it is written **after** the action that drafts, because it keeps what an earlier ' +
  'entry in the same list produced and a `ticket:` written first has nothing to keep. What it returns ' +
  'is a string only this plugin reads (0066 §4): nothing in `packages/conductor` parses a locator, ' +
  'which is what lets a second destination join without the core learning about it'

/**
 * **Why a `file-brief:` belongs at `implement` and nowhere else** —
 * `ONLY_DESIGN_KEEPS`'s other end, and the seventh sentence answered by the
 * *kind* (`#301`).
 *
 * It lands with the key, which is the rule the six before it paid for: a plugin
 * whose output is one step's own work cannot be explained by a step branch,
 * because the sentence is about the plugin and is wrong at nine steps for one
 * reason. Without it a `file-brief:` at `proposed` or at `merge` would fall past
 * every step branch to `whyThatPair`'s last paragraph and be refused with *a
 * hold at `prepared` cannot be answered* — a sentence about a hold, for a plugin
 * that reads a file.
 *
 * The clause worth the sentence is the one that is not about placement: **a
 * design is read back by the step it was written for.** `implement` is the one
 * step that works from a document (0058 §3), so every other step either has no
 * design to be about or has already been briefed with one.
 */
const ONLY_IMPLEMENT_READS_IT_BACK =
  '`file-brief:` reads the design back from wherever a `ticket:` kept it, and `implement` is the step ' +
  'a design is *for* (0058 §3): `design` writes the document and `implement` is the one step that ' +
  'works from it, so the read belongs beside the agent that is briefed with it and nowhere else — at ' +
  '`design` there is no locator yet, and at every later step the change has already been written. ' +
  'Written at `implement` it is read — `createFileBriefAction` in ' +
  '`packages/actions/src/file-brief-action.ts` resolves the locator, reads the file and answers with ' +
  'the text, which `runActionPipeline` hands to the next action in the same list — and it is written ' +
  '**before** the `agent:` it briefs, because an action written after that one has nothing left to ' +
  'brief. What it reads is a locator only this plugin understands (0066 §4): a design kept somewhere ' +
  "else is read by that destination's own plugin here, and nothing in `packages/conductor` learns the " +
  'difference'

/**
 * **Why a `human:` and a `watch:` are refused at `merge`** — the subtraction
 * `#270` made, and the third sentence answered by the *pair* rather than by the
 * step alone.
 *
 * `ONLY_PROPOSED_ROUTES` and `ONLY_THE_LANE_LANDS` are its siblings, and it exists
 * for the same reason they do: without it these two cells fall through to
 * `whyThatPair`'s last paragraph, which explains that a hold at **`prepared`**
 * cannot be answered. That is true where it is written and false where it would
 * then be printed, which is the exact failure opening `build` and `review` walked
 * into and the reason `step-matrix.test.ts` pins whole sentences.
 *
 * The rule is 0058 §3b's, and it is about who a step may reach rather than about
 * what it asks of an action: `merge` has three ways out, and the third is
 * *anything else → `proposed`, **and only `proposed` may send it to a person***.
 * So the step where a proposed change is inspected — the approval, the glob, the
 * tamper check — is `proposed`, which is where that ADR's own open question puts
 * all three.
 *
 * **And since `#270` the mechanical half of it bites.** The landing is an action in
 * `merge`'s own list, so an approval declared after it would be asked after the
 * branch was already on the base: `#58` with the order reversed, against a merge
 * already made. Refusing the kind is what makes that unwritable rather than
 * something a position rule has to catch.
 */
const ONLY_PROPOSED_ASKS_A_PERSON =
  '`merge` may not reach a person, and that is the third of its three ways out (0058 §3b): a lane ' +
  'that refuses carries its reason to `proposed`, **and only `proposed` may send it to a person**. ' +
  'So the step where a proposed change is inspected — an approval, a glob over its files, the tamper ' +
  'check — is `proposed:`, and that is the step to write this at. Since `#270` the landing is itself ' +
  "an action in `merge`'s list (`mergePlugin.at.merge`), so a hold written here would be asked about a " +
  'merge the same list had already made — `#58` with the order reversed. A run that must not merge ' +
  'unattended is held at `proposed:`, which is before the lane, or by `lingtai run --no-merge`, whose ' +
  "hold is the conductor's own and composes ahead of the lane rather than being declared in the file"

/**
 * **What `proposed` will do with the one plugin of its three that decides
 * nothing about where the pass goes**, and the distinction is the whole of why
 * it is said here.
 *
 * `ONLY_PROPOSED_ROUTES`'s sibling, written for its reason: the reduction is the
 * step's and the step does not do it yet, so the refusal is the one place
 * somebody about to wire it meets the rule.
 *
 * **A step may hold plugins that route and plugins that only act.** `judge:`
 * routes — it answers which step is next — and `proposed` is the only step
 * that routes at all. This one is an effect, like `end`'s two: it decides
 * which findings are filed rather than where anything goes, so there is no
 * reduction over several entries to state and no `when:` to match. What it
 * does decide is what a severity **costs**, and *costs nothing* is the answer
 * worth spelling out: a finding at or below the bar never refused, so no
 * refusal exists for a judge to be asked about and no round is bought.
 */
const FILES_AND_ROUTES_NOTHING =
  'When a step does read it, `proposed` files every finding at or below the bar and **buys no ' +
  'round** for one — a finding that did not refuse is not a refusal, so nothing downstream is ' +
  'asked what to do about it. It routes nothing and carries no `when:`: a step may hold plugins ' +
  'that route and plugins that only act, and `judge:` is the one that says which step is next. ' +
  'Filing the same finding twice is not something a recipe can ask for either — `findingKey` in ' +
  "`packages/domain/src/backlog.ts` leaves out the run, the round and the sha, so round 2's " +
  "sighting lands on round 1's entry"

/**
 * **The same table read down the other axis**: a plugin the pass calls itself,
 * and where it calls it.
 *
 * `WHERE_INSTEAD` above was *this step is named and not built* and is empty
 * since `#266`; this is *this plugin is named and not read*. Both are `#61`'s failure caught before it can
 * happen, and both say the one thing an operator can act on — not *nothing
 * runs this* but **the code is already running, here, and the recipe is not yet
 * what tells it to**.
 *
 * Why the one left is declared at all before anything reads it: a plugin no
 * list carries is a plugin no step refuses
 * ([`the-v2-recipe.md`](../../../doc/design/the-v2-recipe.md) §3.2). Outside
 * the closed set, `backlog:` written under `end:` is *an action naming no
 * plugin* — a true refusal with the wrong subject, and the cell nobody
 * decided. Inside it, the refusal is the sentence below, and the day the file
 * becomes `steps:` this entry goes and an `at` key arrives on the plugin in
 * the same diff.
 *
 * **`judge:` was the fifth and `merge:` the fourth, and both are the day that
 * happened** (`#274`, `#270`). Each served no step while the pass's body did its
 * work; each serves one now — the router reads the `judge:` entry whose `when:`
 * matches, and `merge`'s own step runs the lane — and so their entries here went
 * with the keys that opened, which is the second half of the rule above, paid
 * out twice. What was true of them is `ONLY_PROPOSED_ROUTES` and
 * `ONLY_THE_LANE_LANDS` now, which are sentences about the pair rather than about
 * the plugin, because each is only wrong *at the other nine steps*.
 *
 * **`queue:` was the third and is `#269`**, which leaves one. It said *the queue
 * asks GitHub itself, before a pass exists to have steps*, and half of that is
 * still true and is not this table's business: `selectRunnable` in
 * `packages/conductor/src/queue.ts` still asks before any pass, and `claim` is the
 * pass's own re-read of the answer for the issue it was pointed at. The half that
 * has gone is *no step reads it* — `queuePlugin.at` carries `claim`, the action is
 * `createQueueAction`, and `queuePlugin`'s own comment is where that is said.
 *
 * `assignee:` was the sixth and the case that document wrote the rule about —
 * it had a row in 0061 §3 and appeared in no other list. It is gone from here
 * because 0063 §3 made it a field of `queue:` rather than a plugin, so the cell
 * it would have had does not exist; what was true of it is now carried by
 * `queuePlugin`'s `at`, which names `assigneeSkip` beside the other two.
 */
const CALLED_DIRECTLY: Partial<Record<ActionKind, string>> = {
  backlog:
    '**the bar is in two places and wiring one of them changes nothing.** `verdictFor` in ' +
    '`packages/actions/src/agent-action.ts` decides what **refuses**, off a hard-coded blocker-or-major; ' +
    '`backlogProjection` in `packages/projector/src/backlog.ts` decides what is **filed**, off a literal ' +
    '`minor`. They are one comparison written twice, in two packages that cannot see each other, and ' +
    '`decideBacklog` in `packages/conductor/src/backlog.ts` is that comparison as a function a recipe ' +
    "will hand its own value. **Both halves take it or neither does**: a step that replaces the reducer's " +
    'literal alone still gets `failed` out of `verdictFor` for a major, still records a refusal, and the ' +
    'reduce files only out of a passing step — so a recipe that said a major costs nothing would buy a fix ' +
    'round exactly as it does today, and read as honoured. What a person then does with a filed one is ' +
    '`acceptFinding` and ' +
    `\`declineFinding\` in the same module, which \`lingtai backlog\` and the board both call. ${FILES_AND_ROUTES_NOTHING}`,
}

/**
 * **Where a plugin does live**, for the refusal that has to say so.
 *
 * *`close:` does not implement `proposed`* is half an answer; *it serves
 * `end`* is the half somebody can act on, and it is read off the plugin's own
 * `at` rather than looked up anywhere (0064 §4).
 */
function servedBy(plugin: Plugin): string {
  return plugin.serves.length === 0
    ? 'it serves no step at all'
    : `it serves ${plugin.serves.map((served) => `\`${served}\``).join(', ')}`
}

/**
 * Why a step does not run a kind, in the words the refusal carries — or `null`
 * when it does.
 *
 * **The answer is the plugin's own `at`, and there is no table** (0064 §4).
 * What follows the *no* is not: a refusal that only said *not here* would
 * leave an operator with a recipe key and no next move, so every branch below
 * says where the thing they were trying to configure actually is.
 *
 * **Three kinds of no, and they are asked in this order.**
 *
 * - **A plugin no step reads** — `backlog:` alone, which serves nothing and is
 *   refused everywhere for one reason. Asked first, because a sentence about the
 *   *step* would be the less useful half of the truth at all ten: *no plugin
 *   implements `end`* would be right about a step nothing decides and leave a
 *   reader looking for the bar that files a finding, which `CALLED_DIRECTLY`
 *   names. **It was five**, and `worktree:` (`#268`), `judge:` (`#274`), `merge:`
 *   (`#270`) and `queue:` (`#269`) have each left it for a key of their own —
 *   which is what this branch shrinking looks like. `backlog:` is what is left.
 * - **A step no plugin implements**, which is the sentence the table could not
 *   say (0064 §1). An empty row read as *this step takes nothing*, which is
 *   indistinguishable from *nobody has built it* — and that ambiguity is how
 *   `#231` died. **No step in `PLUGINS` reaches it since `#266`**, which is what
 *   emptied `WHERE_INSTEAD`; a caller that hands in its own plugin set still can.
 * - **A step somebody implements and this plugin does not.** Then the useful
 *   thing is where this plugin *does* serve, and the reason is about the pair.
 */
export function whyNoKindAt(step: Step, kind: ActionKind, plugins: readonly Plugin[] = PLUGINS): string | null {
  const plugin = plugins.find((each) => each.key === kind) ?? null
  if (plugin !== null && servesStep(plugin, step)) {
    if (plugin.replay === 'external' && (REDO_STEPS as readonly string[]).includes(step))
      return (
        `\`${kind}:\` writes outside the attempt's worktree and branch, and a redo of \`${step}\` ` +
        '([0108](doc/decisions/0108-a-step-is-redone-whole.md) §12) would make it happen twice, so it cannot be ' +
        'redone (0108 §23). It belongs at `end`, which resolves once per outcome'
      )
    return null
  }

  const calledDirectly = CALLED_DIRECTLY[kind]
  if (calledDirectly !== undefined) {
    return (
      `no step reads a \`${kind}:\` action from the recipe yet — the plugin is the name ` +
      '[0061](doc/decisions-archive/0061-the-recipe-is-the-pipeline.md) §3 gives code the attempt already runs, and ' +
      `it is wired to the recipe by the ticket that makes the file \`steps:\`. Today ${calledDirectly}. ` +
      'Refused rather than accepted here because an action nothing reads would be resolved, recorded on ' +
      'the log, printed by `lingtai add`, drawn on the board — and never called (`#61`)'
    )
  }

  // **A step nobody has built, said as that and not as *it takes nothing*.**
  // Under the table these two were one empty row; under `at` they are the
  // presence or absence of a key, and this is the sentence that difference
  // buys — one somebody can act on, because it names what to write instead.
  if (pluginsAt(step, plugins).length === 0) {
    // **No `Today …` clause since `#266`**: it was `WHERE_INSTEAD`'s, one
    // sentence per step, and every step in `PLUGINS` has a key now — so what is
    // left is the refusal itself, for a caller that handed in a plugin set of
    // its own.
    return (
      `no plugin implements \`${step}\` — the step is named by ` +
      '[0058](doc/decisions-archive/0058-lingtai-is-a-development-pipeline.md) §3 so that the log, the recipe and the board ' +
      "have a word for it, and no plugin's `at` carries that key yet. " +
      'Refused rather than accepted here because an action at a step nothing implements would be resolved, recorded ' +
      'in `StepsResolved`, printed by `lingtai add`, drawn on the board — and never called (`#61`)'
    )
  }

  // Somebody serves this step and this plugin does not, so the answer leads
  // with where this one does live and then says why the pair is meaningless.
  const wrongStep =
    plugin === null
      ? `no plugin is named \`${kind}:\``
      : `\`${kind}:\` does not implement \`${step}\` — ${servedBy(plugin)}`
  return `${wrongStep}: ${whyThatPair(step, kind)}`
}

/**
 * Why this plugin's output would mean nothing at this step, said in the step's
 * own terms.
 *
 * **Answered by step first and by kind second, and the order is load-bearing.**
 * Every branch here was written when `prepared` was the only step that served
 * some kinds and refused others, so the three at the bottom name `prepared` in
 * as many words. `build` and `review` opened on 2026-09-27 and joined that
 * shape — an `agent:` at `build` stopped taking the *no plugin implements this
 * step* branch and fell through to a sentence saying *nothing has been
 * committed at `prepared`*, where in fact the agent has committed and the true
 * reason is that `agentPlugin` has no `build` key. A refusal naming a step the
 * operator never wrote, for a reason that is false where it is printed, is
 * worse than no reason: `step-matrix.test.ts` pins the sentence at each of
 * them rather than the keywords, because *contains the step name* passes on
 * the opening clause alone and let exactly this through.
 *
 * **So a branch here lands in the same diff as the key that needs it** — this
 * is the fourth thing 0065 §7's *one diff or not at all* covers, beside the
 * `at` key, the `defaultsAt` row and the emptied body. Until a step has a
 * plugin, `whyNoKindAt` answers every kind at it from the *no plugin implements
 * this* branch and never reaches here; the moment one arrives, every other kind
 * it does not serve falls through to the three paragraphs at the bottom and is
 * told about `prepared`. `admit` (`#268`), `merge` (`#270`), `claim` (`#269`),
 * `design` (`#265`) and `implement` (`#266`) each brought their own — **five for
 * five, and each one caught by the cold reviewer rather than by a test**, which
 * is what `#306` is about and what the case in `step-matrix.test.ts` now holds.
 *
 * **`judge:` is answered by kind before any step but `end`** (`#274`), and that
 * is the one inversion of the order above. Every other branch says *what this
 * step asks of an action*, and a judge is not an action: it is asked once a step
 * has already decided, so the true reason is the same at `prepared`, `build`,
 * `review` and `merge` alike — the router is `proposed`, and a refusal here
 * travels to it. `end` keeps its own sentence because it is the one that names
 * `judge:`'s `when:` in order to say what picks the three effects out.
 *
 * **And five kinds are answered that way now, not one** (`#306`, `#300`). `file:`
 * is the fifth and is the one that arrived with its branch rather than after it:
 * a destination keeps what a step *made*, which is a sentence about the plugin
 * and is wrong at nine steps for one reason (`ONLY_DESIGN_KEEPS`). `merge:` joined
 * it with `#270`; `worktree:` and `queue:` join it here, because the cells they
 * had at `prepared`, `proposed` and `merge` were being answered with the last
 * paragraph below — *a hold at `prepared` cannot be answered*, printed for a
 * plugin that is not a hold, at a step the operator did not write. The rule the
 * four share is that **their output is one step's own work**: a cut, a take, a
 * landing, a routing decision. No step branch can say why one is meaningless
 * somewhere else, because the sentence is about the plugin.
 *
 * So the step branches below answer exactly the four kinds a step *could*
 * plausibly carry — `run:`, `agent:`, `watch:`, `human:` — and
 * `step-matrix.test.ts` asserts, cell by cell, that each of those is answered by
 * a sentence no other step gives: the fall-through that five openings shipped is
 * a red test rather than a reviewer's good day.
 */
function whyThatPair(step: Step, kind: ActionKind): string {
  if (step === 'end') {
    return (
      '`end` fires on every terminal outcome and produces no verdict, so the only actions it can ' +
      'carry are the three that run for effect — `close:`, `labels:` and `refs:`, whose `when:` is ' +
      'which of those outcomes it was. It is not that they are the plugins with a `when:` field: ' +
      '`judge:` declares one too and reads the reason the last step gave (`#238`), so what picks ' +
      'these three out is the kind and never the shape'
    )
  }
  if (kind === 'judge') return ONLY_PROPOSED_ROUTES
  if (kind === 'merge') return ONLY_THE_LANE_LANDS
  if (kind === 'worktree') return ONLY_ADMIT_CUTS
  if (kind === 'queue') return ONLY_CLAIM_TAKES
  if (kind === 'verify') return ONLY_BUILD_RUNS_THE_SCRIPT
  if (kind === 'acceptance') return ONLY_IMPLEMENT_WRITES_THE_SCRIPT
  if (kind === 'ticket') return ONLY_DESIGN_KEEPS
  if (kind === 'file-brief') return ONLY_IMPLEMENT_READS_IT_BACK
  // Before the step branches and not after them, for `judge:`'s reason (`#270`):
  // what is wrong with a hold at `merge` is not what `merge` asks of an action but
  // who it may reach, and the sentence below about `prepared` would otherwise be
  // printed at a step where it is false.
  if (step === 'merge' && (kind === 'human' || kind === 'watch')) return ONLY_PROPOSED_ASKS_A_PERSON
  if (kind === 'close' || kind === 'labels' || kind === 'refs') {
    return 'it is an effect rather than a verdict, and only the `end` step carries out effects'
  }
  if (step === 'review') {
    return (
      '`review` returns findings and judges nothing (0058 §3b) — `run-attempt.ts` makes its ending `passed` ' +
      'whatever the action said, so a verdict declared here is one the step throws away, and `agent:` ' +
      'is the only plugin that answers with findings rather than with a verdict. A command that decides ' +
      "whether the diff stands is a `run:` at `build`; a glob over it or a hold on it is `proposed`'s"
    )
  }
  if (step === 'build') {
    return (
      '`build` is the independent build of what was written (0058 §3), and what it asks of an action is ' +
      "a command's exit code or the cases' verdict — `run:` and `verify:` are the two plugins declared there, and none of the other three " +
      'builds anything. An agent asked to would be paid to read, and a cold read of the diff is ' +
      "`review`; a glob over the diff's file list and a hold on it are questions about a change already " +
      'built, which is `proposed`'
    )
  }
  if (step === 'claim') {
    return (
      '`claim` picks the ticket the attempt is about and does nothing else (0058 §3), so the only plugin ' +
      'it carries is the one that picks — `queue:`, which is the key `queuePlugin` declares there. ' +
      'Nothing has been claimed, cut or written when this step runs, so a command has no worktree to ' +
      'run in and belongs at `prepared`, an agent has no diff to read and a glob no file list to ' +
      'match. A hold is the one that reads as though it would work: asked here it is asked either ' +
      'about no ticket at all, or about one this run is already holding for the whole of the wait. ' +
      '`lingtai ask` is the question that belongs before a claim — it holds the item in the queue, ' +
      'and it is answered without a run having been paid for'
    )
  }
  if (step === 'admit') {
    return (
      '`admit` cuts the branch an attempt owns and does nothing else (0058 §3), so the only plugin it ' +
      'carries is the one that cuts — `worktree:`, which is the key `worktreePlugin` declares there. ' +
      'There is no worktree until this step has made one, so a command has nowhere to run and belongs ' +
      'at `prepared`, and nothing has been written, so an agent has no diff to read and a glob no file ' +
      'list to match. A question that has to be asked before anything is spent is `lingtai ask`, which ' +
      'holds the item in the queue rather than a run that has already paid for a clone'
    )
  }
  if (step === 'design') {
    return (
      '`design` produces a document before any code, or nothing, which is an answer (0058 §3), so the ' +
      'two plugins it carries are the one that can write one — `agent:`, which is the key `agentPlugin` ' +
      'declares there, and at this step it drafts rather than reviews — and the one that keeps it, ' +
      '`ticket:`, which writes it to a path and returns that path as the locator. No code has been written when ' +
      'this step runs, so a command has no diff to check and belongs at `build`, a cold read of one is ' +
      '`review`, and a glob has no file list to match. A hold is the one that reads as though it would ' +
      'work: a question about a change is a question about a change that exists, and `proposed:` is ' +
      'where there is a diff to ask it about'
    )
  }
  if (step === 'implement') {
    return (
      '`implement` is the change itself (0058 §3), so the plugins it carries are the one that writes ' +
      'it — `agent:`, which is the key `agentPlugin` declares there, and at this step it implements ' +
      "rather than reads — the one that writes the ticket's acceptance cases beside it, `acceptance:` " +
      '(#1752), and the one that may run a mechanical fix-up after it, `run:` (`#390`), ' +
      "which commits what it changed rather than judging it. The step's own receipt is a commit " +
      '(0057 §2), which is what a glob and a hold cannot leave: a cold read of the change is `review`, ' +
      'and a glob over its file list and a hold on it are questions about a change already made, ' +
      'which is `proposed`'
    )
  }
  if (kind === 'agent') {
    return 'nothing has been committed at `prepared`, so a cold reviewer would be given no diff to read'
  }
  if (kind === 'watch') {
    return 'nothing has been committed at `prepared`, so the globs would be matched against no file list'
  }
  return (
    'a hold at `prepared` cannot be answered — the run is released back to the queue and the ' +
    'question goes with it, so the item would re-claim, re-install and ask again on every attempt. ' +
    'Ask before the claim with `lingtai ask`, or at `proposed`, where there is a diff to approve'
  )
}

/**
 * The refusal, in the one wording the schema and `actionsFromRecipe` both use.
 *
 * **`tail` is the rest of the sentence, and it has a default rather than a
 * second function** (0061 §9). §8's rule grew one clause — *a step refuses a
 * plugin it cannot run, and a plugin refuses a field it does not understand* —
 * and the two halves of it have to read as one rule: the same opening names the
 * action, its kind and the step either way, and only what follows differs.
 */
export function kindRefusedAt(
  step: Step,
  kind: ActionKind,
  action: string,
  why: string,
  tail = 'Refusing rather than accepting it: an action that is silently absent is worse than a run that will not start.',
): string {
  return `the "${action}" action is a "${kind}" at the "${step}" step, and ${why}. ${tail}`
}

/** What a plugin's own refusal of a field says after the sentence above. */
const REFUSED_WHEN_IT_RESOLVED =
  'Refused when the recipe resolves, before a worktree, before an agent, before any money.'

/** What an action naming no plugin, or two, is told — and what the legal names are. */
function pluginRefusedAt(step: Step, action: unknown, named: readonly Plugin[]): string {
  const called = nameOf(action)
  const legal = PLUGINS.map((plugin) => `"${plugin.key}"`).join(', ')
  /**
   * **`discuss:` by name, ahead of the generic *names no plugin* refusal**
   * (0061 §6, `#243`).
   *
   * `discuss` is not in `PLUGINS`, so a `- discuss: …` action would otherwise
   * fall into the sentence below and read as a typo — *names no plugin, and
   * the legal ones are* — which is true but not why. It is a top-level node
   * beside `steps:` and `subscribers:` rather than a plugin any step runs: a
   * discussion is started by a person, runs while nothing else is, and
   * advances no work item, so there is no step it could be declared at.
   */
  if (named.length === 0 && typeof action === 'object' && action !== null && 'discuss' in action) {
    return (
      `the "${called}" action at the "${step}" step names \`discuss\`, which is not a plugin any step ` +
      'runs — a discussion is a top-level node beside `steps:` and `subscribers:` (0061 §6): it is ' +
      'started by a person, runs while nothing else is, and advances no work item. Move it to ' +
      '`discuss:` at the top of the file, beside `steps:`.'
    )
  }
  return named.length === 0
    ? `the "${called}" action at the "${step}" step names no plugin — an action carries exactly one of ` +
        `${legal}, and that key is what it is. Refusing rather than accepting it: an action that is ` +
        'silently absent is worse than a run that will not start.'
    : `the "${called}" action at the "${step}" step names ${named.length} plugins — ` +
        `${named.map((plugin) => `"${plugin.key}"`).join(' and ')} — and an action carries exactly one. ` +
        "Which of them was meant is not Lingtai's to guess."
}

/** What a refusal calls an action whose `name` may itself be what is wrong. */
function nameOf(action: unknown): string {
  const written = (action as { name?: unknown } | null)?.name
  return typeof written === 'string' ? written : '(unnamed)'
}

/**
 * One step's actions: the plugin each one names, checked by that plugin, and
 * **every** problem in one answer.
 *
 * The refusal is here rather than in the conductor because this is the file a
 * recipe is read by, and a step that cannot run the action should say so when
 * the recipe resolves — before a ticket is claimed, a worktree cut, or an
 * install paid for. `lingtai doctor`, `lingtai add` and every pass resolve the
 * recipe, so all three name it.
 *
 * **Three questions in order, and each one is somebody's.** *Which plugin is
 * this* is the shape's, *may this step run it* is the step's (`whyNoKindAt`),
 * and *are these its fields* is the plugin's (`readFields`). They stop at the
 * first that answers, because a field's wording is moot under an action the
 * step will not run at all — but an action that stops does not stop the ones
 * after it, and a step that stops does not stop the other nine. A resolve that
 * halted at the first bad field would make a person fix one thing per attempt,
 * which is `#222`'s lesson about the build step applied to configuration.
 *
 * **Then six questions about the list rather than about one action**, asked
 * last because each is only answerable once the entries either side have been
 * accepted: *does this step cut twice* (`#268`), *does it take twice* (`#269`),
 * *is anything written after the lane* and *is a step written with no lane at
 * all* (both `#270`), *is a destination written before the thing it keeps*
 * (`#300`), and *does a name repeat within the step* (0110 §9, `#499`). They
 * are the only rules here about an action's neighbours, and each exists
 * because the plugin it is about does something the rest do not — two of them
 * *make* what the pass is about, the worktree and the work item, two are the
 * one action that changes the base branch, asked from both sides (nothing may
 * follow the lane, and a written step that could land may not omit it), one
 * is the one that keeps rather than makes or judges, so its place in the list
 * is the whole of whether it has anything to keep, and the last is what later
 * finds an action's spend on the log, which only a unique name can do.
 *
 * `z.unknown()` rather than the union, so the dispatch is the key's and not
 * zod's: a union tries six schemas and reports six failures about one action.
 */
function actionsAt(step: Step) {
  return z
    .array(z.unknown())
    .transform((written, ctx) => {
      const resolved: StepAction[] = []
      /** Where each accepted `worktree:` was written, for the refusal below. */
      const cuts: number[] = []
      /** Where each accepted `queue:` was written, for the refusal below. */
      const takes: number[] = []
      /** Where an accepted `merge:` was written, if one has been — the refusal below. */
      let landsAt: number | null = null
      /** Where each accepted `implement:` `run:` was written, for the refusal below. */
      const implementRuns: number[] = []
      /** Whether `implement:` accepted an `agent:` — the refusal below asks only this. */
      let implementHasAgent = false
      /** The index of the `ticket:` entry accepted at this step, for the refusal of a second one. */
      let ticketAt: number | null = null
      /** The first index of each accepted entry's `name` — the refusal below. */
      const namesAt = new Map<string, number>()
      written.forEach((action, i) => {
        const named = pluginsNamed(action, PLUGINS)
        const plugin = pluginNaming(action, PLUGINS)
        if (plugin === null) {
          ctx.addIssue({ code: 'custom', path: [i], message: pluginRefusedAt(step, action, named) })
          return
        }
        const kind = plugin.key as ActionKind
        const why = whyNoKindAt(step, kind)
        if (why !== null) {
          ctx.addIssue({ code: 'custom', path: [i], message: kindRefusedAt(step, kind, nameOf(action), why) })
          return
        }
        const read = readFields(plugin, action)
        if (read.problems !== undefined) {
          for (const problem of read.problems) {
            ctx.addIssue({
              code: 'custom',
              path: [i, ...problem.at],
              message: kindRefusedAt(step, kind, nameOf(action), problem.why, REFUSED_WHEN_IT_RESOLVED),
            })
          }
          return
        }
        /**
         * **The lane is the last action at its step, and anything written after
         * it is refused** (0065 §8, `#270`).
         *
         * Asked in the loop rather than after it because the entries arrive in
         * order, so *a lane has already been accepted* is the whole of the
         * question — and it catches a second `merge:` by the same clause that
         * catches a `run:`, since both are *something after the thing that
         * lands*.
         *
         * The failure it removes is not a style one. Every declared action at a
         * step runs (0065 §2) and the pass reads its ending off the pipeline, so
         * a `run: pnpm smoke` written after the lane runs on a branch already on
         * the base: the merge happened, the check fails, `endingOf` reports
         * `merge` refused, no `TicketLanded` is appended, `end`'s `when:
         * landed` effects never fire, and the item is blocked with its diff on
         * `main` for a later pass to work again. A check that must gate the merge
         * goes before the lane, which is where a reader would write it anyway.
         */
        if (landsAt !== null) {
          ctx.addIssue({
            code: 'custom',
            path: [i],
            message: kindRefusedAt(
              step,
              kind,
              nameOf(action),
              `the "${step}" step lands the branch at entry ${landsAt}, and the lane is the last action ` +
                'a step carries. This one is written after it, so it would run on a change already on the ' +
                'base branch — and a verdict it gave there would report the step refused while the merge ' +
                'stood, leaving the diff landed and the ticket blocked. Write it before the lane',
              REFUSED_WHEN_IT_RESOLVED,
            ),
          })
          return
        }

        /**
         * **A destination is written after the thing it keeps** (`#300`).
         *
         * `file:` keeps a document an earlier entry in the same list made —
         * `runActionPipeline` hands each result's document forward on
         * `ActionContext.design` — so a `file:` at entry 0 has nothing to keep.
         * What it would do is pass having written nothing, with a locator nobody
         * can follow and a card saying the step kept a design: `#61`'s failure
         * reached through an order rather than through a missing call site, and
         * silent in the direction that matters, because the recipe reads as
         * though the design is being kept.
         *
         * Asked in the loop for the lane's reason — the entries arrive in order,
         * so *is this the first* is the whole of the question — and by position
         * rather than by naming `agent:`, because *which plugin makes a document*
         * is that plugin's to know (0031 §1) and a list of them here would be a
         * list to keep true.
         */
        if (kind === 'ticket' && i === 0) {
          ctx.addIssue({
            code: 'custom',
            path: [i],
            message: kindRefusedAt(
              step,
              kind,
              nameOf(action),
              'it is the first action there, and a `ticket:` keeps what an earlier ' +
                'action made rather than making anything itself — so written first it has nothing to ' +
                'keep, and would pass having written no file and returned no locator. Write it after ' +
                'the action that drafts the document',
              REFUSED_WHEN_IT_RESOLVED,
            ),
          })
          return
        }

        /**
         * **One `ticket:` at a step** (#1722): it names the ticket's one folder, so a second would name another,
         * and the design note and the cases could land in two. Refused here, beside the first-position rule.
         */
        if (kind === 'ticket') {
          if (ticketAt !== null) {
            ctx.addIssue({
              code: 'custom',
              path: [i],
              message: kindRefusedAt(
                step,
                kind,
                nameOf(action),
                `the "${step}" step already has a \`ticket:\` at entry ${ticketAt}, and a ticket has one folder — ` +
                  'it holds the design note and the cases, so a second would name another. Write one',
                REFUSED_WHEN_IT_RESOLVED,
              ),
            })
            return
          }
          ticketAt = i
        }

        /**
         * **And a brief is written before the thing it briefs** (`#301`).
         *
         * The mirror of the rule above, and the same failure read from the other
         * end: `file-brief:` reads a design back and hands it forward on
         * `ActionContext.design`, which only the entries **after** it are given
         * — so one written last has nothing to brief. What it would do is pass
         * having read a file nobody was dispatched with, on a card saying the
         * step read the design: `#61` reached through an order again, and silent
         * in the direction that matters, because the recipe reads as though the
         * agent is being handed the document.
         *
         * By position rather than by naming `agent:`, for the reason the rule
         * above is: *which plugin is briefed by a design* is that plugin's to
         * know (0031 §1), and a list of them here would be a list to keep true.
         */
        if (kind === 'file-brief' && i === written.length - 1) {
          ctx.addIssue({
            code: 'custom',
            path: [i],
            message: kindRefusedAt(
              step,
              kind,
              nameOf(action),
              'it is the last action there, and a `file-brief:` reads the design back *for* the ' +
                'actions written after it rather than doing anything itself — so written last it has ' +
                'nothing to brief, and would pass having read a file no agent was dispatched with. ' +
                'Write it before the action that writes the change',
              REFUSED_WHEN_IT_RESOLVED,
            ),
          })
          return
        }

        /**
         * **A `:` in a declared name is the conductor's, not the operator's**
         * (0110 §9, `#503`). `conduct.ts` appends a signoff of its own —
         * `conductor:judge` or `conductor:unfixed` — naming it inside the
         * stopping step's action namespace, and a declared action sharing that
         * key would have the signoff overwrite it on the log: the refusal it
         * carried erased from `task_view` and excluded from what an approval
         * must ask a reason for. Refusing any `:` here, ahead of the
         * uniqueness check below, is what turns `conductor:` into a namespace
         * a recipe cannot collide with rather than a convention it happens not
         * to.
         */
        const entryName = nameOf(action)
        if (entryName.includes(':')) {
          ctx.addIssue({
            code: 'custom',
            path: [i],
            message: kindRefusedAt(
              step,
              kind,
              entryName,
              `its name contains ":", which is reserved for the conductor's own actions ` +
                '(0110 §9) — a declared name sharing one could be overwritten by a signoff the ' +
                'conductor appends under the same key. Give this one a name with no ":"',
              REFUSED_WHEN_IT_RESOLVED,
            ),
          })
          return
        }

        /**
         * **An action's `name` is unique within its step** (0110 §9): `step`,
         * `name` and `round` are what find the `RunSpent` for an action, and
         * that holds only while no two actions in one step share a name.
         *
         * Checked here, where `cuts` and `takes` are filled, so a refused
         * entry — one that never reached `resolved` — is never compared.
         */
        const firstAt = namesAt.get(entryName)
        if (firstAt !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [i],
            message: kindRefusedAt(
              step,
              kind,
              entryName,
              `the "${step}" step already names an action "${entryName}" at entry ${firstAt}, and an ` +
                "action's name must be unique within its step — `step`, `name` and `round` are what " +
                'find its spend on the log (0110 §9). Give this one a different name',
              REFUSED_WHEN_IT_RESOLVED,
            ),
          })
          return
        }
        namesAt.set(entryName, i)

        if (kind === 'worktree') cuts.push(i)
        if (kind === 'queue') takes.push(i)
        if (kind === 'merge') landsAt = i
        if (step === 'implement' && kind === 'run') implementRuns.push(i)
        if (step === 'implement' && kind === 'agent') implementHasAgent = true
        resolved.push(read.value as StepAction)
      })
      /**
       * **One cut, and a second `worktree:` is refused rather than merged**
       * (`#268`).
       *
       * Every declared action at a step runs (0065 §2), so two of these would
       * cut the same path twice — and the accessors would have to pick one, leaving
       * the other displayed on the board, hashed into `configHash` and recorded
       * in `StepsResolved` while something else is what ran. That is `#61`'s
       * shape reached through a duplicate rather than through a missing call
       * site, and it is the one plugin it can happen to: `worktree:` is the only
       * one that *makes* what the rest of the pass works in, so where a second
       * `run:` is two commands, a second `worktree:` is two answers to one
       * question. Which was meant is not Lingtai's to guess.
       */
      for (const i of cuts.slice(1)) {
        ctx.addIssue({
          code: 'custom',
          path: [i],
          message: kindRefusedAt(
            step,
            'worktree',
            nameOf(written[i]),
            `the "${step}" step already cuts a worktree at entry ${cuts[0]}, and a step cuts one or ` +
              'none. Two of them would cut the same path twice, and the base a reading shows would ' +
              'not be the base the attempt was cut from',
            REFUSED_WHEN_IT_RESOLVED,
          ),
        })
      }
      /**
       * **One take, and a second `queue:` is refused rather than ordered**
       * (`#269`).
       *
       * 0061 §2 said a `claim` list would reduce to *the first plugin that yields
       * a work item*, and `FIRST_YIELDS` promised it in the refusal `queue:` used
       * to carry. What `claim` actually runs is `runActionPipeline`, which stops
       * at the first action that did **not** pass — so two entries are *both must
       * agree*, and the second is never reached where the first took the ticket.
       * A list whose order reads as a priority it does not have is `#61`'s shape
       * through a duplicate: resolved, printed by `lingtai add`, drawn on the
       * board, and not what ran.
       *
       * `worktree:`'s sibling above and refused for the same half of the reason —
       * `queue:` is the other plugin that *makes* something the rest of the pass
       * is about rather than judging something already there, so where a second
       * `run:` is two commands, a second `queue:` is two answers to *which
       * ticket*. Which was meant is not Lingtai's to guess.
       */
      for (const i of takes.slice(1)) {
        ctx.addIssue({
          code: 'custom',
          path: [i],
          message: kindRefusedAt(
            step,
            'queue',
            nameOf(written[i]),
            `the "${step}" step already takes a ticket at entry ${takes[0]}, and a step takes one or ` +
              'none. The pipeline stops at the first action that did not pass, so a second one is ' +
              'never reached where the first took the ticket and is *also required* where it did not — ' +
              'which is not the priority order a list reads as',
            REFUSED_WHEN_IT_RESOLVED,
          ),
        })
      }
      /**
       * **A step that is written and does not land is refused** (`#270`).
       *
       * What has no reading is a `merge:` carrying checks and no lane. Every
       * declared action at a step runs (0065 §2) and the pass reads the step's
       * ending off the pipeline, so a list of green checks with nothing that
       * lands reports the step **passed** and `outcomeOf` reads `landed`. What
       * does not follow is a landing: the append is guarded on the lane's own
       * commit — `const merged = landedAt(); if (outcome === "landed" && merged
       * !== null)` in `conduct.ts` — and no lane ran, so there is no
       * `TicketLanded`, no `endPlan`, `end`'s `when: landed` effects never
       * fire, the issue is never closed, and the pass falls through to the
       * failed tail under *the pass ended without landing and without asking
       * anybody*. The next pass takes the same ticket and buys a fresh agent for
       * a diff still sitting on the branch. That is `#61`'s failure —
       * configured, drawn, and not what ran — reached through an omission rather
       * than a duplicate, and it is silent in the one direction that costs money.
       *
       * **`merge: []` is a different statement, which is why this cannot simply
       * demand a non-empty list — and it is not a step that runs nothing.**
       * 0065 §6 *decides* the empty list will mean that, and that part of §6 is
       * unbuilt: `StepMap` resolves `[]` and an omitted key to the same value, so
       * at the seam `merge: []` takes the default lane and **merges**
       * (`conduct.ts`'s `defaultsAt`, and `conduct-a-whole-attempt.test.ts`'s *lands
       * onto main with `merge: []`*), which is what this repository runs on.
       * Either reading refuses a rule demanding a non-empty list: today it would
       * refuse this machine's own recipe, and after §6 it would refuse the
       * deliberate *land nothing*. So the question asked here is *is this step
       * written, and does nothing in it land*, and an empty list is not written —
       * which is why the refusal below does not offer it as a way to land
       * nothing. The hold that does that is a `human:` at `proposed:`.
       *
       * Scoped by `whyNoKindAt` rather than by naming the step, because *is the
       * lane on offer here* is the plugin's own `at` to answer (0064 §4) and a
       * second step that lands would otherwise get the rule silently skipped.
       *
       * Asked only where every entry resolved, because a refused entry may have
       * been the lane: *is a lane present* is not answerable about a list one of
       * whose actions Lingtai could not read. The person fixes that one, and
       * this rule sees the list on the next resolve.
       */
      if (
        written.length > 0 &&
        resolved.length === written.length &&
        landsAt === null &&
        whyNoKindAt(step, 'merge') === null
      ) {
        ctx.addIssue({
          code: 'custom',
          path: [],
          message:
            `the "${step}" step is written with ${written.length} action` +
            `${written.length === 1 ? '' : 's'} and none of them is the lane, so the step would ` +
            'pass having landed nothing — and nothing follows from that: the `TicketLanded` ' +
            "append is guarded on the lane's own commit, so the attempt falls through to the failed " +
            'tail, releases the ticket and buys a second agent for the same diff. Write the lane ' +
            `last. An empty "${step}: []" resolves, but it is not the way to land nothing — the ` +
            'conductor reads it as the omitted key, so the default lane runs and the branch merges ' +
            '(0065 §6 decides otherwise and is not built yet). To hold an attempt before anything ' +
            'lands, declare a `human:` action at `proposed:`. ' +
            REFUSED_WHEN_IT_RESOLVED,
        })
      }
      /**
       * **A written `implement:` that carries a `run:` and no `agent:` is
       * refused** (`#390`), the mirror of the rule above for a written `merge:`
       * carrying checks and no lane.
       *
       * `run:` at `implement` is a mechanical fix-up *after* the agent
       * (`whyThatPair` above) — it is never a substitute for one. But
       * `actionsAt`'s substitution rule (`conduct.ts`) only replaces the default
       * implementing agent when the step resolves with *no* declared actions:
       * `implement: [{ name: format, run: pnpm fmt }]` resolves with one, so the
       * default agent is never built and nothing is dispatched at all. `pnpm
       * fmt` then finds nothing to commit, `implement` passes carrying no head,
       * `build` passes on the base, the cold reviewer at `review` is paid a turn
       * to read an empty diff, and the lane refuses `no-commits` with nothing in
       * the refusal naming the agent that never ran — on every pass.
       *
       * Asked only where every entry resolved, for `landsAt`'s reason: a refused
       * entry may have been the agent, and *is one present* is not answerable
       * about a list Lingtai could not fully read.
       */
      if (
        step === 'implement' &&
        written.length > 0 &&
        resolved.length === written.length &&
        implementRuns.length > 0 &&
        !implementHasAgent
      ) {
        ctx.addIssue({
          code: 'custom',
          path: [],
          message:
            `the "implement" step is written with ${written.length} action` +
            `${written.length === 1 ? '' : 's'} and none of them is an agent, so the step would ` +
            'pass having dispatched nobody: `run:` there is a fix-up after the agent and never a ' +
            'substitute for one, but a written `implement:` replaces the default implementing agent ' +
            'whether or not it declares one. Write the agent in this list too, or write nothing and ' +
            'let the default run it. ' +
            REFUSED_WHEN_IT_RESOLVED,
        })
      }
      return resolved
    })
    .default([])
}

/**
 * What runs at each of the ten steps.
 *
 * Every step is present and defaults to empty, which is the whole design in
 * one line: **an unconfigured step is skipped, and the skip is visible.** A
 * missing key here is not "undefined", it is "nothing runs, and the board says
 * so" (ADR 0016 §4). That is also
 * [0061](../../../doc/decisions-archive/0061-the-recipe-is-the-pipeline.md) §5 — *the
 * file may omit a step; the resolved recipe may not* — and this object is the
 * mechanism that ADR names.
 *
 * Order within a step is the array's. The first refusal wins and the actions
 * after it do not run — continuing would spend money producing verdicts about a
 * diff that is not going anywhere.
 *
 * **Strict, and that is what makes the closed set enforceable.** A key that is
 * not one of the ten is a typo or a stale name, and zod's default is to drop
 * it silently — which would mean a recipe whose `merg:` block never runs and a
 * board that says `skipped` because it was told nothing was configured. That is
 * exactly the "configured and did not run" failure the model calls Lingtai's
 * bug (ADR 0016 §4). It is also what a recipe still saying `diff:` would hit
 * after [0018](../../../doc/decisions-archive/0018-the-proposed-point.md): it fails to
 * resolve, loudly, naming the key.
 *
 * **Strict about the kind at a step, too, and for the same reason** (`#61`).
 * A key that *is* one of the ten, carrying an action that step does not run,
 * is the identical failure reached one level down: it resolves, it is drawn,
 * and nothing happens. Each plugin's `at` is which pairs run (0064 §4) and
 * `whyNoKindAt` is what the refusal says — and it is what keeps the five steps
 * 0058 §3 named but nothing implements from becoming five silent cells: their
 * keys parse, and any action in them is refused with the step's own sentence.
 */
export const StepMap = z.strictObject({
  claim: actionsAt('claim'),
  admit: actionsAt('admit'),
  prepared: actionsAt('prepared'),
  design: actionsAt('design'),
  implement: actionsAt('implement'),
  build: actionsAt('build'),
  review: actionsAt('review'),
  /** Was `diff` until [0018](../../../doc/decisions-archive/0018-the-proposed-point.md). */
  proposed: actionsAt('proposed'),
  merge: actionsAt('merge'),
  end: actionsAt('end'),
})
export type StepMap = z.infer<typeof StepMap>

/**
 * An event type the log actually has, as a subscription's `on:` entry.
 *
 * **The check is the whole point of putting `on:` in the recipe.** A name that
 * is not in the catalogue is a typo or a name that has moved, and the failure
 * it produces without this is the worst kind a notifier can have: a
 * subscription that parses, resolves, renders, and never once fires. Nobody
 * finds that out — you only ever notice the message you did not get.
 *
 * So it names the offending string rather than saying the list is wrong, the
 * same way `env`'s strictness names the misspelled key. `EVENTS` in
 * `packages/domain/src/events.ts` is the catalogue, and `isEventType` is the
 * one reading of it — a second list here would be a list to keep correct.
 *
 * A **retired** type is refused for the same reason and said differently: it is
 * spelled right, it is in the catalogue, and nothing appends it any more
 * (`RETIRED`), so subscribing to it is the identical silent nothing reached by
 * a different mistake.
 */
const SubscribedEvent = z.string().superRefine((name, ctx) => {
  if (isRetiredEventType(name)) {
    ctx.addIssue({
      code: 'custom',
      message: `"${name}" is a retired event type — nothing appends it any more, so this would never fire`,
    })
    return
  }
  if (!isEventType(name)) {
    ctx.addIssue({
      code: 'custom',
      message: `"${name}" is not an event type — the catalogue is EVENTS in packages/domain/src/events.ts`,
    })
  }
})

/**
 * Something told about events, which the loop does not wait for
 * ([0037](../../../doc/decisions-archive/0037-an-extension-is-a-command.md) §3).
 *
 * The same `run:` a gate action has, and the whole of the difference is that
 * nothing reads the exit code: a gate action's verdict is about a commit, and
 * this one has no verdict. That is 0016 §5's rule — *if the loop must wait for
 * it, it is a gate action; if it cannot affect the outcome, it is a
 * subscriber* — with the mechanism filled in and nothing declared underneath
 * it: a subscriber is a command, so no key of its own goes in `PLUGINS`.
 *
 * **One mechanism doing two jobs.** `on:` is both the declaration of what this
 * subscriber is for and the subscription itself, so the core knows what it
 * wants before it spends a process finding out. That is what VS Code's
 * activation events buy, and it is the half of their design worth copying.
 *
 * **Strict, for the reason `StepMap` and `env` are.** A key that is not one of
 * the four is a typo or a name from a draft of 0037 — `events:`, `uses:` — and
 * zod's default is to drop it silently, which here would mean a subscriber
 * subscribed to nothing while the recipe reads as though it were configured.
 */
export const Subscriber = z.strictObject({
  name: z.string(),
  /** The types it wants. Empty is not a subscriber, it is a command nobody runs. */
  on: z.array(SubscribedEvent).min(1),
  /** The command. Its exit code is discarded — see 0037 §5. */
  run: z.string(),
  /**
   * Every credential this subscriber gets, and nothing else reaches it — see
   * `ExtensionEnvNames`.
   *
   * This is the case 0037 §1 is written about in as many words: *"a Telegram
   * bot token must reach the Telegram extension and nothing else"*. Declaring
   * it beside the subscriber is what makes "and nothing else" a fact rather
   * than an intention, because the alternative — the daemon's own environment —
   * hands it to every extension at once.
   */
  env: ExtensionEnvNames,
})
export type Subscriber = z.infer<typeof Subscriber>

/**
 * The version this schema is, named in a refusal rather than written twice.
 *
 * **There is no migration, and that is the decision rather than the backlog**
 * ([0061](../../../doc/decisions-archive/0061-the-recipe-is-the-pipeline.md) §7). A
 * recipe is one file on one machine, written by the person who owns it, so the
 * cost of rewriting it is minutes — and a migration would have to keep the v1
 * shape readable for ever to save them.
 */
export const RECIPE_VERSION = 2

/**
 * The version, and **a v1 file refused by name rather than by shape.**
 *
 * `z.literal(2)` alone would say *expected 2, received 1*, which tells somebody
 * holding a working v1 file nothing about what happened to it. 0016 §4 is the
 * rule: a key that silently changed meaning and a key that never existed are
 * different facts to whoever wrote it, and only a named refusal can say which.
 */
const Version = z
  .number()
  .int()
  .superRefine((written, ctx) => {
    if (written === RECIPE_VERSION) return
    ctx.addIssue({
      code: 'custom',
      message:
        written === 1
          ? 'version: 1 is the recipe as it was before 0061 — five of the ten steps ' +
            'could be configured and the other five could not, under a key `steps:` ' +
            'replaced rather than renamed. There is no migration: rewrite this file ' +
            'as `version: 2`, with `steps:` naming the ten steps in attempt order, each ' +
            'a list of plugins. A step the file leaves out runs nothing.'
          : `version: ${written} is not a recipe this Lingtai knows — it reads \`version: ${RECIPE_VERSION}\``,
    })
  })

/**
 * The runtimes `tools: "none"` does not throw on — what `triage.agent` and the
 * `pr:` summary may name — and not `RuntimeId` itself, so a name nothing can
 * run is refused when the recipe resolves rather than at the call a person is
 * watching (0070 §3, `#243`). A discussion has its own enum, `DiscussionAgent`.
 *
 * Codex qualifies through its separately configured model-only API route.
 * Without explicit API approval and configuration its row throws
 * `ToolsCannotBeDenied` before dispatch. Codex CLI's `-s read-only` remains
 * unsuitable: it leaves shell and host-file reads available (0033 §1).
 *
 * **Not read off `@lingtai/agent`.** `packages/recipe/package.json` depends on
 * `@lingtai/domain`, `@lingtai/env`, `picomatch` and `yaml`, and answering this
 * by importing the agent package would give the recipe a dependency on every
 * runtime adapter to name three letters. `apps/cli/unit/discuss-agent.test.ts`
 * pins the two against each other instead — it constructs every `RuntimeId`
 * with `tools: "none"` and test-only API configuration, then asserts that the ones which do not throw are
 * exactly this enum's options — so a runtime that gains the ability to be
 * given no tools is a test failure there rather than a schema this file
 * forgot to widen.
 */
export const DiscussAgent = z.enum(['claude-code', 'codex'])
export type DiscussAgent = z.infer<typeof DiscussAgent>

/**
 * The runtimes a discussion may name (#1614, 0106 §6): each has a `tools: 'discussion'`
 * row in `RUNTIMES`, and a discussion is always inside the sandbox (0127), which is
 * the boundary for the two runtimes that cannot be given no tools. Not `DiscussAgent`:
 * widening that would make Copilot legal for triage and the PR summary, where nothing
 * bounds it. `apps/cli/unit/discuss-agent.test.ts` pins this list against the rows.
 */
export const DiscussionAgent = z.enum(['claude-code', 'codex', 'copilot'])
export type DiscussionAgent = z.infer<typeof DiscussionAgent>

/** What an absent `discuss.agent` reads as wherever it is printed; nothing printing it probes. */
export const FIRST_USABLE_DISCUSS = `first usable of ${DiscussionAgent.options.join(', ')}`

/**
 * **`discuss:`, a top-level node beside `steps:` and `subscribers:`, not a
 * plugin** ([0061](../../../doc/decisions-archive/0061-the-recipe-is-the-pipeline.md)
 * §6, `#243`).
 *
 * A discussion is not a step: it is started by a person, runs while nothing
 * else is, and advances no work item — so it carries no `at`, is not one of
 * `PLUGINS`, and `pluginRefusedAt` names it by hand when an action written at
 * a step carries a `discuss` key, sending whoever wrote it here instead.
 *
 * **One object, not a list** (the ticket's §1). A step is a list because its
 * plugins run in the order written and the first that yields a work item
 * wins — a rule that decides nothing here, where two agents would each
 * produce an answer. A list would put a question in the recipe that the
 * recipe has no way to answer. If two answerers are ever wanted, that is a
 * decision made when the need is real rather than a shape kept open for one
 * that may never come.
 *
 * **`limits` has defaults of its own, unlike `DISPATCH.limits`.** Absent
 * means `runtime.limits` for a dispatch embedded in a step, because that
 * dispatch runs inside a pass whose ceiling is already stated once (0070 §5).
 * A discussion runs outside every pass (0061 §6), so falling back to
 * `runtime.limits` would silently take it from 40 turns and 5 minutes to 300
 * turns and 2 hours the day an operator raised the pass's own ceiling for an
 * unrelated reason. The defaults are today's constants, unchanged —
 * `apps/cli/src/discuss.ts`'s old `LIMITS` and `WALL_MS`.
 *
 * **And no narrowing check against `runtime.limits` either.** 0070 §5's
 * refusal protects `lingtai status`'s one-line answer to *what may a pass
 * spend*, and a discussion is not in a pass. A machine file that sets
 * `runtime.limits.run.turns: 30` must not make a recipe nobody edited stop
 * resolving because this default is 40.
 *
 * **`prompt:` is optional**, unlike `DISPATCH.prompt`. A recipe with no
 * `discuss:` still has to resolve, and there is no per-ticket diff to hand a
 * discussion the way `implement` hands one to `review`. When given, it is
 * appended after `buildBrief`'s own text and never replaces it — that text is
 * the reply protocol `parseReply` reads (`discuss.ts:365`), the same reason
 * 0070 §3 gives for `judge:` taking no `prompt:` of its own.
 *
 * **One `ask` call is one round, and `holdDiscussion` may make up to
 * `MAX_READ_ROUNDS + 1` of them for one question** (`discuss.ts:517`) — so a
 * question may spend up to five times what `limits` states. That is a fact
 * about the conductor's loop rather than a second recipe field: 0033 §4
 * already answers *how many rounds*, and this group answers only *what one
 * call may spend*.
 */
export const Discuss = z.strictObject({
  /**
   * Which runtime answers. Enum-refused rather than `RuntimeId` — see `DiscussionAgent`.
   * **Absent on purpose, no `.default()`** (#1615, 0106 §6): absent means the first of
   * `DiscussionAgent.options` this machine can run, resolved per question by
   * `firstUsableDiscussAgent` in `packages/setup/src/discuss-agent.ts`. `forHash` does not write the old
   * default back: absent and `claude-code` are two documents, so a recipe that never wrote one rehashes once.
   */
  agent: DiscussionAgent.optional(),
  /** `DISPATCH.model`'s meaning: absent is the runtime's own default. */
  model: DISPATCH.model,
  /** Appended after the fixed brief, never substituted for it. Absent adds nothing. */
  prompt: DISPATCH.prompt.optional(),
  /** What one `ask` call may spend. Defaults are `apps/cli/src/discuss.ts`'s old constants. */
  limits: z
    .strictObject({
      turns: z.number().int().positive().default(40),
      wall: z
        .string()
        .default('5m')
        .refine((text) => positiveDuration(text), { message: 'must be a positive duration, like 5m' }),
    })
    .default({ turns: 40, wall: '5m' }),
})
export type Discuss = z.infer<typeof Discuss>

/**
 * **`pr:`, a top-level block beside `discuss:`** (0130 §5), shaped as `Discuss`
 * is and for its reason: a summary runs outside every pass, so `limits` has
 * defaults of its own. **No `usd`**: a block that spends outside an attempt
 * carries none (0104 §6), and `strictObject` refuses one. An absent `agent`
 * means `runtime.agent` where that runtime is one of `DiscussAgent`'s.
 */
export const Pr = z.strictObject({
  agent: DiscussAgent.optional(),
  model: DISPATCH.model,
  prompt: DISPATCH.prompt.optional(),
  limits: z
    .strictObject({
      turns: z.number().int().positive().default(20),
      wall: z
        .string()
        .default('5m')
        .refine((text) => positiveDuration(text), { message: 'must be a positive duration, like 5m' }),
    })
    .default({ turns: 20, wall: '5m' }),
  /**
   * **`pr.ci`: which CI a PR waits on** (0130 §5). `provider` is `github-actions`,
   * `none`, or absent to detect; `jenkins` parses and is refused when the recipe
   * resolves (the adapter is next release). `required` names the checks that
   * count, absent meaning every check on the head; an empty list is refused in
   * `refuseOnMeaning`, not here, so it is a `RecipeRefusedError`. `timeout` is how
   * long a run may take. `jenkins` is read only with `provider: jenkins`.
   *
   * **No `.default()` anywhere in it**: a default would put the key into every
   * parsed recipe and move the hash with no edit to any file (see `source.tickets`
   * above); the defaults are `ciOf`'s. **Credentials are never in the recipe**:
   * they live in `~/.lingtai/config.yml` as `jenkins.user` and `jenkins.token`
   * (ADR 0117), and `resolve.ts` refuses those keys by name.
   */
  ci: z
    .strictObject({
      provider: z.enum(['github-actions', 'jenkins', 'none']).optional(),
      required: z.array(z.string().min(1)).optional(),
      timeout: z
        .string()
        .refine((text) => positiveDuration(text), { message: 'must be a positive duration, like 60m' })
        .optional(),
      jenkins: z.strictObject({ url: z.url(), job: z.string().min(1) }).optional(),
    })
    .optional(),
})
export type Pr = z.infer<typeof Pr>

/**
 * What a recipe that says nothing about `discuss:` gets — `apps/cli/src/discuss.ts`'s
 * fallback for a project nothing has registered, and `Recipe`'s own default
 * below, the same way `LIMIT_DEFAULTS` is `runtime.limits`'s.
 */
export const DISCUSS_DEFAULTS = Discuss.parse({})

/**
 * `discuss:`, resolved into what one `ask` call may spend — the one place this
 * mapping is written, so `apps/cli/src/discuss.ts`'s production call and
 * `packages/conductor/src/discuss.ts`'s `DISCUSS_DEFAULTS` fallback build the
 * same shape from the same fields rather than each rebuilding it by hand.
 */
export function callFor(discuss: Discuss): { model?: string; turns: number; wallMs: number } {
  return {
    ...(discuss.model === undefined ? {} : { model: discuss.model }),
    turns: discuss.limits.turns,
    wallMs: parseDuration(discuss.limits.wall),
  }
}

/**
 * `triage:`, a top-level node beside `discuss:` (0118 §3, `#411`), shaped like
 * it for the same reason: one agent, one model, one optional prompt, one
 * `limits` block bounding what a single run may spend. Where `discuss:` is a
 * conversation a person starts, a triage run is started by the daemon's own
 * subscriber over a hold it was told about, and `waitTriage` enforces `wall`
 * for the whole attempt, reads included.
 *
 * See `Recipe.triage` below for why this is optional with no default, unlike
 * `discuss:`.
 */
export const Triage = z
  .strictObject({
    /** Which runtime answers. `DiscussAgent`, not a second enum — see its doc. */
    agent: DiscussAgent.default('claude-code'),
    /** Codex CLI can inspect a private disposable checkout when explicitly selected. */
    tools: z.enum(['none', 'full']).default('none'),
    /** `DISPATCH.model`'s meaning: absent is the runtime's own default. */
    model: DISPATCH.model,
    /** Appended after the fixed brief, never substituted for it. Absent adds nothing. */
    prompt: DISPATCH.prompt.optional(),
    /** What one triage run may spend. */
    limits: z
      .strictObject({
        turns: z.number().int().positive().default(40),
        wall: z
          .string()
          .default('5m')
          .refine((text) => positiveDuration(text), { message: 'must be a positive duration, like 5m' }),
        /**
         * A dollar ceiling, defaulted — unlike `runtime.limits.run.usd`, which is
         * absent on purpose so that "no ceiling" is never assumed. Here, writing
         * `triage:` at all is what turns the spend on, so the key needs a
         * number to mean anything the day someone writes it with nothing else
         * underneath. 0.50 is #427's measurement of a hold triaged without
         * reading any files; the real step reads them, so this leaves room
         * rather than pinning the measured number exactly.
         */
        usd: z.number().positive().default(0.5),
      })
      .default({ turns: 40, wall: '5m', usd: 0.5 }),
  })
  .refine((triage) => triage.tools === 'none' || triage.agent === 'codex', {
    message: 'tools: full needs agent: codex — only the Codex CLI runs against a checkout',
    path: ['tools'],
  })
export type Triage = z.infer<typeof Triage>

/**
 * `triage:`, resolved into what one triage run may spend — `callFor`'s twin,
 * built the same way for the reason given there. `waitTriage` hands `wallMs` to
 * its abort signal and the rest to `@lingtai/agent`'s `limits`.
 */
export function triageCallFor(triage: Triage): { model?: string; turns: number; wallMs: number; usd?: number } {
  return {
    ...(triage.model === undefined ? {} : { model: triage.model }),
    turns: triage.limits.turns,
    wallMs: parseDuration(triage.limits.wall),
    usd: triage.limits.usd,
  }
}

export const Recipe = z
  .object({
    version: Version,
    /**
     * Pulls install/build/test defaults from a preset shipped with Lingtai.
     *
     * **Kept at the top level in v2, and the preset table is `steps:`.** This
     * repository does not use it, so removing it would break nothing here — which
     * is exactly why removing it is not this ticket's call to make: a project that
     * does use one would have no way to write a v2 file at all, and that is a
     * product decision rather than a consequence of renaming a key.
     */
    extends: z.string().optional(),

    /**
     * Whether this recipe lands on `branch.main` (`solo`) or on `branch.personal`
     * (`team`) — 0130 §1. **Optional, never defaulted**: a default would put the
     * key into every parsed recipe and move every project's `configHash` with no
     * edit to any file. `modeOf` in `settings.ts` answers `solo` for an absent one.
     */
    mode: z.enum(['solo', 'team']).optional(),

    /**
     * The branches (0130 §2, 0104 §5). `branchOf` in `settings.ts` is the one
     * reader: `branch.personal` in team mode, `branch.main` in solo.
     */
    branch: z.strictObject({
      main: z.string().min(1),
      personal: z.string().min(1).optional(),
    }),

    repo: z
      .object({
        /** `git worktree add` does not populate submodules; not doing so breaks every
         *  test that imports one, and reads as "the agent broke the tests". */
        submodules: z.boolean().default(false),
        /**
         * The repository's own `origin` — where a mirror fetches from and the merge
         * lane pushes to. `remoteOf` in `settings.ts` returns `recipe.repo.remote ??
         * null`, and null means `worktree.ts:102`'s GitHub default,
         * `https://github.com/<owner>/<repo>.git`.
         *
         * **No `.default(...)`, for `source.tickets`'s reason above**: a schema
         * default would put the key into every recipe's parsed body and change every
         * project's `configHash` the moment a restarted daemon loaded this code, with
         * no edit to any recipe file. A recipe that does not write the key hashes
         * exactly as it did before this field existed.
         *
         * **Not parsed as a URL.** Git accepts a URL, an scp-style `git@host:path`
         * and a plain path, and it is the only reader that needs to understand any
         * of them — a directory project (#394) writes an absolute path here, which
         * `z.url()` would refuse. `min(1)` refuses the one value that is certainly
         * wrong.
         *
         * **_Code, restart, paste_** ([the-plugin-body.md](../../../doc/design/the-plugin-body.md)):
         * `repo:` is `z.object`, not `z.strictObject`, so an older daemon handed
         * `remote: <url>` does not refuse it — it silently drops the key and keeps
         * pushing to the GitHub default. There is no refusal to notice that by.
         *
         * Written by `init`/`add` (#394, #391) from the repository's own `origin`;
         * no bare repository is made for it to point at.
         *
         * **Not where tickets live.** That is `source.tickets` (#381) — an
         * independent axis, and a project may set either, both, or neither.
         *
         * **`repo:` was never only about what `admit` cuts.** `base` and
         * `submodules` are; this field makes `repo:` a section about the repository
         * itself again.
         */
        remote: z.string().min(1).optional(),
      })
      .optional(),

    /**
     * Getting the worktree workable before the agent starts. Ordered, and the
     * first refusal stops the run.
     *
     * Optional because it is genuinely optional: a Go repository may need nothing
     * at all. But `git worktree add` copies no `node_modules`, so for most of them
     * the absence of this is the difference between an agent that can run the
     * tests and one writing blind.
     *
     * Not a gate. A gate's verdict is about a commit — `onSha` — and a force-push
     * invalidates it by arithmetic. A prepare step runs before the agent has
     * written anything and holds no verdict about anything.
     */
    // **Three of the four fields `queue:` declares, and the same schema
    // objects.** `KINDS`, `EXCLUDE` and `BACKOFF` are where they and their
    // comments are written; this key is the v1 spelling of them, and the plugin is
    // the v2 one. One declaration, because two would be two things to keep true —
    // and what this key adds to them is the two defaults, which `queue:` does not
    // take (`#269`).
    //
    // `claim` reads the plugin since `#269`, and this line is still here: which
    // spelling a file used is `settings.ts`'s one question, and a recipe that
    // declares nothing at `claim` is selected on exactly these three.
    //
    // The fourth is `assignee`, added on this object rather than in
    // `SOURCE_FIELDS` (which `QUEUE_FIELDS` shares, and whose own `assignee` is
    // required). Optional, absent meaning `all`, so a recipe that says nothing
    // hashes as it did. `runtime.assignee` is its old spelling (#1356).
    source: z.object({ ...SOURCE_FIELDS, assignee: AssigneeRule.optional() }),

    /**
     * What the run cannot proceed without.
     *
     * **Strict, for the reason `StepMap` is.** This was `allow` — an allowlist,
     * meaning "plant these if they happen to exist" — and that meaning cost $0.97
     * and ten turns against a database the agent could not reach, with one log
     * line as the only sign. A repository naming a variable is a repository saying
     * it needs one ([0020](../../../doc/decisions-archive/0020-the-agent-environment-in-layers.md)).
     * A recipe still saying `allow:` must therefore fail to resolve and name the
     * key, rather than resolve to an empty list and refuse nothing — the same
     * silent half-move [0018](../../../doc/decisions-archive/0018-the-proposed-point.md)
     * made zod's default drop.
     */
    env: z.strictObject({
      /**
       * If present, **only** these names reach the agent.
       *
       * Back in the schema since `#60`, with the meaning it never had before: a
       * filter over data that already exists, not a list of names to go looking
       * for in the process environment. Absent and empty are different — absent
       * means "no allowlist", `[]` means "nothing passes" — which is why this is
       * `optional` and not `.default([])`.
       */
      allow: z.array(z.string()).optional(),
      /** If present, these names do not reach the agent, whatever `allow` says. */
      deny: z.array(z.string()).default([]),
      /**
       * Variable NAMES only. Values resolve at runtime from somewhere the agent
       * cannot see, so this file is safe to commit.
       *
       * **A check, not a filter** ([0021](../../../doc/decisions-archive/0021-the-recipe-decides-the-environment.md)).
       * It is evaluated against the merged data, before `allow`/`deny` apply, so a
       * name that is both `required` and `deny`ed is legal and says two true
       * things: this machine must be configured with it, and this run does not
       * need to see it.
       */
      required: z.array(z.string()).default([]),
      /**
       * Host segments that refuse a value outright — production host patterns,
       * and the field `agent-env`'s tripwire said it was waiting for.
       *
       * **Added to `prod` and `production`, never in place of them**
       * (`productionPatterns`): this file is one the governed agent can edit, and
       * a field that could drop `prod` would let that edit turn the tripwire off.
       * (0005's "add strictness, never remove it" is not the ground: 0016
       * withdrew it.) Those two are inert on a managed database named by a random ref
       * (`#51`), so a repository
       * whose production host is `db.<ref>.supabase.co` names `<ref>` here. That
       * puts an identifier — not a credential — in a committed file, and it is
       * meant to: a reviewer sees the host being refused.
       *
       * Checked before the claim against every value that reaches the agent or an
       * extension, from either file: the agent's by `resolveAgentEnv`, after
       * `allow`/`deny`, and each extension's declared names by `extensionEnv`,
       * which reads them before `deny` — both in `runOnce`, at stage `env`, and
       * both in `lingtai doctor` (`env: <project>`, `env: <project> extensions`).
       *
       * An entry is a segment or a run of them — `<ref>`, `prod-db`, or a whole
       * host — matched segment by segment against a URL's hostname. One that
       * could never equal a run of a hostname's segments is refused here rather
       * than shown to a reviewer as a host being refused: an empty segment
       * (`.supabase.co`), and anything a hostname does not hold — a port
       * (`db.<ref>.supabase.co:5432`), a scheme (`postgresql://…`), a user, a path.
       */
      refuseHosts: z
        .array(
          z
            .string()
            .regex(
              /^[a-z0-9_]+(?:[.-][a-z0-9_]+)*$/i,
              'a host, or segments of one — no port, scheme, user or path, and no empty segment',
            ),
        )
        .default([]),
      /** Where the filtered env file is planted inside the worktree. Rarely the
       *  repo root — Next/Prisma/vitest read it from the app directory. */
      plantAt: z.string(),
    }),

    // Spelled out rather than `.default({})`: all ten steps exist whether or
    // not a recipe mentions them, and writing that here says so once. 0061 §5 is
    // this line — the file may omit a step, the resolved recipe may not.
    steps: StepMap.default({
      claim: [],
      admit: [],
      prepared: [],
      design: [],
      implement: [],
      build: [],
      review: [],
      proposed: [],
      merge: [],
      end: [],
    }),

    /**
     * The third of 0061 §6's top-level nodes — an agent, paid for a judgement,
     * that a person rather than the pass starts. See `Discuss`.
     *
     * Defaulted rather than optional, like `steps` and `subscribers`: a recipe
     * that says nothing about `discuss:` has *declared the defaults*, which is a
     * thing `lingtai add` and the board can read, rather than an absence.
     */
    discuss: Discuss.default(DISCUSS_DEFAULTS),

    /**
     * `triage:` — see `Triage` above. **Optional, with no default, unlike
     * `discuss:`.** `discuss: Discuss.default(DISCUSS_DEFAULTS)` says a recipe
     * silent about discussions has *declared the defaults*; `triage:` says
     * the opposite on purpose — where it is not declared, nothing runs
     * (0118 §3). A `.default(...)` here would put the key into every parsed
     * recipe whether a file wrote it or not, which is exactly the
     * `configHash` change `repo.remote`'s comment above warns against: every
     * project's hash would move the moment a restarted daemon loaded this
     * code, with no edit to any recipe file.
     */
    triage: Triage.optional(),

    /**
     * `pr:` — the summary agent a team recipe's pull request is written by
     * (0130 §5). **Optional with no default**, for `triage:`'s reason: a default
     * would move every project's `configHash` with no edit. Read only in team mode
     * (refused in solo when the recipe resolves).
     */
    pr: Pr.optional(),

    /**
     * Who is told what happened, and about which events.
     *
     * Here rather than in the daemon because **which events are worth telling
     * somebody about is a fact about a channel, not about Lingtai.**
     * `DEFAULT_SUBSCRIPTIONS` was four types in `packages/daemon/src/notify.ts`,
     * the same for every project, changeable only by editing the daemon — and it
     * was four *because it was a desktop notification*, which interrupts. A
     * landed task is not worth interrupting for and is worth a Telegram message,
     * and only a per-channel list can say both. That is 0016 §7's argument again:
     * the repository knows which of its outcomes it wants to hear about and the
     * core cannot see it.
     *
     * It is gone since `#123`, and this is the whole of what replaced it: the
     * desktop notification is `node apps/cli/src/notify.ts` under Lingtai's own
     * `subscribers:`, started by the same code that starts
     * `node packages/telegram/src/cli.ts` beside it (`#125`). There is no list in the daemon to fall back to, which
     * is what makes the paragraph below true rather than decorative.
     *
     * Defaulted to empty rather than optional, like `steps`: a project that
     * declares no subscriber has *declared none*, which is a thing that can be
     * rendered, rather than an absence.
     */
    subscribers: z.array(Subscriber).default([]),

    runtime: z.object({
      agent: RuntimeId.default('claude-code'),
      prompt: z.string().optional(),
      /**
       * How many passes of this project one conductor may keep in flight
       * ([0122](../../../doc/decisions/0122-several-passes-share-one-conductor.md) §1).
       *
       * **Optional and never defaulted**, for the reason `limits.usd` is: `configHash` is
       * the hash of the resolved recipe, and a default would change it for every project
       * whose file nobody edited. `concurrencyOf` in `settings.ts` supplies the 2.
       */
      concurrency: z.number().int().min(1).optional(),
      /**
       * What one pass may spend, as one block
       * ([0039](../../../doc/decisions-archive/0039-the-worktree-is-the-whole-of-a-pass.md) §3).
       *
       * `turns` and `wall` bound **one agent run**; `rounds` bounds **how many of
       * them a pass may buy**; `restarts` bounds **how many passes one ticket may
       * buy** (0040). Keeping all four here rather than in sections of their own
       * is the decision, not tidiness: what a ticket costs is then
       * `(restarts + 1) × (rounds + 1) × wall`, readable without leaving the
       * block. On 2026-09-10 the drain told an operator it would wait at most one
       * `wall`, which the fix loop had already made false — a sentence in one file
       * chasing a number kept in another. Four numbers in one place cannot drift
       * apart like that, and `attemptCeiling` is the one function that multiplies
       * them, so nothing else writes the product down.
       */
      limits: z
        .strictObject({
          /** What one agent run may spend. */
          run: z
            .strictObject({
              turns: TurnLimitSchema.default(300),
              /**
               * A duration, checked here for the reason `source.backoff` is checked
               * where it is written: `parseDuration` throws, and a throw out of the
               * middle of something *reading* the resolved recipe names neither the
               * key nor the file (#218).
               */
              wall: z
                .string()
                .default('2h')
                .refine((text) => positiveDuration(text), { message: 'must be a positive duration, like 2h' }),
              /**
               * A dollar ceiling on one agent run, passed to a runtime that can hold
               * one (`--max-budget-usd` on Claude Code) and reported absent otherwise
               * (`#370`). **No default**: absent means "no dollar ceiling", said out
               * loud, never assumed.
               */
              usd: z.number().positive().optional(),
            })
            .default({ turns: 300, wall: '2h' }),
          /** What one attempt may buy, each knob bounding exactly one action (0108 §8). */
          attempt: z
            .strictObject({
              /**
               * How many times an attempt sends the agent back, carrying what a
               * review or build refused. Zero buys no fix in the same worktree, and
               * a refusal then goes straight to a person: a build or review refusal never
               * offers a new attempt. A merge conflict is not a refusal; it has
               * `conflictResolutions`.
               */
              refusalFixes: z.number().int().nonnegative().default(6),
              /**
               * How many times an attempt sends the agent back to resolve a merge
               * conflict. Two things that mean differently have two names even where
               * their values agree (0108 §8). Zero buys no resolution, and a conflict
               * then goes straight to a person: a merge conflict never offers a new attempt.
               */
              conflictResolutions: z.number().int().nonnegative().default(6),
            })
            .default({ refusalFixes: 6, conflictResolutions: 6 }),
          /** What one ticket may buy. */
          ticket: z
            .strictObject({
              /**
               * How many times a spent attempt starts the work over from a fresh
               * worktree instead of asking a person (0040). Zero means a spent
               * attempt asks a person. Only a spent attempt that the judge sends back to
               * `claim` buys one; a build refusal or a merge conflict never does. Not a daemon
               * restart: that is `lingtai restart`.
               */
              newAttempts: z.number().int().nonnegative().default(2),
            })
            .default({ newAttempts: 2 }),
        })
        .default({
          run: { turns: 300, wall: '2h' },
          attempt: { refusalFixes: 6, conflictResolutions: 6 },
          ticket: { newAttempts: 2 },
        }),
      /**
       * How much an agent is told, in characters and rows
       * ([0029](../../../doc/decisions-archive/0029-the-prompt-budget-is-the-recipes.md)).
       *
       * `limits` bounds what a run may *spend*; this bounds what it is *given*,
       * and the two are the same kind of decision — which is why they sit
       * together. Four numbers decided the answer to "what does an agent know
       * about why the last attempt failed" (`#82`, `#84`) from four constants in
       * two packages that nobody reviewed together, and prompt content is the
       * most expensive lever this system has.
       *
       * Here rather than compiled in for the reason `backoff` and `repair` are
       * (0016 §7): how much of a failure is worth quoting depends on what this
       * repository's failures look like — a build that prints one line and a
       * suite that prints two hundred do not want the same budget — and that is a
       * thing the repository knows and the core cannot see.
       *
       * The defaults are the constants they replaced, unchanged, so a recipe that
       * says nothing renders exactly the prompt it rendered before.
       */
      budget: z
        .object({
          /** Characters of one earlier failure's output quoted verbatim into the next prompt. */
          evidence: z.number().int().positive().default(2_000),
          /** Rows the attempt table names before it says "and N earlier". */
          attempts: z.number().int().positive().default(5),
          /** Findings of a review gate carried into the next attempt. */
          findings: z.number().int().positive().default(5),
          /**
           * Characters of the diff a review agent, and a fix round's agent,
           * sees before it is truncated. Counted as the diff string's
           * `length` (`clippedAt` in `packages/actions/src/agent-action.ts`,
           * `fixBriefParts` in `packages/conductor/src/fix.ts`), so UTF-16 code
           * units: one per character for ASCII, never bytes.
           *
           * [Experiment 001](../../../doc/experiments/001-cold-review-issue-58.md)'s
           * diff was 1391 lines across 6 files and fitted comfortably. Far past
           * that is a work item scoped too large, which the compaction counter
           * already reports; sending a megabyte produces a worse review, not a
           * better one.
           */
          diff: z.number().int().positive().default(400_000),
        })
        .default({ evidence: 2_000, attempts: 5, findings: 5, diff: 400_000 }),
    }),
    /**
     * Whether a project's runs are sandboxed (#1147). **Optional and never defaulted**: absent means off, and
     * a default here would put the block into every project's `configHash` (`sandbox-block.ts`).
     */
    sandbox: SandboxBlock.optional(),
    /**
     * Where acceptance scripts live and the environments they run in (#1644, 0132 §1). **Optional and never
     * defaulted**, for the same reason (`verify-block.ts`); `verifyOf` applies the defaults.
     */
    verify: VerifyBlock.optional(),
  })
  /**
   * **A dispatch may only narrow the ceiling, and a built-in judge has none**
   * (0070 §5, §7).
   *
   * Here and not on `actionsAt(step)`, where the other cross-action refusals
   * live, because nothing smaller than `Recipe` sees both numbers: `steps` and
   * `runtime` are sibling keys and zod parses them independently, so a check
   * inside a step's list has no ceiling to compare against. `path` puts the
   * issue on the step, so `resolveRecipe` prints it against the line rather
   * than against the file.
   *
   * **Narrowing is what keeps `lingtai status` readable from the top of the
   * file.** A step that could raise its own bound would make what a pass may
   * spend knowable only after reading every action in every step — so the
   * ceiling is said once at `runtime.limits`, and every other number is a
   * reduction from it. An operator who wants `implement` to have 300 turns
   * raises `runtime.limits.run.turns` and narrows the others.
   *
   * **Equal is not wider.** A `limits:` restating the ceiling is legal and says
   * a true thing — *this step is deliberately at the bound* — and refusing it
   * would be refusing a recipe for being explicit.
   */
  .superRefine((recipe, ctx) => {
    const ceiling = recipe.runtime.limits.run
    /**
     * **A duration this refinement is handed may be malformed, and it may not
     * throw on one** (#218).
     *
     * The leaf `.refine`s on both `wall` keys raise a non-aborting `custom`
     * issue, so zod runs this refinement *after* one of them has already
     * refused — with the bad string still in hand. A bare `parseDuration` here
     * throws out of `Recipe.safeParse`, and `resolveSource` only inspects
     * `safeParse`'s failure *result*: the throw escapes past the
     * `RecipeInvalidError` that names the key and the file, so `lingtai add`,
     * the board's reading and the wizard all print a bare duration message
     * naming neither `runtime.limits.run.wall` nor which file to open. That is
     * exactly the failure `#218` was opened on, one layer up.
     *
     * So a wall the leaf already refused is a wall this has nothing to say
     * about: `null`, and the comparison is skipped. The named refusal the leaf
     * raised is the one the operator reads, which is the right one — *what a
     * step may narrow* is not a useful thing to hear about a ceiling that is
     * not a duration.
     */
    const msOf = (text: string): number | null => (positiveDuration(text) ? parseDuration(text) : null)
    const ceilingWallMs = msOf(ceiling.wall)
    if (isImplementOnlyAgent(recipe.runtime.agent)) {
      ctx.addIssue({
        code: 'custom',
        path: ['runtime', 'agent'],
        message:
          `runtime.agent names \`${recipe.runtime.agent}\`, which runs only at \`implement\` until the ACP hook is ` +
          'wired at review and judges (#1300) — name it as `agent:` at `implement`',
      })
    }
    for (const [step, actions] of Object.entries(recipe.steps)) {
      for (const action of actions) {
        const refuse = (message: string): void => {
          ctx.addIssue({ code: 'custom', path: ['steps', step], message })
        }
        const named = [
          'agent' in action && typeof action.agent === 'string' ? ['agent', action.agent] : null,
          'acceptance' in action && typeof action.acceptance === 'string' ? ['acceptance', action.acceptance] : null,
          'judge' in action && typeof action.judge === 'string' ? ['judge', action.judge] : null,
        ]
        for (const [key, value] of named.flatMap((n) => (n ? [n] : []))) {
          if (!isImplementOnlyAgent(value!)) continue
          if (key === 'acceptance') {
            // The cases agent is dispatched by the acceptance action, which hands its runtime no hook socket or run id
            // (#1752): the implementer's path is the only one that wires them, so these two would crash at dispatch.
            refuse(
              `steps.${step}'s "${action.name}" names \`acceptance: ${value}\`, which needs the ACP hook ` +
                '(LINGTAI_HOOK_SOCKET, LINGTAI_HOOK_RUN_ID) that only the implementer is wired with — name another ' +
                'runtime for the cases agent',
            )
          } else if (key === 'judge' || step !== 'implement') {
            refuse(
              `steps.${step}'s "${action.name}" names \`${key}: ${value}\`, which runs only as the \`agent:\` at ` +
                '`implement` until the ACP hook is wired at review and judges (#1300)',
            )
          } else if (isUnsandboxableRuntime(value!)) {
            // Per agent, not per host: it cannot be sandboxed on any host. Unrequired, it runs unsandboxed.
            if (recipe.sandbox?.enabled && recipe.sandbox.required) {
              refuse(
                `steps.${step}'s "${action.name}" names \`agent: ${value}\` — ${value} cannot run sandboxed in this ` +
                  'release — set `sandbox.required: false`, or name another agent',
              )
            }
          }
        }
        if ('acceptance' in action && recipe.verify === undefined) {
          refuse(
            `steps.${step}'s "${action.name}" names \`acceptance: ${action.acceptance}\` — but the recipe has no ` +
              '`verify:` block, so acceptance is off and there are no cases to commit (0132 §7)',
          )
        }
        if ('verify' in action) {
          const declared = Object.keys(recipe.verify?.environments ?? {})
          if (!declared.includes(action.verify)) {
            refuse(
              `steps.${step}'s "${action.name}" names \`verify: ${action.verify}\` — but the recipe declares ` +
                (declared.length === 0
                  ? 'no `verify.environments`'
                  : `only ${declared.map((n) => `\`${n}\``).join(', ')} under \`verify.environments\``),
            )
          }
          if (recipe.sandbox?.enabled && recipe.sandbox.required) {
            // The environment's `setup` and `start` are the project's own code and run outside the sandbox (srt
            // never sets `allowLocalBinding`), and `required` is a promise that no work runs unsandboxed.
            refuse(
              `steps.${step}'s "${action.name}" names \`verify: ${action.verify}\` — it starts the environment ` +
                'outside the sandbox, which `sandbox.required: true` forbids — set `sandbox.required: false` ' +
                '(0132, *Not built yet*)',
            )
          }
        }
        if ('judge' in action && action.when === 'environment') {
          // The environment is the operator's to fix and no round is bought for it (0108 §18, #1648).
          refuse(
            `steps.${step}'s "${action.name}" names a \`judge:\` for \`when: environment\` — but the cases' ` +
              "environment is the operator's, so only a person is ever offered it and nothing judges it",
          )
        }
        if ('judge' in action && action.when === 'sandbox-refused') {
          // Allowing a host or installing the sandbox is the operator's, and
          // no fix round or agent can do either (0127 §14, #1157).
          refuse(
            `steps.${step}'s "${action.name}" names a \`judge:\` for \`when: sandbox-refused\` — but ` +
              "allowing a host or installing the sandbox is the operator's, so only a person is ever " +
              'offered it and nothing judges it',
          )
        }
        if ('judge' in action && isBuiltInJudge(action.judge)) {
          // `merge-the-base` answers one direction: at any other `toReply` finds
          // no candidate for `build` and a person is reached, so the line would
          // resolve and mean nothing (#593).
          if (action.judge === 'merge-the-base' && action.when !== 'base-moved') {
            refuse(
              `steps.${step}'s "${action.name}" names the built-in judge \`merge-the-base\` for ` +
                `\`when: ${action.when}\` — but it merges the base into the branch, which only ` +
                'answers a `base-moved`. At any other direction it would silently mean nothing',
            )
          }
          if (action.judge === 'check-the-evidence' && action.when !== 'already-done') {
            refuse(
              `steps.${step}'s "${action.name}" names the built-in judge \`check-the-evidence\` for ` +
                `\`when: ${action.when}\` — but it only answers an \`already-done\``,
            )
          }
          for (const field of ['model', 'limits'] as const) {
            if (action[field] === undefined) continue
            refuse(
              `steps.${step}'s "${action.name}" names the built-in judge \`${action.judge}\` and a ` +
                `\`${field}:\` — but a built-in judge is a synchronous function the router applies ` +
                '(0070 §3): it dispatches nothing, so it has no model to name and no call to bound. ' +
                `A \`${field}:\` belongs beside a \`judge:\` naming a runtime`,
            )
          }
          continue
        }
        if (!('limits' in action) || action.limits === undefined) continue
        const { turns, wall } = action.limits
        if (turns !== undefined && ceiling.turns !== UNBOUNDED && turns > ceiling.turns) {
          refuse(
            `steps.${step}'s "${action.name}" asks for ${turns} turns; runtime.limits.run.turns is ` +
              `${ceiling.turns}, and a step may only narrow it (0070 §5)`,
          )
        }
        // Both sides through `msOf`, and either one being `null` skips the
        // comparison: a malformed `wall` at *this* end has been refused by the
        // leaf too, and a second issue about narrowing would be noise beside it.
        const wallMs = wall === undefined ? null : msOf(wall)
        if (wallMs !== null && ceilingWallMs !== null && wallMs > ceilingWallMs) {
          refuse(
            `steps.${step}'s "${action.name}" asks for ${wall} of wall clock; runtime.limits.run.wall is ` +
              `${ceiling.wall}, and a step may only narrow it (0070 §5)`,
          )
        }
      }
    }
  })
export type Recipe = z.infer<typeof Recipe>

export {
  UNBOUNDED,
  formatDuration,
  formatTurns,
  maxTurns,
  numericTurns,
  parseDuration,
  type TurnLimit,
} from './duration.ts'

/**
 * What a recipe that says nothing about limits gets.
 *
 * Exported so that a sentence about the default can be **generated from the
 * default** — `apps/cli`'s drain names a number it cannot read from any one
 * project's recipe, and naming it by hand is how it came to say one `wall` when
 * the fix loop had already made that false.
 */
export const LIMIT_DEFAULTS = Recipe.shape.runtime.shape.limits.parse(undefined)
