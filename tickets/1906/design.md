I'm handing the design note below to the implementing agent. It touches no seed directory, so it has no frontmatter.

---

## Shape

Three files change: `doc/seeds.md`, `doc/img/seeds-chain.svg` and `apps/site/unit/docs.test.ts`.
- Leave `doc/zh/seeds.md` and `doc/img/seeds-chain-zh.svg` alone. The Chinese page draws its own SVG (`doc/zh/seeds.md:44`), so redrawing the English one does not touch it.
- Nothing under `e2e/seeds` changes. The SEED.md you quote is the Express fork's, not Lingtai's.

Attempt 1 (`agent/1906` at `5bcc844`) committed only a design note and no page. This note keeps what was right in it. The SEED.md question it raised is settled by the answer in the ticket.

## The SEED.md is the answer's copy, verbatim

Quote the `bookinstance/SEED.md` from the ticket's answer: fork commit `7f822dc`, the one after the commit that drops the prefix.
- Copy it whole, frontmatter and body, unedited, and name no sha on the page.
- Its commands are `run: node make.mjs {port:web}` and `taken-if: node taken.mjs {port:web}`, and it has no `NODE_USE_ENV_PROXY`. The seed shell sets that itself: `SEED_SHELL_PREFIX = 'export no_proxy= NO_PROXY= NODE_USE_ENV_PROXY=1; …'` (`packages/sandbox/src/seed-shell.ts:24`).
- Its body is all inside the fence, so it costs no words (see the count below).
- Show the SEED.md only. Never show `taken.mjs` or call it a model, because it reads markup with a regex (fork `e2e/seeds/bookinstance/taken.mjs:17`).
- The advice in *Why a check answers for its params* comes from `apps/cli/assets/skills/write-seed/SKILL.md:160-168`: *"Ask the data itself … A page is last"* and *"A page is read by what a person sees, never by its markup."*

The `{port:web}` in those commands is what replaces *"Lingtai never rewrites a command"* (`doc/seeds.md:31`). Say three things:
- `{run:dir}` and `{port:<name>}` are expanded in a seed's `SEED.md`. ADR 0132 `:132-136`: *"They are expanded in `env`, … a seed's `SEED.md` body and a `given:` sentence."*
- Params are environment variables of their own name and never go into the command.
- The log line `node taken.mjs 65049` is that expansion, visible.

## The word count decides the layout

`proseOf` (`apps/site/unit/docs.test.ts:125-130`) strips only fenced code and `<!-- … -->`. Everything else counts:
- the image's alt text;
- inline code;
- the `**Express**` and `**Django**` labels;
- the Django sentence.

The page is at 795 words with a cap of 800, so:

- **The project block holds fences and one sentence.**
  - Write it as `<!-- site: project -->`, `**Express**`, the fenced SEED.md, `**Django**`, one sentence, `<!-- /site: project -->`.
  - It goes at the top level in *One kind of data, one seed*. Express comes first, and both parts are non-empty (`apps/site/src/app/docs/document.tsx:238-300`; anything else throws). `doc/acceptance.md:33-68` is the model.
  - The Django sentence says three things: the chain is the same; the commands are Python through Django's ORM; the app has no create view for a copy (copies are made in the admin site, which needs a superuser).
  - `apps/site/unit/project-tabs.test.tsx:155` draws every doc in both languages and fails on a refused block, so a malformed block is caught by `pnpm test`, not only by the Next build.
- **The `seeds.log` excerpt goes outside the block**, in a plain fence, since the chain is the same for both projects. Introduce it with one clause saying it is from the 0.17.0 acceptance run on the Express app.
- **One argument does two jobs.** `corner`/`harbor` in *Why a check answers for its params* becomes `repeats:`:
  - Two copies of *Foundation* look alike, so a check asking only "is there a copy like this?" would skip the second `given:`.
  - `imprint` tells the copies apart, and `repeats: imprint` names that param (0132 `:393-397`: *"a `taken-if:` that asks only 'is there one like this' skips the second `given:` that asks for another"*).
  - Write it as one paragraph.
- **Cut to make room:**
  - the intro's fixtures/factories paragraph (`:7`);
  - the `seed write`/`merge`/`drop` sentence (`:69`); the `(cli.md#lingtai-seed)` link covers it. Keep `seed list`/`show`, and `seed run` with `--name` and `--here`.
