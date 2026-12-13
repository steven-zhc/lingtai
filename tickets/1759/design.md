# #1759 design: Lingtai's seeds become `project`, `ticket`, `attempt`, `pr-history`

## Where it goes

All of it is under `e2e/` and nothing touches `packages/`. #1758 has landed in this worktree (`096f0905c`, *"Merge branch 'agent/1758'"*), so the chain runner exists. The work is the seeds and the code under `e2e/seeds/lib/`.

- **`e2e/seeds/lib/seeds.ts`** gets two new functions, `ticket` and `attempt`, beside `project` and `prHistory`. They use the same `(args, env: SeedEnv) => Effect<void, Error>` shape (`seeds.ts:27`), so `e2e/unit/seeds.test.ts` can drive them on `createMemoryEventStore()` the way it already drives `prHistory` (`seeds.test.ts:12-18`). Each `make.ts` stays a thin file like `project/make.ts:7-15`.
- **The code that builds steps** moves from `attempts-past-admit/make.ts:19-69` (`act`, `accepted`, `refused`, `ev`, `step`, and the `RunStarted` payload) into `lib/seeds.ts` or a `lib/attempt.ts` beside it. After that, delete `attempts-past-admit/`, `shape.ts` included. `RED_EVIDENCE` and the fixed issue numbers go away because they are params now. `longWorktree` (`shape.ts:12-13`) stays on as the default when `worktree` is empty.
- **`lib/taken.ts`** is rewritten. Today it reads intents (`taken.ts:23-31`). It becomes one data check per kind, `projectTaken`, `ticketTaken`, `attemptTaken` and `prHistoryTaken`, and each `taken.ts` parses its flags and calls its own check. Nothing reads intents any more, so `attemptsOf` (`main.ts:44`) and `latestPerProject` are deleted. `begin` (`main.ts:58`) stays exactly as it is, as the ticket's edge asks.

## The decision the ticket leaves open: who writes `TicketClaimed`

The ticket says the `ticket` seed writes *"what the ticket stream needs to exist on the board … read off what `attempts-past-admit/make.ts` writes before `RunStarted`"*. That is one `TicketClaimed { runId, worker, title, kind }` (`make.ts:81-88`). A claim has to carry a `runId` (`packages/domain/src/events.ts:227-228`), and the domain treats each new `runId` as a new attempt: *"A `TicketClaimed` whose `runId` an earlier `TicketClaimed` on the same stream already carried is the old form"* (`packages/domain/src/claims.ts:5-6`).

So:

- **`ticket` writes the claim.** Its `runId` is `attemptStream(randomUUID())`, the same as `make.ts:39`.
- **`attempt` never writes a `TicketClaimed`.** It reads the claim's `runId` from the ticket stream and appends `RunStarted` and the steps to that `pass-` stream at expected version 0.

If `attempt` appended its own claim, the ticket would carry two claims, one of them pointing at an empty run. This split also gives the attempt's `taken-if` the exact thing the ticket names: *"the ticket's `TicketClaimed` names a `pass-` stream whose `StepEnded` rows match"*.

A ticket with a claim but no `RunStarted` is something only the `ticket` seed alone produces. How the board draws it falls under "board states beyond what `attempt` makes", which is out of scope.

- **Ticket params:** `title` and `kind`. An empty `title` writes `null`; the field is nullable, and the projection *"falls back to the issue number"* (`events.ts:247-251`). An empty `kind` writes `feature`.
- **`ticketTaken`:** the project is registered and the ticket stream has a `TicketClaimed`. When `--title` is non-empty, the claim's title must equal it.

## The `attempt` seed's steps

`make.ts` today writes `admit, prepared, implement, build, review` and then leaves `StepStarted proposed` open (`make.ts:52-66`). `design` is never written, and that sequence is the seed's spine.

- **`until`** must be one of `admit…review`. Every step up to and including it ends with each action `accepted`. Then a `StepStarted` for the next step on the spine is left open. `until=review` reproduces #201: it waits at `proposed`.
- **`red`** must be `build` or `review`, the only steps whose action yields a verdict (`make.ts:58`, `:63`). Every step before it is accepted; `red` itself ends `refused`, and nothing follows it. Any other value exits 2 with usage.
- **`evidence`** goes on the red step's action exactly as written. When empty, it is a short fixed string.
- **`worktree`** goes on the admit action's evidence and on `RunStarted.worktree` (`make.ts:49`, `:52`). When empty, use `longWorktree(home, project, ticket)`.
- **The whole run is one `store.append(runId, 0, events)`**, as at `make.ts:89`. A process that dies partway leaves either the whole attempt or none of it. The next pre-check then answers *not taken*, and a re-run appends at 0. A second run on an attempt that already exists fails at that append, which matches the existing note: *"Seeds are not idempotent"* (`attempts-past-admit/SEED.md`).
- **`attemptTaken`:** read the claim, read its `pass-` stream, and compare the names of the `StepEnded` rows and their verdicts with what `until` or `red` implies. For `until`, the last row must also be the open `StepStarted` of the next step. Check `evidence` and `worktree` only when non-empty. The current check at `attempts-past-admit/taken.ts:19-41` is the starting point.

