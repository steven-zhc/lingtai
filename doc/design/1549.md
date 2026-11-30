# #1549: design note

## Where it goes

All the changes are in `apps/board`. Nothing changes in `packages/domain`. `summaryEditTransition` keeps its refusal for `lingtai pr summary --file` (`packages/domain/src/pr.ts:1369-1371`). The ratchet does not count `apps/board`: `PACKAGES` in `packages/domain/unit/effect-ratchet.test.ts:38-52` lists `apps/cli` and packages only. So the ratchet will not catch a second `async` wrapper here, and the only guard is the request-count test in Done when.

## Decision 1: Save depends on `editable`, not on `refusal`

The ticket's fix for the summary has a trap. The editor draws Save whenever `summary.refusal === null` (`app/pr-summary-editor.tsx:53-61`): `{summary.refusal === null ? (<div className="pr-actions"><button …>{summary.saveLabel}</button>…`. It ignores `editable`, which only sets `readOnly` on the field (`:50`). If you set `refusal: null` for an ended PR and change nothing else, the refusal sentence becomes a Save button that the domain refuses on click.

So the editor draws:
- Save only when `summary.editable`;
- the `pr-why` refusal line only when `refusal !== null`.

These are two independent conditions, not one ternary.

In `prPage` (`lib/pr-page.ts:853-865`), use `refusal: edit.kind === 'refused' && isOpen(pr) ? edit.detail : null`, or just `null`. Once the PR has ended, `summaryEditTransition`'s only reachable refusals on this page are:
- `solo`: this path is team-only;
- no `n`: there is a PR here;
- empty summary: the probe passes `'x'`;
- the ended refusal.

That leaves no refusal on a team PR page that a person can act on. Keep the field rather than deleting it: a later refusal that is worth showing should have somewhere to go. The ended PR then shows the read-only `MarkdownField` with its notes and the generated rest, and no line where Save was.

## Decision 2: one promise, made in `Detail`, handed to two slots

The host read is needed in two places in the tree: the poster line (the `host` slot, `app/p/[project]/pr/[n]/page.tsx:67-72`) and the Do aside. Each place needs its own `Suspense`, so there are two awaiters.

Share the read by creating the promise once in `Detail`:

```
const hostRead = read.ask === null ? null : readHostPull(project, read.ask)
```

Pass that promise to both slots. Do not wrap `readHostPull` in React `cache`. That is allowed by the ticket's *for example* and would also be one request per RSC render. But under vitest, `cache` outside a server-components render passes straight through to the function. The Done-when test that counts calls at one would then prove nothing about the guard that production relies on. One promise is one request by construction, and `pr-detail-page.test.tsx` can count it: it already mocks `../src/lib/prs.ts` (`:23-27`), so add `readHostPull` to that mock.

`readHostPull` never rejects: every path returns `{ kind: 'failed' }` (`lib/prs.ts:643-663`; the ticket says `:642`). So the shared promise needs no `.catch` to stay handled.

`PrHostLine` (`app/pr-host-stream.tsx:18-32`) changes from `number` to `read: Promise<HostRead>`. Put the new Do slot in the same file and give it the same shape. Being `async` there costs nothing on the ratchet. The ticket's *never another async function* is about a second wrapper that makes the request, and this slot does not.

## Decision 3: the pr-fix offer leaves `buttons` and gets its own field

Today, `addFix()` (`lib/pr-page.ts:786-790`) pushes into `buttons` or sets `fixCommand`. Neither can be withheld later without knowing which entry is the fix.

Replace both with one field: `view.fix: { kind: 'link'; href } | { kind: 'command'; command; note } | null`.
- `addFix()` sets this field and nothing else.
- Both of its callers stay as they are: the CI wait at `:831` and in-review at `:843`.
- `fixCommand` (`:337`, `:928`, `:1011`) goes away, folded into this field.

Put the gate beside `hostLine` (`lib/pr-page.ts:248`), as a pure function:

```
fixOffered(read: HostRead): boolean  // false only for { kind: 'ok', state: 'closed' }
```

