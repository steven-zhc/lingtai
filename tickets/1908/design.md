The ticket covers most of this change, but three things it leaves open would lead to different builds: where Django goes, how the 600–800 words get checked, and what the screenshots must be named. Those are decided below, with the smaller points after them.

**Django goes in one project block, in the run section.** Blocks work since #1890 (`<!-- site: project -->` … `<!-- /site: project -->`, `doc/seeds.md:11,61` is the model). The rules are in `apps/site/src/app/docs/document.tsx:242-300`:
- The markers must "stand at the top level of the page".
- A block needs exactly one `**Express**` label and then one `**Django**` label, each with something under it.
- No shell or way tabs inside it.

The Express half has the `seeds.log` excerpt from `verify/0-1/` and the copy-list screenshot. The Django half has the same moment from `django-pass-f98872cd/verify/` (the `reset`, the ORM seeds, one book made and two `skipped (taken)`). Every other paragraph is Express prose, outside any block. Part 7, *Django, for contrast*, is a short prose paragraph after *What landed*; it does not get a second block. A malformed block "throws, which fails the static export by name". `apps/site/unit/project-tabs.test.tsx` renders every doc page (`b09fc3a67`, *"every doc page is drawn in the test"*), so `pnpm test` catches it and you don't need the Next build.

**The word count needs its own test, so add one.** *By the site's count* means `proseOf` (`apps/site/unit/docs.test.ts:125`), and only a per-chapter `describe` applies it; nothing checks a page that has none. Add `describe('one-ticket is chapter 11, …')` between the seeds block and the safety block (`docs.test.ts:245`, `:298`), copying the seeds one (`:246-265`):
- `proseOf` is between 600 and 800 (`// #1908`).
- The H2 list is pinned and ends in `Next`.
- It links `(acceptance.md)`, `(seeds.md)` and `(safety.md)`.
- `not.toContain` for `# Example cases`, `projection`, `conductor lock`, `attempt stream`, and `/\bseq\b/`.

That test is how the "No quoted `cases.md` shows `# Example cases`, and no Lingtai-internal word" box gets checked. `attempts` is not on the banned list: the book already uses it (`doc/concepts.md` 13×, `doc/seeds.md:110` *"The attempt goes on"*), so *three attempts, $3.79* can stay.

**Image names must match `^[a-z0-9-]+\.png$`.** `apps/site/src/lib/doc-images.ts:9` gives any other name no type, *"so the route neither exports nor serves it"*. That means lower case, hyphens and `.png` only, for example `doc/img/one-ticket-copy-list.png` and `doc/img/one-ticket-copy-list-django.png`. If an Allure attachment is not a PNG, convert it before naming it. List the final names in the PR body for `pnpm images:upload` (`package.json:25`).

**Don't show a hand `verify run`.** The ticket allows one only after running it to confirm the exit code, and re-running the tickets is out of scope. Quote `seeds.log` and the screenshot instead, and no exit code needs checking.

**Next links.** `doc/seeds.md`'s `## Next` becomes `[One ticket](one-ticket.md)`. The `(safety.md)` link the seeds test needs (`docs.test.ts:263`) survives in the sandbox sentence just above it (*"Seeds run in the sandbox, which [Safety](safety.md) describes"*). The new page's `## Next` is `[Safety](safety.md)`.

**Number edits the ticket doesn't list:**
- `docs.ts`, the `PUBLIC_SLUGS` comment (around `:69`): add "`one-ticket` is chapter 11, one LocalLibrary ticket from its use cases to the landing (#1908)". Leave *"`solo` (chapter 11)"* as it is; it is history, not a current number.
- `docs.ts`, the `BOOK` doc comment (around `:150`): *"plus chapters 9 and 10, `acceptance` (#1764) and `seeds` (#1765)"* also names `one-ticket` (#1908).
- `docs.ts:218`: *"twelve chapters"* becomes *"thirteen chapters"*.
- `docs.test.ts`: the safety and agents `describe` titles move to 12 and 13, and the neighbour checks move to `seeds` → `one-ticket`, `one-ticket` → `safety`, and `safety`'s previous is `one-ticket`. Find them by name; the ticket's line numbers have drifted by a few.

No seed changes, so this note has no frontmatter. The gates are `pnpm lint`, `pnpm typecheck` and `pnpm test`. Nothing here depends on `pnpm test:integration`.
