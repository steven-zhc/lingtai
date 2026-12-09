# Design note: #1536, keeping message boundaries in an ACP run's `text`

## The one thing the ticket gets wrong about itself

The ticket's Fix contradicts one of its own Done-when items, and the test file shows it. `goodTurn` in `packages/agent/unit/acp.test.ts:140-177` sends, with no `messageId` on any chunk:

`'hel'` (`:144`) → `tool_call` t1 (`:145`) → `tool_call_update` t1 (`:164`) → `tool_call` t2 (`:166`) → `'lo'` (`:173`)

and `:188` asserts `outcome.text` is `'hello'`.

Under the tool-call rule that the ticket says fixes F-b, that sequence is two messages. So the new code gives `'hel\n\nlo'`, and the item *"the existing `'hel' + 'lo'` → `'hello'` test is unchanged and green"* cannot hold as worded. Dropping the tool-call rule is not the answer: the ticket says that rule is the fix if Copilot sends no `messageId`.

**Decision:** keep the production rule exactly as the ticket states it. Give both of `goodTurn`'s chunks the same id, `messageId: 'm1'`, at `:144` and `:173`. Leave the assertion at `:188` alone.

- That test then pins what the ticket meant to protect: one message in pieces, cut mid-word, joins with nothing between.
- It also becomes the Done-when case *"same `messageId` and a `tool_call` between: not separated"*. No separate test is needed for that, though one may be added.
- A reviewer must not read the fixture edit as breaking "unchanged". The assertion is unchanged; the fixture as it stood is two messages by the ticket's own definition.
- Before editing, check every other user of `goodTurn` (`:183, :212, :220, :227, :238, :244, :321, :330, :341, :353, :518`) for an assertion on `text`. Only `:188` reads `text` in the grep for `outcome.text`.

## Shape

There is one small pure accumulator, local to `acp.ts`. It is not an Effect: it does no IO, so it adds nothing to `effect-ratchet.baseline.json`.

It holds:
- `done: string[]`, the finished, non-empty messages
- `current: string`, the message being built
- `lastId: string | undefined`, the last non-empty `messageId` seen
- `toolSince: boolean`, whether a tool call arrived since the last chunk

It has three operations:
- `chunk(text, messageId)`
- `toolCall()`
- `text()`, which returns `[...done, current].filter(s => s !== '').join('\n\n')`

It replaces `chunks: string[]` at `acp.ts:433`. Both `chunks.join('')` sites, `:461` and `:650`, call `text()`. That makes it one function used twice, as the ticket asks.

Wiring in `onUpdate` (`acp.ts:508-526`):
- `agent_message_chunk` with text content → `chunk(update.content.text, update.messageId)`.
- `tool_call` or `tool_call_update` → `toolCall()`. Call it before the existing early return logic and before the turn count, so the boundary is set even when the `out-of-turns` stop fires on that call.

## Rules the ticket leaves to the builder (decided)

- **What counts as an id.** `messageId` reaches `onUpdate` already parsed by the SDK: `messageId: defaultOnError(zMessageId.nullish(), () => undefined)` and `zMessageId = z.string()` (`@agentclientprotocol/sdk` 2.8.0, `dist/v1/schema/zod.gen.js:1200,1206`). So it is a string, `null`, or `undefined`, and a malformed one is already `undefined`. Treat `''`, `null` and `undefined` alike as *no id*.
- **When to split.**
  - If both the previous and the new chunk carry an id, the ids decide: they split if they differ, and do not if they are equal, whatever `toolSince` says.
  - In every other case, `toolSince` decides. That covers a new chunk with no id, a previous chunk with no id, and the first id after id-less chunks.
  - Every chunk sets `lastId` to its own id, so a chunk without one clears it. The id-vs-id comparison is therefore made only between two adjacent chunks that both have ids, and the tool-call rule handles the rest.
- **Splitting.** Push `current` to `done` if it is non-empty, then set `current` to the new text. After every chunk, `toolSince = false`.
- **An empty-text chunk** (`text === ''`) changes nothing: no split, no change to `toolSince`, no change to `lastId`. That way, `tool_call` → `''` → `'{…}'` still splits.
- **A tool call before the first chunk, or several in a row:** `current` is empty, so splitting pushes nothing. `text()` filters out empty messages, so there is no leading or doubled separator.
- **A `tool_call_update` with no `messageId` that arrives in the middle of a streamed message** splits it, possibly mid-word. The ticket accepts this by naming `tool_call_update` as a boundary. Nothing parses the middle of the text, and the parser reads lines, so a split mid-sentence costs nothing. A glued outcome costs a redo.

## Tests (all unit, scripted agent, no real `copilot`)

Add these beside `goodTurn`, each as its own small handler, so that each signal is tested alone:

1. `'…laptop assets.'` (no id) → `tool_call` → `'{"outcome":"Implemented"}'` (no id). Expect `text` to contain `"\n\n"`, and `parseImplementOutcome(text)` to give `Implemented` with form `last-line`. Import the parser from `@lingtai/domain`. Check that `packages/agent` already depends on it; if it does not, assert `text` exactly and run the parser in a `domain` unit test instead of adding a dependency.
2. The same with `'…report the commit.'` and a whole fenced outcome block, read with form `fence`.
3. Two chunks with ids `m1` and `m2` and no tool call between: separated.
4. Same `m1` with a tool call between. This is the edited `goodTurn` at `:188`.
5. `tool_call`, `tool_call`, then text: no leading separator. Also text, two tool calls, then text: exactly one `"\n\n"`.

No check here depends on `pnpm test:integration`. `pnpm typecheck` and `HOME=/nonexistent pnpm test` are the whole verification.

## Comment

`runtime.ts:185-191` currently reads *"The model's final message."* Keep that wording for the other runtimes, and add one sentence: an ACP run's `text` is every message of the turn, joined by a blank line; chunks within one message are joined with nothing between them.

## What would settle it in the field

Whether Copilot sends `messageId` is not measured. Nothing in the run log shows chunks today, because `note` is called only for tools (`acp.ts:518`). After this lands, #1304's re-test settles it through `StepRedone.said` or `AgentFailed.said` (the #1398 tail). If neither event appears, `ImplementOutcome`'s form shows the outcome was read. Adding a chunk note to the run log is out of scope.
