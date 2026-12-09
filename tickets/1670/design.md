# #1670: the shape

The ticket's paths come from before #1662. In this worktree the words sit in different files, and one more file is caught by the `Done when` grep. That is all this note adds. Everything else in the ticket stands as written.

## Where the words are now

- **`<h1>` and lede**: `apps/site/src/lib/home-copy.ts:31` (`hero.title`) and `:35` (`hero.lede`).
- **Open Graph**: `opengraph-image.tsx` no longer holds any literal text. It reads `HOME_COPY.en.og.alt`, `.og.kicker` and `.og.slogan` (`opengraph-image.tsx:14`, `:45`, `:47`), and the comment at `home-copy.ts:556` says *"The link preview's own words; it has no props, so it imports `HOME_COPY.en`."* So the alt, the kicker and the headline are all one edit, to `home-copy.ts:557-562`:
  - `alt` becomes `'Lingtai — agents play, Lingtai conducts'`
  - `kicker` becomes `'FOR CLAUDE CODE, CODEX AND COPILOT'`
  - `slogan` becomes the slogan exactly as written in the ticket
  
  Leave `opengraph-image.tsx` alone.
- **Title default**: `layout.tsx` is now `apps/site/src/app/root.tsx:50` (`default: 'Lingtai — agents do the work, Lingtai keeps the books'`). Use the same shape as `og.alt`, lower case after the dash.
- **README**: `README.md:18`, as the ticket says.

## Assertions that pin the old words

All three are in `apps/site/unit/page.test.tsx`:

- **`:265`** checks `root.tsx` for the old title default. Change the string.
- **`:87`** (the heading order in *"explains the benefit, then how to start"*) and **`:487`** (*"puts the replay heading after the hero"*) both use `'Agents do the work'` as the hero's marker in the page text. These are outside the ticket's list. Change both to `'Agents play'`. Don't remove them: they pin the order, not the words.

**Lede test.** `Done when` asks for a unit test that checks the `<h1>` and the lede character for character. The snapshot covers it only indirectly. Add direct `toContain` checks on the rendered HTML for `id="hero-title">Agents play. Lingtai conducts.</h1>` and for the lede.

- **The lede contains an em dash? No.** It uses a colon and commas. Copy it as given.
- **Watch `&`/`'` escaping.** The sentence has no characters that React escapes, so the string will appear in the HTML exactly as written.

**OG test.** There is no unit test on `og` today: a grep of `apps/site/unit/` finds nothing that reads `og.`. The ticket wants one. Add a small assertion on `HOME_COPY.en.og` with all three values. That checks the same thing the image renders, without rendering the image.

**Snapshot.** Regenerate `home-render.snap.html` as the ticket says. Its diff should change two lines and nothing else: the `<h1>` at `:39` and the lede.

## The file `Done when` does not exclude

`doc/milestone/0.12.0/0.12.md:6` says *"0.11 put the slogan on the front page: *Agents do the work. Lingtai keeps the books.* 0.12 makes the books agree…"*. That is a dated record of a shipped release (**Status** shipped · 2026-11-06), and it is true as history, just like the design mocks the ticket leaves alone.

**Decision: leave it unchanged.** Read the `Done when` grep as also excluding `doc/milestone/`, and say so in the PR body. Rewriting it would falsify what 0.11 shipped.

## ADR 0100

`doc/decisions/0100-one-append-only-log.md:207-209`: rewrite only the opening of the first consequence, as the ticket gives it. The ADR stays accepted. This is an edit to its own topic's ADR, as CLAUDE.md rules (*"A decision that changes is an edit to its topic's ADR"*), not a new ADR replacing it. The decision itself does not change.

## Not touched, though they look related

- **`HOME_COPY.zh.og`** (`home-copy.ts:1097-1101`):
  - its `alt` still translates the old slogan (`agent 干活，Lingtai 记账`)
  - its kicker omits Copilot
  
  The ticket rules out all Chinese copy, and nothing renders `zh.og` (`tickets/1663/design.md:48`: *"Nothing renders `zh.og` yet."*). It belongs in the backlog, not in this diff.
- **The meta description** at `root.tsx:53-54`: unchanged, as the ticket says. The assertion on it at `page.test.tsx:266-268` should stay green as it is.

## Checks

`pnpm typecheck` and `HOME=/nonexistent pnpm test`. None of this depends on the integration suite.
