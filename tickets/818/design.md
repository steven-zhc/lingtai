# Design note: #818, the second half of `doc/guide.md`

## Where it goes

All the work is in `doc/guide.md`. Nothing else changes. #817 has landed (`fa64ba4e`, `38ade1e3`), so the file already opens with *Best practices* and the intro at `:3-6`: *"Every section opens with the rule and a short do this list; the evidence follows."* The first three sections (`:8-181`) are out of scope. Leave them byte for byte.

When you are done, the file reads in this order after *Order and release*:

1. **Choose a model for each role**: new, inserted before today's `:182`.
2. **Gate what has failed**: replaces `:182-285`. That range includes *The gate you have never seen fail* at `:262`, which becomes evidence under the rule.
3. **Read a failure in this order**: replaces `:286-388`. Its two `###` subsections (`:340`, `:372`) stay as evidence.
4. **Set the limits**: replaces `:389-487`. Keep *What nothing bounds* (`:473`).
5. **What to read next** (`:488`): kept. Add `doc/examples/lingtai-recipe.yml` and `requirements.md` to it.

The house shape is `**The rule.**`, then `**Do this.**` with bullets, then the evidence. Copy it from `:10` and `:17`.

## The trap: a unit test reads a sentence in the gates section

`packages/conductor/unit/step-matrix.test.ts:1381-1394` reads `doc/guide.md` and runs this regex on it:

```
/(\w+) action kinds, of\s+which ([\s\S]*?)\n\(\[reference\]/
```

- The first word must be the numeral for `PLUGINS.length`.
- Every numeral word between `of which` and the next line that starts `([reference]` is summed, and the sum must equal the same total.

Today the sentence is at `:189-193`: *"Fourteen action kinds, of which four produce a verdict, two run for effect, one keeps…, one reads it back, and six are names…"*, with the `([reference](…))` link opening the next line.

When you rewrite the gates section:

- Keep that sentence as it is, and keep the newline before `([reference]`.
- Do not put any numeral word (`one`, `two`, `ten`…) inside its span.
- Do not write the phrase "action kinds, of which" anywhere earlier in the file, because the test takes the first match.

`pnpm test` is what catches a mistake here. Markdown is not run through `oxfmt`: `package.json:16-17` globs only `.ts`, `.tsx` and `doc/events.json`. So nothing will reflow the sentence for you, and nothing will reflow it behind your back either.

## Claims in today's text that the snapshot proves false

These sections are being rewritten anyway. Correct these claims rather than carry them over.

- **`:196-198` says "six of the ten, because no plugin implements `claim`, `admit`, `design` or `implement`."** This is false today. `packages/recipe/src/recipe.ts` serves all four: `:1270` `claim`, `:899` `admit`, `:671` `design`, `:720` `implement`. The published recipe hangs actions on `design:` and `implement:` (`doc/examples/lingtai-recipe.yml:60-89`). Either drop the count or state it from the `at` maps. A rule that needs no count is better.
- **`:399-400` says "This repository runs `150`."** The snapshot says `turns: 350` (`lingtai-recipe.yml:255`). The other limits in the snapshot are `wall: 75m`, `rounds: 4` and `restarts: 2` (`:256-258`), and its comment at `:251-253` says what they mean together. The snapshot is on the Evidence list, so you may quote these numbers if you cite the line and the date.
- **Every other number in `:389-472`**, the defaults included, is either cited to `reference.md` or the snapshot, or it goes. #817 set this rule (`tickets/817/design.md`, *"Make the point as a sentence that links to reference.md and states no number"*). Apply it the same way here.

## Choose a model for each role: the facts, checked against the snapshot

The snapshot's line ranges are correct. Use them as the ticket gives them, with these corrections:

| Role | Lines | What the file says |
|---|---|---|
| shape | `:60-63` | `claude-code`, `claude-opus-5-5`. The `file:` keeper is at `:81-82`. |
| implement | `:84-89` | `claude-sonnet-5-5`. The comment at `:84-85` gives the reason: *"on the cheaper model; the reviewer below is Codex, so the review is a second opinion"*. |
| review | `:117-132` | `codex`, `gpt-6-astra`. Quote `:117-118` for the reason: *"another model family than the writer's, so its blind spots are not the writer's"*. The `# [published]` note is `:121-128`. |
| judges | `:180-201` | Sonnet at `findings` (`:187-190`) **and** at `conflict` (`:191-194`). `same-worktree` at `red`, `verify-failed` and `budget-exhausted`. The ticket names only findings as paid. Conflict is paid too, so say both. |
| triage | `:235-237` | `claude-code`, `limits: { turns: 100, wall: 15m, usd: 10.0 }`, and **no `model:`**. Absent means *"the runtime's own default"* (`recipe.ts:229`). Say exactly that. Do not name a model. |

- **"Per action, not once."** Cite the doc comment at `recipe.ts:225-234` (*"0063 §2 settled that `model:` and `prompt:` sit beside the key"*). For the default, cite `runtime.agent` in the snapshot (`:260-261`, *"a step's `agent:` overrides it"*).
- **The built-in checklist** is `const CHECKLIST` at `packages/actions/src/agent-action.ts:182`.
- **Both operational notes are already on the requirements page.** `discuss.agent` defaults to `claude-code`: `doc/requirements.md:57`. A model-only Codex role needs a separately billed `codex_text` key: `:32-33` and `:96`. Link to `requirements.md` rather than restate them. #816's page is there now.
- **Date the table.** Head it *as of 2026-11-01*, the date in the snapshot's own first line (`:1`). Every sentence in the section says "we use" or "this repository runs". Before you commit, grep your new text for `you should` and for imperatives about models.
- **Spend shares.** Use the five figures exactly as the ticket's Evidence gives them, Discussion 0.1% included. Say they are over landed tickets in October 2026, measured 2026-11-01. Reference #317 vs #308 by pointing back to *Size it for one pass* (`:123-126`). Do not restate 2.19×.

## Do not break

- No page links to a heading in the guide: `grep -rn "guide.md#" doc apps README.md packages` finds only `tickets/817/design.md:20`, which mentions the command. So the headings may be renamed.
- `apps/site/src/lib/docs.ts:128` lists the page by filename only. It needs no edit.
- Do not cite any path under `~/.lingtai`. The snapshot's own header mentions the live copy (`:2`). Do not repeat that path on the page.

## Checks

`pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `HOME=/nonexistent pnpm test`. Only the step-matrix test reads this file.
