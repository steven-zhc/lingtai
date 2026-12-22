Three things the ticket doesn't settle on its own:

**1. §7 ends up with one `build` bullet, not two.** The `build` bullet at `doc/decisions/0132-…md:239-243` and the *Red: both agents run again* bullet at `:244-248` describe the same red. Fixing only the first sentence would still leave the reader with two accounts. Change the `build` bullet so it says three things:
- what runs and when;
- that a red is `acceptance-red`, judged line by line where the recipe declares a judge, and answered as `red` by `fixRefusal` where it declares none (`packages/domain/src/failure/respond.ts:975`: *"A declared judge, line by line (0108 §25); where none is declared, as `red` (#1824)"*);
- the cite to 0108 §25.

Leave who-runs-what to the next bullet, which already says it.

Keep the fixer's brief contents (failing step, screenshot path, the model's reason, the seed's log) in the no-judge branch, because that is still what `fixRefusal` gets there. One phrase must change: *"the rule that the seed cannot change"* has been false for a seed the design names since #1828, as §7's own `:175` says: *"A seed the ticket changes is the implementer's to change"*. Make it *"the rule that a seed the design does not name cannot change"*, or cite `:175`.

**2. §12 *Taking* loses its reason as well as its verdict.** The justification at `:451-452`, *"on this branch only the code has changed"*, is now false: under #1828 the branch may change a seed the design names. Delete it rather than reword it. The bullet then says:
- a seed that does not take is a red line, not an `environment` failure. The exception is 0108 §25's own: a seed whose log shows the environment itself down is `environment` (§18), so cite it, don't restate it;
- where a judge is declared, it may rule the line `tooling`, which needs the seed's refusal in its own words as evidence. Lingtai then files it as a held `bug` in the project, naming the seed (`packages/conductor/src/tooling-filing.ts:13`, `:343` `labels: [kind, 'lingtai:hold']`), and the attempt goes on;
- where none is declared, it is answered as `red`, as in point 1.

Point at 0108 §25 for the four causes and the filing. Don't copy them.

**3. *Not built yet* and *Status*.**
- **Not built yet:** delete the *"Decided 2026-12-16 and not built: …"* sentence at `:518-520`. Add the seeds list to the existing *"Built: …"* sentence at `:517` with its section: *"the design note's `seeds:` list and the check that lets the implementer change the seeds it names (§7)"*.
- **Status line (`:3`):**
  - The `partly built (0.17.0; …)` parenthetical gets *"the design's `seeds:` list built 2026-12-16"*. That date is commit `7de1bb635`'s (`git log -1 --date=short`).
  - The history list gets one entry for this change, dated 2026-12-20, e.g. *"a red acceptance judged line by line 2026-12-20"*. Nothing about tickets or how it got there.

**`verifyPlugin`'s comment (`packages/recipe/src/recipe.ts:1549-1554`).**
- **Change** the sentence *"has a model do each use case's steps. Green passes; red is a refusal at `build` and buys a fix round whose brief quotes the failing step"*. It should say instead that a model only finds each step's element and code compares the value (0132 §2), and that red is `acceptance-red` at `build`, judged line by line where a judge is declared and answered as `red` where none is (0108 §25).
- **Keep** the `environment` clause and everything after it. They are still current.

This is comment-only. `pnpm fmt:check` is the only check that can go red on it, so keep the lines within the file's existing width.
