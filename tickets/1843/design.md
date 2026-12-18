The task's warnings about answering with nothing are well taken, but this ticket carries one evidence claim that the code contradicts, and the contradiction changes the shape of one `Done when` item. That is exactly what a design note is for — pointing the implementer at an amend-and-reverse rather than an add. The rest of the ticket is decided by its own `file:line` list and needs no note.

No seed under `e2e/seeds` changes, so there is no frontmatter block.

---

## The one `Done when` that is not shaped by the ticket: the declared-`LINGTAI_*` refusal

The ticket's evidence says, under **The gap**: *"Nothing refuses a declared `LINGTAI_*` name today."* That is false for `run:`, and for the verify environment the opposite of what the ticket wants is already built and pinned by a test. So this `Done when` —

> A recipe whose `run:` (or verify environment `env:`) declares a `LINGTAI_*` name is refused at resolve, by name.

— is not "add a refusal." It is "leave one alone, and reverse another." The two halves are different code because the two `env` fields are different shapes.

### `run:` — already done; do not add a second refusal

`run:`'s `env` is `ExtensionEnvNames` (`recipe.ts:143`), whose schema already refuses a `LINGTAI_*` name at resolve, by name:

> `recipe.ts:104-118`, `.superRefine(...)`: *"`"${name}" is one of Lingtai's own names and cannot be declared for an extension — every name Lingtai reads for itself begins "${PREFIX}" (#63)…"`*

and the docblock above it, `recipe.ts:90-93`: *"Refused *here*, at the recipe, rather than at the point of use: `lingtai doctor` and `lingtai add` both resolve a recipe without running anything, so a declaration that cannot be honoured is red before a run rather than during one."* This predates the ticket (commit `a5cb51cbf`, *"an extension reads the names declared beside it, and nothing else"*, not the 0127 commit). It is already pinned by `packages/recipe/unit/plugin.test.ts:435` (*"keeps `LINGTAI_*` out of the one plugin that has an `env:`"*, asserting the message names `LINGTAI_DATABASE_URL`) and `resolve.test.ts:283-290`. The `run:` half of this `Done when` holds today; the implementer should verify those tests still pass, not write a duplicate check.

### Verify environment `env:` — reverse the allowance, flip the test

The verify environment's `env` is a *record* (`verify-block.ts:57`, `z.record(z.string(), z.string())`), so "a declared `LINGTAI_*` name" means a **key**, not a list entry. Its `.superRefine` already refuses a *value* that reads a Lingtai variable but explicitly **permits a `LINGTAI_*` key**:

> `verify-block.ts:103-105`: *"…Write the value out, or use {run:dir} and {port:<name>}. **A key that starts with ${PREFIX} is fine**; a value that reads one is not."*

and that permission is asserted, not incidental:

> `packages/recipe/unit/verify-block.test.ts:136-142`: `it('allows an env key that starts with LINGTAI_ — a one-off value for the application', …)`, asserting `env: { LINGTAI_HOME: '{run:dir}/home' }` resolves.

This `Done when` reverses that: a `LINGTAI_*` **key** must now be refused at resolve, by name, alongside the existing value-refusal. The authority is the newer ADR — `0127 §15` (`0127…md:137-139`): *"It never gets the conductor's environment, a `LINGTAI_*` name or a runtime credential, and a declared `LINGTAI_*` name is refused at resolve."* `§15` lists the verify environment among what it governs (`:131-132`). The `verify-block.ts:105` comment cites `0132 §6` for *"an environment holds one-off values only"*; that stays true of the value, and `0127 §15` narrows the **name**. So: add a key-prefix refusal to `verify-block.ts`'s `.superRefine` that names the offending key, update the `:105` comment, and **flip `verify-block.test.ts:136` from accept to reject** — it is a test asserting the behaviour this ticket changes, not an unrelated line going red.

## One guardrail on the environment-pinning test

The `Done when` reads *"A unit test spawns a `run:` and the base check's command…"* — but a real spawn is the integration half (CLAUDE.md, *"a spawned `node` is still a process"*) and would never run under `pnpm test`, which is what the `build` gate and this ticket's green-bar require. It stays a unit test because the carried environment is computed by pure functions — `runnableEnv(extensionEnv(...).values)` for `run:`/base check (`conduct.ts:1452`, `base-check.ts:442`) and `variablesOf` for the verify environment (`environment.ts:116-128`, *"the carried names that are set, and the environment's own `env` expanded. Nothing else of `source` reaches them — no `LINGTAI_*` name…"*) — and handed to an injected recorder: `process-action.ts`'s `spec.command ?? commandEffect` (*"a test hands one that records its options"*, `:33`) and the base check's own injectable `spawn`. The test sets the parent names and asserts the recorded child `env`; it does not spawn. The unit-level claim that stands in for the integration one is: the recorded `env` equals the six `CARRY` names plus the declared set, with every `LINGTAI_*` name absent.
