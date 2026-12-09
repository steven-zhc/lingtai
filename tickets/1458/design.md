# #1458: shape of the change

> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

The line numbers in the ticket are about 36 lines behind this worktree. `.btn` is at `apps/board/src/app/globals.css:955-965`, `.btn.pri` at `:966-967`, `.btn.go` at `:969-970`, `.btn.held` at `:983-984`, `.sresolutionaction .btn…` at `:1800-1820`, `.detail--waiting .chatask .btn…` at `:2358-2361` and `.ctbtn` at `:479-481`. Work from these, not from the ticket's numbers. `--fs-xs`, `--fs-sm` and `--radius` are already declared in `:root` (`globals.css:17`, `:18`, `:24`), and their dark values are at `:90-100`.

## 1. Size is a class the component chooses. A context rule never sets it.

The ticket gives one button different sizes depending on where it sits. Close is small on a queued home card and regular on the task page. TriageMove is small on a waiting card. PrButtons is small on `/pr/<project>` and regular on a PR's page. Do not write `.card .btn { font-size… }` for this: the guard test below would fail on that rule, and that rule is exactly the kind of override (`.sresolutionaction .btn`, `.detail--waiting .chatask .btn`) this ticket removes. Instead:

- Add `small?: boolean` to `Close` (`decide.tsx:752`), `TriageMove` (`decide.tsx:1064`) and `PrButtons`. Each one turns it into `btn sm` / `btn pri sm`.
- Pass `small` from `page.tsx:484` (queued card), `page.tsx:270` (waiting card) and `pr-columns.tsx:81`.
- Buttons that are small everywhere hard-code `sm`. These are `evidence.tsx`, `pending.tsx`, `paused.tsx`, the backlog row, the banners, `.s2-change`, sandbox, report and `LandedCount`.

`.btn.sm` sets only `font-size` and `padding`. `.btn.pri` sets only colours. That way `btn pri sm` composes in any class order, and no `.btn.pri.sm` rule is needed.

## 2. Primary is a class too, so two components gain an input

Two buttons are primary today only because CSS overrides their class. Both overrides are deleted, so the choice moves into the TSX.

- **`EditBodyAndRequeue`** (`decide.tsx:386`). Its *Save and start…* button is always `className="btn"` (`decide.tsx:523`). It is drawn solid teal only by `.sresolution--recommended[data-resolution='EditBodyAndStartNewAttempt'] .sresolutionaction .btn` (`globals.css:1810`).
  - Add `primary?: boolean`.
  - `standing.tsx:1776` passes `primary={recommended === 'EditBodyAndStartNewAttempt'}`, the same way `Send` gets `primary={recommended === 'StartNewAttempt'}` at `standing.tsx:1763`.
  - *Answer and continue the step* stays `btn pri` (`decide.tsx:494`). It is in the AnswerQuestions card, which is a different card.
  - Run `standing.test.tsx:1821-1836` after this. If its fixture recommends EditBody, the count of `btn pri` among the moves goes from 0 to 1. That is the claim becoming true in the class rather than in CSS, so update the fixture's expectation and leave the claim alone.
- **Ask on the waiting page.** `Discussion` already receives `state`, so the rule goes on the line that exists: `const pri = quiet || state === 'blocked' ? 'btn' : 'btn pri'` (`discussion.tsx:507`).
  - `'blocked'` is exactly what makes the page `detail--waiting` (`standing.tsx:74-77`), so this reproduces `globals.css:2360` without a selector.
  - Do not widen `quiet` itself. It also sets the `chat quiet` class (`discussion.tsx:634`), and the caller derives it from `running`/`queued` (`standing.tsx:1258`).
  - This breaks `discussion-live.test.tsx:249`. Its `render()` uses `state="blocked"` (`:50-53`) and expects `btn pri`. Keep the claim, *"the Ask is primary when the item is not running"*, by rendering that one assertion with a state that is neither blocked, running nor queued. Add `not.toContain('btn pri')` for `blocked` beside it.

## 3. `text-decoration: none` stays out of `.btn`

The ticket's Edges section says *"the button rule sets `text-decoration: none`"*. `links.test.ts` (#1457) fails on that: *"text-decoration: none is said in the opt-out rule and nowhere else"*, and its filter names one other exception. `a.btn` is already in that opt-out rule (`globals.css:163-165`), so button-styled links are covered.

- Remove `.ctbtn`, `.pr-btn`, `.sbbtn` and `.wiz-primary` from the opt-out selector, because those classes no longer exist.
- Drop `.ctbtn` and `.pr-btn` from `links.test.ts`'s `REQUIRED` (`:33-34`) and add `a.btn` in their place.
- Every former link class that becomes a button must actually render as `<a className="btn…">` or `<Link className="btn…">` so that `a.btn` matches it. This applies to `ctbtn`, the PR link, the sandbox `Link`, `wiz-primary` and the pick-repository Next link.

## 4. The guard test copies `card-radius.test.ts`

