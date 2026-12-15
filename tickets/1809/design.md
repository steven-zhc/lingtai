# Design note: #1809, the nine steps and the router on the concepts page

This is a documentation change to three files: `doc/img/concepts.svg`, `doc/concepts.md` and `doc/zh/concepts.md`. No code changes. Three things in this repository are easy to break without noticing, and the ticket does not mention them. Each is covered below.

## 1. The Chinese page goes stale as soon as the English page changes

`doc/zh/concepts.md:1-4` has front matter like this:

```
source: doc/concepts.md
blob: ce5273eddbbe1630f6d2014b7c908a458a8c7ff7
```

`translationOf` (`apps/site/src/lib/docs.ts:856`) compares that value with the git blob of the English file: `current: gitBlob(await read(file)) === parsed.blob`. When the two differ, the site shows the Chinese page with a "behind" notice (`docs.ts:896`, `notice: translation.current ? 'none' : 'behind'`). No unit test catches this, so it fails silently.

**Fix:** finish editing `doc/concepts.md` first. As the very last edit, set the Chinese file's `blob:` to the output of `git hash-object doc/concepts.md`. Any later change to the English file means doing this again.

## 2. The English page has a word budget and fixed headings

`apps/site/unit/docs.test.ts:174-184` checks two things:

- The prose of `doc/concepts.md` must stay between 600 and 800 words (`// #1376 §2`).
- The level-2 headings must be exactly `['One ticket, start to finish', 'Two ways to go back', 'How a ticket ends', 'Next']`.

So the router's own line goes in as a sentence or paragraph under the table, not as a new `##` heading, and the rewrites should replace words rather than add them. Check the count with `pnpm test` before committing. The same file at `:551-553` requires the page to keep the reference `(img/concepts.svg)` and the SVG to contain `<svg`. Keep the filename.

## 3. The table and the sentences around it

The `<!-- site: keytable -->` table (`doc/concepts.md:21-32`, `doc/zh/concepts.md:25-36`) loses only its `proposed` row. The other nine rows stay in step order: `review`, then `merge`. Directly under the table, add one line that is not part of the table and gives the router no number. Something like:

> Between the steps sits the router, `proposed`: …

Reuse the meaning of the old row: *land it, send it back, or wait for you*.

Then fix these sentences:

- **`:18`** (English) and **`:22`** (Chinese) already describe `proposed` as deciding where a ticket goes next. They do not call it a step, so they can stay. Only add "the router" if a nearby sentence needs it.
- **`:34`** (English) and **`:38`** (Chinese) say *"the only step that decides"* / *"这是唯一做决定的步骤"*. Rewrite both so they say router, not step.
- **The alt text**, `:14` (English) and `:18` (Chinese): say nine steps and a router drawn under them. The current wording lists the arrivals as *setup refused, red, findings, merge refused*. The new drawing adds `design` *asked* and `implement` *asked · did not finish*. List the arrivals in the new drawing's words.

## 4. The SVG

Several parts of the SVG still say "ten" and need changing:

- the visible heading (`concepts.svg:15`)
- the `<title>` (`:2`)
- the `<desc>` (`:3`), which also names `proposed` in the step list

The `<desc>` is what a screen reader announces when the file is opened directly at `/img/docs/concepts.svg` (`docs.ts:551` sends every `img/*.svg` there). Rewrite it to match the new drawing, in English.

What to keep and what to add:

- **Keep as is:** the `<style>` block, the `:root` / `prefers-color-scheme` variables and the `#arrow` marker (`:4-12`).
- **Reuse the existing classes:**
  - `.arrow` for the thin grey arrows into the router
  - `.back` for the teal arrows (*go on*, *back*, *re-check*, and *every review*)
  - `.again` for the amber dashed arrow round the left
  - `.hold` / `.wrn` for the *waiting on you* box
- **Draw `.accent` only on the router band**, not on any step box. Today step 8 `proposed` carries it (`:25`).
- **New CSS classes are fine** if they only use the existing `var(--…)` values.
- **Text size:** the smallest text today is `.step` at 10px. Nothing new goes below that.

The diagram gets taller: the router band, arrows that go down and come back up, the three-tier panel, the *waiting on you* box and a legend. Grow the `viewBox` height rather than squeezing the layout.

Nine boxes at today's spacing (76px wide, 84px apart, starting at x=16) end at x≈764 in an 864px-wide viewBox. That leaves room on the right for the *waiting on you* box. Keep the width, so the diagram's scale in the column does not change.

**The three-tier panel** (`:45-70`) moves under the router band with its words unchanged. Its third box, *3 · Waiting on you*, overlaps with the mock's separate amber *waiting on you* box (*answer · approve · start over*). Draw both: the mock asks for the amber box, and the ticket says the panel "stays … do not drop it".

The old two-line legend at `:73-74` is replaced by the mock's three-part legend line.

## Checks

- **Anchors:** `grep -rn 'concepts.md#' doc` finds nothing. The only hit anywhere is a synthetic `#a` in `apps/site/unit/translation.test.ts:80`. No anchor in the page needs preserving.
- **Done-when check list:** run `pnpm fmt:check` (oxfmt reformats the markdown tables), `pnpm typecheck` and `HOME=/nonexistent pnpm test`. Then open `doc/img/concepts.svg` directly in a browser, once with the system set to light and once to dark, and compare it with the ticket's description.
- **No browser cases:** per the recorded answer, there are none for the SVG, because only the site serves `/img/docs/…` (`apps/site/src/app/img/docs/[name]/route.ts`).
- **What stays unchecked until after the merge:** the Next build (`apps/release/integration/build.test.ts`). It has nothing new to catch here, since no TypeScript changes. The unit-level stand-in is `docs.test.ts:546-553`: the page is published, links the SVG, and the SVG parses as `<svg`.

## ADRs

This follows ADR 0103 §1 as amended in `93f9a0fef`: *"A person is shown the nine numbered 1–9 and the router with no number, drawn apart from the line"*. It contradicts no accepted ADR. `Step` keeps its ten values, and no file under `doc/decisions/` is touched.
