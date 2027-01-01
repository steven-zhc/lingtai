## The fault is in the test's setup, not in the runner

Both failures have the same cause: a case in the test has no folder on disk. The test says there are two cases, `align/a` and `align/b`, with `b` held out (`apps/cli/integration/evals-flow.test.ts:51-60`). But its `beforeEach` only creates `evals/layout/cases/align/a` (`evals-flow.test.ts:67-68`).

Before any call, `realRun` reads every case's folder, and stops if one can't be read (`apps/cli/src/evals/run.ts:1061-1073`). Its comment says so: *"Each case's files are read before anything is spent: a hash that cannot be made refuses the run."* `nodeFs.files` uses `readdir`, so a missing folder is an error (`run.ts:1526-1539`). For `b` the run prints `cannot read the files of a heldOut case, so this run is refused` and returns 1. That gives `expected 1 to be +0` at `:116` and `:149`.

The other two tests in the file expect exit code 1 anyway, so they passed.

I reproduced this outside the worktree. I ran the test's own `full()` and `beforeEach` steps against this checkout's `run.ts`, in a temp folder:

- **As committed:** exit 1, and that refusal line is the last thing printed.
- **With a `cases/align/b/page.html` added to the setup:** exit 0. It writes `evals/layout/results/2027-01-05-0930.json` with `"kind": "full"`, and `git status --porcelain -- ':(exclude,glob)evals/*/results/**'` is empty.

So the two assertions after line 116 also hold once the folder exists.

This is not a recent regression. The check came in at `bc1882a10`, before the test was written at `57d05dc96`, so the test has been red since it was written. It only shows now because CI runs the integration half on a PR into `main`, and #2031 is the first one to carry this file.

## The change

This touches one file: `apps/cli/integration/evals-flow.test.ts`.

- **Change:** in `beforeEach`, create `evals/layout/cases/align/b/` with a file in it, the same way as `a` (for example `page.html` containing `<p>b</p>`). Keep it before `git add -A` so it is committed and the tree stays clean.
- **Make each case's folder come from `cases`:** better than copying the two lines is looping over `cases` and making `evals/layout/cases/${c.scenario}/${c.case}/page.html` for each one. Then a case added later can't fail the same way.
- **Keep the runner as it is:** don't touch `run.ts`. Refusing a run whose held-out case can't be read is intended. Returning `[]` for a missing folder, or skipping held-out cases in the hash loop, would change what a real run measures in order to make a test pass.
- **Check the comments:** the header comment (`evals-flow.test.ts:1-5`) makes no claim about how many cases have files, so no comment becomes false. Nothing in `doc/` or the ADRs changes.

## Verifying it

- **Only CI can fully check it.** The only check that shows this change working is the integration half. The file is integration because it runs `git` and writes temp folders (it says so at `:4`). So nothing in the `build` step shows it green before the merge; the PR's next CI run is the check.
- **Single-file run:** `pnpm exec vitest run --project integration apps/cli/integration/evals-flow.test.ts` runs in about 2 seconds with no database, and shows 2 failed / 2 passed today. Running it is allowed as a local check, but it is not part of the ticket's *Done when*. It also prints a harmless `getaddrinfo ENOTFOUND … supabase.co` on close, which has nothing to do with this change.
- **What still applies:** run `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test` against the final head.

No unit test covers this. The unit tests of the paid run use a fake `fs`, so they never touch a real missing folder.
