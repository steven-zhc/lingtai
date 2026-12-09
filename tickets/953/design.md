## Design note for #953: the-bar.md describes the bar that was built

> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

This is a prose-only change. All of the code already exists: #947 (`79e08ad2`), #949 (`f806de25`), #950 (`0f33714d`) and #952 (`6f4f27d0`). Read the shape off these files, not off the ticket's summary:

- **The bar** is `apps/board/src/app/bar.tsx`, one component on every page. `Lingtai` is a link home that carries `?project=` (`bar.tsx:32`). Then come the page's own items. `Report` is last, in `.topnav`, and gets `aria-current` on `/report` (`bar.tsx:37-45`). Its docstring: *"`Lingtai` on the left, which is the way home; the page's own items between; `Report` at the right."*
- **The footer** is `footer.tsx:56-107`. It holds today's meter and the two figures, `N landed` as plain text on `/` only (`:96-100`, *"Absent off `/`"*), the projections' currency, and the home as the last item (`:102-104`). *"It carries no links (#950): Report and Landed are reached from elsewhere"* (`:4-5`). The home prop is *"Required, so a footer cannot forget the home (#767, #947): the last item, where a wrong home is still seen"* (`:67`).
- **`/landed`** is reached from the Landed column's count, a pill button (`page.tsx:441-447`, `landedLink(only)`). Every column heading is plain text (`page.tsx:432`).
- **`/spend`** is gone: `apps/board/src/app/spend/` does not exist. Money is on `/report` (#947's report work, `639a74ab`). The pass limits are on the recipe page (`lib/board.ts:315`, *"so it sits on the recipe page (`lib/recipe.ts`) instead"*).

### The decision the ticket leaves implicit: Report and Lingtai are not objects in the count

The ticket's **Want** lists the bar as *Lingtai, the filter, health and Report*. That list leaves out the headline, which is still drawn. Do not copy it. The code names the counted objects as **filter, health, headline**, in that string: twice in `page.tsx` (`:84-86` and `:789-795`) and once in `projects.tsx:4`. `apps/board/unit/projects.test.tsx:24-42` holds the code to that set. No test reads the-bar.md (`git grep` for `design/the-bar` in `apps/board/unit` finds only a comment at `bar.test.ts:7`). So the doc can drift silently, and it has to name the same three objects in the same words.

The current shape to write:

- **The bar is a frame and a row.** The frame is the same on every page: `Lingtai` (home) at the left and `Report` at the right. The row is the page's own objects. On `/` those are the filter, health and the headline. *A chip is not free, and the row is the unit* still governs the row. Say plainly that the frame does not grow either: a second destination beside Report has to be argued here, the way a fourth object does.
- **Why Report is in the frame.** It is the operator's choice of 2026-11-06. The report is the one page a person goes to on purpose. Everything else is either glanced at (the bar, the footer) or reached from the thing it is about (a card opens its task, the Landed count opens `/landed`, a repository's row opens its recipe). A link to a page you visit on purpose is not a reading. That is why it is on the bar and not in the footer, which carries none.
- **Why the home moved to the footer.** Keep #767's reason: two homes were told apart by remembering which terminal was which, so the home is shown and never assumed. Then add #947's reason. Once `Lingtai` became the link home on every bar, the brand is a control. The home is a fact that never changes while the page is open, and that is the definition of a reading, so it goes where the reading is. It is the footer's last item, and the prop is required so no page can drop it.

### What to edit in the-bar.md

The ticket names `:8-41` and `:137-146`. **Done when** also requires that `/spend` appears nowhere in the file, and that reaches further. Do the whole file under one rule: a sentence that is false about today is rewritten in the present tense, and an argument that is still the reason for something is kept.

