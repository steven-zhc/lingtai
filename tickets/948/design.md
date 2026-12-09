# Design note — #948: one row per repository in the project menu

> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

## Where it goes

Everything stays inside `Projects` in `apps/board/src/app/projects.tsx`. The empty-board branch (`:47-53`) does not change. It is still the only reader of `where` and `why` (`:37-38`). Keep the `app` prop for that branch: page.tsx and `projects.test.tsx:128-132` (#713) still pin `app={hasGitHubAuth()}`.

## Markup

Build the menu from the mock in `doc/design/board-navigation.html`, inside `.menu pm`:

- When there are two or more repositories, the first entry is a lone `<Link className="tab">` that says `all projects`. Today it says `all` (`projects.tsx:75`).
- Then each repository gets one row:

  ```
  <div className="prow[ on]"><Link className="tab pname" href="/?project=…">name</Link><Link className="tab rcp" href="/recipe/…" title="what <p>'s recipe says today">recipe</Link></div>
  ```

- Port the CSS for `.prow`, `.prow.on`, `.prow .pname`, `.prow .rcp` and `.menu.pm` from the mock's `<style>` block into `globals.css` beside `.filter .menu` (`globals.css:245`). Do not port `.prow.ill`; it is the mock's own "(illustrative)" marker.

## The decision: highlight and `aria-current` follow different things

The ticket asks for two things that point different ways:
- "the row in view is highlighted"
- "the row matching `only` carries `aria-current`"

They differ with one repository. There `only` is `undefined`, but `inView` is that repository (`:42`). Today's test also says a one-project board has no `aria-current` (`projects.test.tsx:211`).

So:
- **`.on` goes on the `.prow` whose name is `inView`.** With one repository, that single row is highlighted, as in the mock.
- **`aria-current="page"` goes on the `.pname` link when `only === p`.** It marks the link whose own href is the page you are on. It does not go on the row and not on the `rcp` link.
- **On `all`, `aria-current` stays on the `all projects` link**, as today (`:74`).

## Recipe on `all`

Every row now has its own `recipe` link, so `all` shows them too. Three things argue against this and have to be rewritten, because this ticket reverses them:
- `projects.tsx:89-91`: "On `all` there is no single recipe."
- `projects.test.tsx:66-71`: "One control and not one per project".
- `projects.test.tsx:86-91`: *offers nothing on all*.

These links sit inside the menu, not on the bar row, so the-bar.md's one-chip-per-project argument does not apply to them.

## What else the removal touches

These tests and comments break or go stale when the `add` link goes. Rewrite each to the new claim; do not delete them silently.

- **`projects.test.tsx`:**
  - The `adding a repository from the board` block (`:33-54`) and `links add to the App-dependent target in every state` (`:232-241`) become one claim: with one or more repositories, the menu has no `/setup/` href for either value of `app`.
  - The empty-board cases (`:57-63`, `:105-110`, `:199-204`) stay as they are. They are the Watch-out row.
  - `sends a board with projects to step 0` (`:117-122`) is replaced by the claim above.
  - `is a tab and not a reading` (`:187-192`) asserts `class="tab add"`. Assert `class="tab pname"` and `class="tab rcp"` instead.
  - Rewrite the `ascending(order(…))` cases (`:206-230`) to: `/`, then `/?project=a`, `/recipe/a`, `/?project=b`, `/recipe/b`.
  - Rewrite the file's docstring (`:1-22`). It argues for the `+`.
- **`bar.test.ts:269-283`** lists `'add'` among the bar's classes. Replace it with `prow` and `rcp`. The amber guard (`:251-265`) then covers the new classes. `.prow.on` uses `--accent-soft`, not amber, so the guard stays green. Keep it that way.
- **`globals.css:257-259`**: delete `.filter .add` and its comment. Rewrite the comment at `:233-236` ("`recipe` and *add a repository* in a menu").
- **`projects.tsx:1-13` docstring**: rewrite it as the rows and their recipes. It must still contain the exact phrase `filter, health, headline`, because `projects.test.tsx:182` reads it.
- **`search.ts:80-84`**: delete the entry. `app` then has no reader in `buildIndex`:
  - Remove it from the signature (`:69`, `:72`).
  - Remove it from both calls in `api/search/route.ts:26,44`, and drop the `hasGitHubAuth()` call at `:22` if nothing else uses it. An unused destructured parameter is what `pnpm lint` will flag.
  - In `palette.test.tsx`: `:44-49` becomes "no entry is labelled add a repository", and drop `app:` from every `buildIndex` call.
  - The `EXCLUDED` reasons at `palette.test.tsx:150-151` ("the target of add a repository") must stay as keys: the routes still exist, and `:166` fails on an unlisted route. Reword them to say the empty board's link and the wizard reach these pages, and the palette does not.
- **`doc/design/the-bar.md:17-18` and `:180-182`** describe the old menu: recipe for the project in view only, absent on `all`, plus *add a repository*. Edit them to say one row per repository, each with its recipe, and no add. This is a design note, not an ADR, so an edit is correct. No ADR in `doc/decisions/` mentions the menu's add entry.

## Verification

All of this is unit-level: `renderToStaticMarkup` over `Projects`, and `buildIndex` called on its own. None of it needs the integration suite.

The ticket's eye-check against `?v=c` is the only check of the layout: the name on the left and `recipe` at the right on the same row. No test can make that check.
