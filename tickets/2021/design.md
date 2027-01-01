Only the two lines the ticket names change in `run.ts`. One thing is not obvious from the ticket:

**In the part branch, `null` means the file was written.** `save` returns an error or `null` for each file, so `saved.result === null && saved.report === null` (`apps/cli/src/evals/run.ts:1233`) is the branch where **both files were written**. It prints `join(runDir, 'report.md')` at `:1235`. The mixed branch at `:1236-1240` works the same way: `saved.result === null ? 'report.md' : 'result.json'` names the file that failed, because the other one has the `null`. The full branch above it uses the opposite convention: `saved.json !== null && saved.report !== null` is its success branch (`:1210`). So don't copy the test from the full branch. Put `scrub(...)` at `:1235` and `:1239` as they stand, and don't touch the conditions.

- **At `:1239`, scrub only `${runDir}`.** Don't scrub the whole line. `(saved.result ?? saved.report)!.message` is the file system's text, and the ticket's *Out of scope* keeps it as it is. The full branch does the same thing at `:1217`: `留在了 ${scrub(runDir)}` scrubs the folder and leaves `saved.repoError?.message` raw.
- **Don't add `shown(...)` at `:1235`.** The full branch passes a path through `shown` only when it came from `saved.report.path` (`:1215`). The part branch builds its path itself with `join(runDir, 'report.md')`. Scrub that string directly.
- **Why the tests get the placeholder.** The fixture's `LINGTAI_HOME` is `/h` and its home directory is `/u` (`apps/cli/unit/evals-run.test.ts:193-194`). `RUN` is `/h/evals/layout/2026-12-29-0905` (`:17`). `scrubber` (`apps/cli/src/evals/store.ts:119-127`) replaces `/h` with `$LINGTAI_HOME`, so the strings in *Done when* come out exactly.
- **Test changes.**
  - `:421` should expect ``'$LINGTAI_HOME/evals/layout/2026-12-29-0905/report.md'``. Write it as a single-quoted string or with `\$`, not a template literal that interpolates `RUN`.
  - For the new assertion, extend the existing test at `:433-439` rather than adding a setup. Assert `s.out.at(-1)` ends with `另一个在 $LINGTAI_HOME/evals/layout/2026-12-29-0905`.
  - The `result.json` case at `:441-446` goes through the same line. It needs no new assertion.
- **The neither-written branch stays as it is** (`:1241-1244`). It names no folder.

This needs no ADR, no seed and no integration test. All of it is covered by `pnpm test`, in `apps/cli/unit/evals-run.test.ts`.
