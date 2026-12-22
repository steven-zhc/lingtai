---
seeds: [attempt, landing, lib, pr-history, project, ticket, wait]
---

# #1878: the shape

## The runner reads stdout only, so the shell port has to separate the two streams

The ticket says to parse "the last stdout line". Today the seed shell never gives stdout on its own:

- `runGrouped` sends both streams to one callback (`packages/verify/src/environment.ts:425-427`): `child.stdout?.on('data', feed)` and `child.stderr?.on('data', feed)`.
- `SeedShell` returns only `{ exitCode, timedOut }` (`packages/verify/src/seed-loop.ts:75`).

So a Node warning, or the sandbox child's own `Process killed by signal` (`packages/sandbox/src/seed-shell-child.ts:56`, written to stderr), could land after the JSON line. Every answer would then read as non-JSON.

The change:

- Give `runGrouped`'s `onOutput` a second argument, `stream: 'stdout' | 'stderr'`. The other caller, `environment.ts:482` (setup), ignores it.
- `makeSeedShell` (`apps/cli/src/seed-shell.ts:69-84`) keeps a capped tail of stdout and returns it as `stdout` beside `exitCode` and `timedOut`.
- Both streams still go to `seeds.log` through the same callback, so the 0132 §12 rule ("its whole output go[es] to `seeds.log`") still holds.

The sandbox child spawns with `stdio: 'inherit'` (`seed-shell-child.ts:53`), so the split survives `srt`. Whether `srt` writes anything of its own to stdout after the command can't be checked at unit level. Every real seed would then answer `is_error`, and the first `seed run` after the restart shows it in `seeds.log` on the line that logs the parsed answer (see below).

## One pure function decides what an answer means

Put `readAnswer(which: 'taken-if' | 'run', ran: { stdout, exitCode, timedOut }) → Taken | Made | IsError` in its own file in `packages/verify/src`. It takes no Effect and has no IO. The loop and the next ticket's proving step (`seed write`) both use it.

Rules, beyond the ticket's edges:

- **Which line.** Use the last non-blank line of stdout, trimmed. A trailing newline is normal.
- **Keys must match the command.** `taken-if:` answers `taken` (a boolean). `run:` answers `made: true`. `{"made": false}`, or `taken` from `run:`, is `is_error` quoting the line. `"is_error": true` wins over any other key.
- **`message`.** Optional. Absent is `""`. It is not a reason to refuse.
- **Quoting a bad line.** Cut it to 200 characters, the length the params answer is cut to (`seed-loop.ts:377`).
- **The exit code is ignored** when a valid answer was printed. 0132 §12 says *"The exit code says nothing about the data"*. Log it anyway.
- **Timeouts and signals.** `timedOut` is `is_error`. The real shell never shows a signal as `exitCode: null`, because the child turns it into `128+n` (`seed-shell-child.ts:29`). It arrives with no JSON line and is `is_error` that way. Keep the `null` branch for fake shells.

**`is_error` from either command becomes `SeedNotTaken` (red), not `SeedFailed`.** The 0132 §2 table says: *"Red when: the seed does not take, or answers `is_error` (§12)"*. `SeedFailed` stays for what it means today (`seed-loop.ts:302`, *"Broken: a person's, or the environment's (the seed was not tried, or the run was stopped)"*):

- the shell could not start
- interrupted
- the seeds could not be read

## The loop

Replace `runOne` (`seed-loop.ts:422-543`) and the gated pre-check (`seed-loop.ts:545-566`) with one function per seed:

1. Call `taken-if:`. `taken` means skip. `is_error` means `didNotTake` with its message.
2. Otherwise call `run:`. `is_error` means `didNotTake`.
3. Call `taken-if:` again. Anything but `taken: true` is `didNotTake`, with both messages (`made: …; taken-if: …`).

`deadline` and `signal` are checked before each call, as now. Keep `expand(…, deps.vars)` on both commands so `{run:dir}` and `{port:…}` still work. Cookies are unchanged.

Log one line per call:

```
[<seed> taken-if] answer: {"taken":false,"message":"…"}
```

This line is what settles the 1.7 duplicate after the restart. The second `given:` must show `answer: {"taken":true…}` and then `skipped (taken)`.

Delete all of the following, and their exports from `packages/verify/src/index.ts:35-47`:

- `SEED_SYSTEM`
- `SEED_SCHEMA`
- `seedPrompt`
- `asAnswer`
- `SEED_MAX_TURNS`
- the `Turn` type

Also replace the header comment (`seed-loop.ts:1-13`). **Keep `SEED_MAX_USD`.** It is still the `taken-when:` budget (`run.ts:422-423`, `ports.ts:80`). `takenWhen.usd` becomes `0`. The params call keeps `seedModel`.

`seed-loop.test.ts` is rewritten over a fake shell that returns `stdout`. Its cases are the ticket's **Unit** list. Add one more: the fake records every `ask`, and the test asserts exactly one, the params call. That covers the Done-when *"no model call besides the params call"*.

## The reader

**`Seed.taken` becomes three fields:**

- `run: string`
- `takenIf: string`
- `takenWhen: string | null`

