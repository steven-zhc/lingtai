# #972: step 3 and the menu row

> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

## Where it goes

- **Step 3 replaces `apps/board/src/app/setup/repository/added/page.tsx`.** Its header says "#972 replaces this". `setup-form.tsx:140` already redirects there with `?project=`, so step 2 does not change.
- **Split the page in two.** `page.tsx` does the reads. A new pure component beside it, such as `added/added-card.tsx`, takes plain props and draws every state.
  - Reason: `Projects`' docstring gives it (`projects.tsx:28-30`): "a reducer alone cannot catch a state that renders without the link". Next also restricts what a `page.tsx` may export.
  - Test the card with `renderToStaticMarkup`, as `apps/board/unit/projects.test.tsx:22-23` does.
- **The reads, in order:**
  1. `loadProject(name)` from `@lingtai/conductor/projects` (`packages/conductor/src/projects.ts:43`). It returns null both for no stream and for a project that is recorded but unconfigured (`isRegistered`, `packages/domain/src/project.ts:127`), so a stale link and a pending project give the same answer.
  2. `currentRecipe(state)` (`projects.ts:153`), the call `apps/board/src/lib/recipe.ts:458` makes.
  3. `queueOf` and `ticketSourceOf` from `@lingtai/recipe/settings` (`packages/recipe/src/settings.ts:430`, `:366`). `@lingtai/recipe`'s index does not export them.
- **Read kinds through `queueOf`, never `recipe.source.kinds`.** A `queue:` block is the other spelling of the same setting (`recipe.ts:960-967`).

## Decisions the ticket does not make

**The held label comes from the recipe, and `agent:hold` in the mock is sample data, like `chapter-garden`.**
- A new recipe holds nothing unless the person typed a label at step 2. `propose-setup.ts:71` says "A new recipe excludes no label", and `setup-answers.ts:176` writes `source.exclude` only when `heldBy` is non-empty.
- The filter reads that list (`packages/conductor/src/discover.ts:233`), so printing a literal "no `agent:hold`" is false on the default path.
- Render `queueOf(recipe).exclude` as labels. When it is empty, leave the clause out rather than naming a label nothing excludes.
- Doing the visual check with `agent:hold` entered at step 2 matches the mock.

**"Open the first ticket" shows only when `state.owner !== null` and `ticketSourceOf(recipe) === 'github'`.**
- The URL is `https://github.com/<owner>/<project>/issues/new`, each part encoded. `state.project` is the repo name (`onboard.ts:576`).
- The ticket says "no GitHub remote", but the test is the owner and the source, not the directory's `origin`. A local directory is always registered with `owner: null` (`onboard.ts:647`) and its tickets are `db` even with an `origin` on GitHub (`add-from-page.ts`, `localTicketsOf`). A link there would open an issue Lingtai never reads.
- The same is true of a GitHub target where `db` was chosen in step 2's ticket radio (`setup-form.tsx:260-270`).
- When hidden, the next-step sentence says tickets are Lingtai's own and names `lingtai ticket new` (`apps/cli/src/next-steps.ts:27-28`). Quote the project name as a shell word when it needs it (a directory name may hold a space). Say "ticket" there, not "issue".

**The mock's `doctor: all 29 passed` row becomes `registered`.** Doctor is out of scope.

**Draw the stepper, even though steps 1 and 2 have none.** The ticket's check is against `?v=3`, and retrofitting steps 1 and 2 is not this ticket. Keep the crumb as `repository`, the same as steps 1 and 2.

**CSS goes under `.wiz-` names.** `globals.css:3101` says why: "Scoped under .wiz: the mock's .seg collides with the spend meter's". The mock's `.dl` collides with the diff-line class at `globals.css:886`, so do not copy it.

## The states the card draws

| Read | Page |
|---|---|
| `project` missing or empty | Says nothing was added, links step 1 (today's sentence). |
| `loadProject` resolves null | Says this project is not registered, links step 1. |
| `loadProject` rejects | Says the log could not be read, with a reload. **It must not fall into the row above**, because "not registered" would be false. |
| Registered, `currentRecipe` throws (file edited or removed since) | Registered row and recipe path stay. The error replaces the "what Lingtai takes" sentence. No ticket link, as `next-steps.ts:13` puts it: "no ticket line is guessed". *Edit the recipe* stays, since the edit page needs only registration and the file text (`recipe/[project]/edit/page.tsx:19-21`), and it is how the fault gets fixed. |
| Registered, recipe read | The card as in the mock. |

Use `.catch` inside the page, as `read/page.tsx:69` does, so no read can throw the page.

The page only reads and is `force-dynamic`, so two tabs, a retry, a restart or a reload change nothing.

## The menu row

- Add one `<Link className="tab" href={where} title={why}>add a repository</Link>` after the `filters.map` inside `.menu.pm`. This is the row `c996c94d` deleted, minus its `add` class, which no rule styles any more.
- Use `where`/`why` from `projects.tsx:37-38`, not a literal `/setup/repository`. That is the ticket's trap.
- Update the docstring at `projects.tsx:7-9`. Keep the exact phrase `filter, health, headline` on line 5, because `projects.test.tsx` asserts it.
- Update `doc/design/the-bar.md:22-23`, which says "There is no *add a repository* in it".
- `projects.test.tsx:80-87` pins the opposite of this change and has to invert: the menu offers the link, and it follows `app`. Rewrite the header comment at lines 5-9 to match.
- `apps/board/unit/palette.test.tsx:43` asserts the ⌘K index has no such entry. Leave it, since this ticket is the menu only.

## Verification

Everything above is checked by the unit half: card states and menu rows through `renderToStaticMarkup`. The reads in `page.tsx` have no unit test, so keep it thin.

Which branch a real project takes is settled by the `ProjectConfigured` event on its stream: `owner` for the ticket link, `configHash` for registered (`onboard.ts:573-585`). This note was written without reading the log.

The card imports no server module, so a client-graph problem is not something this adds. The one check that would see one is `apps/release/integration/build.test.ts`, which is out of reach inside a pass.
