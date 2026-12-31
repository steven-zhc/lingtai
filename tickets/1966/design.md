# #1966: the two repository-wide cases share one memoised read and parse

## Where the time goes today

The work is in `packages/domain/unit/effect-ratchet.test.ts` and in no other file. The ticket only says "walked twice". The full picture is below, and the parse count is what the change has to bring down:

- **`lists no face that nothing references`** (`:963-972`) walks with `walkSources` (`:596`), which skips `node_modules`, `dist` and every dot-entry (`:599`). Today that reaches 1932 files under `apps/` and `packages/`, and the case reads every one of them. `unreferencedFaces` (`:558`) then parses only the files whose text contains a face name (`:567`). It keeps its own `parsed` map (`:559-564`), so within this case a file is already parsed at most once. Its cost is the read of 1932 files plus those parses.
- **`holds every package at or below its baseline…`** (`:985`) walks again with `walk` (`:541`), which skips only `node_modules` (`:544`). That reaches the 435 files under the 14 counted `src/` directories. It then parses each of those files **twice**: once in `emptyContextExports` (`:1012` → `:234-235`, `const sf = parse(name, text)`) and once in `count` (`:1024` → `:239-240`). So the header's claim, *"one `createSourceFile` per file"* (`:7`), is not true of this case today. `checkExclusions` (`:522`) parses the exclusion files a third time. `checkFaces` → `face` (`:484`) parses each of the 87 face files twice: once at `:320`, and again through `count` at `:415`.

## The shape

**One lazily memoised source set at module scope, read and parsed inside the cases. No `beforeAll`.** The module holds two things:

1. **`sources()`**: a memoised `Promise<Map<string, string>>`. It does one `walkSources` over `apps` and `packages` and reads each file once. Both cases `await` it.
2. **`tree(file)`**: a memoised `Map<string, ts.SourceFile>` filled by `parse` from `../test/ts-modules.ts` (`ts-modules.ts:5`). This is the only place a repository file is parsed.

Why not `beforeAll`:
- **A throwing hook fails every test in the `describe`.** That includes the ~45 string cases, among them `:727`, the case that proves a broken file fails by name. A parse error in one repository file would then read as 46 reds and not one.
- **A hook does not remove the risk.** `hookTimeout` is also `20_000` (`vitest.config.ts:86`), so the same loaded machine trips the hook just as it tripped the case.
- **A hook would game the measurement.** The work would leave the per-case lines in `--reporter=verbose`, and "the slower of the two is at most half" would be met without the work getting any smaller.

With the memo, whichever case runs first pays for the read, and both timings stay honest.

**Do not cache parse errors.** `parse` throws `` `${name}:${line + 1}: does not parse` `` (`ts-modules.ts:8-11`). Let `tree` throw on every call for a broken file. Each case then fails, naming the file, exactly where it would fail today. That case is the first one that reaches the file: case 1 only for files that mention a face name, case 2 for every counted file.

**One walk serves both sets, and `walk` (`:541`) is replaced by it.** `walkRepository` walks `apps/` and `packages/` once, skipping `node_modules`, and reads each file once. It fills two maps. The shared one leaves out `dist` and dot-entries, as `walkSources` did. The counted one holds every file under a counted package's `src/`, including `dist` and dot directories, as `walk` counted them. **That traversal is not redundant**: the shared rule alone would drop an `async` function under `packages/recipe/src/dist` and the count would go quietly false-green. So the walk descends into a `dist` or dot directory only when it lies under a counted `src/`. The baseline case is red on `n > base` **and** on `n < base` (`:1029-1041`), so a green run means every package's `async` and `run` counts equal today's. Nothing here needs `test:integration`.

**A text shortcut may only skip what the tree would also skip.** TypeScript decodes an escaped identifier (`Effect.run\u0050romise`, `\u0043ontext`), so a check on the raw text for `async`, `run[A-Z]` or `Context` is a shortcut only when the text has no `\u` escape. Without that guard the count would differ from the tree's.

**Split the parse from the count, and keep the string API.** About 40 cases (`:610-930`) call `count(name, text)`, `emptyContextExports(name, text)` and `unreferencedFaces(entries, Map<string, string>)` with literals:
- Add tree-taking cores: `countTree(sf, shared)` and `emptyContextExportsOf(sf)`. Make the existing exports one-line wrappers that do `parse` and then call the core. No string case changes.
- Give `unreferencedFaces` an optional third parameter, `tree: (file) => ts.SourceFile | undefined`. It defaults to the local memo it has now, so the cases at `:868-891` are untouched. The repository case passes the shared `tree`.
- In the baseline case, both `emptyContextExports` (`:1012`) and `count` (`:1024`) go through `tree(f)`. That removes the second parse of all 435 counted files, and any counted file that also mentions a face name is shared with case 1.

**Leave `checkFaces` and `checkExclusions` on their text reader** (`:431`, `:500`). Their unit cases feed them strings (`:827-924`), and their parse count is bounded by the 87 faces and the two exclusion lists, not by the size of the repository. Their `read` can be served from the shared map in place of the `readFile` loop at `:990-997`, with one condition. A face or a `why` path that is missing from the map must still come back `undefined`, because that is the *"no file"* refusal (`:480-482`) and the *"does not exist"* refusal (`:461`). A host path that `walkSources` does not reach (a non-`.ts` file, or one under a dot-directory) would wrongly become a refusal. So for any path not in the map, fall back to `readFile`.

**Lower `unreferencedFaces`' own cost only if the "half" target is still missed after this.** The loop scans 1932 files for each of 87 entries (`:566-567`), and for each entry it walks whole trees until the first reference. Building one identifier index per file in a single pass over each tree is the next step. It is a further speed change only and must not change what counts as a reference (`:552-557`).

## Measuring

Run before and after, with nothing else running:

    HOME=/nonexistent npx vitest run --project unit packages/domain/unit/effect-ratchet.test.ts --reporter=verbose

The ticket's figures are from the operator's machine: 4883 ms and 3797 ms. Take this worktree's own "before" run as the comparison, because the ratio is what counts. Paste both outputs into the PR. Expect the first case to carry the shared read and the second to drop sharply. If the first case is the slower one and is still above half, apply the indexing step above.

## Unchanged

- `effect-ratchet.baseline.json`, `effect-ratchet.faces.json`, `NOT_COUNTED` and `HOST_EDGES` (`:74`, `:92`).
- `testTimeout` and `hookTimeout` in `vitest.config.ts:85-86`.

The header comment at `:7` should become true and stay as it is: *"one `createSourceFile` per file and no `Program` (#785)"*.
