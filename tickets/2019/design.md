The script writes nothing, so what the ticket asks for is only safe if the script is pure: the tests must import it, not start it, and only the two page texts are hand-authored.

## Where it goes

- **`evals/pages/make.ts`** holds the two page texts and the small command. `evals/tsconfig.json` includes `*/*.ts`, so `tsc` checks it. It is not an eval: `listEvals` counts only a folder with an `entry.ts` (`apps/cli/src/evals/run.ts:100` — *"each folder of `evalsDir` that has an `entry.ts`"*). Give `evals/pages/` no `entry.ts`.
- **`evals/pages/unit/*.test.ts`** holds the new unit tests. The unit project picks them up through `'evals/{unit,*/unit}/**/*.test.ts'` (`vitest.config.ts:82`), and `tsc` through `"*/unit"` (`evals/tsconfig.json`).
- **Four case folders**, `evals/layout/cases/{align,space}/<name>/{case.json,page.html}`. Each `page.html` is the script's stdout, redirected to the file unchanged.
- **`apps/cli/unit/evals-layout-cases.test.ts`** and **`apps/cli/integration/evals-layout.test.ts:32`** (`'对 20 / 共 20'` → 24; also fix the "twenty" in its doc comment, line 2). Change the integration file but do not run it.

## The script: pure functions, and the process only at the edge

Starting `node` from a test is an OS process, so that test would be integration (0060 §1, restated in CLAUDE.md: *"a spawned `node` is still a process"*). The *exits 2* test therefore has to be a unit test of a function. The shape:

```ts
export const loans = (): string => …
export const branches = (): string => …
export const PAGES = { loans, branches } as const
export function main(args: readonly string[]): { code: 0 | 2; out: string; err: string }
if (import.meta.main) { const r = main(process.argv.slice(2)); process.stdout.write(r.out); process.stderr.write(r.err); process.exitCode = r.code }
```

`apps/release/src/decisions-changed.ts:57` and `apps/cli/src/cli-diff.ts:119` use the same `import.meta.main` pattern. Use `process.exitCode`, not `process.exit()`, so stdout is flushed before the process ends. Be strict about the arguments: no name, an unknown name, or more than one name returns code 2 and an `err` that lists `loans` and `branches`.

`make.ts` imports nothing. Node 26 runs it unbuilt only because `tsconfig.base.json` has `erasableSyntaxOnly`, so it cannot use an enum or parameter properties. The effect ratchet does not apply: its `PACKAGES` (`packages/domain/unit/effect-ratchet.test.ts:52`) names no `evals/` path. Nothing here needs `async` anyway.

## Same bytes on every machine

The *Date/Math.random throw* test catches a clock or random source. It does not catch output that changes with the machine, and that is the real trap:

- **Dates** are literal strings or plain arithmetic over fixed arrays. Never `new Date(…)`, even with fixed arguments; never `toLocale*`, `Intl`, or `localeCompare`. All of them depend on ICU or the time zone.
- **Variety** across 70 rows comes from modular indexing over fixed lists of titles, members and copy numbers. Do not write a seeded PRNG; it makes "which row is Jon Marsh's" something you compute rather than read.
- Use LF only, end the text with one `\n`, and build it with `join('\n')` of lines rather than a template literal whose indentation depends on formatting. `oxfmt` reformats `make.ts` (`package.json:12` covers `evals/**/*.ts`), and a template literal would let that change the output.

In the tests, stub `Date` with `vi.stubGlobal('Date', class { constructor() { throw … } static now() { throw … } })` and spy `Math.random` to throw. Call each page function twice and compare.

## The labels are matched by prefix, so the pages must be built around that

`refsIn` (`evals/layout/grader.ts:40-50`) picks a label's element by `l.text.startsWith(prefix)` over the snapshot lines. A label without `#N` must match exactly once; `#N` means the Nth match in document order. So:

- **One `heading "Loans"` on the loans page.** Give the table its name some other way (`aria-label` or a `<caption>`), not a second heading called Loans. `heading "Loans overdue"` would not match, because the label includes the closing quote.
- **`button "Renew" #50` and `button "Return" #50`** need exactly 70 buttons of each name, one per row, with no other Renew or Return anywhere on the page (no header "Renew" button).
- **`button "Edit" #3`** is the third Edit in document order: 18 Edits, panels in the order Old Mill, North Quay, …, groups in the order Hours, Staff, Notices. Adding one extra Edit anywhere before it makes the case wrong.
- **`group "Opening hours" #2`** needs `role="group"` named by its heading. The heading and the table inside it are both named "Opening hours", but they are other roles (`heading` and `table`), so the `group` prefix never counts them. **`region "North Quay"`** needs a `<section>` with an accessible name (`aria-labelledby` its heading); a section with no name is not a region. `heading "Old Mill"` does not match `heading "Old Mill Lane"`, because the quote is part of the label.
- **The absent check** (`grader.ts:53`) looks for lines starting with `link "The Salt Rose"`. The unit test asks for more: `Rose` appears nowhere in the raw HTML.

**The solid background is what makes `hours-of-one-branch` pass.** Without one, the group's contents are measured instead of its box (`packages/verify/src/playwright.ts:154-170`: `draws` is true only for a background, image or border). Those contents are a heading plus a narrower, left-aligned table, so the space would come out unequal. Put the background on the group element itself and keep the colour opaque (`draws` treats `transparent` and zero-alpha `rgba` as clear). Write it where a text test can find it, such as an inline `style` on the group or a single class rule.

The **3 px** drop of "Return" in row 50 only (`position:relative;top:3px` on that one button) is above the 2 px that `off-top-2px` already fails on.

Aim for about 11 snapshot lines per loans row (row, four cells, link, two buttons) and about 60 per branch panel, which gives roughly the ticket's 800 and 380. No unit test can count Chromium's lines, so do not write one that pretends to.

## Tests, and where each claim is held

- **`evals/pages/unit/make.test.ts`**: the determinism test under throwing `Date` and `Math.random`; `main([])`, `main(['nope'])` and `main(['loans', 'x'])` each return code 2 with both names in `err`; `main(['loans']).out === loans()`.
- **`evals/pages/unit/pages.test.ts`** reads **both saved copies** of each page from the case folders, in a loop over the two folder names: the Done-when checks for loans and branches, as text over the HTML. Do **not** compare a saved page with `loans()` or `branches()`: the ticket's first edge says later script changes must not turn old cases red.
- **`apps/cli/unit/evals-layout-cases.test.ts`**:
  - four `PAGE_SHA256` rows, where the two loans copies share one hash and the two branches copies share another (that equality is the test that they are copies);
  - four `TABLE` rows carrying the ticket's steps and `why` word for word;
  - 24 read, align 19, space 5, fail 12, heldOut 8;
  - `'align/absent-among-near-names'` in `MISSING`;
  - the `it(...)` titles and the "twenty" doc comments updated.

  The existing *loads nothing*, *one sentence*, *names every label* and *missing name* checks then apply to the new pages unchanged. No old row, hash or page changes.
- **The byte-for-byte claim in the PR** is checked once by hand (`node evals/pages/make.ts loans | cmp - evals/layout/cases/align/row-by-title-and-member/page.html`, and the same for the other three) and then held by the hashes. Say in the PR that this is how it was checked.

`pnpm evals --dry layout` is the only check that the labels are true as Chromium draws them, and it needs a browser. It is the owner's, after the merge, as the ticket says. Before the merge, the prefix rules above, checked as text, stand in for it.
