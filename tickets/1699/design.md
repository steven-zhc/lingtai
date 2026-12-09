# #1699: a seed's cookies reach the browser, `taken-if:`/`taken-when:` check that it took, and a seed that did not take is red

## The ADR in this worktree is the old text, and you do not edit it

The ticket cites `doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md` §12 as "already edited". That file is not in this worktree. The edit is `948a45072` (*"0132: a seed says how it is checked with taken-if: or taken-when:"*), and of the refs in this clone only local `main` contains it. Here the ADR is still the old `0132-a-ticket-is-accepted-by-a-script-written-from-it.md`, and three places in it say the opposite of this ticket:

- the §2 table row for `given:` says *"it fails — an environment failure, not a red (§6)"*;
- §6 says *"a seed that fails, is an **environment failure**: it goes to a person and buys no fix round"*;
- §10 says *"a failed `given:` is `broken`"*.

This ticket follows the ticket and `main`'s ADR. Leave this worktree's copy alone. An edit to the old filename would conflict with the rename on `main`, and the decision is already recorded there. The ADR checkbox in *Done when* is met by `948a45072` and needs nothing from this change.

## The decision that is not obvious: what "not taken" means

What protects the Watch-out row already exists, and it is not in `run.ts`. `verify-machine.ts` checks the run-wide stops **before** it returns the per-case reads:

- `:578-579`: a lock returns `locked(…)`;
- `:588-589`: an unavailable model returns `environmentFailed('the model did not answer: …')`;
- `:590`: an interruption returns `interrupted`;
- `:580-587`: no sandbox, a lost `seeds.log` or an unrecorded group each return an environment failure.

`watched.ask` (`:401-432`) sets `lockedBy` and `unavailable` and aborts the signal. So a seed step that a lock or an outage marked `failed` never reaches `verify-action.ts`'s `redOf`: it is replaced by the stop. **Changing a seed's failure from `broken` to `failed` in `run.ts` is safe for those three causes without any new code in the action.** The tests in *Done when* belong in `apps/cli/unit/verify-machine.test.ts`: a seed whose model is unavailable is `EnvironmentFailed`, and a seed that meets a lock is `Locked`, even though the step inside reads `failed`.

That protection has two holes, and the shape below is built around them.

### Hole 1: `SeedFailed` covers both the seed's own failure and the environment's

Today every exit from `seed-loop.ts` is one `SeedFailed`, which `run.ts:326` turns into `broken`. Split it in `ports.ts`. Either add a `SeedNotTaken` tagged error next to `SeedFailed`, or give `SeedFailed` a field that says which kind it is. `run.ts`'s `given:` branch then maps `SeedNotTaken` to `fail(…)` and everything else to `broken(…)` as today.

**Not taken (red):**
- every current `didNotTake` site, `seed-loop.ts:145`, used at `:167, :191, :197, :203, :204, :209, :217, :244`;
- a `taken-if:` command that exits non-zero or is killed at the timeout;
- a cookie file that does not parse;
- a `taken-when:` answer of NO.

