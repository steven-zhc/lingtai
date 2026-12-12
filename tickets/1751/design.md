## Design: `do: open /path at W×H` (#1751)

**ADR state in this worktree.** `doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:52` still has only the row ``| `do: open /path` | code: navigation, no model | the page does not load |``. The `at <W>×<H>` row is in PR #1750, which this branch does not have yet. Build from the row as the ticket quotes it. Do not add the row to 0132 here, because #1750 owns that edit and adding it in this branch would conflict with it.

### Parser (`packages/verify/src/cases.ts`)

- The `open` step at `cases.ts:12` gains one optional field: `viewport?: { width: number; height: number }`. Keep `path` exactly as it is. The taken-when look-ahead at `run.ts:358-359` (`find((x) => x.kind === 'open')` … `open.path`) must keep compiling and keep navigating to the path only, as the ticket says.
- **The decision the ticket implies but does not spell out: any `do:` whose `rest` starts with `open /` belongs to the `open` step and never falls through to `do`.** Today `cases.ts:120` only matches `^open \/\S*$`, and everything else goes to `{ kind: 'do' }` at `:121`. Change it so that once `rest` matches `^open \/\S*`, there are only three outcomes:
  1. **Nothing follows the path.** This is today's step.
  2. **` at <W>(×|x)<H>` or ` at <W>` follows, and the numbers are in range.** This is an `open` with a viewport. `at <W>` alone means height 720.
  3. **Anything else follows.** Return `{ reason }`. The reason quotes the accepted form, for example `do: open /path at <W>×<H> or at <W>, each 200–7680`, so the case writer can see how to fix the line.

  This means `do: open /x and click Save`, which today is a model `do:`, becomes a refusal. That is intended. It is the same silent fallback that caught #1740. Lines that do not begin `open /` (`do: open the menu`) are not affected.
- Numbers are `[1-9]\d*`, so `0×800` fails the shape itself. The 200–7680 range is checked after the regex matches, and its refusal names the range rather than the form. Accept `×` (U+00D7) and lowercase `x`, with no spaces around either. Accept nothing else: no `X`, no `*`, no `px`. A refusal is cheaper than guessing.
- `parseStep` already returns `Parsed = { step } | { reason }` (`cases.ts:25`). Refusals are collected with their line numbers by `parseCases` (`cases.ts:3`: *"A malformed line is a `Refusal` naming its line number; every one is collected"*), so no new error path is needed.

### Port (`packages/verify/src/ports.ts:102-112`)

- Add `setViewport(width: number, height: number): Effect.Effect<void, PageError>` to `Page`, next to `goto`. Put it on `Page`, not on `Browser`. The size changes inside a case, and `Browser.useCase` (`ports.ts:116`) only creates the context.
- In `adapt` (`playwright.ts:62`), implement it as `pw(() => page.setViewportSize({ width, height }))`.
- Every fake `Page` must gain the method, or `pnpm typecheck` goes red. There are two: `packages/verify/unit/run.test.ts:37` (`fakePage`, which pushes onto `log`) and `apps/cli/unit/verify-machine.test.ts`. Make `run.test.ts`'s fake record `viewport W×H` in the same `log` array as `goto …`, so one array shows the order.

### Run (`packages/verify/src/run.ts:388-401`)

- In `case 'open'`, if `step.viewport` is set, call `page.setViewport` before `page.goto`. If `setViewport` fails, return `broken(e.message)`. Do not mark it `unreachable` or `reached`, because only a `net::ERR_` from `goto` means that (`run.ts:395`).
- **Do not track the current size in the runner.** A plain `open` makes no viewport call. The size it "keeps" is whatever the Playwright page already has. So *holds until the next `open` that names one* falls out of doing nothing. It is not state the runner has to carry, reset or restore.
- Leave the taken-when navigation (`run.ts:358-361`) without a viewport. It looks at the page at whatever size the case is in when the seed runs. The real `open` step then applies the size before its own `goto`.

### Between cases, and what a unit test can actually show

The reset to 1280×720 comes from `b.newContext()` with no options (`playwright.ts:300`), one context per `useCase` (`ports.ts:114`: *"One browser context per use case"*). Make it explicit: `b.newContext({ viewport: { width: 1280, height: 720 } })`, with `1280` and `720` as one exported constant. The parser's `at <W>` default height reads the same constant, so the two places cannot drift apart.

Only a real Chromium can show that a second case actually *starts* at 1280×720, and that is `packages/verify/integration/`. Nothing in a pass can verify it before the merge. For the Done-when line *"a test pins that a second use case starts at 1280×720"*, the unit-level claims that stand in are:

- **In `run.test.ts`:** case 1 opens `at 600×800` and case 2 opens plainly. The fake `Browser` hands out a fresh fake page per `useCase`. Assert that case 2's log has `goto` with no `viewport` call before it, so the runner carries nothing across cases.
- **A unit assertion on the constant:** it equals `{ width: 1280, height: 720 }`, and the parser's `at 1857` yields `{ width: 1857, height: 720 }` from that same constant.

Say in the PR that the real-browser half is covered only after the merge.

### Docs

`e2e/example.md:8` has `- do: open /p/demo/pr`. Add one `- do: open /p/demo/pr at 1857×900` line and one sentence: use it when the ticket is about a window narrower or wider than 1280, and the size holds until the next `open` that names one.
