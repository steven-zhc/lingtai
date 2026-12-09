# #1663: shape

## Where it goes

- **`apps/site/src/lib/home-copy.ts`**: add `const zh: HomeCopy = { … }` and export `HOME_COPY = { en, zh }`. The export is at `home-copy.ts:571`. Typing `zh` as `HomeCopy` (`= typeof en`, `:569`) makes `tsc` catch a key that is missing or extra. It does not catch a list of the wrong length, so the test below does that.
- **`apps/site/src/app/(zh)/zh/page.tsx:12`**: pass `copy={HOME_COPY.zh}`. Today it passes nothing, so it gets the default `HOME_COPY.en` (`home.tsx:25`).
- **`apps/site/src/app/home.tsx`**:
  - Render the two new hero keys.
  - Split the title on `\n`.
  - Drop the `LangNotice`, but keep its wrapper (see below).
- **`apps/site/src/app/home.css`**: add rules that apply only to Chinese (see Layout).
- **`apps/site/unit/zh.test.tsx`**: the test at `:105` asserts `本页尚未翻译` on `/zh/`. It flips to assert the line is absent.

## Decisions the ticket leaves open

**1. Two null keys need a wider type.** `HomeCopy` is inferred from `en`. A bare `source: null` in `en` gives that key the type `null`, and then the Chinese string will not fit. So write `source: null as string | null` and `subtitle: null as string | null` in `en.hero`.

`keyed()` in `unit/home-copy.test.tsx:28` passes `null` through. The English test dictionary therefore renders neither key, and the existing tests stay as they are.

Render each key only when it is not `null`:
- `<p className="hero-source"><cite>{…}</cite></p>`
- `<p className="hero-subtitle">{…}</p>`

Put them in that order, between the `<h1>` (`home.tsx:39`) and the lede (`:40`).

**2. The slogan's line break goes in the string, not in a new shape.** `hero.title` stays a `string`. The Chinese value is `'经始灵台，经之营之。\n庶民攻之，不日成之。'`, and the `<h1>` renders `title.split('\n')` with a `<br />` between the parts.

Why not a list: `unit/home-copy.test.tsx:93` asserts `toContain('「hero.title」')`, and a list would make that key `hero.title.0`. With the `\n` approach, the English title has no newline, so it renders as the same single text node. Lines 32–33 of `unit/home-render.snap.html` are unchanged.

**3. Remove the notice, keep its wrapper.** `home.tsx:31-33` wraps `LangNotice` in a `<div className="wrap">`. On `/`, `LangNotice` returns `null` (`chrome.tsx:118`), so the snapshot holds an empty `<div class="wrap">` at `home-render.snap.html:32`. Removing the div changes `/` and turns the #1662 snapshot red.

So delete only the `<LangNotice …/>` line and its import. Replace the comment at `:30` with one saying the empty wrapper stays because the snapshot holds it. Do not regenerate the snapshot. A red snapshot means the diff touched `/`.

**4. Some English words on the page come from CSS, not the dictionary.** The render test cannot see these, and a reader on `/zh/` would:
- `home.css:222`: `.fp-chips::before { content: "try one →" }`
- `home.css:302`: `.fp-bound::before { content: "Limit " }`
- `home.css:467-468`, the narrow-window ledger: `"Agent alone: "` and `"✓ With Lingtai: "`

`RootHtml lang="zh"` writes `<html lang="zh-CN">`, pinned by `zh.test.tsx:68`. So override each one with a `:lang(zh-CN)` rule that sets the Chinese `content`. Translate from the English, the same as the rest of the page.

Do not move these into the dictionary with `attr()`. That changes the English markup, and the snapshot would go red. The words live in CSS, so add one unit assertion: read `home.css` and check that each of these four selectors has a `:lang(zh-CN)` twin.

**5. Leave the English-only readers of `HOME_COPY.en` alone.** None of them draws on `/zh/`:
- `shots-list.ts:7` (`SHOTS`) and `replay-receipt.tsx:98` (`receiptAt`) are read only by tests (`unit/page.test.tsx:10-11`, `unit/doc-images.test.ts:3`).
- `Receipt`'s fallback label at `receipt.tsx:72` is never used: both callers pass `label` (`books-section.tsx`, and `replay-receipt.tsx:176` via `propsAt(step, copy)`).
- `opengraph-image.tsx:14-47` stays English, because a Chinese OG image is out of scope.

`zh.og` still needs values to satisfy the type. Use the operator's two lines, joined, for `og.slogan`. Translate `og.alt` and `og.kicker` (`'FOR CLAUDE CODE AND CODEX'`, which differs from the hero kicker) from their English. Nothing renders `zh.og` yet.

**6. The same-keys test that #1660 is said to own does not exist on this branch.** `grep` finds no key-parity check for `HOME_COPY`, and `unit/zh.test.tsx` checks only the chrome. Add it to `unit/home-copy.test.tsx`. It walks `en` and `zh` together and fails, listing paths, when:
- a key is missing or extra;
- a list has a different length (lists of scenes, rows and steps are zipped against data by index);
- a value's kind differs.

Exempt `hero.source` and `hero.subtitle`: they are `null` in `en` and a string in `zh`. This is the test the ticket's *a key added later* edge relies on.

## Layout (the part a person checks by eye)

The `<h1>` is capped at `max-width: 12ch` (`home.css:19`, `:92`; `16ch` at `:73`). A `ch` is about half a Chinese character, so each 10-character line would wrap around character 6. That gives four ragged lines instead of the operator's two.

For `.home .hero h1:lang(zh-CN)`:
- Set `max-width: none`.
- Give each line `white-space: nowrap`.
- Set a `font-size` at which 10 characters fit the hero column at every width. That is half of `.wrap`'s `76rem` (`site.css:68`) at 900px and above (`home.css:91-94`), and the full width below that.
- Override the 600px rule at `home.css:83` too. `11vw × 10` is wider than the window.

`.hero-source` uses the kicker's type (`home.css:9`) in `var(--muted)`, with `font-style: normal` on the `<cite>` because italic Chinese is wrong. It sits tight under the `<h1>`, so reduce the `<h1>`'s `margin-bottom: 24px` when the source follows it. `.hero-subtitle` sits between the source and the lede.

All these classes and `:lang` rules match nothing on `/`. The snapshot is HTML only, so CSS cannot change it; check `/` by eye anyway.

## Tests (all in the unit project)

- **Verbatim:** render `<HomePage lang="zh" copy={HOME_COPY.zh} />` and assert each of the operator's strings appears exactly:
  - the kicker;
  - each slogan line, with `<br/>` between them;
  - `——《诗经·大雅·灵台》` inside `<cite>`;
  - the subtitle;
  - the lede.

  Type these literals in the test from the ticket body. Do not read them from `HOME_COPY.zh`, or the test only compares the dictionary with itself.
- **`/` stays plain:** `/` contains neither `hero-source` nor `hero-subtitle`.
- **No English left:** run the existing three-word check (`home-copy.test.tsx:70-88`) a second time over `HOME_COPY.zh` itself, not the keyed copy, with and without the books. Keep the same exclusions: header, footer, `.command`, `<code>`, data. Code terms written as `{ code: … }` parts are already removed by the `<code>` exclusion. A code term written as bare text inside a Chinese sentence (`implement`, `review`) is only one word and passes.

The integration Next build is not needed. Nothing here imports server-only code into a client component: the dictionary is plain data, per the file's own header at `home-copy.ts:9`.
