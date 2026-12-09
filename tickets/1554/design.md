# #1554: design note

## 1. The three facts are notes on the row. They are not log lines.

Today a `SetupRow` holds `id, label, text, group, changed` (`packages/setup/src/setup-list.ts:40–46`). Each drawing turns it into a two-element tuple, `type Row = readonly [label: string, value: string]` (`apps/cli/src/setup-card.ts:149`). The list does this in `groupsOf` (`:172`) and the card does it in its own loop (`:213`).

- Give `Presentation<C>` (`setup-list.ts:60`) an optional `notes?: (ctx: C) => readonly string[]`.
- Have `setupRows` (`:70`) copy the notes onto `SetupRow.notes`, **only when there is at least one**. `project-preview.test.ts` checks the exact `SetupRow[]` with `toEqual` (tickets/1557/design.md, *Tests*). A field that is always present would turn every row in that test red.
- **Notes do not take part in `changed`.** `changed` compares `before` and `value` only (`setup-list.ts:78`), and that must stay true. If a note counted, a rerun where nothing changed could no longer show the card's `unchanged` heading (`setup-card.ts:231`).
- Give `Row` an optional third element, the notes. Make `groupsOf` and the card's loop at `:213` map rows through one shared `rowOf(r: SetupRow): Row`. If each keeps its own mapping, the list and the card can drift apart, and 0125 §9 / #1524 say they must not.
- `drawGroups` (`:160–167`) draws each note on its own line, starting at the value column (`2 + column` spaces), with `paint.muted` applied. Leave the colour in this function, as #1557 decided. The notes do not count toward the column width. Do not wrap or cut long notes; `budget` is drawn the same way.
- Notes hold plain text in `packages/setup`. Only the renderer paints them.

**Conflict with an ADR.** 0121 §1 says the card has *"a lowercase `muted` label and a plain value per row, one fact a row"* (`doc/decisions/0121-the-cli-output-and-input-contract.md:63`). Muted lines under a row go against that sentence. #1557 already marked the same section as out of date. Under the pass's rule the fix is a superseding ADR, not an edit to 0121. The ticket says no docs are required, so do not write the ADR in this diff. Name 0121 §1 in the PR instead.

## 2. Fact ① needs an answer that the writer and reviewer `write` records

The presentation layer cannot work out ① for itself. *"Presentation reads settled state, never computes an offered default or runs a port"* (`project-list.ts:579`). Which runtimes are signed in comes from the `runtimes` port. So ① has to be recorded when the answer is written, and the notes only read it back.

- Add `ProjectAnswers.passedOver?: { writer?: PassedOver[]; reviewer?: PassedOver[] }`, where `PassedOver` is `{ id: RuntimeName; sentence: string; remedy: string | null }`.
- **When to set it.** Inside `write`, only when `!how.asked && !how.flag && inForce === null`.
  - `how` is the runner's fourth argument. Its doc says *"How the answer arrived: a person was asked, or a flag gave it. Neither is a default"* (`setup-list.ts:148`).
  - `inForce === null` is what *"the default is the value in force"* means (0125 §9, `doc/decisions/0125-setup-is-one-module-two-inputs.md:120–123`). A rerun whose recipe names a writer has `inForce` set (`project-list.ts:1027`), so ① stays silent. A rerun whose recipe names no writer did take a default, so ① is said.
  - `--agent` sets `how.flag`, so ① is silent there too.
  - A person who was asked and accepted the default was also offered the choice, so ① is silent for them.
