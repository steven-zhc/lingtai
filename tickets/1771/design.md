# #1771 — what the change looks like

## Read this first: the ADR text is not in this worktree

The ticket says ADR 0121 has carried *a list of things* and *two levels of indent* since `f4d6fa947`. That commit is on `main` but is **not an ancestor of HEAD** here (`git merge-base --is-ancestor f4d6fa947 HEAD` → no). So `doc/decisions/0121-the-cli-output-and-input-contract.md` in this tree does not have those paragraphs. Read them with `git show f4d6fa947`. The parts that decide this change:

> A thing that was refused or failed is the same block with `✗` before its name and the reason as its first fact. One thing alone (`seed show`) is the same block with the name as the heading; a long text the thing carries (a file's body) comes last, under a heading of its own, and is printed as it is.

> A section's lines are indented two columns under its heading; a thing's facts in a list are indented two more, four in all.

**Do not copy those paragraphs into the ADR here or edit 0121.** They reach this branch when `main` is merged. If you add them yourself, that merge conflicts.

## The renderer: `thing` and `things` in `output.ts`

Put it beside `section` and `keyValues` (`apps/cli/src/output.ts:72`–`83`):

```ts
type Thing = { name: string; sentence?: string; facts: readonly (readonly [string, string])[]; failed?: boolean }
thing(t: Thing, ink = paint): string[]
things(ts: readonly Thing[], ink = paint): string[]
```

- **`thing`** returns lines relative to the thing itself:
  - The name sits at column 0 in `accent`. When `failed` is set, `${symbol.fail()} ` goes before it.
  - The sentence sits at column 2, plain.
  - Then `keyValues(facts)`, also at column 2.
- **`things`** joins several, with one `''` between each pair.
- **Neither one indents to an absolute column.** The caller places them:
  - `seed show` uses `thing()` at column 0. The name is the heading, which is 0121's *one thing alone*.
  - `seed list` wraps `things()` in `section()`, which adds 2. Names land at 2 and facts at 4, which is the ADR's *four in all*.
  - This is what keeps the renderer free of anything seed-specific, as the ticket's Watch out asks.
- **Key alignment is per thing, not across the list.** Each thing's facts are one `keyValues` block. A long param name in one seed must not push every other seed's values to the right.
- **`ink` is a parameter because the list is also written to stderr.**
  - `paint` asks `coloured()` about stdout (`packages/env/src/colour.ts:71`: `stream === undefined ? coloured() : …`).
  - `seed show nosuch 2>err.txt` run in a terminal would otherwise write escape codes into the file, which breaks 0121 §3.
  - `paintOn(stream)` (`colour.ts:128`) exists for this: *"for a line written to stderr, whose own capability decides"*. `verify-print.ts:75` already uses it.
  - Give `keyValues` the same optional trailing `ink = paint` so the muted keys follow that stream too. The default leaves every current caller unchanged.
  - Every stderr call site of the list passes `paintOn(process.stderr)`.

## `seed list`

- The heading line is the recipe's seeds directory, `facts.seeds` (for example `e2e/seeds`), drawn with `heading()`.
  - Today's output has no heading. Without one, the two levels would be 0 and 2, and the *four in all* in the ADR would not hold.
  - It is the same path the unknown-name sentence already prints (`verify-seed.ts:282`: ``no seed named ${name} under ${seedsDir}``).
- Under the heading, `section()` holds each seed as a thing:
  - name, then description as the sentence;
  - facts: `needs` (only when non-empty), then one fact per param (`param` → its text).
- After the seeds, each refused directory is a thing:
  - `failed: true`;
  - name `relative(root, r.dir)`, which matches `seed show`'s `dir` (`verify-seed.ts:357`);
  - first and only fact `refused` → the reason.
- **Empty cases:**
  - Nothing at all, neither seeds nor refused: exactly `no seeds`, with no heading (the test at `verify-seed.test.ts:474`).
  - No seeds but some refused: the heading and the refused things. The `✗` already says why nothing can run.
- Delete `paramLines` (`:183`) and the template `seedList` (`:186`). Replace them with one function that builds the `Thing[]` and one that renders the whole listing (heading + section).
- That listing function has five callers, and all of them follow the change:
  - `seedListing` (`:320`);
  - `seedShow`'s unknown-name path (`:341`);
  - `verifySeed`'s paths at `:440`, `:448`, `:479`, `:484`.
  - `verifySeed` has `root` (`:385`) and `facts.seeds` in scope, so it can pass both.

## `seed show`

- `thing()` at column 0:
  - name; description as the sentence;
  - facts in this order: `dir`, `needs` (`none` when empty), each param as its own key (`params` → `none` when there are none), then how it is checked.
- The check keeps today's keys:
  - `taken-if` → the command;
  - `taken-when` → the description;
  - `taken` → `the last command's exit` (`:345`–`350`).
- Then a blank line, `heading('SEED.md')`, and the body lines **verbatim at column 0**, not passed through `section()`:
  - *printed as it is* means a body's own indented code would otherwise sit two columns deeper and read as a third level;
  - a reader copying a command out of the body gets exactly what the author wrote;
  - the heading is what stops the body's last `taken-if:` reading as a second copy of the fact.
- **A param named `dir`, `needs` or `taken-if` is printed as written.** `seeds.ts:20` says params are *"never validated"*. The fixed facts always come first, so the order tells them apart, and the JSON keeps params in their own object so a script never confuses them. Renaming or refusing such a param belongs to another ticket.

## `--json`

- **`cli.ts`:**
  - Add the existing `json` flag (`cli.ts:27`) to `seedListCommand` (`:1738`) and `seedShowCommand` (`:1732`).
  - Pass `json` through `Runners.seedList` / `seedShow` (`:655`–`656`).
  - Call `daemonHandler(args, run, args.json ? 'seed list' : undefined)`. `daemonHandler`'s third parameter already turns a throw into the error document (`:1245`–`1256`).
  - `seed-branch-cli.test.ts:82` then sees `json: false` in what is passed. Update the expectation.
- **Shape**, written with `jsonDocument` through `world.log`:
  - `seed list`: `{ seeds: Seed[], refused: [{ dir, reason }] }`.
  - `seed show`: `{ seed: Seed & { body } }`.
  - `Seed` is `{ name, description, dir, needs, params, taken }`:
    - `dir` is relative to the checkout;
    - `params` stays an object. The flattening is a text-layout rule, not a data rule;
    - `taken` is `{ kind: 'if', command } | { kind: 'when', description } | { kind: 'exit' }`. Use `{ kind: 'exit' }`, never `null`, so a script never has to tell null from absent.
- **Failures under `--json`:**
  - Emit `jsonErrorDocument(command, code, message)` on stdout and return **2**, not `printJsonError`, which returns 1 (`output.ts:155`).
  - Codes: `recipe`, `seeds-unreadable`, `unknown-seed`, `refused-seed`.
  - Nothing goes to stderr on these paths, the list included. The document is the whole answer, and a script that wants the list runs `seed list --json`.
- **`recipeAndSeeds`** (`:288`–`310`) prints its two refusals itself with `world.err`. Make it return `{ code: 2, error: { code, message } }` instead, and let `seedListing` / `seedShow` print either the text or the document. Leave `verifySeed`'s own copy of the same reads (`:374`–`395`) alone, since `seed run` is out of scope.
- **`commands.ts`:**
  - The `seed list` and `seed show` usage lines (`:657`, `:659`) gain `[--json] [--no-color]`.
  - Rewrite `seed show`'s paragraph (`:660`). It describes `needs: none` / `params: none` and a body with no heading.
  - `cli-doc.ts:110`–`113` then words the *"only on the invocations that show it below"* sentence by itself.
  - Run `pnpm docs:cli` and commit `doc/cli.md` (and `doc/cli.json` if it changes). The cli-doc test fails on any difference.

## Tests

- **`apps/cli/unit/output.test.ts`**, on fixed `Thing`s:
  - colour on (`FORCE_COLOR`: accent name, muted keys);
  - colour off (`NO_COLOR`: no ESC, same text);
  - a failed thing (`✗` before the name, the reason as the first fact);
  - an empty list (`[]`);
  - an `ink` argument wins over stdout's capability.
- **`apps/cli/unit/verify-seed.test.ts`:** these expectations pin the old layout and are rewritten, not deleted: `:464`–`471`, `:503`, `:539`–`550`, `:556`–`561`, `:567`–`574`, `:579`, `:587`, `:594`.
  - Keep them on the fake `seedFiles` they already use, never on `e2e/seeds`. Each `SEED.md` change would turn them red, which is the ticket's cost-to-later-tickets edge.
  - Add one `--json` case each for list, show, unknown name (exit 2, `unknown-seed`) and an unreadable recipe.
- Everything here is in the unit half. No claim depends on `pnpm test:integration`.
