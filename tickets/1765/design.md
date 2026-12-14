# Design: #1765, the *Seeds* chapter

## Where it goes and what moves with it

**The chapter becomes chapter 10, and the two chapters after it move up by one.** Add `{ n: 10, part: 'Fit it to your project', file: 'seeds.md' }` after the `acceptance.md` row (`apps/site/src/lib/docs.ts:174`). Change `safety.md` from 10 to 11 and `agents.md` from 11 to 12 (`:175-176`). `n` is the chapter's number; the comment at `:159` says *"chapter 4 is 4 whatever the neighbours are"*. Add `'seeds'` to `PUBLIC_SLUGS` after `'acceptance'` (`:91`). Nothing else is needed for the Chinese page: `isBilingual` is true for every `BOOK` row (`:103`).

Other places name the old numbers. All of them are in this diff:

- **`docs.ts:216`**: `note: '… then eleven chapters, read in order.'` → *twelve*.
- **`docs.ts:69`**: the `PUBLIC_SLUGS` comment. Add `seeds` as chapter 10 in the same style as the `acceptance` entry.
- **`docs.ts:157`**: the `BOOK` comment says *"plus chapter 9, `acceptance` (#1764), which §13 has not caught up with"*. Add `seeds` (#1765) to that sentence. ADR 0112 §13 is not edited (#1761 owns the design docs).
- **`doc/install.md:21`**: *"[Setting up agents](agents.md), chapter 11."* → 12.
- **`doc/zh/install.md:23`**: *"见第 11 章[设置智能体](agents.md)"* → 第 12 章.
- **`apps/site/unit/docs.test.ts:244`** and **`:276`**: the `describe` titles *"safety is chapter 10"* and *"agents is chapter 11"* → 11 and 12. Their assertions do not change.

**`acceptance`'s Next becomes Seeds.**
- `doc/acceptance.md:58` is `[Safety](safety.md)`; it becomes `[Seeds](seeds.md)`.
- `doc/zh/acceptance.md:63` becomes `[种子](seeds.md)`.
- `docs.test.ts:237` pins `'(safety.md)'` in `acceptance.md`, and the Next line is the only place that link appears. Keep the pin rather than editing the test: in `doc/acceptance.md:54` (*"`verify:` runs outside the sandbox, so …"*), link *the sandbox* to `safety.md`, and do the same in the zh sentence. Link text adds no words, so the 600–800 count (`:216-217`) does not move.

**The zh `blob:` fields.** Each zh page records `blob: <git hash-object of its English page>`. `doc/zh/acceptance.md:3` is `814ac476…`, which matches `git hash-object doc/acceptance.md` today; commit `8162321` exists only to fix that field.
- This diff edits `doc/acceptance.md` and `doc/install.md`. Recompute `blob:` in `doc/zh/acceptance.md` and `doc/zh/install.md` **after** the English file is final.
- Write the new `doc/zh/seeds.md` with `source: doc/seeds.md` and the blob of the final `doc/seeds.md`.
- A stale blob fails no test (`scripts/zh-status.ts:4`: *"a translation that is behind is a fact about a page, never a failure"*). The site then shows a *behind* notice (`translation.test.ts:70`). Check with `pnpm docs:zh`, which is read-only. Every touched file should read `current`.

## The page's shape, pinned by a test

Seven `##` sections in the ticket's order, then `Next` → `[Safety](safety.md)`. Use these headings, with no backticks in them:

`What a seed is` · `A SEED.md, line by line` · `Why taken-if names its params` · `needs, and the chain` · `Writing one` · `Trying one` · `When a seed does not take` · `Next`

Add `describe('seeds is chapter 10, …')` in `docs.test.ts`, modelled on the acceptance block (`:211-242`):

- `proseOf` between 600 and 800. `proseOf` strips fenced blocks (`:125-130`), so the `SEED.md` excerpt is free and the word budget is prose only.
- The heading list above.
- These links: `(acceptance.md)`, `(plugins/verify.md)`, `(cli.md#lingtai-seed)`, `(safety.md)`. The anchor is the one `doc/cli.md:24` already uses.

**One assertion holds the "excerpts match `main`" checkbox.** The test reads `e2e/seeds/project/SEED.md` and expects the chapter to contain it verbatim, as one fenced block. `docs.test.ts` already reads repository files in the unit half (`:246`), so this is not a new kind of test. It costs later changes something, deliberately: when a later ticket edits that seed, this test goes red until the page follows the file, which is the ticket's edge *"the page follows the file"*.

Add two lines to *gives the chapters either side of one* (`:743`): `neighboursOf('acceptance').next` is `seeds.md`, and `neighboursOf('seeds').next` is `safety.md`. `:753` (`safety` → `agents`) stays true.

## What the examples may and may not be

**Every `SEED.md` text on the page is copied from `e2e/seeds/`. Do not write an illustrative seed.** The `Done when` requires every excerpt to match a file, so an invented one fails it however plausible it reads. Three rules have no shipped example, and each gets prose only:

- **A seed with params whose `taken-if:` names none of them** (`54a9952`). Every shipped seed names all of its params; for example `attempt/SEED.md`'s last line passes all six.
- **`taken-when:`**. No shipped seed uses it. 0132 §6 (`doc/decisions/0132-…md:259-262`) defines it: *"`taken-when: <what a page shows>`, which Lingtai checks in the browser … the model answering YES or NO."*
- **A body with neither line** is the third case in the same ADR passage: *"With neither, the seed is taken when the model says done and its last command exited 0."* Say it in one sentence; otherwise a reader takes the last line to be required.

**The two-`given:`-lines example uses `project`.** Its last line is `taken-if: node taken.ts --project {param:project}`, and its body says *"Seeds are not idempotent: a project that already exists is not made twice."* Walk the example:

1. `given:` project `demo`, then `given:` project `shop`.
2. The pre-check for `shop` answers *not taken*, so the seed runs.
3. A check that ignored the param (*"is any project registered?"*) would answer *taken*, and the second line would be skipped on a state that does not exist.
4. Without a pre-check, running `make.ts` for `demo` twice fails.

That is the non-idempotency argument the ticket says must come early, in point 1 or at the top of point 3.

**The chain example is the real three-level chain**: `attempt` needs `ticket`, which needs `project`. Quote the exit-2 rule from `ticket/SEED.md`: *"It exits 2 naming `project` when the project is not registered: the project is never made here."* What `seed run` prints for a chain is `chain: attempt → … ` style: `apps/cli/src/verify-seed.ts:605-606` formats `` `chain: ${event.names.join(' → ')}` ``, and `apps/cli/src/seed-port.ts:55` says *"Told as a line goes: the chain, each seed's params, took or skipped per seed."* Run `pnpm lingtai seed run --help` (read-only) to get the order the names print in, and show that order. Do not assume top-first.

**Commands come from `pnpm lingtai seed --help`, not from `doc/cli.md`.** `cli.md` is generated, and its `seed run` entry (`doc/cli.md:437-452`) does not mention the chain. If the help and `cli.md` disagree, the page follows the help and the disagreement goes in the PR body. `seed list` / `seed show` are `:470-485`, and `seed write` / `merge` / `drop` are `:453-469`. `--keep` is *"as for `verify run --env`"*. Either leave it out or say what it keeps (`{run:dir}`, `:448`); do not guess.

## Chinese page

Write it from the same outline: `# 种子`, which is the word `doc/zh/acceptance.md:31,43` already links as `[种子](seeds.md)`. It has the same seven sections and `## 下一章` → `[安全](safety.md)`, matching `zh/acceptance.md:61-63`. No test pins its length; keep it comparable by eye.

## Checks

`pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, and `HOME=/nonexistent pnpm test`. Everything here sits in the unit half: `docs.test.ts`, `zh.test.tsx` (`:144-147` stays true), and the `BOOK`/`SECTIONS` order test (`:725-733`). Nothing in this change needs `pnpm test:integration`. The Next build (`apps/release/integration/build.test.ts`) is the only post-merge witness, and this diff adds no imports.
