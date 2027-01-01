# Lingtai

An event-sourced scheduler for autonomous code agents, which runs on itself: the
tickets here are worked by agents that Lingtai dispatched.

## Commands

Node 26 or later, pnpm 11.9.0.

    pnpm install --frozen-lockfile
    pnpm fmt                # writes the format; the checks run pnpm fmt:check
    pnpm lint
    pnpm typecheck
    pnpm test               # the unit half
    pnpm exec vitest run --project unit <path>   # one file

- An agent implementing a ticket runs the commands its attempt lists, against the final
  head. Anyone else who changes code runs what `.github/workflows/check.yml` runs before opening a PR.
- Commit each piece that works as you finish it, and before you wait on anything:
  a run that is cut off loses what is not committed.
- The integration half (`pnpm test:integration`, `test:all`, `test:db`) is never part of
  a ticket, nor of its *Done when*. CI runs the integration half on every PR into `main`.
- `HOME=/nonexistent pnpm test` must pass. Run it that way when you changed what a
  test reaches for.

## Working a ticket

- Work in the worktree you were given. The daemon and the live recipe
  (`~/.lingtai/<project>/recipe.yml`) belong to the operator: do not start, stop or
  edit them. `.lingtai/config.yaml` in this repository is not the live recipe.
- What the system did is settled by the `events` log, not by reasoning about the
  code. Quote a `seq` to prove it, and cite the GitHub issue for anyone who follows
  later, because the log may be reset.
- A claim about the code, in a ticket, a design or a finding, carries a
  `file.ts:line` you have read.
- When you change behaviour, correct every comment, document and ADR sentence near
  it that is now false.

## Code

- Node runs the TypeScript as it is, the board and the site apart: relative imports end
  in `.ts`, and no syntax that emits code (`enum`, `namespace`, parameter properties, decorators). ADR 0101 §2.
- New backend IO is an Effect, and `Effect.run*` runs only at a host's edge. To start
  a fiber or keep a promise face, read ADR 0101 §6 and §7 first.
- The Effect ratchet only goes down. Never raise a number in
  `packages/domain/unit/effect-ratchet.baseline.json`, and never add a path to
  `NOT_COUNTED` or `HOST_EDGES` or raise a count there. When your change reduces a
  counted async-function or run total, lower the number in the same commit. A diff
  that weakens the ratchet is a blocking review finding.
- Each projection has one writer, the process that holds the conductor lock, and is
  reduced from events alone: no clock, network or environment. Correct one with
  `lingtai projection rebuild <name>` when no daemon holds the lock, never by hand.
- Import another workspace package through a path its `package.json` exports. An
  exception says why in a comment, as `apps/cli/src/notify.ts` does.
- Lingtai's machine configuration comes from `~/.lingtai/config.yml` and exported
  `LINGTAI_*` variables, which override it. There is no env file for it. A
  managed project's own variables keep their names.
- A test that touches a database, a process, the network, the real clock or any
  filesystem path except reading this checkout's own files goes in `integration/`;
  any other goes in `unit/`. Temporary directories and the real `HOME` count as
  filesystem access. An in-memory event store stays in `unit/` (ADR 0115 §1).

## Generated files

Change the source, then run the command. Never edit the output by hand.

| Output | Command |
|---|---|
| `doc/cli.md`, `doc/cli.json` | `pnpm docs:cli` |
| `doc/events.json`, the streams section of `doc/reference.md` | `pnpm events:generate`, after committing `apps/` and `packages/` |
| both generated sections of `doc/design/platform-errors.md` | `pnpm docs:errors` |
| the contract emitted from `contract.prisma` in event-store | `pnpm contract:emit` |
| `doc/the-attempt.html`, `doc/the-attempt.zh.html` | `python3 scripts/the-attempt.py` |

## Issues and commits

- To write, edit or judge an issue, first read `.claude/skills/write-ticket/SKILL.md`.
- Every issue needs one kind label (`bug`, `tech-debt`, `feature`, `documentation`).
  Add `lingtai:hold` unless an agent should take it now.
- Never write close, fix or resolve, in any form, next to a `#number` unless you mean
  to close it. GitHub ignores the sentence around it, a "not" included.
- A commit subject is one lower-case line that says what is now true:
  `fix(end): the point runs on every outcome`. An ADR lands as
  `NNNN: <the decision, as a sentence>`.
- A reformat or a scripted rename is a commit of its own, listed in
  `.git-blame-ignore-revs`; that file says how.

## Read first

Before you design, change or review something, read every row that matches the paths
or the behaviour it touches.

| It touches | Read |
|---|---|
| a process boundary | `doc/architecture.html` |
| a pipeline step, a plugin, a judge, a hold or the recipe | `doc/the-attempt.html`, ADR 0103, 0104, 0105 and 0108 |
| a projection or a snapshot | ADR 0100 §13 and ADR 0124 |
| the daemon, the lock, restart or drain | ADR 0102 and 0122, and the matching part of `doc/operating.md` |
| `tamper` or a watched path | `doc/tamper-watch.md` |
| configuration or an environment variable | ADR 0117, `config.example.yml` |
| a decision | its topic's ADR in `doc/decisions/`, edited in place |
| `packages/event-store/`, or any test that uses a database | `packages/event-store/CLAUDE.md` |
| `apps/board/` | `apps/board/CLAUDE.md` |
| a prompt an eval measures, `evals/`, or a red `evals/unit/live.test.ts` | `evals/CLAUDE.md` |
| `doc/`, a README, or any screenshot | `doc/CLAUDE.md` |
