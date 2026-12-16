# #1821: what a `do:` step can do

## Where the ticket's citations have moved

#1820 has landed in this worktree (`d7ad00c1d`). Three of the ticket's line numbers are now out of date:

- The action enum is still at `packages/verify/src/run.ts:42`.
- The second check is now at `run.ts:158`: `if (action !== 'click' && action !== 'fill' && action !== 'press' && action !== 'hover') return null`.
- `doInstruction` is now at `run.ts:432-457`.
- The `STEP_TABLE` `do:` row is now at `packages/verify/src/cases.ts:125`.
- `casesCheckPrompt` no longer has its own text. It is `export const casesCheckPrompt = translationPrompt` (`packages/actions/src/acceptance-action.ts:441`). So the prompt to correct is `RULES` in `packages/verify/src/translation.ts:399-413`.

`RULES` is a third list of actions. It has its own `do:` line at `translation.ts:401`: "ONE action on ONE element of the page (a click, typing into a field, choosing an option)". It also has a refusal at `translation.ts:412` that would block every upload: "A sentence about something off the page (an email, a command line, **a file**) cannot be a step". Change that list to ADR 0132 §2's wording: "an email, a command line, another application" (`doc/decisions/0132-…md:75`).

## One list of actions, in `ports.ts`

`PageAction` is at `ports.ts:101`. Replace it with a constant and derive everything else from it:

- `PAGE_ACTIONS = ['click', 'fill', 'press', 'hover', 'scroll', 'upload', 'tab'] as const`
- `type PageAction = (typeof PAGE_ACTIONS)[number]`
- `ACTION_WORDS: Record<PageAction, string>`: the phrase an agent reads for each action.

Four places read from these, so none of them can drift:

- `ACT_SCHEMA`'s enum (`[...PAGE_ACTIONS]`).
- `asAct`'s check (`PAGE_ACTIONS.includes`).
- `STEP_TABLE`'s `do:` row.
- `RULES`'s `do:` line.

Because `ACTION_WORDS` is a `Record`, a new action without a phrase fails `pnpm typecheck`.

The constant goes in `ports.ts` and not `run.ts` because `cases.ts` would otherwise import a value from `run.ts`, and `run.ts` already imports from `cases.ts`.

What the `do:` row still says cannot be done: a shell command, reading source, and drag and drop. Drag and drop is out of scope, so the table says so.

## When `ref` may be null

Today `ref: null` means "no element matches", and the step fails (`run.ts:449`: `if (act.ref === null) return fail(\`no element: ${act.reason}\`)`). Three of the actions need a null ref with a different meaning.

**Change the port.** It becomes `act(ref: string | null, action, value)`; today it is `act(ref: string, …)` at `ports.ts:115`.

**The rule in `doInstruction`:**

| Action | `ref: null` means | `ref` named |
|---|---|---|
| `scroll` | scroll the page | scroll that element into view |
| `press` | a key on the page, with `page.keyboard.press` | a key on that element |
| `tab` | the only allowed answer; any ref is ignored | ignored |
| every other action | `no element`, as today | must be in the snapshot (`run.ts:450`) |

`press` needs this because a chord such as `Control+K` usually belongs to the page and not to an element, and the ticket uses that chord as its example.

**`ACT_SYSTEM`** (`run.ts:33-36`) and the `value` description in `ACT_SCHEMA` must say this:

- `value` is a Playwright key for `press`. Keep today's default of `Enter` when it is empty.
- `value` is a file name for `upload`.
- For a page scroll, `value` is `down`, `up`, `top` or `bottom`. Empty means `down`, which scrolls one viewport.
- Any other scroll value fails the step and names the value.

A model that cannot find an element and answers `scroll` with a null ref will scroll the page. Accept that.

## Upload: the runner resolves the path, not the page

Add a port to `RunDeps`: `file?: (name: string) => Effect.Effect<string, PageError>`. It returns an absolute path inside `<verify.seeds>/files/`.

**The seed directory is the `verify.seeds` root.** The ticket says `files/` is skipped by `readSeeds`. That only makes sense for a directory directly under the root, because that is the only level `readSeeds` lists (`seeds.ts:128-133`). So it is not a `files/` folder inside each seed.

**What the runner checks before calling the port.** These checks are pure, so a unit test can reach them:

