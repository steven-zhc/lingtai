# #1757 — the shape

## Where each piece goes

**`parseSeedMd` (`packages/verify/src/seeds.ts:51`) checks only the shape.** It reads `map['needs']` the same way `params` is read at `seeds.ts:77-88`. `undefined` and `null` both mean no needs: `params` treats them the same way (`if (declared !== undefined && declared !== null)`, `:78`), and a bare `needs:` in YAML parses to `null`. Any other value has to be an array of strings that each pass `SEED_NAME` (`:73`, imported from `./seed-name.ts`). If it is not, refuse with the ticket's one message. Remove duplicates and keep the first occurrence's order. The result goes on `Seed` as `needs: readonly string[]`. Make it required, not optional, because every reader then has to handle it. Also extend the header comment at `seeds.ts:2-3`, which lists the frontmatter as "(`name`, `description`, `params`)".

**The cross-seed checks are one pure function, not code inside the loop.** The loop at `readSeeds` (`seeds.ts:118-131`) stays as it is. After it, `{ seeds, refused }` goes through a function exported from `seeds.ts`, for example `checkNeeds(seeds, refused): { seeds, refused }`. This keeps the graph logic out of the Effect, and you can unit-test it on plain `Seed` literals. The ticket's `readSeeds` tests with fake `SeedFiles` (the `run` helper at `packages/verify/unit/seeds.test.ts:84`) still need one or two end-to-end cases, such as the cascade from a read failure.

## Decisions the ticket leaves to the code

**A refused seed is known by its directory's base name.** `RefusedSeed` has only `{ dir, reason }` (`seeds.ts:29`), because a refused seed may have no readable `name`. Every current consumer already looks up a refused seed by `baseName(dir)`: `seed-loop.ts:166` (`read.refused.find((r) => baseName(r.dir) === name)`), `verify-seed.ts:277`, and `seed-branch-live.ts:227`. The check uses the same key. So for `needs: [x]`:

- If `x` is a seed, check it as a seed.
- If `x` is the base name of a refused directory, refuse with the cascade reason.
- If neither, refuse because it names no seed.

A directory without a `SEED.md` is skipped "without a word" (`seeds.ts:106-107`, `:127`), so it is **no seed**, not a refused one. A read failure is already in `refused` (`:124`), so the cascade covers it with no extra code.

**One reason per seed, in a fixed order, so reading order cannot change the answer:**

1. **Cycles first, over the whole graph of parsed seeds.** Use Tarjan's algorithm or similar to find strongly connected components (SCCs). Any SCC with more than one member, or a seed that needs itself, refuses every member. Each member's reason is the shortest cycle that starts and ends at that member, `a → b → a`. To keep it deterministic, search breadth-first through the component and follow `needs` in declared order. Cycles come first because otherwise one member gets "which is refused" and the others get the cycle, depending on which is checked first. The ticket's Done-when says the cycle refuses every member.
2. **Then each remaining seed's entries, in declared order. The first entry that fails sets the reason:**
   - the name is unknown;
   - the needed seed is already refused (the cascade);
   - the needed seed's `taken?.kind !== 'if'` (`Taken`, `seeds.ts:27`).
3. **Repeat step 2 until nothing changes.** A cascade can be several steps long (`attempt → ticket → project`). The nested reasons stay nested: `needs "ticket", which is refused: needs "project", which is refused: …`. That is the ticket's wording applied as many times as needed, and the chain stays readable.

After this the output is sorted by `dir`, as the loop produces it (`:118` sorts the directories). Do not append cascade refusals at the end, or the list order would depend on when each seed was refused.

**The new reasons go only where the ticket says.** `chooserPrompt` (`verify-seed.ts:199-210`) and the acceptance listing (`packages/actions/src/acceptance-action.ts:169-172`) both print params, but neither gets `needs`. What a `given:` line does with needs is #1758's work.

## What changes as a side effect

Every caller of `readSeeds` picks up the new refusals with no code change. That covers `seed-port.ts:92`, `verify-seed.ts:297`/`:383`, `seed-branch-live.ts:222`, and `acceptance-action.ts:558`/`:782`. Each already reports a refused seed by name: for example, `seed-loop.ts:169` reports `the seed "<x>" was refused: <reason>`. This is the "a case naming it now breaks with the reason" from the ticket's Edges. No `e2e/seeds/` seed declares `needs`, so nothing currently runnable is refused. `e2e/unit/seeds.test.ts:69` parses the real seeds and only gains `needs: []`.

Making `needs` required on `Seed` breaks `toEqual` on a parsed seed (`packages/verify/unit/seeds.test.ts:21`). It also breaks every hand-written `Seed` literal in a test; `pnpm typecheck` lists them, and `apps/cli/unit/verify-seed.test.ts` and `packages/verify/unit/seed-loop.test.ts` are likely ones. Add `needs: []` to each. Do not make the field optional to avoid the edits.

## Printing and docs

The `needs` line goes in `seedList` (`verify-seed.ts:181-184`) just before `...paramLines(s.params)`, and in `seedShow` just before `...params` (`:347-354`).

`seed list` / `seed show` help text lives at `apps/cli/src/commands.ts:879` and nearby. Add `needs` to both sentences, then regenerate with `scripts/cli-doc.ts`. It writes `doc/cli.json` and `doc/cli.md` "from the command definitions" (`scripts/cli-doc.ts:2`). Do not edit `doc/cli.md` by hand.

## Checks

Everything here is reachable at unit level: a pure function, a fake `SeedFiles`, and the CLI printers with fake `parts`, which `verify-seed.test.ts` already uses. Nothing depends on `pnpm test:integration` or on the log, and no event is involved. Neither printer appends one: "appends no event" (`doc/cli.md:475`, `:485`).

This does not contradict ADR 0132 §12. It is what §12 describes.
