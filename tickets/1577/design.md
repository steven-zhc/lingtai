# #1577: design note

## Where the change goes

There are three separate fixes. Each one stays where its fault is: `apps/cli/src/prompt.ts` for the wrap and the Ctrl+C sentence, and `apps/cli/src/add-github.ts` for the bare lines. `packages/setup` does not change.

### 1. Who wraps the message: decide by prompt kind in `liveAsk`

`liveAsk` sends a question down one of three paths today (`prompt.ts:265–275`):

- `askSecret` draws `${clack.symbol(this.state)}  ${message}` with no wrap (`prompt.ts:219`).
- `select` goes to `clack.select`, which wraps the message itself with `wrapTextWithPrefix(t.output, t.message, s, m)` (`node_modules/@clack/prompts/dist/index.mjs:1113`).
- `clack.text` does not wrap (`index.mjs:1379–1381`).

**`liveAsk` never calls `clack.confirm`.** A yes/no question in the wizard is a `select` with `choices` (for example *use this setup?*). `askConfirm` (`prompt.ts:51–59`) is a separate function with no `io` and no pre-wrap, so it already hands clack a plain message.

That means the ticket's "confirm" case is the yes/no `select`. The test for it is a `liveAsk` call with `choices: ['yes', 'no']` and a long message. Leave `askConfirm` alone.

The shape in `liveAsk`:

- Paint first: `painted = paint.accent(shape.message)`.
- `select` gets `painted` as one string, not wrapped and with no `\n│  ` joins.
- `text` and `askSecret` get `wrapPlain(shape.message, columns - LEAD).map(paint.accent).join(\`\n${bar}  \`)`, which is exactly today's lines 258–260.
- Rewrite the comment at `prompt.ts:257` ("*Wrapped here, plain, so every line carries the gutter and clack's redraw counts the lines it drew*") so it says why only those two prompt kinds are pre-wrapped. With `select`, clack counts its own wrapped lines, so the redraw stays correct.

Clack measures its prefix with the escape codes included, so its wrap breaks early. The ticket says to accept that.

For the test "broken only at spaces", split every drawn line on `\n` and assert that no word of the message is cut across two lines. Clack's `wrapAnsi` breaks at spaces, so this tests clack's wrap, not ours.

### 2. GitHub add: put the frame in the deps, not in the function body

`AskBeforeGithubAddDeps` (`add-github.ts:178`) has no `log` or `refuse`. The function's own code reaches `console.*` directly in these places:

| Line | What it is |
|---|---|
| `:453` | the world's `log`; the trial port uses it at `:602` |
| `:509` | the *extends a preset* line |
| `:617` | `flushLog` |
| `:637` | the list's `log` |
| `:679` | the branch line |
| `:360`, `:653`, `:662`, `:674` | refusals via `console.error` |

If these were swapped for `liveFrame.*` inline, the Done-when "*a fake world shows each with the gutter*" could not be tested: the test would draw on `process.stdout`.

**Decision:**

- Add two optional fields to `AskBeforeGithubAddDeps`:
  - `log?: (line: string) => void`
  - `refuse?: (line: string) => boolean`, with the same contract as `InitWorld.refuse` at `init.ts:219–220`: "*Draws a refusal as the frame's closing line; true when it did*".
- Inside the function, read them once:
  - `log = deps.log ?? console.log`
  - `fail = (line) => { if (deps.refuse?.(line) !== true) console.error(line) }`
- Route every line in the table above through `log` or `fail`.
- `liveGithubDeps` (`add-github.ts:~220–244`) sets `log: liveFrame.log` and `refuse: liveFrame.refuse`, matching what `add.ts:673–679` does for the local path.
- A test hands in `wizardFrame(fakeOut)`'s methods and asserts the gutter. With no `log` in the deps, output is byte-for-byte today's, which covers the "no terminal" half of the Done-when.

`init`'s GitHub project uses `world.githubProject?.deps ?? liveGithubDeps` (`init.ts:818`), so `init` with a GitHub project is fixed by the same change.

### 3. The frame's close before the card is a new method, not `end`

`WizardFrame.end` is documented as "*Closes the frame and draws nothing: the card's own blank line separates it*" (`prompt.ts:161`). It has two callers that need opposite things:

- `printSetupEndEffect` calls `world.endFrame?.()` just before the card (`setup-end.ts:70`). The ticket wants a `└` there.
- The Ctrl+C path calls `frame.end()` *after* it prints the stopped sentence (`prompt.ts:277–278`). A `└` drawn there would land below the sentence.

**Decision:**

- Add `close()`. When the frame is open it writes `${gray(S_BAR_END)}` and closes the frame; when it is not open it draws nothing.
- Change `endFrame: liveFrame.end` to `endFrame: liveFrame.close` at `add.ts:679` and `init.ts:1276`.
- Keep `end()` silent for the Ctrl+C path.

The GitHub add never ends the frame itself; its card goes through `add.ts:541`'s `printSetupEndEffect` with the local world's `endFrame`. Check that `add <owner>/<repo>` reaches `close` before its card, and pass `endFrame` where it does not.

### 4. The Ctrl+C sentence: decide in `stoppedAtQuestion`, never at the constants

`kept` reaches `stoppedAtQuestion` in more shapes than the ticket names:

- `'Nothing was written'` (`add.ts:64`)
- `'Nothing was written and nothing was registered'` (`add-github.ts:82`)
- `'Nothing was registered.'`, which has a trailing period (`add.ts:151`)
- `savedSentence([])`, which is `'nothing was written'` (`prompt.ts:69`)
- `savedSentence([...])`, which is `'saved …; nothing of the project was written'`
- `defaultKept` (`packages/setup/src/setup-list.ts:226`)

**Decision:** treat "nothing was saved" as `kept` absent, or `kept` matching `/^nothing\b/i`. A non-empty `savedSentence` always starts `saved`.

In that case:

- lower-case the first character
- strip one trailing `.`, so `Nothing was registered.` does not print `..`
- pass `savedIsDefault = false`

Otherwise keep today's rule: `savedIsDefault` is false only when `RERUN_OFFERS_100` is present. The constants stay as they are, which keeps their refusal uses (`add-github.ts:653`, `:662`, `:675`) unchanged.

Update `apps/cli/unit/stopped-at-question.test.ts` once for the new sentence. Do not edit `tickets/1556/design.md` or `doc/experiments/016/round-{c,d}.md`, which quote the old sentence; name them in the PR.

## The local path's bare lines

The ticket hands this to reproduction. One place to look first: `liveFrame` is one shared object (`prompt.ts:199`), and a line logged after any `end()` and before the next `liveAsk` reopens the frame prints plain (`prompt.ts:175–177`). A trial or hint logged between an `endFrame` and the next question would be bare.

Find the `init --local` lines by drawing it on a fake stream. Fix each one at its source (a `console.*` that should be `world.log`). Do not fix it by opening the frame earlier, because the frame opens on the first drawn question by design (`prompt.ts:156`).

## Checks

All of this is unit-level: a `wizardFrame(fakeOut)` or `liveAsk(…, { output, input, frame })` with `columns: 40`, in the existing `apps/cli/unit/prompt-frame.test.ts`. Nothing here needs `pnpm test:integration`.
