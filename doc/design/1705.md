# #1705 — how `seed new`, `seed merge` and `seed drop` are built

## Read this first

- **ADR 0132 §13 is not in this worktree.** The ticket quotes it, but `doc/decisions/0132-a-ticket-is-accepted-by-a-script-written-from-it.md` here has no §12 or §13 and no `seed new`. The text is on `main`: `git show main:doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md`, lines 217–233. Nothing in this note contradicts it, so no superseding ADR is needed.
- **`verify seed` never returns by itself.** After printing *took* or *did not take*, it waits for Ctrl+C (`apps/cli/src/verify-seed.ts:595-602`, comment *"The hold. The environment's own end, a model that stops answering, or Ctrl+C ends it."*). An agent that calls it would hang until its wall limit.
- **`verify seed` reads the seeds from the cwd's repository.** `recipeOf` sets `root` from `git rev-parse --show-toplevel` (`apps/cli/src/verify.ts:171`), and the seeds come from `resolve(facts.root, facts.seeds)` (`verify-seed.ts:266`). Called from the person's checkout, it would try their seeds, not the branch's.

## The decision the ticket does not make: the agent does not run `verify seed`. `seed new` does, between the agent's rounds

The ticket's Fix row says the agent runs *"with … the `verify seed` command allowed"*. That cannot work:

- The agent runs inside srt (`sandboxedLaunch`, `packages/agent/src/claude-sandbox.ts:143`).
- `verify seed` starts srt again for every seed command: *"The shell is Lingtai run again as a one-shot srt (`lingtai __seed-shell`)"* (`apps/cli/src/seed-shell.ts:5`).
- ADR 0127 §1: *"`srt` … is the only boundary. Claude Code's own sandbox and Codex's `workspace-write` are off inside it, because neither can run nested."*
- On top of that, `verify seed` starts the application and binds its ports, which the agent's network allowlist does not cover.

So the agent would reach `verify seed`, and every try would fail on the sandbox rather than on the seed. The ticket's *Watch out* still holds: every try goes through `verify seed`, and the agent never runs the seed's commands itself. Only the caller changes.

**Shape:** `seed new` runs the agent in **rounds**. `RunRequest` has no resume field (`packages/agent/src/runtime.ts:79-141`), so each round is a new run with a new brief, the same pattern `pr-resolve.ts` uses (*"A refusal of any of them is the next round, briefed with it"*, `packages/conductor/src/pr-resolve.ts:9`). One round goes:

1. The agent edits the worktree, sandboxed, and ends its turn.
2. `seed new` checks the diff (below).
3. `seed new` calls `verifySeed` in its own process, outside the agent's sandbox, with three changes to that function:
   - **`hold: false`** returns right after the verdict line: 0 for took, 1 for did not take. These exit codes already exist at `verify-seed.ts:605`.
   - **`root`** overrides `recipeOf`'s `git rev-parse`, so the seeds and the environment's `workdir` come from the seed worktree.
   - **`name`** is always set, so the chooser is never asked (`verify-seed.ts:313`).
4. The next round's brief carries the verdict line and the last lines of that try's `seeds.log` (the file is in the work directory that `verify-seed.ts:573` prints).

The CLI flag for a person stays as it is: `hold` defaults to true.

**What settles this, and what stands in for it:**

- **Real check (integration only):** the failure the nested path would show is `verify seed`'s *"the seed could not be run: …"* (`verify-seed.ts:524`, from `onShellDown`), raised when a real nested `lingtai __seed-shell` is refused. Only an integration run on a real host shows it, so nothing in the pass can check it.
- **Unit check:**
  - With a fake runtime and a fake `verifySeed`, the try is called by `seed new` after the run, with `root` set to the seed worktree and `hold: false`.
  - The agent's settings allow no `lingtai` command.

## Where it goes

