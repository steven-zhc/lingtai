# #1703: the two seeds become `e2e/seeds/project` and `e2e/seeds/pr-history`

## The decision that is not obvious: `taken-if:` cannot see what the line asked for

A `taken-if:` command is fixed text. The loop expands only `{run:dir}` and `{port:…}` in it (`packages/verify/src/seed-loop.ts:222`, `expand(seed.taken.command, deps.vars)`), and runs it with the seed's directory as `cwd` (`:228`). It never receives the `given:` sentence. So `taken-if:` cannot check that **PR 1 merged and PR 2 closed in `demo`**. It can only show what the log holds.

So split the work:

- **The command checks that it got exactly what it was asked for.** It already does this. `prHistory` fails by name on any refused record call (`e2e/env/seed/seeds.ts:37-38`, *"every call here turns a refusal into a failure that names the seed, the call and the PR"*), and it reads back the draft at the end (`:110-117`). Keep all of this unchanged.
- **`taken-if:` is the independent read a person sees in `seeds.log`.** For each project the seed made, it prints the registration and every PR with its state, plus the draft. It exits non-zero when there is nothing to show: no project for `project`, no PR that ended for `pr-history`. The exact numbers are checked by the case's own `check:` lines.

**Use a small script in the seed's directory for `taken-if:`, not `lingtai status`/`lingtai pr`.** The ticket allows *"or an equivalent read of the log"*, and `lingtai pr` would show the wrong thing. It names only the latest PR if that PR ended (`apps/cli/src/pr.ts:225-229`, `const ended = latest !== null && (latest.status === 'merged' || latest.status === 'closed') ? latest : null`). After `merged: [1], closed: [2]`, the latest PR is PR 3, a draft (`e2e/unit/seeds.test.ts:21-26` expects `[3, 'draft']`). So `lingtai pr` would print neither PR 1 nor PR 2. For the list of PRs, use `listPrs`, as the unit test does (`e2e/unit/seeds.test.ts:21`). For the projects, use the directories under `LINGTAI_HOME` that hold the `recipe.yml` the seed writes (`e2e/env/seed/index.ts:27-29`).

## Layout

```
e2e/seeds/lib/seeds.ts      ← e2e/env/seed/seeds.ts, moved; project/prHistory/homeOf/RECIPE unchanged
e2e/seeds/lib/main.ts       ← index.ts's body as a function: home check, then store import, then run a seed
e2e/seeds/project/SEED.md, make.ts, taken.ts
e2e/seeds/pr-history/SEED.md, make.ts, taken.ts
```

- **`lib/` is safe beside the seeds.** The reader skips a directory without a `SEED.md` (`packages/verify/src/seeds.ts:106-107`, *"a directory with no `SEED.md` is a helper folder and is skipped without a word"*).
- **`make.ts` reads flags, not JSON.** Use `node:util`'s `parseArgs` with `strict: true`:
  - `project` takes `--project <name>`;
  - `pr-history` takes `--project`, plus `--merged <n>` and `--closed <n>`, each repeatable.
  - Parsing is a pure exported function (`argsOf(argv)`), so it can be unit-tested. It returns the same object the JSON gave (`seeds.ts:54`), or a refusal naming the bad flag, such as an unknown flag or a non-positive-integer PR number. A refusal exits 2 with a usage line, so the model can read it and try again (`SEED_SYSTEM`, `seed-loop.ts:35`: *"A command that exits non-zero is not the end: read its output and try again"*).
- **Each `SEED.md` body:**
  - names the command as `node make.ts …`, run from the seed's directory, with one example that matches the sentence form;
  - has `params:` describing `project`, `merged`, `closed`;
  - ends with `taken-if: node taken.ts`.
  - Name stays `pr-history`, the directory's name, or the reader refuses it (`seeds.ts:72`).

## `LINGTAI_HOME`: check first, import the store after

`main.ts` keeps `index.ts`'s order:
1. call `homeOf(process.env)`;
2. exit 2 with `LINGTAI_HOME is not set; the seed never writes ~/.lingtai`;
3. only then `await import('@lingtai/event-store')`.

