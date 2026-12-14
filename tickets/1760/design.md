The change is three files: `apps/cli/assets/skills/write-seed/SKILL.md`, the one template string at `apps/cli/src/seed-branch.ts:218`, and `apps/cli/unit/seed-branch.test.ts`. Do not touch `packages/verify/src/seeds.ts`, `verify-seed.ts` or `commands.ts`. The `needs` reader from #1757 is already on this base, and the skill has to describe what it does, not change it.

## The skill must match the code that runs it

Each new rule in the skill is a rule the code already enforces. Write the skill to fit these lines:

- **When the pre-check runs.** `packages/verify/src/seed-loop.ts:466-470` runs `taken-if:` before the seed only *"if the seed has no params, or its check names one"*. The comment says: *"A seed that declares params needs a check that names one: otherwise it would answer for whatever an earlier line made, so its seed runs."*
  - `PARAM_NAMED` (`seed-loop.ts:156`) is `/\{param:[^{}]*\}/`. So point 4's rule ("the check names the data the params name") is what turns the pre-check on. The skill should give that reason and show the `{param:…}` form literally, e.g. `taken-if: node taken.ts --order {param:order}`.
  - If the check exits 0, the seed is skipped (`:475-477`, *"a seed is not idempotent, and running it again would fail"*). Any non-zero exit means the seed runs.
  - So the skill's "answers *not taken* cleanly when nothing exists" means: exit non-zero on an empty environment. The check must not assume anything the seed itself would have made, because it runs first, on a fresh environment.
- **`needs` syntax.** The reader refuses anything except a list of seed names, and its refusal message is `needs is not a list of seed names: write needs: [project]` (`seeds.ts:96`). In the skill's example, use the same flow-list form, with a generic name (`needs: [user]`).
- **A seed another seed needs must end in `taken-if:`.** `seeds.ts:237` already refuses otherwise: *"a needed seed must end in taken-if:"*. Point 4's "required for any seed another needs" is that rule. State it as a rule, not as advice.
- **The parent's exit 2 is a convention for the reader of `seeds.log`.** No code checks for it: `seed-loop.ts` and `seeds.ts` contain no `exitCode === 2`. Any non-zero exit already fails the seed. Don't add code for it.

## Where the text goes

- **§1 `SEED.md`:**
  - Add `needs` to the frontmatter list, after `params`.
  - Open the section with the rule that a seed is one kind of data and is named after that kind.
  - Keep the line *"A param is how one seed serves many states"* (`SKILL.md:17`).
- **§5:** keep the heading `Reuse first`, because `seed-branch.test.ts:155` asserts it. Rewrite the body as points 2 and 5:
  - Read every `SEED.md`.
  - If a seed makes that kind of data, add the param there.
  - If the sentence spans several kinds, write the lowest kind; its parents come from `needs`.
  - If no seed makes that kind (including a project with no seeds, just after `verify init`), write the first one, with `needs: []` when it rests on nothing.
  - Say it this way so a project with no seeds reads correctly with no special case.
- **New sections:** add one section for `needs` (point 3) and one for the pre-check (point 4). Put them after §5 and before *Cookies*, so the numbering the test comments follow (`seed-branch.test.ts:141-157`, "names the six rules") stays readable. Rename that `it` to the new count.
- **Wording:** the text must be generic. Use examples like `order`, `user`, `two-orders-one-refunded`. Never use `ticket`, `attempt` or `attempts-past-admit`: `verify init` copies this file into a managed project.

## The brief

Change only the `input.name === null` arm at `:218`. The `:219` arm, used from round 2 on, already names the seed directory and stays as it is.

Write it as one sentence that keeps *"exactly one seed directory"* and *"Change nothing outside it"*, because the seed-new loop's own checks (`seed-branch.ts:494-510`) enforce those words. Add: the lowest kind of data the sentence needs, and to extend that kind's seed if one exists.

## Tests

In `apps/cli/unit/seed-branch.test.ts`, extend "names the six rules" with one `toContain` per new point:

- `needs:`
- `{param:`
- the word for "lowest"
- the exit-2 rule

In "is what the brief carries" (`:161`), add one `toContain` for the new brief sentence. Assert phrases, not the whole paragraph, so an unrelated rewording later doesn't turn the test red.

`pnpm typecheck` and `HOME=/nonexistent pnpm test` are the only checks that matter here. Nothing in the integration half reads this text.

## Decided, not reopened

The ticket's answer settles that a seed declaring `needs` that cannot take in a fresh trial is the ADR 0132 §12 runner work, tracked separately. Write point 5 ("`given:` runs its parents") as the ticket says, and don't weaken it in the skill because the runner is missing.
