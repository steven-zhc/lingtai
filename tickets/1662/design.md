## Design: one English dictionary for the front page (#1662)

### Where it goes

- **The file is `apps/site/src/lib/home-copy.ts`**, the path in the ticket's Want. The Done-when line says `src/app/home-copy.ts`, which is a slip. `prose()` reads `../src/lib/home-copy.ts`.
- **It stays `.ts`.** That means no JSX in it, and the next point decides how markup is written.
- **It exports a `HomeCopy` type and `HOME_COPY = { en }`.** It must not be `'use client'` and must import nothing from a `'use client'` file. `books-section.test.tsx:148` fails `books-section.tsx` if it *"imports no value from a "use client" file"* is broken.

### Decision: what a dictionary value may be

Six front-page components are client components: `copy-command.tsx`, `film.tsx`, `failure-paths-stage.tsx`, `replay-receipt.tsx`, `route-arrow.tsx` and `shots.tsx` each start with `'use client'`. `HomePage` (`page.tsx:64`) is a server component that passes props into them. A function cannot cross that boundary.

Nothing in the unit half would catch a function crossing it:
- `renderToStaticMarkup` has no server/client boundary.
- `tsc` does not check it.
- Only the Next build would, in `apps/release/integration/build.test.ts`. That is the integration half, which runs after the merge, and CLAUDE.md says #230 is what that looks like when it is caught late.

So the ticket's "small function or fragment returning JSX" is narrowed as follows:

- **Plain text** is a string, or an array or object of strings.
  - Write the characters themselves: `—`, `·`, `’`, `'`.
  - Do not write entities. `&apos;` and `'` both render as `&#x27;`.
- **A sentence with markup inside it** (`<b>`, `<code>`, `<em>`, a link, the accent `<span>` at `page.tsx:189`) is an array of parts. A part is either a string or `{ b }`, `{ code }`, `{ em }`, `{ accent }`, or `{ link }`, each holding a string.
  - One small hook-free renderer in a server-safe module turns parts into elements.
  - **`href`s, ids and class names stay in the component.** The dictionary holds words only. This keeps `page.test.tsx:160-163`'s link check reading `page.tsx`, and lets the test dictionary below replace every leaf string blindly.
- **A function** is allowed only where a server component uses it, and it returns a string. Examples are the books section's `times(n)` (`books-section.tsx:57`) and `span`/`Big`'s `min`/`h` units (`:23-53`).
- **Code terms stay in the component.** `main`, `lingtai init`, `--mode solo` and `sandbox` all sit in a `<code>` in `page.tsx`. The dictionary holds the words around them.

### Decision: an English default wherever a test calls a component bare

These tests call components without passing a dictionary:
- `page.test.tsx` renders `<HomePage books={null} />` throughout.
- `page.test.tsx:325` calls `receiptAt(n)` and `:367-369` expects `'03:20, on its own'`, `'3 problems · 0 needed you'` and `'✓ Landed'`.
- `page.test.tsx:446` expects `SHOTS.map((s) => s.caption)` to be the English captions.
- `failure-paths.test.tsx:93` calls `FailurePaths()` with no argument at all.

So:
- `HomePage({ books, copy = HOME_COPY.en })`.
- `receiptAt(step, copy = HOME_COPY.en.<receipt>)`.
- `FailurePaths(props = { copy: HOME_COPY.en.<failurePaths> })`.
- `SHOTS` (`shots-list.ts:2`) stays exported, with its `tab` and `caption` read from `HOME_COPY.en`.
- `page.tsx:97` builds the shots from `copy`, not from `SHOTS`.

A default is safe. If a component somewhere down the tree is not handed `copy`, it falls back to English, and the `「key」` test reports it by text.

### The script-built strings

`renderToStaticMarkup` never runs an effect. So two things are invisible to both the before/after snapshot and the `「key」` render:
- The text `failure-paths-stage.tsx` writes at run time: `LANE_NAME`/`LANE_SUB` at `:763-768`, `:981`, `:1424`, `:1429`, `:1439`. Sweep the rest of the file too; these are the ones found.
- `copy-command.tsx:53`, `'Copied to clipboard'`.

Two constraints on the stage:
- **The stage takes its words as a second prop** beside `items`. It must not import the dictionary: `failure-paths.test.tsx:155-160` holds its imports to exactly `['react']`.
- **Its `items` keep their `key`s** for `failure-paths.test.tsx:93`.

**The unit-level check that stands in for a browser** is a source scan. Read `failure-paths-stage.tsx` and `copy-command.tsx` with comments removed, and fail on any quoted literal that is a capitalised word or two letter-words separated by a space. Exclude class and attribute tokens. List every hit by its text, the same way the `「key」` test lists its leftovers. No test in either half runs this script in a browser, so this scan is the only check there is.

### The before/after snapshot: order and determinism

