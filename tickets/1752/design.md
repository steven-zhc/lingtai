## Design: #1752: the cases agent runs beside the implementer at `implement`

ADR 0132 is *proposed* (`doc/decisions/0132-…md:3`). This shape follows its §7 as PR #1750 edits it, so it needs no superseding file. That edit is not in this worktree: §7 here still says `design` (`:120-131`). Do not edit the ADR here, because PR #1750 and the documents ticket own it.

### 1. Where the concurrency lives: `runActionPipelineEffect`, for `implement` only

Put it in `packages/actions/src/action.ts` (`runActionPipelineEffect`, `:1054`), where #1702's concurrent batch lived before `4fd1cbfdb` removed it. `git show 4fd1cbfdb -- packages/actions/src/action.ts` shows that code: `runBatch`, `inTurn`, and the `Deferred` per member. Reuse its shape, but narrower:

- **Only at `implement`.** The `acceptance` entry is paired with the step's `agent:` entry, the work action (`yields: 'commit'`, `work-action.ts:153`). The pipeline forks the acceptance run first, then runs the work action in its own fiber.
- **Its position in the list does not change when it starts.** Order the results array in declaration order, not finishing order.
- **Joined right after the work action.** A `run:` written after the agent (#390) runs after the join, so the cases commit lands before that run's commit.
- **The resolve rules.** An `acceptance:` at `implement` with no `agent:` beside it is refused at resolve. Today a declared list replaces `defaultsAt` (`conduct.ts:5452-5454`), so a lone `acceptance:` would run no implementer at all. A second `acceptance:` in the list is refused too.

### 2. The one writer, and why a lock around `emit` is not enough

`StepStarted` and `StepEnded` are `runStep`'s, written once around the pipeline. An action appends only its own receipts (`action.ts:791-800`). For the cases agent those are the prompt records (`prompted` → `recordPrompt(store, runId, …)`, `action.ts:1208-1215`, `conduct.ts:6611`) and one `RunSpent` (`action.ts:1371-1377`).

While the implementer runs, three other writers already append to the same stream:

1. The pass's `emit`, which goes through `appendOnce`: one read, then a write at that length (`append-once.ts:26-37`, `conduct.ts:5509-5526`).
2. **The hook socket, at a version it holds itself.** It is registered at `conduct.ts:5756-5759` (`server.register(runId, events.length)`) and appends `RunTouchedFile`, `RunContextExhausted` and `RunAwaitingInput` at `run.version` (`hook-socket.ts:186-196`, `:296-300`).
3. **The receipts, appended at the socket's version** (`conduct.ts:5787`, `:5818`, `:5889`). The comment at `:1024-1033` says *"`server.get(runId).version` is where it got to and a read of our own would race it"*.

A semaphore around `emit` would pass a unit test. In production it would still let one cases-agent prompt record land under the socket. The socket's next `RunTouchedFile` would then be a version conflict, and so would the implementer's `RunFinished`/`RunSpent` receipt. That last one is *"the `implement` step threw"* (`:1029-1032`).

**Decision: the acceptance member's writes wait for the work action.**

- The pipeline gives the acceptance fiber a `prompted`/`recordPrompt` and an `emit` that only queue, and return at once, while the work action runs. They must not block: `runOnce` awaits `prompted` before `runtime.run` (`acceptance-action.ts:466-469`), so a blocking one would hold the cases agent until the implementer ended.
- When the work member's `runOne` returns, its receipts are in and the socket is unregistered (`conduct.ts:5758`). The pipeline then opens a gate.
- The acceptance fiber flushes its queue in order, inside its own fiber. From then on it appends directly. The pipeline fiber only awaits the join, so one writer appends at a time by construction, and nothing in `packages/agent` changes.

This has two costs:

- The board shows the cases agent's prompt only once the implementer has ended.
- If a daemon is killed while the implementer still runs and the cases agent has already finished, that agent's queued `RunSpent` is lost. A drain does not lose it, because a drain finishes the pass. A `RunSpent` is written only when a run ends anyway (`action.ts:1368-1377`).

**Test (actions unit).** Use a fake `emit` with `appendOnce`'s semantics: read, yield, then write at the read length, refusing on a mismatch. Use a fake `recordPrompt` on the same in-memory stream. Make both members finish on the same tick and assert both `RunSpent`s and both prompt records are on the stream. A second case uses a fake socket that holds a version: hold it across the work run and assert its append is not refused.

### 3. The cases commit waits for the work, then moves the head

Add an `ActionContext` hook in the shape the deleted `inTurn` had. The acceptance action calls it before its second `whoWrote` and `keep` (`acceptance-action.ts:~668` onward). It resolves to whether the work action passed:

- **The work passed.** Run `whoWrote` again, then `keep`. This is the existing subject `test(acceptance): the cases for #<n>` (`conduct.ts:5005-5011`), so `makeWhoWrote` still reads the commit as Lingtai's.
- **The work did not pass.** Keep nothing. Return a non-refusing entry that still carries `spent`, so the money is billed. The step's ending is the work action's.
- **Neither agent is interrupted for the other.** The cases agent is not interrupted when the implementer fails; it finishes and is billed, as the ticket asks. A defect in the acceptance fiber is read at the join and never interrupts the implementer.

**The cases commit must also be recorded as the attempt's head.** At `design` it came before `implement`, so the implementer's `RunProposedCompletion` already covered it. Now it comes after. `RunProducedDiff`/`RunProposedCompletion` are the only events that move the attempt's head (`domain/src/attempt.ts:316-331`). Without one, `task_view.head_sha` and a continuation's head would name the implementer's commit.

So the acceptance deps gain the `recordCompletion` that `keptRunPort` is given (`conduct.ts:5021-5035`, `kept-run-port.ts:47-52`, *"so the log agrees with the head"*). Call it after `keep`, after the gate, so it is the single writer then too.

The Done-when test checks this order on fake git: the work's commit, then the keep's add/commit for `tickets/<n>/cases.md` only, then a `RunProposedCompletion` naming the keep's head.

### 4. The cases agent never runs in the worktree

The cases agent runs with `cwd: context.cwd`, the worktree (`acceptance-action.ts:472`, `:550`, sandbox `:476-482`). The prompt tells it to *"Read the application's routes from the repository"* (`:189`). Beside a running implementer, that means reading half-written code.

**Decision: run it in an empty directory of its own.**

- Give the acceptance deps a scoped Effect that makes a temporary directory and removes it afterwards. New IO is an Effect (0101 §6), so add no `async`.
- Use that directory as the `cwd` and as `sandboxFor`'s worktree, for both the answer run and the small-model check (`:540-556`). The check itself is out of scope; this only changes where it runs.
- **Prompt changes in `acceptanceText` (`:157-200`):**
  - Drop the *"you have … the worktree as it stands now"* sentence and the routes sentence. Routes come from the ticket and the design note.
  - Drop the seed's `more: …/SEED.md` line (`:141`). The ADR gives it frontmatter only.
  - Keep *"Derive each expected value from the ticket"*.
- **Read everything still taken from the worktree before the implementer starts:** `whoWrote`, `readSeeds`, `deps.example()` (`conduct.ts:5244-5246` read `cwd`). The acceptance action signals through a `Deferred` that it has read them, and the pipeline starts the work action after that. This adds a git log and a few file reads to wall time.
- **This is not enforced.** Nothing denies a read by absolute path. The guarantee is the empty cwd and a prompt that never names the worktree. Say that in the action's doc comment.
- **The design note comes from `context.design`, not from the file.** `runStep` fills it from the last `design` visit (`action.ts:1063-1068`; `designOn` selects by step, `run-attempt.ts:3099-3102`). That is the text the implementer is briefed with, including on a continuation. Add a `## The design note` section with the document. When it is empty or absent, the section says *there is no design note for this ticket*. This satisfies the Done-when, because the note is `<ticket folder>/design.md`'s content wherever `ticket:` kept it.
- **Replace the hard-coded `design` strings with the step the action runs at.** They are in the dispatch ids (`:461`, `:543`, `:610`), `sandboxFor`'s `step` (`:479`, `:549`) and the log note (`:462`). Keep `yields: 'design'`, which gives the `Asked` branch. `designOn` keys on the step, so an implement visit cannot replace the design.

### 5. A failed cases agent goes to a person, not a redo

Implement is not one of `REFUSING_STEPS` (`run-attempt.ts:166`), so a `failed` verdict there becomes `did-not-finish`. `answer-unreadable` and `transient` are `StepRedone` causes (`:132`, retry text at `:2108-2109`). Left as it is, two unparseable answers would redo `implement` whole and pay for the implementer again.

So the acceptance action's results that are neither passed nor `NEEDS_INPUT` carry `environment` with the sentence they already have. This covers twice unparseable, twice refused by the check, a crash, and an unreadable history. `did-not-finish` with `environment` routes to `EnvironmentFailed` at a person, with no judge (`run-attempt.ts:3009-3015`). Check that this branch is reached before the redo causes.

**Test:** the cases agent fails twice; the attempt's proposal is `EnvironmentFailed{from: 'implement'}`; the stream has no `StepRedone` and no second `implement` visit; the implementer's commit is still on the branch.

`missing-seed` on a `spec` ticket stays `NEEDS_INPUT` and reaches `asked`, as today (`:520-529`). `no-cases` passes, as today.

### 6. Fix rounds and redos

A route back to `implement` runs the step's list again, with `context.round > 0` (`run-attempt.ts:1749`). When the round is above 0, the acceptance action passes without running an agent: the cases are round 0's. The guards at `conduct.ts:5868`, `:5944` and `:6306` are unchanged.

A redo (round 0, `context.redo`) runs both again. `whoWrote` then answers `ours`, and the cases are rewritten.

"Not shown the cases" means two things: they are not in the implementer's prompt, and they are not on disk during its first dispatch. A redo or a fix round finds the file in the tree, which the #1647 guard already assumes.

### 7. The recipe

- **`acceptancePlugin.at`** becomes `{ implement: notBuiltYet }` (`recipe.ts:1592`). Rewrite its doc comment (`:1567-1577`).
- **The refusal sentence.** Replace `ONLY_DESIGN_WRITES_THE_SCRIPT` (`:1821-1825`, chosen at `:2195`) with a sentence that:
  - names `implement:`;
  - says the plugin moved there;
  - gives the reason as *a separate agent that never sees the code*, rather than *before any code*.
- **The step sentences.** Drop `acceptance:` from `design`'s sentence (`:2245-2255`, which becomes two plugins). Add it to `implement`'s (`:2258-2267`).
- **No compatibility branch.**
- **`step-matrix.test.ts`.** `serving.get('design')` (`:1001`) becomes `['agent', 'ticket']`, `implement` gains `'acceptance'`, and update the count comment (`:889`).
- **`from-recipe.ts:563-573` needs no change.**

### What checks it

Every claim above is checked by unit tests on fakes: the memory store, a fake socket version, fake git, and resolve over a string. Nothing depends on `pnpm test:integration`.

Only a real run checks the real race against `claude`'s hook calls. On Studio, after the restart and the operator's recipe edit, the log settles it:

- the `implement` visit's `StepEnded.outcome.actions` holds both the work action and `cases`;
- no `RunFailed`, and no defect text *"is no longer at version"*, on that run's stream;
- the `RunProposedCompletion.headSha` after the keep equals the head of `git log -1 -- tickets/<n>/cases.md`, and its subject is `test(acceptance): the cases for #<n>`.