**Stays `SeedFailed` (broken, a person's):**
- `refuse('interrupted')` (`:166, :188, :218`);
- the seeds could not be read (`:150`);
- no seed with that name, or the seed was refused (`:154-158`), which now includes a bad `taken-` line;
- the shell could not be started (`verify-machine.ts:492-496`, which also sets `sandboxDown`);
- the inner shell's own failure (`seed-loop.ts:236`);
- a cookie file that exists but cannot be read (EACCES and the like; absence is not an error).

A refused or missing seed is broken on purpose. The implementer cannot change it, so a fix round cannot fix it. The rule is "the seed was tried on the branch it came from", and a seed that cannot be read was not tried.

`:191`, *"the model did not answer"*, stays not-taken. When the runtime is really down, `unavailableOf` (`verify-machine.ts:104-109`) has already set `unavailable` and the machine's stop replaces the red. What is left (`no-structured-answer`, `refused`, `permission-denied`, `:107`) is the seed model misbehaving, the same as a bound being hit.

**After any shell command a check runs, look at `deps.signal.aborted` before reading the exit code.** A `taken-if:` killed by the interruption must be `refuse('interrupted')`, not "not taken, exit null". The loop already does this at `:188` and `:218`; the new call site needs the same check.

`run.ts:527` stops a case only on `broken` or on a failed `do`. Add `step.kind === 'given'` there. Otherwise a failed `given:` lets the case run on, which contradicts "the case ends there".

### Hole 2: `taken-when:` uses the `look:` call, and `unavailableOf` ignores that call

`unavailableOf` returns `null` whenever `read !== undefined` (`verify-machine.ts:105`). That is right for `look:`: *"a lost observation is not a red"* (`verify-action.ts:297`). But `taken-when:` sends the same call with a `read`, so an outage there would not set `unavailable`. If "no answer" were read as "not taken", a usage limit would buy a fix round, which is exactly the Watch-out.

So: for `taken-when:`, **only an answer of NO is `failed`**. YES passes. Anything else is `broken`, and `brokenOf` turns that into an environment failure (`verify-action.ts:330-333`): INVALID, no answer, an answer outside the schema, a screenshot that failed, a stash that failed, or a `goto` that failed. Do not change `unavailableOf`; that would change `look:` too. A lock is still caught, because `watched.ask` checks the lock before the call (`:408-415`).

## Where each piece lives

**Parsing the last line: `packages/verify/src/seeds.ts`, `parseSeedMd`.**
- Read the last non-blank line of the body.
- `taken-if: <cmd>` and `taken-when: <text>` (each with a non-empty rest) become a new `taken` field on `Seed`: `{ kind: 'if', command } | { kind: 'when', description } | null`.
- Any other line starting with `taken-` gives `refuse(…)` naming the line. #1697's existing path then leaves the seed out and reports it, at `seeds.ts:112`.
- Leave `body` as it is. The model reading the check it has to satisfy helps it and costs nothing.
- Unit tests go in `packages/verify/unit/seeds.test.ts`.

**`taken-if:` and reading the cookies: `seed-loop.ts`, after `answer.done`.**
- With `taken-if`: skip the last-command rule at `:207-212` ("Neither" in Edges is the only case it applies to). Run `expand(command, deps.vars)` through `deps.shell` with `cwd: seed.dir` and the deadline's remaining time. If the time is already gone, `didNotTake(timeout.label)`.
- Log the command and its output to `seeds.log` as a turn is logged. Exit 0 is taken. Otherwise `didNotTake` names the exit code and the last few KB of output.
- Then read `{run:dir}/cookies.txt` through a new dep, `readRunFile(name) => Effect<string | null, { message }>`. The seed loop has no filesystem today and must keep it that way (0060 §1). Parse what comes back.
- Return `{ note, cookies, takenWhen }` from the port. `Seed`'s type in `ports.ts:44` grows those two fields.
- Fakes that need the new fields: `packages/verify/unit/run.test.ts`, `seed-loop.test.ts`, `apps/cli/unit/verify-env.test.ts` and `verify-run-cli.test.ts`.

**The cookie parser: new `packages/verify/src/cookies.ts`, pure.**
- Netscape format with seven tab-separated fields.
- The `#HttpOnly_` prefix sets `httpOnly`. Other `#` lines and blank lines are skipped.
- An expiry of `0` is a session cookie, `expires: -1` for Playwright.
- A domain with a leading dot keeps the dot.
- `secure` comes from `TRUE`/`FALSE`.
- Any row that is not seven fields is a parse error, which means not taken.
- Do not rewrite domains: a cookie for `localhost` when the base is `127.0.0.1` will not apply, and that is the seed's to get right.
- Unit-test it on its own.

**Loading the cookies into the page: `ports.ts` `Page`, `playwright.ts` `adapt`.**
- Add `addCookies(cookies): Effect<void, PageError>`, implemented as `page.context().addCookies(…)`. The context is the case's own (`playwright.ts:140`), so the next case starts empty for free.
- In `run.ts`'s `given:` branch, call it after every successful seed. Playwright replaces a cookie with the same name, domain and path, which gives "later wins" across two seeds with no merge code.
- A failed `addCookies` is `broken`.
- The fake page in `run.test.ts` records the calls, which is the *Done when* test.

**Cookies left over from the last case after a `reset`.**
- `between`'s reset branch (`verify-machine.ts:543-549`) keeps the same `environment.dir`. Case 2's first `given:` would therefore read case 1's `cookies.txt` and sign case 2 in as someone its seed never signed in.
- After a successful reset, `between` deletes `{run:dir}/cookies.txt`; absence is fine.
- A delete that fails is treated like a reset that failed: it falls through to the restart below it, *"a `reset` that fails is a restart too"* (`:539-540`). A restart's new instance has a new dir.
- Test this in `verify-machine.test.ts` with a reset and two cases.

**`taken-when:`: `run.ts`.** It needs the page, so the runner checks it, not the seed loop.
- After loading the cookies, go to `base + path`, where `path` is the path of the case's next `do: open` step after this `given:`, or the base when the case has none. SEED.md's frontmatter has no `open` key (`seeds.ts:16-23`), so "`open` (or the base)" can only mean the case's own `do: open`.
- Then ask the `look:` question with `taken-when`'s text. Pull `lookStep`'s screenshot → stash → `call(…, JUDGE_SCHEMA, …, LOOK_MODEL, path)` (`run.ts:267-317`) out into a helper that both use, with call tag `${line}:taken`.
- `call` already bills through `deps.spent` (`:250-255`), which is `RunSpent` for Acceptance, as a `look:` is.
- Map the verdict as described under Hole 2.

## The fix round's brief

`evidenceOfRed` (`packages/domain/src/verify-evidence.ts:24-48`) already prints the failing step: its name is `given: <seed> <sentence>`, so the seed is there, and so is the message. Its closing sentence today is *"The cases (${scriptPath}) are the ticket's and are not to be changed…"*; the ticket quotes the older wording.

1. **Make the not-taken message carry the output and the log's path.** Add a `logPath` to `SeedLoopDeps`, filled with `join(dir, 'seeds.log')` (`verify-machine.ts:463`), and end every not-taken message with `seeds.log: <path>`. The message is already multi-line in places, and `readEvidenceOfRed` reads everything between the head line and `use case:` as the message (`:72-75`), so the round trip still holds.
2. **Add the ticket's sentence about the seed** after the existing closing sentence, once, only when a failing step's name starts with `given:`.
3. **Do not add a line between `use case:` and `screenshot:`.** `SHOT` is matched only at `j + 1` (`:78`). Extend the round-trip test in `packages/domain/unit/verify-evidence.test.ts` with a `given:` block.

## Checks

Everything above can be checked at unit level:
- the parser;
- `parseSeedMd`;
- the seed loop with a fake shell and a fake `readRunFile`;
- `runScript` with a fake page recording `addCookies` and `goto`, and a fake model answering NO, INVALID or nothing;
- `verify-machine.test.ts`'s existing fakes for the outage, lock and reset cases;
- the action's existing red-twice and flaky tests with a `failed` `given:` step.

Nothing needs `pnpm test:integration`. A real Chromium taking a curl jar is the one thing those tests cannot see, and they stand in for it.

The effect ratchet: `readRunFile` and the reset's delete are `Effect.tryPromise` around `fs`, not `async`.
