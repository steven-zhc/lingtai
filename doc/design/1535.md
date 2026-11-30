The ticket already spells out the shape. I checked the code, and these four points are the only ones it doesn't state outright:

- **One schema covers both parsers.** Triage and the judge both read the same `LineFix` (`packages/domain/src/wait.ts:1079`). It reaches the judge through `FixableLines` (`wait.ts:1092`) and `JudgeAnswer` (`wait.ts:1185-1186`). The comment at `wait.ts:1075-1077` says *"`triage.ts`'s `Lines` cause inlines this shape rather than naming it (`triage.ts:96-108`)"*. That is out of date: those lines of `packages/conductor/src/triage.ts` are now prompt text (`ANSWER_SHAPE`), not a second schema. Making the one `path` nullable passes both Done-when parser tests, so don't look for another schema to change. While you're there, rewrite that comment so it doesn't send the next reader looking for one.
- **The renderers are four functions in three files:**
  - `at(path, line)` at `packages/conductor/src/fix.ts:694`, called from `adviceSection` at `fix.ts:735`. For a fix with no path, `adviceSection` should print `- ${what}` with no ` — `. Don't make `at` return an empty string, or the line comes out as `-  — what`.
  - `packages/conductor/src/discuss.ts:311`. For a fix with no path, print `Fix: ${what}`.
  - The board card at `apps/board/src/app/standing.tsx:556-558`. Leave out the whole `triage-location` span when `path` is null, including the `title` attribute built from `fix.path`.
  - A fix with a path and no line keeps today's output in all four.
- **No other code reads `path`.** The other places that handle `FixableLines` only switch on `_tag`: `wait.ts:945`, `packages/domain/src/failure/respond.ts:1010`, `packages/domain/src/wait-words.ts:467`, `apps/cli/src/status.ts:731` and `apps/board/src/lib/board.ts:788`. None of them changes.
- **Prompt sentences:** `packages/conductor/src/judge-agent.ts:227` (*"names `path`, `line` (or null)"*) and `packages/conductor/src/triage.ts:117-119` (*"`line` may be `null` where no one line applies"*).