- **Vitest writes a missing snapshot and passes**, unless `CI` is set. The snapshot therefore has to be taken from the code as it is now:
  1. First commit: the test and `toMatchFileSnapshot(...)` output, on an untouched `page.tsx`.
  2. Then the refactor.
  3. Never run `-u` after step 1.
  The reviewer checks that `git diff <first commit>..HEAD -- <snapshot file>` is empty.
- **Normalise the shot image URLs before comparing.** `docImageSrc` checks the disk: `existsSync` at `docs.ts:529`, and `:551` returns the R2 URL when the file is absent. The `shot-*.png` files are gitignored rasters, so a machine that has them renders `/img/docs/shot-…` and CI renders R2. Without normalising, a snapshot taken on the agent's machine goes red in `check.yml`. Replace both forms with a placeholder: they are data.
- **Render with `parseBooks(structuredClone(BOOKS_FILE_FIXTURE))`**, as `page.test.tsx:69` does, so the books section is inside the snapshot.
- **Match JSX's whitespace rules when copying multi-line text into a string.** JSX joins line breaks plus indentation into one space and drops them next to a tag. For example, `page.tsx:76-77` becomes `"… whether it lands — and every ticket ends in a receipt you can check."`. The snapshot is the judge here, not reading the diff.
- **Comment markers are outside this check.** `renderToStaticMarkup` does not emit the `<!-- -->` that Next's own render puts between adjacent text nodes. Splitting one text node in two can therefore change the served HTML's comments without changing the snapshot or any visible character. That is accepted.

### The `「key」` test

- **Generate the test dictionary by walking `HOME_COPY.en`**, not by writing it out:
  - every leaf string becomes `「path.to.key」`;
  - every function becomes `() => '「path」'`;
  - arrays keep their lengths (FAQ, ledger rows, prompts, steps).
  A hand-written copy would drift from the real one.
- **Inspect the attributes too.** The ticket moves `aria-label`s and `alt`s, so check the values of `alt`, `aria-label` and `title`, not only text nodes.
- **Exclude:**
  - `<header class="bar">` and `<footer class="foot">` (`chrome.tsx:43`, `:70`), because they are #1660's chrome;
  - `<code>` and `.command` contents;
  - data taken from the sources themselves, never a typed list of sentences: the books fixture's titles, and the receipt's and mock issue's ticket title *Add a reading-time badge* (`replay-receipt.tsx:146`, `page.tsx:238`).
  - Do **not** exclude `<pre>`. `page.tsx:160` is copy inside one.

### `prose()` and the source tests

- **`prose()` returns `page.tsx` first, then `home-copy.ts`.** At `page.test.tsx:61` it searches `above(prose())`, which cuts at `'The work, in the open'`. That kicker now lives only in the dictionary's books section (it is `books-section.tsx:155` today). With `page.tsx` first, the page's whole source plus every section before books is still checked for `\blogs?\b`. Put the dictionary first and `page.tsx` is never checked.
- **Order sections as the page renders them** (`page.tsx:70-585`): hero, shots, film, replay with its receipt, sandbox, the question and ledger with its prompts, failure paths, Solo/Team, FAQ with the failure table, books, setup, edges. Then the Open Graph text and the snapshot-board text, which are not on the page. This keeps `:76-91` and `:469-473` honest, and keeps the books kicker as the first string of its section.
- **Use `/** */` comments in `home-copy.ts`, never `//`.** `prose()` strips only block comments (`page.test.tsx:22`). A `//` comment above the books section that mentions a log fails `:62`.
- **Keep two strings whole.** `'For Claude Code, Codex and Copilot'` and `'Claude Code · Codex · Copilot alone'` must each be one literal in the dictionary, because `:250-251` looks for them whole.

### Words that are not on the page today

- **`NoSnapshot`** (`snapshot-board.tsx:202`) has no caller. A search finds it only in its own file and a comment in `unit/snapshot.test.ts:109`. Move its sentence as the ticket asks, but neither render check sees it.
- **`layout.tsx`'s title and description** stay where they are. They apply to every page, and `page.test.tsx:257-259` reads them from that file.
- **The Open Graph route** (`opengraph-image.tsx`) has no props, so it imports `HOME_COPY.en` directly. That covers `alt` (`:12`), the wordmark (`:40`), the kicker (`:43`) and the slogan (`:45`).
  - Its kicker is `FOR CLAUDE CODE AND CODEX`, which is not the hero's uppercased: no Copilot. Give it its own key; do not derive it from the hero's.
  - `lingtai.hczhang.com` (`:48`) is data.

### Edges and ADRs

- **Restarts, two passes, pause, stale page, retry, null:** none apply; this is a static page.
- **No ADR is contradicted.** 0112 §20 (`doc/decisions/0112-the-site-projects-the-repository.md:132`) says *"The slogan and the front page's hero intro are not chapters and are not edited under this rule"*. Moving them unchanged is consistent with that.
- **§22**, which the ticket cites, is not in this worktree's copy of 0112. The file stops at §21. Nothing here depends on it.
