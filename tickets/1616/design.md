# #1616: the discuss question, how it is built

## 1. The rule lives in `@lingtai/setup`, the lowest package every caller reaches

`firstUsableDiscussAgent` is in `packages/setup/src/discuss-agent.ts`, exported from `@lingtai/setup`. It was in `apps/cli/src/discuss.ts` (#1615); neither setup nor the board can import the CLI, and `@lingtai/conductor` imports setup rather than the other way round (`packages/conductor/package.json`). So the rule moved down, and the daemon's discussion (`apps/cli/src/discuss.ts`), `lingtai doctor` (`apps/cli/src/doctor.ts`), setup and the board all import it from `@lingtai/setup`.

What `discuss-agent.ts` exports:

- `FirstUsablePorts`, `FirstUsable`, `discussionFirstUsablePorts(sandboxed)` (the production reads) and `unrunnableSentence`.
- `discussVerdict(id, ports)`: whether one runtime can answer, and if not whether that is a settled *no* or a failed read.
- `firstUsableDiscussAgent(ports)`: the first id whose verdict is usable. It stops there, and it is what a discussion with no `discuss.agent` resolves by, once per question.
- `usableDiscussAgents(ports)` and `discussAgentsOf(host, ports?)`: the same rule read whole, for setup. They return a `DiscussOffers`.
- `unreadableOffersSentence(offers)`: the words setup and the board refuse in.

`@lingtai/setup` carries a port, not the function. `ProjectPorts.discussAgents` is an `Effect<DiscussOffers, unknown>` (`packages/setup/src/project-list.ts`) and `ProposalReaders.discussAgents` is the same as a thunk (`packages/setup/src/propose-setup.ts`). The `codexText` port is gone: its only reader was the side effect the writer question no longer has. Callers that build the port:

- `apps/cli/src/first-project.ts` and `apps/cli/src/add-github.ts`, through `discussAgentsOf`.
- `liveReaders` in `packages/conductor/src/add-from-page.ts`, which is the board's.
- `apps/cli/test/project-list.ts` and `apps/cli/test/discuss-fakes.ts`, whose default has claude-code usable.

## 2. The default and the offered list come from one rule

The ticket asks for two things that do not hold together as written: the default must call `firstUsableDiscussAgent`, and the choice and refusal should be shaped like the reviewer's. `readRuntimeOffers` reads only which runtimes are signed in, and the discussion rule is stricter:

- when sandboxed, Claude also needs `claude.oauth_token`;
- `codex` and `copilot` are refused on a host that cannot sandbox;
- Copilot needs a non-classic token.

Reusing the reviewer's list would offer Codex on a host where the discussion refuses it. So there is still one copy of the rule and it is read two ways: `firstUsableDiscussAgent` stops at the first usable runtime, and `usableDiscussAgents` walks all of `DiscussionAgent.options` with the same `discussVerdict`. `apps/cli/unit/discuss-first-usable.test.ts` holds both, over the same injected ports.

`DiscussOffers` is `{ usable, reasons, unreadable }`:

- `usable` is in `DiscussionAgent.options` order, so `usable[0]` is the runtime a discussion would pick.
- `reasons` is one sentence for each runtime that is not usable.
- `unreadable` is true when any of those is a failed read (a probe that did not start or threw, a token that could not be read) and not a settled *no*.

**What `sandboxed` is.** `discussAgentsOf(host)` takes the host reader `{ answer }` and reads `verdictOf(host.answer).can`. The host is required: an omitted check is never read as *able*. A caller that does not otherwise read the host reads it for this alone. `liveReaders` always does, and the CLI's deps fall back to `sandboxHostHere()` where the sandbox step is not asked, because a discussion decides its sandbox by the host whatever the recipe is. The daemon decides through `decidePassSandbox` (`apps/cli/src/discuss.ts`) and setup through the host verdict, which are two readings of one fact. The unit tests inject the port, so only the integration half could check they agree.

## 3. The outcomes, in the entry

The entry is `discuss` in `packages/setup/src/project-list.ts`, after `reviewer-model`.

| What the read found | A rerun with `discuss.agent` declared | A new recipe, or none declared |
|---|---|---|
| a runtime is usable | in force is the declared value, and the default is the first usable one. An answer equal to the declared one writes nothing (0125 §9) | the default is `usable[0]`, written as `['discuss','agent']` |
| none usable, every read fine | the declared agent is kept: the terminal's asker answers with what is in force, and `--defaults` falls back to it. Nothing is written | the default settles on `none`, nothing is written, and the row reads `none usable — discussions wait for one` |
| none usable, and a read failed | refused: `could not read which agents can answer a discussion — <reasons>. <kept>` | the same refusal |
| the port itself fails | refused with the port's own words | the same refusal |

- `none` is the default's word and never an answer. `systemDefault` is the one place that settles on it, and records the reasons there, which a flag skips. `validate` accepts `none` only once that is recorded, so `--discuss none` is refused by name on a machine with nothing usable, as it is on any other.
- `inForce` reads the recipe's own `discuss.agent` at the start. There is no schema default to read: `agent: DiscussionAgent.optional()` (`packages/recipe/src/recipe.ts`), and absent means the first usable runtime at each question (#1615).
- A flag naming a runtime that is not usable is refused with the discussion's own reason for it, and a name outside `DiscussionAgent.options`, `antigravity` included, is refused as one that cannot answer a discussion.
- The same read refuses in both inputs. On the board, `proposeSetup` marks the discuss line `known: false` with the same sentence, and does not mark it known and empty.
- The card's `next` row. Where the discuss row says none usable, `renderSetupCard` (`apps/cli/src/setup-card.ts`) draws `next` as `lingtai token claude · codex login · lingtai token copilot` in place of the first-ticket command. The words are `DISCUSS_REMEDIES` and `NONE_USABLE_SENTENCE`, exported from `project-list.ts` so the card cannot drift from the row. The row's notes keep the per-runtime reasons and say to run setup again.

## 4. Card and page

- **The row.** `presentation('discuss agent', 'attempt', …)`, order 10, after the review agent's model, with the reasons as its notes where none is usable.
- **`writerNotes`** no longer says `discuss: …`. It returns the follow line alone, and only when some step follows the implement agent. `stepsFollowingRuntime(...).discuss` (`packages/recipe/src/runtimes-of.ts`) has no reader there any more; the recipe page may read it, so it stays.
- **The golden fixture** (`apps/cli/unit/init-golden.fixture.json`) lost the `discuss:` note and gained the `discuss agent` row. Its world has claude-code signed in, so the row reads `claude-code`.
- **`SetupForm.discuss`** is a `string` (`packages/setup/src/setup-answers.ts`); empty means none usable. `setupChanges` pushes `['discuss','agent']` after the `steps.review` change when it is not empty, and writes nothing otherwise.
- **`Proposal.discuss`** is `Line<{ usable, chosen, reasons }>` (`propose-setup.ts`), where `chosen` is `usable[0]`. The board's `view.ts` turns it into the list of usable runtimes, `setup-form.tsx` draws a choice over that list and starts at its head, and says the three commands where the list is empty.
- **Parity.** `apps/cli/unit/add-from-page-equals-add.test.ts` has the case with Claude signed out and Codex usable, where both inputs write `codex`, and the case with none usable, where neither writes a `discuss` key. `recipeFacts` compares the resolved recipe, in which an absent `discuss.agent` stays absent, so one side writing the key and the other not goes red.

## 5. No ADR conflict, no new IO outside Effect

0106 §6 (*"setup asks it as a question after the reviewer (0125 §9)"*) and 0125 §9 already describe this. Nothing needs superseding.

`usableDiscussAgents` and `discussAgentsOf` are `Effect.gen` over ports that are already Effects, and the moved rule adds no `async` and no `Effect.run*`, so `effect-ratchet.baseline.json` stays where it is.