All three come from frontmatter keys. `taken-when:` also moves into the frontmatter. The ticket's "no old-format reader" rules out still reading the body's last line (`seeds.ts:150-158`), and so does "Lingtai never reads what is inside them" (0132 §12).

**Refusals:**

- No `run:`: *"the frontmatter has no run: — write run: <the command that makes the data>, answering {"made": true, "message": …} on its last line"*.
- No `taken-if:`: the same sentence, saying what `taken-if:` answers.
- A body whose last non-blank line starts `taken-if:` or `taken-when:`: refuse, saying to move it into the frontmatter. That line is what every old seed (including the forks') ends in, and silently ignoring it would read the seed as having no check.

**Deletions follow from this:**

- `checkNeeds`'s third reason (`seeds.ts:310-311`, *"a needed seed must end in taken-if:"*) can no longer happen. Delete it.
- In `repeats:` (`seeds.ts:176-186`), delete both `taken?.kind !== 'if'` and the `namesAParam` refusal.
- In `seed-lint.ts`, delete `runnableParts`, `singleQuotedParams`, `namesAParam` and `seedLint`, and their tests in `seed-lint.test.ts`.
- **Keep `PARAM_NAME`, `paramNameRefusal` and `paramExports`.** `paramExports` is how params become variables (`seed-shell.ts:73`).

**Other readers of `seed.taken`** fail to compile and need the same change:

- `apps/cli/src/verify-seed.ts:259-264`: the `--json` field `taken` becomes `run`, `takenIf` and `takenWhen`.
- `apps/cli/src/verify-seed.ts:465-470`: `seed show` facts. Change the prose in `apps/cli/src/commands.ts:667` with it.
- `apps/cli/src/verify-init.ts:281`: `withNote` no longer needs to keep the note above a last `taken-` line, so it simply appends.

About 60 `SEED.md` fixtures in `apps/cli/unit` and `packages/verify/unit` use the old format. Find them with `git grep -n 'taken-if' apps/cli/unit packages`.

## The seeds' scripts

There is one exit path for both commands, in `e2e/seeds/lib/main.ts`:

- `main` prints exactly one JSON line as its last stdout and nothing after it.
- `usage` and the `E2E_HOME` refusal answer `is_error`.
- `NeedsFirst` (`main.ts:89`) answers `is_error` with its message, which already names the seed to run first.
- A `make.ts` that succeeds answers `made: true`.

Write the line with `writeSync(1, …)`, not `console.log`. On macOS, stdout to a pipe is asynchronous, and `main` ends with `process.exit` (`main.ts:89-94`). A buffered last line can be lost, and the daemon here runs on darwin. Exit 0 after `taken`/`made` and 1 after `is_error`. Nothing reads the exit code, but it helps someone running a script by hand.

**`taken.ts` must tell "not there" from "could not read".** Today every check fails with a plain `Error`, whatever went wrong (`e2e/seeds/lib/taken.ts:24`: `fail = (message) => Effect.fail(new Error(message))`), and `takenBy` (`taken.ts:155-166`) turns that into exit 1. That is the 429 conflation inside Lingtai's own seeds. Fix it like this:

- `fail` produces a tagged `NotThere`, which answers `taken: false`.
- Every other failure or defect (the store not opening, `readClaim` failing) answers `is_error`.
- A row that exists but differs (a ticket titled otherwise) is `NotThere`. `run:` then answers `is_error` when it collides. This is the current meaning, kept.

Keep the scripts' flags: `run: node make.ts --project "$project" …` passes the variables through the shell, so `args.ts` and its tests stay. Each `SEED.md` moves its command into `run:` and its `taken-if:` into the frontmatter. Its body drops the *"exits 2 …"* sentences and says what it answers instead.

`e2e/unit/seeds.test.ts`: spawning `node make.ts` would be integration (0060 §1). The unit claim that stands in for *"the scripts print the JSON line"* is:

- `answerOf(result) → string`: the pure function `main` and `takenBy` call. Test it for success, `NotThere`, `NeedsFirst`, and another failure. A `NotThere` must never come out as `is_error`, and a store failure must never come out as `taken: false`.
- `parseSeedMd` over each of the six real `SEED.md` files yields a non-empty `run` and `takenIf` (extend the test at `seeds.test.ts:354`).

## Documents that state the old contract

- `doc/seeds.md`, `doc/zh/seeds.md` and `apps/site/unit/docs.test.ts:268-282` say the check is the body's last line, and that the check *"names its params"*. The test asserts the example ends in `taken-if: … "$store"` right before the closing fence. Rewrite the `store` example with `run:` and `taken-if:` in the frontmatter. Replace the *"Why the check names its params"* section with *"why a check answers for its params"*, and update the heading list and both regexes with it.
- The write-seed skill (`apps/cli/assets/skills/write-seed/SKILL.md`): §1, §3, §5 and §8, as the ticket says.

No ADR is contradicted. 0132 §12 was amended to this contract in `054e169e3`.

## After it lands

`packages/verify` and `apps/cli` are loaded when the daemon starts. The operator runs `pnpm lingtai restart "picking up #1878"` (#1858) before anyone uses `seed write` on the forks.