- **One sentence each** for:
  - optional params and `one-of:` (0132 `:366-370`: *"A param written `name?:` is optional; `one-of:` names params of which exactly one is given"*). `status?` and `due_back?` in the quoted seed are the example.
  - signing in (0132 `:447-448`: writes `{run:dir}/cookies.txt` in curl's `-c` format).
- **`taken-when:` stays as its one line** (`:63`).
- **Settle the count by running the test**, not by estimating.

## The log excerpt

Copy it from `/Volumes/Forge/lingtai-evidence/0.17-docs/express-pass-9d9e6279/verify/4-1/seeds.log`, first `=== given:` block.
- Lines are verbatim, never edited. Mark gaps with `…`.
- Keep, in order:
  - the `=== given:` line;
  - `=== chain: author → book → bookinstance`;
  - the three `params …` lines;
  - `[author taken-if] answer: {"taken":true,…}`;
  - `author: skipped (taken)`;
  - `[book taken-if] answer: {"taken":false,…}`;
  - `[book run] answer: {"made":true,…}`;
  - `[book taken-if] answer: {"taken":true,…}`;
  - `book: took`.
- Leave out the command-echo lines (`[… ] $ NODE_USE_ENV_PROXY=1 node …`). They carry the old prefix, and the Done-when forbids it on the page.
- Leave out the raw stdout and `exit code` lines.
- The log says `took`, not `made`. Fix the prose that says *"says made or skipped for each seed"* (`:71`) to match what the log says.

## When a seed does not take

Replace `:75` (*"buys a fix round like any other red"*) with:
- The line is red. A judge declared in the recipe may rule it `tooling`.
- A seed's `tooling` failure is filed in your own project as a held `bug`. It names the seed, and its *Try it* section carries `lingtai seed run "<sentence>" --name <seed> --here` (`packages/conductor/src/tooling-filing.ts:13-14`; `seedBody` `:167-211` builds that command, with `'--here'` *"Without --here the run is cut from the base branch as pushed, which would not carry the repaired local seed"*).
- The attempt goes on, and the line counts as blocked, neither passed nor failed. The ticket lands with the blocked line listed in its PR (0108 `:720-732`).
- With no judge declared, the line is answered as `red`.
- Say nothing about re-running a blocked line (0108 `:731-732`: *"not decided"*).
- Wording should agree with `doc/acceptance.md:78`, which already says *"A seed's fault is filed as a held bug in your own project"*.

Keep the `[Safety](safety.md)` link in the body sentence about the sandbox, not only under *Next*. #1908 repoints *Next*.

## The test

- `:245-264` and `:266-272` stay as they are.
  - The five H2 headings and the four links fit the new page.
  - The JSON-answer bullet (`"taken"`, `"made"`, `"is_error"`) stays in English, and the Chinese page is untouched.
- Split `:274-284` into two `it`s.
  - **English, `seeds.md`:**
    - a ```` ```markdown\n---\nname: bookinstance\n ```` fence containing `needs: [book]`, `repeats: imprint`, and `run: node make.mjs {port:web}` followed by `taken-if: node taken.mjs {port:web}`;
    - `<!-- site: project -->` present;
    - `chain: author → book → bookinstance` present;
    - `not.toContain('NODE_USE_ENV_PROXY')`;
    - no `name: store`, `corner` or `harbor`.

    The old `"\$store"` requirement goes. The comment should say why: a real seed reads its params from the environment and puts only `{port:…}` in its command.
  - **Chinese, `zh/seeds.md`:** keep the bookstore regex and `chain: store → book → order` exactly as they are now. The comment says the twin ticket moves it. The page stays tested for what it still says.
- Rewrite the *"a bookstore on purpose"* comment. The reason stands (Lingtai's own entities would read as the tool); the example is now LocalLibrary.

## The SVG

Keep the layout and swap the text:
- the `given:` comes from the log's sentence (*a copy of the book Foundation by Isaac Asimov with imprint Upcoming Copy, status Loaned …*);
- the seeds are `author/SEED.md`, `book/SEED.md` and `bookinstance/SEED.md`;
- the app rows read *Asimov, Isaac* / *Foundation* / *Upcoming Copy, Loaned*.

The alt text at `seeds.md:39` changes with it, and it counts toward the word limit.

## Checks

`pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test` cover all of this, including the project block's form (`project-tabs.test.tsx:155`). Nothing here rests on `pnpm test:integration`.