| | |
|---|---|
| `apps/cli/src/seed-branch.ts` (new) | `seedNew`, `seedMerge`, `seedDrop`. Each is an `Effect` over a `SeedBranchParts` port with git, runtime, `verifySeed`, recipe and clock, so the Done-when tests run on fakes, as `SeedParts` does in `verify-seed.ts:69-87`. All IO is `Effect.gen`/`Effect.tryPromise`, and the ratchet baseline does not move. |
| `apps/cli/src/verify-seed.ts` | `hold`, `root`, and a `tally` sink in `SeedParts`, so `seed new` can sum the try's per-model spend (`byModel`, line 277) with the agent's `RunOutcome.costUsd` into one `spendLine` (`verify.ts`), printed on every exit, as `verify-seed.ts:305-309` does. |
| `apps/cli/src/verify.ts` | `recipeOf` takes an optional root. |
| `apps/cli/src/cli.ts` | `new`, `merge`, `drop` as subcommands of `verifySeedCommand` (`cli.ts:1598-1620`; the group is at `:1629`), plus runners next to `verifySeed` (`:658-662`). |
| `apps/cli/src/commands.ts`, `doc/cli.json`, `doc/cli.md` | The manifest entries, as 521afc892 did for `verify seed`. The prose of `doc/cli.md` is the documentation ticket's. |
| `apps/cli/assets/skills/write-seed/SKILL.md` | The skill. |
| `apps/release/src/build.ts` | Copies the skill into `dist/` at the same relative path. |

**`verify seed` keeps a positional `sentence`, so it now has subcommands too.**
- Unit-test both routes:
  - `verify seed "admins exist"` still reaches `verifySeed`.
  - `verify seed new "admins exist"` reaches `seedNew`.
- A sentence that is exactly `new`, `merge` or `drop` is taken as the subcommand. `--help` says so.

## The skill's one home, in a release too

A release is one bundled CJS file. A file is shipped beside it only if `build.ts` copies it, as `prompts/ticket.md` is (`apps/release/src/build.ts:72-73`), and it is found through `@lingtai/env`'s root, which is `dist/` when bundled (`packages/env/src/index.ts:39`; `repoRoot()` is at `:1382`).

- Export the relative path once, as `WRITE_SEED_SKILL` in `apps/cli`.
- `seed new` reads `resolve(repoRoot(), WRITE_SEED_SKILL)`, and `build.ts` imports the same constant to copy the file.
- **What can be checked:**
  - **Real check (integration only):** the copy is checked only by `apps/release/integration/build.test.ts`.
  - **Unit checks:**
    - The brief contains the file's text.
    - The file names all six rules: `SEED.md` frontmatter and `taken-if:`/`taken-when:`, the API → CLI/framework → SQL → copied-directory order, the `env`/`{run:dir}`/`{port:<name>}` limit, the try, reuse, `cookies.txt` in curl's `-c` format.
- A skill file that cannot be read is a refusal before anything is made, never an empty brief.

The skill's rule 4 is written for a person, or for an agent in a project after `verify init` copies the skill there. The `seed new` brief adds one line after the skill: *Lingtai tries the seed after your turn. Do not run `lingtai` or the seed's commands yourself.*

## The worktree, the name, and the branch

- **The worktree is cut from Lingtai's mirror, never from the person's repository.**
  - Path: `worktreePath(home, project, …)` (`packages/repo/src/worktree.ts:97`).
  - It is detached at the mirror's `<target>` after a fetch, as passes are (0039 §1, quoted at `worktree.ts:84-86`).
  - Every git write to the mirror goes through `mirrorWrite`, as `removeWorktreeEffect` does (`worktree.ts:323`).
- **The name is read from the first round's diff, not asked for.** The branch cannot exist before the agent has chosen a name, so:
  1. The worktree starts as `seed-pending-<stamp>` and holds a pid file.
  2. After round 1, the name is the one directory under `facts.seeds` that the diff adds or changes and that `readSeeds` accepts, meaning not in `refused`.
  3. Zero such directories, more than one, or a refused one: the next round's brief says so, and the round counts as not taken.
  4. Once the name is known: `git worktree move` to `seed-<name>`. That path is how `merge` and `drop` find it.
  5. At its start, `seed new` removes `seed-pending-*` worktrees whose pid is dead.
- **Changes outside `<seeds>/<name>/` are not committed.** This enforces rule 3 mechanically:
  - `seed new` restores those paths to how they stood at the cut.
  - The next round's brief names them.
  - The final diff can only be the seed.
