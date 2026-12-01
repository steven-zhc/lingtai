## #1601: design note

**Where the change goes.** Three places, not two:

1. `apps/board/src/app/setup/repository/read/setup-form.tsx:308` and `:367`: change the `label=` props to `implement agent` and `review agent`. Leave `open === 'agent'`, `toggle('agent')` and the `'reviewer'` ones beside them alone. They are state keys.
2. `apps/board/unit/setup-form.test.tsx:49` and `:51`: set `UNDER`'s `implement` to `['implement agent']` and `review` to `['review agent']`. The test helper `label()` (`:42`) looks for the literal text `<span class="s2-k">${k}</span>`, so the test checks the lower-case source string.
3. `apps/board/src/app/globals.css:3648`: the ticket doesn't list this one, and it's the decision below.

**The decision: widen the key column, don't let the label wrap.** The label sits in a grid column of fixed width:

```
.s2-line { display: grid; grid-template-columns: 80px minmax(0, 1fr) auto; … }
.s2-k { font-size: var(--fs-xs); color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
```

(`globals.css:3648–3649`, with `--fs-xs: 11px` at `globals.css:17`). In upper case at 11px with tracking, `IMPLEMENT AGENT` is about 15 characters and roughly 110px wide. `REVIEW AGENT` is about 90px. Both are wider than 80px, so as things stand both labels break onto two lines and those two rows grow taller than every other row on the page. The ticket's done-when asks that "the two lines fit on one row beside their value and *change*", so wrapping fails it.

- **The fix:** raise the first track of `grid-template-columns` from `80px` to the smallest fixed width that holds `implement agent` on one line. Expect about 120px, but confirm it in the browser rather than trusting this estimate.
- **Keep it fixed, not `auto` or `max-content`.** Each `.s2-line` is its own grid, so a width that depends on content would line up the value column differently on every row.
- **Don't add `white-space: nowrap` as the fix.** It would push the label into the value column and leave the 80px track in place.
- **Scope:** `.s2-line` and `.s2-k` are used only by `Line` in `setup-form.tsx:45–46`. A search of `apps/board/src` found no other use, so the wider column moves nothing outside this page. On this page every value column shifts right by the same amount. That's a layout change, not a wording one, and it's needed to keep the rows aligned, so it doesn't conflict with "nothing else on the page changes".

**Narrowest width.** Below 900px, `.s2` falls back to a single column (`globals.css:3709`: `.s2 { grid-template-columns: 1fr; }`), so each line gets the full content width. At a phone width (about 360px), check that the value track (`minmax(0, 1fr)`) still shows `none signed in` (`setup-form.tsx:313`) beside *change* once the key column is wider. If it doesn't, narrow the key column only as far as `implement agent` still fits. Don't shrink the font.

**Case.** The page shows the labels in capitals because of `text-transform: uppercase` (`globals.css:3649`). The source strings stay lower case, as the ticket and #1602 require. Don't change the CSS casing to "match" the CLI. The CLI words are the source strings, and every other label on the page (`install`, `checks`, `end`) works the same way.

**Checks.** `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover the words. No unit test can see the column width, because vitest renders HTML with no layout. So the done-when's visual check is the only thing that covers the CSS change, and a person has to do it.
