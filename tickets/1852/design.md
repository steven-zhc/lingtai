The task page shares `.detail-body` with about ten other pages, and that class already caps every state at 82rem. So the ticket's *Watch out* covers only half the width problem. The page needs a class of its own before the width can change.

## Where the width really comes from

- `globals.css:1127-1139`: the base `.detail-body` sets `max-width: 82rem; width: 100%; margin-inline: auto; padding: 1.5rem` (*"Wide enough for the decision column's two boxes to sit side by side, and no wider."*). This applies to every state, including running and queued. The 75rem at `globals.css:1420-1425` only narrows the column further on waiting and resolved pages. A running page checked after only the 75rem is removed is still a centred 82rem column.
- `.detail-body` is not the task page's class alone. `not-set-up.tsx:28`, `setup/*/page.tsx`, `backlog/page.tsx:121`, `landed/page.tsx:82`, `report/page.tsx:81` and `recipe/page.tsx:308` also use it, and the recipe page widens it with `.detail-body.detail-body-wide { max-width: 110rem; }` at `globals.css:3803`. **Do not edit the base `.detail-body` rule.** The ticket's *Other pages* edge rules that out.

## The decision: one task-page class, one rule set for every state

1. **Give the task page's body a class of its own.** Add a second class to the `<div className="detail-body">` at `p/[project]/ticket/[n]/layout.tsx:262`, for example `detail-body detail-body--task`. Don't use `tbody`, which is an element name. The layout renders that div in every state, so the class reaches running, queued, waiting, resolved and a ticket with no events (`untouched={task.events === 0}`, `layout.tsx:265`). Do not key the width on `detailClass` (`standing.tsx:138-146`). That function's output is per state, and per-state selectors are how the waiting and resolved pages got a width of their own. Leave `detailClass` unchanged: `queued.detail.test.tsx:588` and `task-page.test.tsx:286-325` pin its output, and other per-state rules still read it.
2. **On that class:** `max-width: none` and `margin-inline: 0`. Set the side padding to the *Gutter*'s 16px (`the-board-style.md` § Gutter, #1445), not the inherited 24px. The style doc says *"Its edges are the Gutter's"*, and the ticket says the pictures' 24px is not the measure.
3. **Delete the per-state width and grid rules instead of overriding them.** That is the `.detail--waiting` `background-image` and `background-size` (`globals.css:1415-1419`), and the `max-width`, `margin-inline` and `padding` in `:is(.detail--waiting, .detail--resolved) .detail-body` (`1420-1425`). The comment above them (*"Waiting opens on the canvas…"*) goes too. Keep the `--canvas-grid` variable (`globals.css:33`, `97`), because `.rp-panel svg .gl` (`globals.css:3664`) on the report page uses it. If you keep `gap: 2rem` from that block, move it onto the new class so every state shares one gap. Every state must lay out the same way.
4. **The #1573 error page is a different page.** It has its own centred column (`globals.css:3540`: *"one centred column for a 404, a 500 and a 503"*). The ticket's *Other pages* edge keeps it as it is. *Every state … and an error page* means the task page's own failed-read states, which already render inside the layout's `detail-body`.

## Double lines: which rule stays, and where

Scope every selector below under the new class or under `.tcols`/`.tright`, which only the task page draws (`standing.tsx:1545`). Several of these classes are shared: `.ahead` is also used in `attempt-tab.tsx:212`, `.swhere` and `.sresolutions` share a rule with `.triage-band` at `globals.css:1295-1304`, and `.obs` has its own frame.

