## Design note: #1738

### Where the code goes

Put the two decisions in a new module, `apps/release/src/board-output.ts`, as pure functions. Do not put them in `build.ts`. The package already keeps its pure parts in their own modules and unit-tests them there: `vendor.test.ts` imports `checkVendor`, `vendorFiles` and `sha256` from `../src/vendor.ts`, not from `build.ts`. `build.ts` is a script. It imports `esbuild` and `../../cli/src/write-seed-skill.ts` at the top (`build.ts:23-27`) and runs only when `process.argv[1] === import.meta.filename` (`build.ts:244`). A unit test that imports it loads all of that just to test a regex. `build.ts` imports the two functions from the new module and does only the IO.

The two functions:

- **`turbopackWarnings(output: string): string | undefined`.** It returns the quoted warning block, or `undefined` when there is none. It does not return a boolean, because the throw has to quote the warnings and should not parse the output a second time. The caller passes `` `${built.stdout}\n${built.stderr}` `` (`build.ts:116` returns them separately). Anchor the match on `/Turbopack build encountered (\d+) warnings?:/`; the `s?` covers "1 warning". Quote from that line to the end of the warning block. Strip ANSI SGR sequences (`\x1b\[[0-9;]*m`) before matching. The `env` given to `next build` is `{ ...process.env }` (`build.ts:97`), so a `FORCE_COLOR` in the caller's environment reaches Next. A coloured line would then not match, and the gate would pass silently, which is exactly the failure the ticket's Edges section warns about.
- **`strayPaths(paths: readonly string[]): string[]`.** Its input is `layout(board)`'s output: relative, `/`-separated, sorted (`build.ts:171-180`). A path is stray when it is exactly `apps/board/src`, `apps/board/unit`, `apps/board/integration` or `apps/board/test`, or when its last segment is `.DS_Store`. Use exact equality on the full path, never `endsWith` and never a basename match for the four directories. That rule is what keeps `node_modules/.pnpm/<pkg>/node_modules/<pkg>/src` in place. Also drop any path that sits under another stray path in the list. `layout` lists every descendant of `apps/board/src`, so a `.DS_Store` inside it would otherwise be named twice in the error message.

`layout` already lists a symlink without entering it (`build.ts:167-168`, *"A symlink is listed and not entered, since it names something already listed"*). Every real directory under pnpm's tree is therefore visited once through `node_modules/.pnpm`, and the `.DS_Store` rule reaches all of them. `layout` is already exported from `build.ts`. Leave it there, and have the integration test keep importing it from there.

### How `buildBoard` changes

The order matters:

1. Right after the exit-status check (`build.ts:117-119`), call `turbopackWarnings`, and throw if it returns anything. Do this **before** the `cpSync` at `:124`. A build that warned has already traced the whole of `apps/board`, so copying and pruning it first would only hide what the gate exists to report. The message should say something like `next build traced the whole project — Turbopack warned:` followed by the quoted block.
2. After `pruneSharp(board)` (`:127`), compute `strayPaths(layout(board))` and `rmSync(join(board, p), { recursive: true, force: true })` each result. Then compute `strayPaths(layout(board))` again and throw, naming the paths, if any remain. This mirrors the `nativeFiles` check at `:129-132`, and it rests on the same reasoning as `pruneSharp`'s comment at `:140`: *"`outputFileTracingExcludes` was tried first and left the `.node` file in place, so the output is pruned instead, and checked after."* An empty prune (Linux CI has no `.DS_Store`) is a normal result. Do not log it and do not treat it as an error.

Pruning `apps/board/{src,…}` from the standalone tree is separate from the `turbopackIgnore` comments. Once the comments are in, Turbopack should stop tracing those directories at all, so on a clean build the prune most likely finds nothing. It stays anyway as the second check, which is what the ticket asks for. What actually shows whether the comments worked is the Turbopack warning count. The prune does not show it.

### Placing the comments

Each comment goes as the **first argument of the call Turbopack flagged**, at the column it printed. For example:

- `codex.ts:1585:23` is the `spawnChild(` call itself, so it becomes `spawnChild(/*turbopackIgnore: true*/ launch.command, …)`. The comment does not go next to `cwd:`, even though the ticket describes that site as `{ cwd: request.cwd, … }`.
- `claude-run-dir.ts:139` has two sites on one line, the `join(options.source, name)` and the `join(dir, name)`. `:140` is the `join(dir, name)` inside `written.push`. Each of the three `join` calls gets its own comment.
- `lock.ts:377:17` is `statSync(p.lock)`. In that file the call sits inside `async confirm()`. Add only the comment and leave the function as it is. Rewriting it would move the effect ratchet's count.

I matched these line and column numbers against HEAD and they agree with what `89acbb3` printed. The only check that the comments landed where Turbopack reads them is `cd apps/board && pnpm build` run **after** `pnpm fmt`, with `LINGTAI_DATABASE_URL=postgres://build.invalid:5432/lingtai` as in `build.ts:108`. It must end without `Turbopack build encountered`. `next build` is a process, not a test, so this is a manual step in the pass. Nothing in `pnpm test` runs it.

### Tests

- **`apps/release/unit/board-output.test.ts`.** For `turbopackWarnings`: the warning output from `89acbb3`, quoted exactly (the 14 warnings, the `Turbopack build encountered 14 warnings:` line, and Next's surrounding lines), returns the block. A clean build's tail (`Creating an optimized production build`, `Compiled successfully`, the route table) returns `undefined`. The same warning text wrapped in ANSI colour codes is still caught. For `strayPaths`, cover the four cases in the ticket's Done when, plus `apps/board/srcs` and `apps/board/src.ts` staying (exact match, not prefix).
- **Where the warning text lives.** If you keep the captured output as a fixture file, put it under `apps/release/test/`. Per CLAUDE.md, `test/` is for fixtures that are not themselves tests, and `apps/release` has no such directory yet.
- **Capturing the warning text.** The comments remove the warnings, so capture the output from a build run **before** adding them. The warnings come from the build, not from `buildBoard`.
- **Integration test.** In `apps/release/integration/build.test.ts`, add `expect(strayPaths(layout(join(first, 'board')))).toEqual([])` beside the `nativeFiles` assertion at `:133`. Nothing checks this before the merge: the integration half takes 803 s and does not run inside a pass. The unit test of `strayPaths` stands in for it, and the post-prune re-check in `buildBoard` is what fails a real release build.

### Things that change nothing here

- **Ratchet.** Both new functions are synchronous and do no IO, and the `rmSync` and `layout` calls stay in `build.ts`, which already does synchronous IO the same way. Neither adds an `async` or an `Effect.run*` to `effect-ratchet.baseline.json`'s counts.
- **ADRs.** No ADR is contradicted. 0049 (the board ships as Next's standalone output) still holds, because the standalone output is still what ships, only with less in it.
