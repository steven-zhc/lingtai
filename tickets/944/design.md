## Shape for #944

> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

Two files change, plus one test file and one paragraph of a design doc: `apps/board/src/app/globals.css` (`.footer`, `:155-173`), `apps/board/src/app/footer.tsx`, `apps/board/unit/footer.test.tsx` and `doc/design/the-bar.md:33-41`. `FooterFetched` (`footer-fetched.tsx`) needs no change. Its skeleton and its failed span are drawn inside `<footer className="footer">`, so they pick up the new type from the `.footer` rule.

### The decision the ticket leaves open: the `landed` link off `/`

`Footer` is given `landed` only on `/`, and today it draws nothing for landings without it. The prop comment says *"Absent off `/`: the link to `/landed` is not drawn rather than drawn as `0 landed`"* (`footer.tsx:36`), and the test *draws no /landed link without a landed count* pins it (`footer.test.tsx`, the last case in *Footer currency line*).

That rule was about the **count**, because a missing count must not read as `0 landed`. The new `landed` link carries no number. **So draw the `landed` link on every page, and draw `<b>N</b> landed` only when `landed` is given.** This is what the ticket's *Want* asks for: three links, together at the right end, on every page with a footer.

- Change the prop comment to say this.
- Replace that test with two:
  - off `/`, the three links are there and no `landed` count is drawn;
  - on `/`, the count is text and not inside an `<a>`.
- At `the-bar.md:37-39`, *"the links to `/report` and `/spend` … on the home page the landed count links to `/landed`"* becomes: the links to `/landed`, `/report` and `/spend`, with the count on the home page as plain text.

### Markup (`footer.tsx`)

**The figures stop being one string.** Today `figures` is built as one string (`footer.tsx:45-52`) and rendered as a single text node. Build it as fragments instead:
- `<b>{day.figure}</b>`, ` + ~`, `<b>{dollars(estimatedCents)}</b>`, then ` of $N` (plain, as in the mock's `<b>$48.18</b> of $200`), then ` + N unknown` (plain).
- The `~` stays outside the `<b>`.
- `day.figure` is whatever `dayFigure` answers, including *no reported cost*, and it goes in `<b>` unchanged. Do not re-derive it here: the file header says *"The rule that unknown is never `$0.00` stays in `@lingtai/conductor`'s `dayFigure`"*.
- The failed read (`d === null`) stays one plain sentence with no `<b>`.
- Keep `title={meter === null ? day.text : undefined}` on `.figures`.

**Order.** Put `<Currency>` before `.links`, as in the mock: `spend · count · lag · links`. Today it comes after the links (`footer.tsx:100`).

**Class.** Rename `className="currency"` to `lag`, or keep `currency` and restyle it. Either is fine, but use one name in both files. Keeping `currency` touches fewer lines.

### CSS (`globals.css`)

- `.footer`: replace `font-family`/`font-size` with `font: 12.5px var(--sans)`, and set `gap: 22px`.
  - **Keep `font-variant-numeric: tabular-nums` after the shorthand.** The `font` shorthand resets the variant subproperties, so tabular figures are lost if it comes after them.
  - Keep `flex-wrap: wrap`, which is the ticket's *one line is not `nowrap`*.
  - Leave `margin-top` and the padding alone. #939's placement is out of scope, and that means no `position: fixed`.
- `.footer b { color: var(--ink); font-weight: 500; }`.
- **Link colour.** The count is no longer a link, so every anchor in the footer is in `.links`. Give `.footer a` `color: var(--accent-ink)` directly instead of adding `.footer .links a` next to the inherit rule.
  - The reason: `.footer a:hover` and `.footer .links a` have the same specificity (0,2,1), so whichever comes later in the file wins. Two rules mean either the hover colour or the link colour silently loses.
  - On hover, keep the underline and do not change the colour. The colour is what says it is a link (*Watch out*), so hover should only add to it.
- `.footer .currency`: drop `flex-basis: 100%`, set `font: 11.5px var(--mono)`, and keep `opacity: 0.7`. `the-bar.md` calls it *"faint type"*, and that is a content decision this ticket does not reopen.
- `.footer .links`: change `gap: 12px` to `16px`, as in the mock. `margin-left: auto` stays.
- Do not add the mock's `.spend { min-width: 280px }`. The ticket does not ask for it, and it makes the footer wrap sooner on a narrow window.

### Tests (`footer.test.tsx`)

The existing assertions that match on a contiguous string, such as `'$26.15 + ~$22.03 of $200 + 2 unknown'` and `'3 landed'`, break once there is a `<b>` in the middle.
- Keep what they mean by checking the markup with its tags stripped (`html.replace(/<[^>]+>/g, '')`).
- Add the *Done when* checks against the raw markup: `<b>$26.15</b>`, `<b>~`-free `<b>$22.03</b>`, `<b>3</b> landed`, and no `<a` around the count.
- Check the order of the three links by matching the `href`s in sequence (`/landed`, then `/report`, then `/spend`).
- The `?project=` test already loops over all three paths. It keeps working unchanged once the link is drawn on every page, so also run it without `landed`.

Nothing here needs the integration half: it is markup and CSS, checked by `pnpm test` and `pnpm typecheck`. The person's check in a ~1300 px window, in light and dark, is the only check of the single line. `--accent-ink` has a dark value (`globals.css:62`), so dark mode needs no new rule.
