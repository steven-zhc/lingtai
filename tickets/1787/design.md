# #1787 design note: backlog layout

This is a layout-only change, all in `apps/cli/src/backlog.ts` and `apps/cli/unit/backlog.test.ts`. Nothing in `output.ts`, the conductor or `--json` changes.

## 1. `describeEntry` returns a `Thing`, and `renderBacklog` draws it with `things`

Today `describeEntry` returns `string[]` with hand-written four-space indents (`backlog.ts:98-113`). `renderBacklog` passes those lines to `section(project, …)` (`:237-242`), and `section` adds another two through `under` (`output.ts:76-78`). That is why the facts start at column 6.

Change `describeEntry` to return the `Thing` from `output.ts:92`. `renderBacklog` then becomes `section(project, things(listed.map(l => describeEntry(...))))`. `thing()` already gives the layout the ticket asks for: "the name at column 0 in `accent`, the sentence and an aligned block of facts two columns in. The caller places it — … a list goes in a `section`, which adds the second level" (`output.ts:106-108`). `things` puts one blank line between entries and aligns each entry on its own (`output.ts:120`). Do not write another renderer; `status.ts:938-952` is the same pattern, already built.

The mapping:

| Thing field | Value |
|---|---|
| `name` | `e.key` and nothing else. Do **not** use the `id` slot: that draws `muted` (`output.ts:102`, 0121 §2 "`muted` — ids, clocks, hashes"). The key is what a person copies into `backlog accept`, so it stays in `accent`, one whole run of text with nothing joined to it. |
| `sentence` | `oneLine(e.claim)`. Keep `oneLine`; truncating is not wrapping, and changing it is not layout. |
| `ticket` fact | What `ticket` computes today (`:90-97`). In the `#${subject.issue} …` form, draw the `#n` with `paint.muted`. The PR and unknown-subject sentences stay plain. |
| `where` fact | `file:line`, plain. |
| `fails when` fact | `oneLine(e.failureScenario)`. |
| `from` fact | `` `${e.step}:${e.action} in ${paint.muted(e.runId)} at seq ${paint.muted(e.raisedSeq)}` ``. `step:action` moves here from the old first line (`:99`); it is where the finding came from. |
| `decided` fact | Only when the entry is decided, using the three sentences from `:105-113` without their leading spaces. Accepted with no issue: `accepted as <kind> by <who>; no issue is recorded yet — <cmd> opens it, or finds the one already opened`, with `<cmd>` in `paint.accent`. Accepted with an issue: `accepted by <who> → <url>`. Declined: `declined by <who>: <reason>`. |

Keys line up through `keyValues`, which measures with `width` (`output.ts:86-89`). Nothing in `backlog.ts` may use `.length` or `padEnd` to align.

## 2. The closing `next:` is drawn in backlog, and `renderNextColon` stays as it is

`renderNextColon` (`output.ts:180`) draws the label plain: `` `next: ${paint.accent(command)}` ``. Six other call sites use it, `status.ts:970` among them. Muting the label there would change those commands too, and the ticket puts them out of scope ("Any other command, even where it shares a file"). So `:244` builds the line from `paint` itself: `` `${paint.muted('next:')} ${paint.accent('lingtai backlog accept <project> <key> --kind <kind>')}` ``.

A muted lowercase label already has a precedent in 0121 §1 ("a lowercase `muted` label and a plain value per row"), so this colour keeps a §2 meaning and needs no new ADR. Leave a one-line comment saying why it doesn't call `renderNextColon`. Bringing the other commands into line is their own audit tickets' job. Keep the `<project>` placeholder: filling it in would change what the line says, not how it looks.

## 3. Outcomes and refusals

- **`finish` (`:292`):** log `` `${r.ok ? symbol.pass() : symbol.fail()} ${r.detail}` ``. The `r.detail.startsWith('no backlog entry ')` test at `:293` must keep reading `r.detail`, never the prefixed line. The doc comment at `:278-283` says it is "Matched on the sentence because the conductor gives no reason code". The lag line at `:297` and `noteConductor`'s line are not outcomes, so they get no symbol.
- **Refusals:** every `log` in `decideFinding` that returns non-zero gets `symbol.fail()`. That means `:309` and `:328` (the two the ticket cites) and also `:317` (`--reason` missing) and `:335` (no such project). They are the same kind of line, and marking only two of them is the inconsistency this audit exists to remove.
- **No ✗:** printing `USAGE` (`:365`, `:375`, `:381`, `cli.ts:775`). That is help text, not a verdict.
- **Unchanged:** exit codes (2, 1, 0) and the stream, which is the injected `log`, i.e. stdout.

## 4. `--json`

`backlogJson` (`:248-260`) spreads `entry` and never calls `describeEntry`, so changing `describeEntry`'s return type cannot affect it. Check that nothing else imports `describeEntry` (`grep -rn describeEntry apps packages`) before changing its type. The only use I found outside `backlog.ts` is the unit test.

## 5. Tests (all unit, on fixed input)

All of these go in `apps/cli/unit/backlog.test.ts`. None needs the integration half.

- **Rewrite, don't delete:** the tests at `:66-89` that read `describeEntry(...)[0]!` should assert on the `Thing`. `name === ENTRY.key`; the `ticket` fact's value, compared after `stripColour`, contains `#49 the end point runs on every outcome` / `raised while working #49` / `raised resolving PR #5's merge with main`; the PR tests' `not.toContain('PR 2')` stays.
- **Plain mode:** turn colour off with `NO_COLOR=1`, saving and restoring env the way `output.test.ts:23-34` does. Assert that `renderBacklog` on a fixed `BacklogListing` (one open entry, one declined, under `all: true`) gives an exact `string[]`: the project heading at column 0, the key at column 2, facts at column 4, `next: …` at column 0, and no `\x1b` anywhere. The same test is the column check for the first Done-when box.
- **Coloured:** with `FORCE_COLOR=1`, the raw rendered line still contains `ENTRY.key` as one unbroken substring (it is copyable), and `pass-1` sits inside a dim escape.
- **`decideFinding`:** a refusal (the existing `'one key at a time'` case at `:45-47`) now starts with `✗` when colour is off.

A `finish` success path would need the conductor's `acceptFindingEffect`. Don't add a test that reaches it. The ✓ branch is one ternary, and the `✗` refusal test covers the same line.

## Checks

`pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test`.