## Empty params mean absent

The runner fills a declared param that the model left out with `''` (`packages/verify/src/seed-loop.ts:203-204`, *"A declared param left out is empty"*). It also shell-quotes every `{param:…}` in `taken-if` (`seed-loop.ts:328-331`, via `shellQuote` in `placeholders.ts:94`). So `attempt`'s `taken-if` always gets both `--until '…'` and `--red '…'`, one of them empty.

Every flag parser in both `make.ts` and `taken.ts` treats `''` as not given. Otherwise the both-or-neither rule would refuse every run.

The params are strings, one value each (`seed-loop.ts:171`). So `pr-history`'s `taken-if` is:

```
node taken.ts --project {param:project} --merged {param:merged} --closed {param:closed}
```

`taken.ts` splits each value on `/[\s,]+/` and checks each named PR's status, as `taken.ts:42-51` does today. When both are empty, it requires at least one PR that is `merged` or `closed`. This makes the check depend only on the data and never on an intent.

Its pre-check also behaves correctly under the chain. `project` has just made the project, it has no PRs, so `pr-history` is *not taken* and runs. `make.ts` keeps its repeated flags (`args.ts:26-50`), since the model writes that command from the SEED.md body.

## Exit codes

- **2 means refused, 1 means not taken.** `main` exits 1 on every failure (`main.ts:88-92`). Add an error class in `lib/main.ts` (for example `NeedsFirst`) that `main` maps to exit 2. The message names the seed to run first: `project demo is not registered; run the project seed first`, or `ticket demo#202 has no TicketClaimed; run the ticket seed first`.
- **`ticket` and `prHistory`** check `readProjectEffect(project, store)` (`packages/project/src/state.ts:80`) and fail with that error when it answers `null`. In `prHistory`, this replaces `yield* project(...)` at `seeds.ts:62`.
- **`attempt`** checks for the ticket's claim the same way. Its both-or-neither refusal of `until`/`red` goes through `usage` (`main.ts:111`) before `main` runs.
- **A taken check with no data** fails with a one-line `Error`, and `main` prints it and exits 1 (`main.ts:89-91`).
- **Use `Effect.tryPromise` for every store read, never `Effect.promise`.** `attempts-past-admit/taken.ts:20,23` uses `Effect.promise`, which turns a rejected read into a defect. `Effect.result` does not catch a defect (`main.ts:88`), so the user gets a stack trace instead of the one line.

The runner counts any exit other than 0 as not taken (`seed-loop.ts:351`), so a flag refusal in `taken.ts` (exit 2) is also safe.

## SEED.md files

Each has `needs:` and `params:` as the ticket lists them, and `taken-if:` as its last line (`packages/verify/src/seeds.ts:111` refuses anything else).

The `needs:` parser rejects anything that is not a list of names (`seeds.ts:92-98`), so write `needs: [project]`. Leave `needs` out of `project`'s file, or write `needs: []`.

`pr-history`'s body drops *"The command makes the project too"*. Each child's body says that it exits 2 when its parent is missing.

## Tests

`e2e/unit/seeds.test.ts` will go red first, for two reasons:

- `prHistory` on a fresh memory store no longer registers the project (`seeds.test.ts:21-22`). Have the `run` helper call `project` first.
- The SEED.md loop (`:62-73`) will now also parse `ticket/` and `attempt/`. That loop asserts behaviour over whatever directories exist, not which seeds exist, so it passes #1747's rule as it stands.

Add tests against the memory store, all unit tests under 0060 §1:

- **`ticket` and `attempt`:** a ticket 201 with `until: review` reads back with five accepted `StepEnded` rows and an open `proposed`. A ticket 202 with `red: build` reads back with `build` refused and its evidence exactly as given.
- **`ticket` and `prHistory`:** each refuses with the new error class when the project is missing.
- **`attempt` with no claim:** refuses with the new error class.
- **Each taken check:** answers *not taken* on an empty store, and *taken* after its seed has run. Write the taken checks as Effects over `store` and take the `recipe.yml` existence check as a parameter, so the filesystem stays in `taken.ts`.
- **The attempt flag parser:** both-or-neither, and `''` treated as absent.

Nothing here reaches `pnpm test:integration`. The `lingtai seed run` lines in *Done when* need a model and a fresh environment, and nothing runs them inside `pnpm test`. The memory-store tests above are what stand in for them before merge.

When the runner does run them, `seeds.log` settles the chain. It records:

- `=== chain: project → ticket → attempt` (`seed-loop.ts:317`);
- `project: skipped (taken)` on the second line (`:476`);
- each `[taken-if] $ …` command, with its exit code (`:333`, `:349`).

## Note on the ADR

The ADR 0132 §12 text the ticket quotes (*"never a scenario"*) is not in this worktree's `doc/decisions/0132-…md`; §12 here (`:233-271`) predates PR #1756. Do not add it from here. PR #1756 brings it in.
