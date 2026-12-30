## Design note: #1997, twenty layout cases with six held out

### Where it goes

- **Sixteen new folders** go under `evals/layout/cases/`. Each holds a `case.json` and a `page.html`. The folder name is the case name, and the page opens at `/<name>/page.html` (`apps/cli/src/evals/layout.ts:62`, `:251`).
- **The existing four stay as they are**, with `heldOut: false`.
- **No runner code changes.** That means nothing in `apps/cli/src/evals/` or `packages/verify/`.
- **One new unit file**, `apps/cli/unit/evals-layout-cases.test.ts`.
- **A two-line edit** to `apps/cli/integration/evals-layout.test.ts`: `'4 of 4 right'` becomes `'20 of 20 right'` (`:34`), and the doc comment's "the four real cases" (`:2`) is updated to match.
- **`--dry` needs no flag change to cover all twenty.** It already runs the held-out cases too: `parsed.heldOut ? all.filter((c) => c.heldOut) : parsed.dry ? all : all.filter((c) => !c.heldOut)` (`apps/cli/src/evals/run.ts:139`), commented *"`--dry` without `--held-out` proves every case"* (`:138`).

### The decision that isn't obvious: what the code measures, and so which edges depend on a font

The code does not measure an element's box. `seenOf` (`packages/verify/src/playwright.ts:106-201`) says: *"An element that draws something itself (a background, a border, or a replaced element) is its box; any other is the rectangle of its contents, which is the union of its text's line boxes …"*. Replaced elements are `img, svg, video, canvas, input, select, textarea, button, iframe` (`:145`).

A text line box's width comes from the glyphs. Its top and bottom come from the font's ascent and descent, not from `line-height`. So with `TOLERANCE_PX = 1` (`packages/verify/src/align.ts:9`, compared as `<=` at `:63`), a single machine's font can turn a label false.

**Rule for every labelled element:**
- **When `right`, `center`, `top`, `bottom`, `middle` or `same space` reads an edge, the element must draw something** (a background, a border, or be `img`/`button`/`input`) **and have an explicit `width` and `height` in px.** A `button` counts as drawing, but its box still grows with its text, so it needs an explicit size too.
- **The only edge you may read from undrawn text is `left`.** The text starts on the content edge whatever the font. That is why the padded-heading pair and the near-name headings use `align left`, as `padding-hides` already does.
- **`same space` A is always a drawn box of fixed width**, as in `space-in-window/page.html` (`width:200px;…background:#eee`). The container B is always measured as its box (`align.ts:67-71`).
- **Every position is a whole number of px.** "1 px apart" is exactly 1. "2 px off" is exactly 2. A fault in the alike group is 8 px, so that it is clearly about which element was chosen and not about the tolerance.
- **The edge keyword is `center`, not `centre`.** The parser refuses any other spelling (`EDGES`, `align.ts:11`; refusal at `packages/verify/src/cases.ts:129`). Folder names may still say `centre`.
- **"The window" means `document.documentElement.clientWidth`/`clientHeight`, with no scrollbar** (`playwright.ts:484-488`). The default viewport is 1280×720 (`packages/verify/src/window.ts:2`). Keep the two window cases on short made pages. Centre with `margin: 0 auto` or, as the existing case does, with a script that reads `clientWidth`.

### The twenty

Ten pass and ten fail. Six are held out. Four come from the board.

| Case | Group | Expects | Held out | `from` |
|---|---|---|---|---|
| `left-aligned` (exists) | align holds | pass | | |
| `align-right` | align holds | pass | | |
| `align-top` | align holds | pass | | |
| `align-bottom` | align holds | pass | ✓ | |
| `align-centre` | align holds | pass | | |
| `bar-middle` | align holds (`middle`) | pass | | the bar (`apps/board/src/app/bar.tsx`) |
| `align-1px-apart` | align holds (`left`, 1 px) | pass | ✓ | |
| `off-left-2px` | align fails | fail | | |
| `off-top-2px` | align fails | fail | | |
| `off-centre-2px` | align fails | fail | ✓ | |
| `padding-hides` (exists) | box ≠ seen | fail | | |
| `task-head-padding-in-line` | box ≠ seen | pass | ✓ | the task page's head |
| `space-in-window` (exists) | same space | fail | | |
| `space-equal-in-window` | same space | pass | | |
| `space-equal-in-container` | same space | pass | | |
| `footer-space-unequal` | same space, 4 px in a container | fail | ✓ | `apps/board/src/app/footer.tsx` |
| `headings-near-names` | alike | fail | | |
| `table-buttons-one-name` | alike | fail | ✓ | the ticket table's component |
| `missing-element` (exists) | not there | fail | | |
| `hidden-element` | not there | fail | | |

Three of the six held out are board pages. The other three are made pages: one from align holds, one from align fails, and one more from align holds. That satisfies "one from each group but the last, and at least two real pages".

### Labels