- `:1-6`: update the status line (revised 2026-11-06, #953). *"Eleven objects…"* is before-and-after: drop it, or fold it into the reasons section that follows.
- `:8-46`: rename the heading. It must not say *three objects*, because the frame is now part of the bar. Rewrite the list as frame, row (filter, health, headline) and footer, plus the three reasons above. The filter bullet already matches #948. Keep the health and headline bullets as they are. In the footer bullet, drop the links and add the home. *"The `report` link's argument below is kept"* goes, because there is no such link any more.
- `:48-97` (*Every one of them earned its place*, the amber section, *What a bar is for* and its table): keep these. They are the reasons. *"Eleven to four"* becomes the count that is true now. The table's `to a page` row can stay generic.
- `:99-135` (*The rule to keep*, *Which half of the row*, #216's `+`): *"the four that are left"* and *"the four are filter, reading, health, headline"* become the three objects, since the reading is in the footer. The `+` no longer exists (#948, *"offers no add a repository"*, `c996c94d`). Keep #216's argument, that an affordance inside an object is not a new object, and give it its living example: the per-repository `recipe` link inside the menu. Drop the story of the `+`. Nothing tests the old `+` wording against this file.
- `:137-147` (#767): rewrite as above. It now says the home sits in the footer, not in `.brand`. `apps/board/src/app/home.tsx` was deleted by #947, so remove the citation to it.
- `:149-157` (*What #141 and #142 changed under this*): this is history about two chips that are no longer on the bar. Delete it.
- `:159-168` (*What it looks like now*): redraw the line as it renders today, with no counts, no `+`, and `Report` at the right. For example: `◆ Lingtai │ [lingtai ▾]   ●  [1 waiting on you]   Report`. Add one footer line under it: `Today ▮▮▯ $26.15 + ~$22.03 of $200 · 65 landed · projections current · home ~/.lingtai`.
- `:170-191`: point the table's destinations at where they are now. Money goes to `/report`, and `rounds ×N` goes to `/recipe/<project>`. Keep *"A destination that is not built is a fact deleted"* and *"The claim is about the bar, and only the bar"* word for word: they are reasons. The `report` (`#689`) paragraph is superseded by the frame bullet, so delete it.

### The ticket's Edges sweep: which documents count

`git grep -n "/spend\|three objects" doc/` returns about 60 lines. Correct the documents that **state the current shape**, and leave the ones that **record a moment**:

- **Correct:** `doc/decisions/0110…md` §7 (`:169-173`, *"`/spend` shows the `spend` projection"*): `/report` shows it, and the limits are on the recipe page. Also `0110`'s `:238` and `:258` (*"`/spend`'s rows"*). In `doc/decisions/0123…md`, correct `:25-27` (Context, present tense about a deleted page; recast as the gap the report filled, with no file path) and `:256` (*"whose heading links to it"*: since #949 it is the count's pill button). In `doc/decisions/0118…md:846`, *"shows in `/spend`"* becomes the report. CLAUDE.md says ADRs from 0100 on are edited in place, so these are edits and not new files. Their `zh/` mirrors get the same sentences changed, because they are hand-kept and the English rules. Also correct `doc/design/1.0.md:238`, `doc/why.md:41`, `doc/rate-card.md:155`, `doc/operating.md:2033` and `:2359`, and the three `/spend` mentions in `doc/design/home-page.html` (`:333`, `:397`, `:454`). `scripts/` has no generator for that file, so edit it by hand.
- **Leave:** every numbered ticket note `doc/design/NNN.md` (each is the shape one ticket was given), `doc/experiments/**` (observations), and the mocks `board-navigation.html` and `queued-blocked.html`. The archive is out of scope.

### Checks

Run `pnpm fmt:check` and `pnpm lint`. Nothing here is code, so `pnpm typecheck` and `pnpm test` only need to stay green. Run `git grep -n "/spend" doc/design/the-bar.md` and expect no output. Also run `git grep -n -i "three objects\|four that are left" doc/design/the-bar.md`, which should find nothing that counts the bar's frame as objects.
