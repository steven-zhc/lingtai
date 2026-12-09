The row's position and wording should match what #1632 put in code. Everything else is decided in the ticket.

**The blocker has landed.** #1632 merged into this worktree at `c27554506`. `packages/github/src/app.ts:397` now has `{ name: 'actions', level: 'write', why: "reading a job and its log, and re-running a run's failed jobs" }` in `REQUIRED_PERMISSIONS`. 0114 §3 (`doc/decisions/0114-a-github-app-not-a-token.md:85`) now reads *"The permissions are these eight, and only these."* So nothing is left to wait for, and 0114 is not edited here.

**Where the row goes:**
- Put it after **Workflows** and before **Checks** in both tables. That is the order of 0114 §3's table and of `REQUIRED_PERMISSIONS` (`app.ts:393-400`). With three lists in the same order, a person can check one against another row by row.
- For the "For" / "What Lingtai does with it" cell, use the `why` from `app.ts:397`: *reading a job and its log, and re-running a run's failed jobs*.
  - Add a version tag, `(0.17)`, the way Checks and Statuses carry `(0.16)` (`doc/github.md:49-50`, `doc/operating.md:309-310`).
- Write the level the way each page already does:
  - `doc/github.md` uses `read + write`.
  - `doc/operating.md` uses `Read and write`, in bold like its other rows.
- In `doc/operating.md`, change *seven* to *eight* in two places only: `:301` and `:313`. The other hits for "seven" in `doc/` (`cli.md:245`, `reference.md`, `roadmap.md`) are about other things. Leave them alone.

**The paragraph in `doc/github.md`:**
- Put it right after the 0.16 paragraph (`:56-62`) as a separate paragraph. Don't fold Actions into the 0.16 one.
- That paragraph ends by linking `upgrading-to-0.16.md`, and the 0.17 approval belongs to a different upgrade, so it must not inherit that link. Give the new paragraph no upgrade link: the 0.17 upgrade page belongs to the release (out of scope).
- Follow the 0.16 paragraph's pattern:
  - every existing installation approves it once, solo projects too;
  - `lingtai add` refuses a repository whose installation hasn't accepted it, and names it;
  - the order is the App's own permissions page first, then accepting it on the installation.
- Then add exactly two clauses:
  - Under `gh`, nothing changes, because the `repo` scope already allows reading jobs and logs and re-running them (0131 §6 item 5).
  - A `GH_TOKEN` that is a fine-grained token needs Actions at read and write.

**Not touched:** `doc/upgrading-to-0.16.md`, `doc/cli.md`, the decision records, and any code or tests. It's prose only, so the only gate that can catch anything is `pnpm lint`, which scans `doc/`. Run `pnpm fmt:check` too, because the build step runs it and a table row that's too long or misaligned is what it catches. `pnpm typecheck` and `HOME=/nonexistent pnpm test` should pass unchanged.