- **A label matches any snapshot line that starts with it** (`lineText(l).startsWith(prefix)`, `layout.ts:93`). Always include the closing quote: `heading "Queue"` does not match `heading "Queued"`.
- **The two buttons with one name use `#N`** (`layout.ts:88-90`). `#N` counts every line that starts with the prefix, down the whole page. So build the table page so that exactly two lines start with `button "<name>"`. Otherwise the case stops with *"matches N lines: give #N"* (`:100`).
- **Write the alike steps as `align`, not `same space`.** A section described in the step must not contain an unquoted ` and `: `align` needs exactly one (`cases.ts:135`). `same space` takes everything after the last unquoted ` in ` as B (`cases.ts:144`), which a section phrase ("in the … section") would break.
- **`hidden-element` gets `display:none` as an inline style on the element.** Then it is absent from the aria snapshot whatever the Chromium version. Its label is `null`, and its `absent` must match no line (`layout.ts:114`): use the element's role and name, such as `button "<name>"`, not a bare role that another element on the page shares.
  - The step goes red as not found, so the case expects `fail`. This is graded `right`, the same way `missing-element` is (`gradeCalls`, `layout.ts:206-216`).
- **`why` is one sentence with a number in it**, in the style of the existing four.

### The board pages

- **Copy the component's markup and the `globals.css` rules it uses into one `<style>`.** Then fix three things:
  - `var(--font-*)` is set by `next/font` and is undefined in a saved file. Replace each `--sans`/`--mono`/`--serif` (`globals.css:58-61`) with its literal system stack.
  - Change `--mark: url("/logo.png")` (`:57`) to a solid background or a `data:` URI. The page is served from `casesDir` alone (`serveDir`, `run.ts:344`), so `/logo.png` would fail without anyone seeing it.
  - Leave out every dark-mode block.
- **Then give each labelled element the fixed size the rule above requires.** That overrides the copied CSS on purpose. A copied page is a copy, not a mirror.
- **All content is made up.** Do not copy `title` attributes that carry real values: the footer's `title={`${home.path} …`}` (`footer.tsx:128`, `:174`) is a machine path.
- **Each page needs enough rows and items that the element is one among many**, and each name in a label must still resolve.
- **`from` is the repository-relative path of the component, such as `apps/board/src/app/bar.tsx`.**

### The unit test (`apps/cli/unit/evals-layout-cases.test.ts`)

**Reading committed files in the unit half has precedent.** `packages/actions/unit/tamper-watch.test.ts:17-34` reads `doc/tamper-watch.md` the same way. The Effect ratchet counts only `src/` (`packages/domain/unit/effect-ratchet.test.ts:586`), so `Effect.runPromise(readCases(dir))` in a test costs nothing there.

**Read the cases with `readCases` (`layout.ts:272`)** rather than a second parser. It calls `parseCaseFile`, which:
- holds the form and refuses unknown keys (`:39`, `:53`);
- sends the step through `parseCases` and so through `parseStep` (`:62`; `cases.ts:310`);
- accepts only `align` or `space` (`:65`).

That is what "its step to `parseStep`" needs.

The test asserts:
- `refused` is empty, and there are 20 cases.
- 9 to 11 cases have `expect === 'fail'`, and exactly 6 have `heldOut`.
- At least 4 cases have `from`, and each `from` starts with `apps/board/src/app/`.
  - **Do not check that the `from` file exists.** The ticket's edge says a later change to the board turns nothing red, and a renamed component would.
- Every `why` is non-empty and holds one sentence (no `/\.\s/`).
- **Every name quoted in `a` or `b` appears in its own `page.html`.** This is the one cheap check on labels without a browser, and it catches a typo before the operator's `--dry` does.
- **Hidden elements:** a constant in the test, `HIDDEN = { 'hidden-element': '<exact opening tag>' }`. Each listed page contains that tag, the tag carries `display:none`, and the case has a null label and an `absent`.
  - Every case with a null label is in either `HIDDEN` or `MISSING = ['missing-element']`.
  - The case form has no field for "hidden", and adding one would change #1995's form, which is out of scope. So the list lives in the test.
- **No page loads anything:** no `<link`, no `@import`, no `<script src`, and every `src=` and `url(` value starts with `data:`. An `<a href>` copied from the board loads nothing and is allowed.

### What nothing checks before the merge

**Whether each label is true as Chromium draws it has no unit-level stand-in.** Only `--dry` in a real Chromium shows it, through the integration file. That file is skipped without Chromium (`describe.skipIf(!hasChromium)`, `evals-layout.test.ts:19`), and the operator runs it before the first paid run, as the ticket says.

The units above stand in for the rest:
- form, counts and step parsing;
- names present in their pages;
- hidden elements styled hidden;
- no outside loads.

The font rule above is what keeps the operator's `--dry` from going red on a machine with different fonts. The privacy line ("no real name, ticket text or project") has no test and is held by review.

**`pnpm fmt:check` does not cover `.json` or `.html`** (`package.json:13`), so the files' layout is free. `pnpm test`, `pnpm typecheck` and `pnpm lint` are the checks to run.