1. **Under the title.** `.swhere` has a top border (`globals.css:1302`), and `.sbody` has another (`globals.css:1331`, under *"The one neutral divider the design allows"*). Draw the one rule from a single owner that exists in every state: the top edge of `.tcols`, or the bottom of the title block. Then neither `.swhere--state` (`standing.tsx:1623`) nor its `.sbody` draws one. A state whose `.swhere--state` is empty should not be drawn at all (*"An empty panel is never drawn"*). This covers the waiting page's empty `swhere--state`, which only `.detail--waiting .swhere--quiet:not(:has(…))` (`globals.css:1468`) hides today, and only for the quiet variant. Prefer not rendering it in markup.
2. **The ticket panel.** `.topening` has `border-top` (`globals.css:1475-1478`). `.tcontext` has a border and a surface (`globals.css:1480-1486`) inside the `.sticket` panel (`globals.css:1222-1233`). Inside `.tright`, `.topening` loses its top rule and `.tcontext` loses its border and background. Keep `.tcontext-field + .tcontext-field`'s `--surface-2` divider (`1235`): the style doc allows inner dividers. Keep `.tcontext-more`'s top rule (`1490`): *The whole ticket ↓* is a closing row, and the style doc keeps that rule (`the-board-style.md:159-160`). This is CSS only; the markup at `standing.tsx:792-803` stays.
3. **Where it is.** `.obs` is framed (`globals.css:3513-3520`) inside the `.swhere--branch` panel (`standing.tsx:2239`). Remove `.obs`'s border, radius and background under `.tright` only. `globals.css:3538` already removes the sentence's rule in this case (*"The panel's own border divides the section"*). Keep that.
4. **The attempt.** `.record > .rbody` has a top border (`globals.css:2348`), and `.ahead` has its own `border-top` (`globals.css:3556`). The rbody's rule is the stepper's hairline (`2290`: *"The hairline under it is the body's"*), so it stays. Remove `.ahead`'s top border where `.ahead` is the first row of `.record .rbody`. Keep its bottom border.
5. **The full-height stripe.** `.standing` has `border-left: 2px solid var(--rule-2)` (`globals.css:1184-1189`), and `.onyou` and `.live` recolour it (`1190`, `1265`). Remove the border and padding on the task page in every state, not only through the waiting/resolved reset at `1426-1431`.
   - **This removes the running page's live pulse.** `.standing.live::before` (`globals.css:1273-1291`) draws the pulse over that border at `left: -2px`. The style doc's *"No block carries a full-height accent stripe"* covers it, so the pseudo-element goes as well and is not moved somewhere else. Moving the pulse is a design change this ticket does not make. If you think it is a loss, file a finding.

On the waiting page:

- `.sresolutions` loses its top rule (`globals.css:1302`; the cards are framed).
- The `clamp(1rem, 2.4vw, 1.75rem)` gap on `.standing` (`globals.css:1427`) goes. Panels sit 12px apart, which the style doc already sets (`the-board-style.md:158`), so `.standing`'s gap is not a second spacing.

Once the per-state rules at `globals.css:1420-1438` are gone, check the comment at `globals.css:1221`. It says `.tcols` exists to outrank the per-state rules, and some of those `.detail--waiting`/`--framed` `.sticket`/`.swhere` resets (`1440-1451`) may now strip a right-column panel that the `.tcols .tright` rules no longer have to fight. Read the computed borders on a waiting page; don't assume.

## What stays

- The 1000px stack (`globals.css:1217-1220`), which `task-page.test.tsx:1622` pins.
- `.tright`'s sticky position and its own scroll (`globals.css:1205-1215`).
- `minmax(0, 1fr)` on `.tcols` and `.sbody`, so the wider column can't bring back the sideways scroll recorded at `globals.css:1322-1327`, and step rows stay inside their card (#1740).

## Tests and checking

No unit test pins the 75rem, the 82rem or the grid: `rg '75rem|82rem|canvas-grid' apps/board/unit` matches nothing. `section-heading.test.ts:120` writes a `:is(.detail--waiting, .detail--resolved)` selector as a fixture string and does not read `globals.css`, so deleting those rules does not affect it.

A test that reads `globals.css` and holds two rules is worth adding, in the style of `task-page.test.tsx:1622`:

- no `.detail--waiting` rule sets `background-image`;
- the task page's class sets no `max-width` other than `none`.

The acceptance use cases are written on the existing seeds (`project`, `ticket`, `attempt`, `pr-history`), so running and queued pages are covered automatically. Waiting and landed pages can't be seeded yet: the operator checks those by eye against the style doc's two images, and this ticket doesn't wait for a seed. That leaves the 82rem cap as the trap for the automated cases: a running page that still has it fails the *title in line with the logo* case.

No directory under `e2e/seeds` changes.