- The name has no `/` or `\`.
- The name is not `.` or `..`.

If the check fails, the step fails and names the file.

**What the port checks** (in `apps/cli`):

- It takes the `realpath` and refuses anything outside `files/`'s own `realpath`. This keeps a symlink from making another path reachable.
- A missing file (ENOENT) is a failed step, by name, as the ticket says.
- Any other error reading the file is `broken`.

**When the port is absent** (there is no `verify.seeds`), the step fails with "nothing can be uploaded: no verify.seeds".

**Where to wire the port:**

- `apps/cli/src/verify-machine.ts`, next to `request.seeds` (`:454`).
- `apps/cli/src/verify.ts:543`, from `root` plus `verify.seeds` (`:172-176`).
- `verify-seed.ts:733` runs only a `given:` and needs nothing.

The port is new IO, so write it as an Effect and leave the ratchet baseline alone.

**In the adapter**, `upload` clicks the ref and waits for Playwright's `filechooser` event, then calls `setFiles(path)`. The chooser opens whether the ref is a visible `<input type=file>` or a button or label in front of a hidden one, and the snapshot rarely shows the hidden one. If no chooser opens within a few seconds, the step fails as `upload on eN: …`, the same as every other action error (`run.ts:451-454`).

## Tabs: the adapter keeps track of the current page

`adapt(page)` (`playwright.ts:44`) closes over the one page `useCase` creates (`playwright.ts:304`). Change it to keep `first` and `current`:

**Which method reads `current`:**

- `snapshot`, `url`, `textContent`, `act` and `screenshot` read `current`.
- `goto` and `setViewport` first set `current = first`. That makes "until an `open`" literal: an `open`, with or without a size, goes back to the case's own page.
- `addCookies` already acts on the whole context.

**What `tab` does:**

1. It takes the newest page in `context.pages()` that is not `current`.
2. If there is none yet, it waits a short, bounded time on `context.waitForEvent('page')`. A `target=_blank` click's popup event can arrive after the click's own wait.
3. If none arrives, it fails with "no tab was opened".
4. When it finds one, it waits for that page's `load` state and then calls `settle` on it.

**If the current tab closes itself**, which a confirm popup often does, `current` goes back to `first`. Without this, every step after it would be `broken` on a closed target.

The case's trace already covers every tab, because tracing is started on the context (`playwright.ts:303`).

## What can be checked inside a pass, and what stands in for the rest

The adapter's tab and upload behaviour is only reachable through Chromium, which means `pnpm test:integration`, and that cannot run in a pass. The unit-level stand-ins:

- **The tab choice as a pure helper.** Put "which page is current after a switch, a close, or an `open`" in a function over plain objects, for example `nextTab(pages, first, current)` in a small `tabs.ts`, and unit-test it. The adapter then only calls it.
- **One unit test per new action in `run.test.ts`**, against the fake page (`run.test.ts:50-53` logs `act ${action} ${ref} ${value}`). Each test asserts the exact call:
  - `act scroll null down`
  - `act press null Control+K`
  - `act tab null `
  - `act upload e3 /…/files/report.csv`
- **Failure cases:** a fake `file` port that fails with ENOENT fails the step by name; a `../x` name fails without calling the port.
- **The derivation test:** `STEP_TABLE`'s `do:` row, and `RULES`'s, contain exactly the `ACTION_WORDS` phrase for each entry of `ACT_SCHEMA.properties.action.enum`, and nothing else.

## Edges the ticket left open

- **Retry.** Unchanged. Only a missing answer is asked again (`run.ts:446-447`). A failed `tab` or `upload` fails the `do:` step and ends the case (`run.ts:604`).
- **Shutdown.** The chooser wait and the tab wait are inside `runSteps`, which is already raced against the abort (`run.ts:686`).
- **Cases already written.** Unchanged. `cases.steps.json` entries are keyed by the sentence's hash, and a refused sentence is never stored, so the next run asks again about a sentence that was refused before this change.

## ADR 0132

§2's table already lists every one of these actions (`0132-…md:63`: "a click, a fill, a key, a hover, a scroll, an upload, or a switch to a tab the page opened"). The ADR's "Not built yet" section still lists these steps "each added once a ticket shows it is needed and the runner can do it without a model choosing the action" (`:418-419`). That clause disagrees with §2, where the model picks the action, and this shape follows §2.

0132's status line says `proposed · … partly built` (`:3`), not accepted. CLAUDE.md says a topic ADR from 0100 on is edited in place. So in the same change, take the five steps out of "Not built yet" rather than writing a new ADR.