Write `apps/board/unit/button-css.test.ts` the way `unit/card-radius.test.ts` (#1455) is written:

- Read the stylesheet with `readFileSync(new URL('../src/app/globals.css', import.meta.url))`.
- Walk it with `rulesOf` from `test/css-rules.ts`, which sees nested rules and `@media` blocks.
- Keep a named exception list with a reason for each entry.

The rule is:

- **Selectors in scope:** any selector naming `button` or a class ending in `btn`.
- **Properties checked:** `background*`, `border*` (including `border-color`), `padding*` (including `padding-inline`) and `font`/`font-size`.
- **What passes:** after you strip pseudo-classes and attribute selectors, the compound must be exactly `.btn`, `.btn.pri` or `.btn.sm`.

Two allowances follow from that:

- `.btn.pri[aria-busy='true']:disabled` belongs to the family. It is where `.pr-btn.primary[aria-busy='true']:disabled` (`globals.css:3591`) moves.
- `.sresolutionaction .btn` and `.smoves .btn` pass because after this change they set only layout (`width`, `max-width`, `white-space`, `overflow-wrap`, `text-align`).

The exception list starts with one entry, `.wiz-tabs button` and `.wiz-tabs button[aria-selected='true']` (`globals.css:3250-3251`), with the reason *"a segmented tab, `role="tab"`"*. Running today's file through this rule flags those two plus every rule the ticket deletes, so after the change the exception list should be the only thing standing between the test and green.

## 5. "Nothing in the bar is primary" loses its guard. Give it one.

`bar.test.ts` (#134, `:206-273`) keeps the bar free of amber by collecting the selectors that wear `var(--signal)` and checking that none of them can render in the bar. It caught `.btn.pri` on the Resume confirmation only because `.btn.pri` was amber. Once `.btn.pri` is teal, a `btn pri` inside the bar passes that test without complaint.

- Add a case in the same `describe`: none of `barClasses`' source files contains the word `pri` in a className.
- `barClasses` parses only `"…"` and `` {`…`} `` attributes (`:248`). `pause-button.tsx:20` uses `{paused ? '…' : '…'}`, so match `/\bbtn pri\b/` and `/['"`]pri['"`]/` on the raw source text, not on the parsed set.
- `:290-291` still holds. It expects `held` and `btn`, and `held` survives through `chip held` (`paused.tsx:46`, `draining.tsx:46`).

## 6. The comments describe what is now true

Rewrite these comments. Do not delete them.

| Comment | Today it says | Rewrite it to say |
|---|---|---|
| `globals.css:926-927` | the `.rec` comment | amber is the recommendation's sentence, because a person is waited on; teal is the action that sentence ends in |
| `globals.css:944-947` | *"Amber is the primary action because…"* | the same: amber is the sentence, teal is the action |
| `globals.css:2137-2139` | *"the only amber in here is the Ask button"* | the Ask button is teal and secondary on this page |
| `globals.css:980-982` (`.btn.held`) | the rationale for lilac | delete the comment along with the rule; lilac no longer applies to buttons |
| `decide.tsx:62` | *"Amber appears once per screen"* | a block (card, row, panel) has at most one primary |
| `decide.tsx:119` | *"Approve wears amber"* | the button is the primary |
| `decide.tsx:911-916` | *"Amber appears once per screen"* | a block (card, row, panel) has at most one primary |
| `decide.tsx:1003-1008` | *"Amber appears once per screen"*; *"Teal rather than amber…"* | delete the `go` prop with the `go` class |

`RunNow` takes `primary` on the queued page (`standing.tsx:1852-1857`).

## 7. Tests that pin today's classes

The ticket lists these: `setup-form.test.tsx:139`, `queued.detail.test.tsx:647-649`, `task-page.test.tsx:1137-1167`, `recipe-editor.test.tsx:59`, `landed.test.tsx:255`. Add `links.test.ts` and `discussion-live.test.tsx:249` (§2, §3) to that list.

The new one-primary test renders three things:

- `Card` (`page.tsx:203`, exported) as a waiting card with a `move` and a `waitId`. It expects exactly one `btn pri`.
- The same `Card` as a queued card. It expects none.
- `DecideFinding` (`backlog/decide-finding.tsx:18`). It expects exactly one `btn pri`.

`unit/close.test.tsx` and `unit/sandbox-mark.test.tsx` already render home-page parts, so follow their setup.

## 8. What nothing can check before the merge

The checklist item about 1440 px light and dark is a person's job, and so is the colour reversal. Nothing in the unit tests renders computed styles. The unit-level stand-ins are:

- §4, which ensures no stray button rule exists;
- §5, which ensures no `pri` in the bar;
- the one-primary counts;
- a direct assertion in `button-css.test.ts` that the `.btn`, `.btn.pri` and `.btn.sm` bodies contain the declarations from the ticket's *Want* row, using `var(--…)` values and no hex. That covers dark mode, because the dark palette is the same variables (`globals.css:90-100`).

No ADR in `doc/decisions/` mentions the button colour. The decision lives in `doc/design/the-board-style.md` §Buttons (`:75-87`), and that file already says teal, so this change needs no superseding ADR.