- **The branch is pushed to origin as soon as the name is known, with an empty lease** (`--force-with-lease=refs/heads/seed/<name>:`). Two reasons:
  - The mirror fetches `fetch --prune origin +refs/heads/*:refs/heads/*` (`worktree.ts:146`), so a `seed/<name>` that exists only in the mirror would be deleted by the next pass's fetch.
  - The empty lease makes *"an existing branch of that name is refused, naming it"* atomic. It covers two `seed new` runs at once and two machines.
  - A refused push stops the run and prints the worktree path. The work is kept, and nothing more is spent.
  - Each later round commits and pushes as a fast-forward with a lease on the last pushed sha.
  - Opening a PR stays out of scope. Pushing a branch is not a PR.
- **Target branch:**
  - Team (`modeOf(recipe) === 'team'`): `recipe.branch.personal`.
  - Solo: `recipe.branch.main`.
  - A team recipe without `personal` is already refused when the recipe resolves (`packages/recipe/src/resolve.ts:528-533`).

## Bounds and endings of `seed new`

- **The bound is one `runtime.limits.run` for the whole command**, as the ticket says. Wall, turns and usd are summed over rounds, and each round gets what is left.
- **Rounds stop when:**
  - the seed took;
  - the bound is spent;
  - a round changed nothing under the seed's directory, which means nothing new to try.
- **Not taken:** the last commit is already pushed. Print *not taken*, the last `seeds.log` path and the `merge`/`drop` commands, then exit 1.
- **Taken:** print `git diff <cut>..seed/<name>` and the took line, then exit 0.
- **Ctrl+C:** aborts the run in flight and `verifySeed` (`parts.abort`). Nothing new is committed. What was pushed stays, the same lines are printed, and the exit is 130.
- **No lock, no event, no `RunSpent`, no ceiling check.** Like `verify seed` (*"it takes no conductor lock, appends no event, and bills no attempt"*, `verify-seed.ts:5-6`), it runs beside a daemon.
- **Sandbox and environment:**
  - The agent's sandbox is built by `runSandboxOf` (`apps/cli/src/run-sandbox.ts`), the CLI's one builder for runs outside the pass engine. `triage.ts:718` is the example.
  - A `refused` decision stops the run with its sentence. It is never run unsandboxed.
  - The agent's environment is `runnableEnv`, as triage's is (`apps/cli/src/triage-checkout.ts:24-30`).

## `seed merge <name>`

- **It does not use `integrateEffect`.** That function appends `IntegrationAttempted`/`Succeeded`/`Refused` to the lane's stream (`packages/repo/src/integrate.ts:259-262`), and these commands are not passes.
- **Steps, in a fresh detached worktree `seed-merge-<name>`:**
  1. Fetch.
  2. Check out `<target>`.
  3. `git merge --no-ff seed/<name>`.
  4. `git push origin HEAD:refs/heads/<target>`, leased on the fetched sha.
  5. Delete origin `seed/<name>`, leased on the merged sha.
  6. Remove both worktrees with `removeWorktreeEffect`.
- **The target moved before the push:** refuse, naming it. Nothing is removed, and running it again is safe.
- **Running it again after a partial success:** if `seed/<name>` is already an ancestor of `<target>`, skip straight to cleanup.
- **Conflict:** one agent run, bounded by `limits.run`, in that worktree with the markers left in. The answer is read off the graph, not off prose, as in `pr-resolve.ts:17`: *"`HEAD`'s parents are exactly `[start, commit]` and no merge is in progress."*
- **Not resolved:** leave the worktree and print its path and the commands that finish it by hand: `git -C <path> status`, commit, then `git -C <path> push origin HEAD:<target>`.
- **Solo project whose remote is a local path:** refuse when `<target>` is checked out there, using `checkedOutAt` (`integrate.ts:180`). Git would refuse the push anyway.

## `seed drop <name>`

Removes the `seed-<name>` worktree and origin `seed/<name>`. Either one being absent is fine and is reported. A remote that cannot be read is reported as unread, never treated as absent.

## Edges not covered above

- **A read that fails** (recipe, skill file, `ls-remote`, mirror fetch): refuse before anything is made or run, exit 2.
- **Cost to later changes:**
  - All tests run on fakes for git, the runtime and `verifySeed`. None reaches git, srt or `$HOME`, so `HOME=/nonexistent pnpm test` holds.
  - `verifySeed`'s new options default to today's behaviour, so its existing test (`apps/cli/unit/verify-seed.test.ts`) does not move.