- **Which runtimes the writer passed over.** Use the runtimes ahead of the chosen one in `RuntimeId` order (`packages/domain/src/events.ts:144`) that are missing from `read.reviewer`. That is the list the default is taken from: `defaultAgents(read.reviewer).writer` (`project-list.ts:1033`, `propose-setup.ts:162`).
  - Leave out implement-only runtimes. They are never offered, whatever their state (#1298, `offeredRuntimes`, `propose-setup.ts:105–107`).
  - For a runtime that is signed in but not offered, `sentence` is `read.notOffered[id]` (#1540) and `remedy` is null.
  - For any other runtime, `sentence` is `whyMissing(r)` (`project-checks.ts:26`) and `remedy` is `remedyFor(r.state)` (`runtimes.ts:65`).
- **Which runtimes the reviewer passed over.** Use every non-implement-only runtime other than the writer that the reviewer list leaves out, and that sits ahead of the chosen reviewer (or every such runtime, when the reviewer equals the writer). This mirrors `systemDefault` at `project-list.ts:1128–1138`.
  - **Leave out any runtime that the writer's ① already names.** In the operator's case (A.2-e), `claude-code` is said once, under `writes`, and `reviews` carries only ③.
- **The card gets ① with nothing extra.** The fork's answers are cloned from the live ones (`project-preview.ts:14`) and adopted on *yes* (`:72`). The card's rows then come from `setupRows(list, ctx)` (`:98`). On the asked path the live `write` runs with `how.asked`, so ① is correctly absent from that card.

**Wording.** For example:

`claude-code is installed and signed out, so codex was chosen — sign in to it and run setup again to be offered it`

Say *offered*, not *chosen*. On that rerun the recipe names codex, so codex is the value in force and the default (0125 §9). A rerun with `--defaults` keeps codex. Promising that claude-code becomes the default would be false.

**Keep the log lines.**
- The `whyMissing` loop (`project-list.ts:1016`) prints only on the live walk, before an asked writer question. On the preview walk its log is thrown away (`project-preview.ts:33`), and on the *yes* path the live walk never reaches the writer. So it already appears only where a question needs it, and the note now carries the fact on the list.
- The reviewer's `the reviewer runs the writer's runtime…` line also stays. Its comment says *"`init-golden` pins the place"* (`project-list.ts:1190`).

## 3. Facts ② and ③ are computed purely from the view, so they always appear

Both come from `ctx.view.resolved()`. This needs no answer, so ② and ③ appear on reruns, with flags, and on the asked path.

**③**, under `reviews`: the line says the reviewer is the same runtime as the writer when `agentPresentation('review')` and `agentPresentation('implement')` (`project-list.ts:624`) name the same agent and the reviewer is not `none`.

**②**, under `writes`, after ①: one line built from a new pure function in `@lingtai/recipe`, placed beside `runtimesOf` in `packages/recipe/src/runtimes-of.ts`. Its unit test goes in `packages/recipe/unit/`. It takes the resolved recipe and returns the named steps that dispatch on `runtime.agent` because they name no agent of their own.

- **A step with an `agent:` action is left out by construction.** `agent: RuntimeId` is required (`recipe.ts:371`), and *"This field is what picks the runtime for this step, since `#314`"* (`:351`). `from-recipe.ts:328` hands that action `runtimeFor(action.agent)`. `design` is never listed: with no action it runs nothing (`defaultsAt` has no default for it, `conduct.ts:4916–4958`), so absence is not inheritance.
- **What falls back** is anything dispatched on `options.runtime`, which is `runtime.agent`. The implementer reads each of these sites and cites it in the function's doc comment, one line per entry:
  - the agent context's `runtime: options.runtime` (`conduct.ts:4685`);
  - `spec.agent ?? options.runtime.capabilities.id` for implement and the fix round (`conduct.ts:5121`, `:5488`);
  - `callForPr` (`settings.ts:307`).
- **The PR summary is listed only when it actually runs on `runtime.agent`.** Decide that by calling `callForPr` itself, not by reimplementing it. The condition is that the mode is `team`, `pr.agent` is unset, and `callForPr(recipe).agent === runtime.agent`. That holds where `runtime.agent` is a `DiscussAgent`. When the summary runs on `runtime.agent` only under the no-tools rule, its name in the line says so in a few words, for example `PR summary (runs with no tools)`.
- **Triage is not listed.** `triage.agent` is `DiscussAgent.default('claude-code')` (`recipe.ts:3080`), not `runtime.agent`. The operator named triage, but the recipe says otherwise, and the ticket says the recipe decides. Say this in the PR so a reviewer does not count it as a missing item.
- **The findings judge is not listed.** It follows the writer by naming it (#1448, `followWriterJudgeChanges`), not by falling back, and it has its own `findings` row (`project-list.ts:1648`).
- **The line ends with `discuss: <agent>`,** read from the resolved `discuss.agent` (default at `recipe.ts:2979`; switched to codex at `project-list.ts:1092–1098`). When nothing follows, the line is `discuss: <agent>` alone.
- **Say "follow the writer" only when `runtime.agent` is the writer.** It can be a different runtime: for an implement-only writer, `runtime.agent` is `offers.reviewer[0]` (`project-list.ts:1058`), and a hand-set `runtime.agent` beside an unchanged writer is kept (`:1060–1066`). In those cases the line reads `… run on codex`.

## Tests

Everything here is unit-level. No log event settles any of it, and `pnpm test:integration` is not needed.

- **One shared fixture.** Put the fake runtimes in one fixture: claude-code `signed-out`, codex `signed-in`, antigravity `not-installed`. Use it from `packages/setup/unit/project-list.test.ts` and `apps/cli/unit/setup-card.test.ts`, so the line #1557 added is edited in one place.
- **Over `runProjectList`:**
  - On a first run, `writes` has ① and ②, and `reviews` has ③ with no repeated claude-code.
  - With `--agent codex`, there is no ①.
  - A rerun whose recipe names codex has no ① but still has ③.
  - A recipe with an `agent:` at `design` leaves `design` out of ②.
  - Use a `draw` that records the rows it is given and assert on `notes`.
- **In `apps/cli`:** `previewLines(rows)` and the card draw the same note lines (`toEqual`), and each note starts at the value column.
- **Golden fixtures:** in `init-golden.fixture.json`, `local-project-list.test.ts` and `add.test.ts`, every runtime is signed in, so they gain only line ②.