- `failed` → `true`: unknown is not ended (`:240`: *"Never closed from a failed read"*).
- `open` / draft → `true`.

`PrDetail` takes a third slot beside `host` and `generated`, for example `fix: ReactNode`. It also keeps drawing `view.fix` itself when no slot is given. From `Detail`:
- `hostRead === null` (`ask: null`, `lib/prs.ts:627`): no slot. `PrDetail` draws `view.fix` straight from the log, as today.
- otherwise: a `<Suspense fallback={<Skeleton shape=… />}>` around a component that awaits the shared promise. It draws the button only if `fixOffered`, and otherwise draws nothing.

Use the fix's existing markup, so `PrButtons` gets a one-item list for a link and the `pr-why`/`code` line for a command. Pick or add a `Skeleton` shape the size of one `.btn` (ADR 0111 §15, `app/skeleton.tsx:21`: *"The shape is the whole placeholder: no words"*). Put it after `PrButtons`, where the fix is today, so nothing else in Do moves when it arrives.

## Decision 4: whether Do is drawn is decided without the host

The rule: draw `<section aria-label="Do">` (`app/pr-detail.tsx:290`) only when at least one of these holds:
- `doNote !== null`
- `fixing.length > 0`
- `wait !== null`
- `buttons.length > 0`
- `fix !== null`

The edge *host says ended, Do has nothing else* cannot happen while a host read is in flight, so the section never has to wait on the stream to decide whether it exists:
- `ask` is non-null only when `pr.host !== null && isOpen(pr)` (`lib/prs.ts:627`).
- `addFix` runs only for in-review or a CI wait.
- An in-review PR with `pr.host !== null` always has *Review on GitHub ↗* in `buttons` (`lib/pr-page.ts:844`).
- A CI wait always has `waitView` (`:836-841`).

The implementing agent should not move Do inside a `Suspense`. Add a test that pins this, so the reasoning does not quietly rot: an in-review view with a host has a non-empty `buttons` without the fix.

## Tests

None of these are integration tests.

- **`unit/pr-page.test.tsx`** already renders `PrDetail` with `renderToStaticMarkup` (`:544`, `:850`, `:967`). Put the Do-presence cases there: an empty draft has no `aria-label="Do"`; Submit, a wait or a note keeps it. Also put the `prPage` merged/closed cases there: `summary.refusal === null`, `summary.editable === false`, and the markup has no `Save` and no *nothing open to push a summary to*. Put `fixOffered` cases beside the `hostLine` ones at `:886-901`.
- **The slot**: `renderToStaticMarkup` cannot render an async component. Test the three host answers in one of two ways: through `fixOffered`, plus an awaited call of the slot component; or by calling it as a function the way `pr-detail-page.test.tsx` walks elements (`:38`, the `El` type).
- **One request**: in `pr-detail-page.test.tsx`, mock `readHostPull`, walk `Detail`'s tree for an in-review PR with `ask` set, and assert one call.
- **Snapshot**: the ticket names `unit/pr-detail-page.test.tsx` as the Do snapshot. On this tree that file tests load ordering (`:1-3`), and the `PrDetail` markup assertions are in `pr-page.test.tsx` and `pr-branches.test.tsx:740`. The empty-Do changes land there.

## What the log settles

These cases are not visible in code:
- **The window** is a `pr.status` of `in-review` (or `waiting`) on the fold while GitHub says closed. It ends at the event #1317's sweep appends for the merge or close (`PrMerged` / `PrClosed` as the fold reads them). The next render after that event takes the `merged`/`closed` branch at `lib/pr-page.ts:845-846` and has no `addFix` at all.
- **The host gate** covers only renders whose fold has not yet seen that event.
- **The visual check** in Done when needs a real merge on GitHub inside that window. No unit test reproduces it end to end. The unit stand-in is `fixOffered({ kind: 'ok', state: 'closed', merged: true, draft: false }) === false`, together with the slot drawing nothing for it.