`index.ts:22` gives the reason: *"After the checks: loading the store opens the log under LINGTAI_HOME."* With it unset, the store falls back to `join(HOME, '.lingtai')` (`packages/env/src/index.ts:1285`), which is the operator's own log. **Neither `make.ts` nor `taken.ts` may import `@lingtai/event-store` or `@lingtai/project` statically.** `taken.ts` also goes through `main.ts`'s check.

## The sandbox: what to expect, and what to record

What the shell allows:
- **Writes:** only `{run:dir}` (`packages/sandbox/src/policy.ts:261`, `allowWrite: runDirs`). `HOME` is denied (`:248`).
- **Environment:** `processEnv` plus `CLAUDE_CODE_TMPDIR` (`packages/sandbox/src/seed-shell.ts:31-34`). `processEnv` carries `PATH HOME TMPDIR LANG USER LOGNAME` (`packages/verify/src/environment.ts:109`) and the environment's `env`, which includes `LINGTAI_HOME: '{run:dir}/home'`.
- **The run home is SQLite:** `e2e/env/init.ts:16` writes `database:\n  store: sqlite\n`.

From the code, none of the calls run `git` or reach the network. For example, `landTicketEffect` is a read plus `store.appendAll` (`packages/conductor/src/ticket/commands.ts:918-950`). This is reasoning about the code, not a result, and the ticket asks for a real run.

**Run the commands with plain `node`, never `pnpm exec`/`pnpm lingtai`.** pnpm is free to write under `HOME`, and the seed shell gets none of the cache redirects `policyVariables` gives the agent's sandbox (`policy.ts:269-281` is not applied in `seedShellEnv`).

What settles it is `seeds.log` from the person's run: each `[turn n] $ node make.ts …` line with `exit code 0`, then `[taken-if] exit code 0` (`seed-loop.ts:224, 237-240`), and no sandbox refusal lines between them. Paste those lines into the PR.

## Tests

- `e2e/unit/seeds.test.ts` stays in `e2e/unit/`, since the vitest include is `'e2e/unit/**/*.test.ts'` (`vitest.config.ts:72`). It now imports `../seeds/lib/seeds.ts`. The `prHistory` and `homeOf` tests do not change.
- **`e2e/tsconfig.json` must add `"seeds"`.** Today it is `"include": ["env", "unit"]`, so after the move `pnpm typecheck` would never check the seeds' code. Deleting `env/seed` keeps `env` in the list, because `init.ts` and `reset.ts` live there.
- **The *"lists the seed names e2e/example.md lists"* test (`seeds.test.ts:59-64`) must change, not move.** Its regex ``/^- `(\w+)`/`` cannot match `pr-history`, and `seedNames()` goes away with the registry. Replace it with:
  - a test that each `e2e/seeds/*/SEED.md` passes `parseSeedMd` (exported from `@lingtai/verify`, `packages/verify/src/index.ts:9`), with `taken.kind === 'if'`;
  - a check that each seed directory's name appears in `example.md`'s list.
  - Add `@lingtai/verify` to `e2e/package.json`.
  - This reads files, as the test it replaces already does. It is the unit-level stand-in for *"each with a `SEED.md` #1697's reader accepts"*.
- Add `argsOf` cases: the old JSON fields round-trip, and an unknown flag or `--merged x` is refused.
- **The `lingtai verify run … --env web` item has no unit stand-in** beyond the tests above. It needs a model, a sandbox and the board, so it is the person's run, and the PR says what it printed.

## Files outside the seeds

- **`tickets/1547/cases.md`:** both `given:` lines become sentences, in the form `script.ts:102-105` parses (`<seed> —— <sentence>`). Example: `- given: pr-history —— project "demo", PR 1 merged and PR 2 closed without merging`. Do the same for `demo2`. The projects stay separate, because seeds are not idempotent (`example.md`, *"give each use case its own project"*).
- **`e2e/example.md`:** the template line (`:7`) already uses the new form. Only the `## Seeds` list changes: `` `project` `` and `` `pr-history` ``, each described in the sentence form.
- **`git rm -r e2e/env/seed/`.** Nothing outside `e2e/` imports it.
