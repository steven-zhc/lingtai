# #959: design note

## The blocker has cleared

Both screenshots are in this tree. `doc/img/shot-board.png` and `shot-board-full.png` were added in `64383714` ("docs(img): screenshots of the board…"), which is HEAD. Work the ticket as written. The previous attempt's `tickets/959/design.md` is not in this worktree, so this note is the design.

## Four files change, not two

The ticket names `README.md`, `README.zh-CN.md` and `doc/tutorial.md`. Deleting *What an agent can reach* also breaks three links that point into it. Repoint all three in the same commit:

- **`SECURITY.md:8`**: `see [What an agent can reach](README.md#what-an-agent-can-reach)`. Point it at `https://lingtai.hczhang.com/docs/safety/` (`safety` is in `PUBLIC_SLUGS`, `apps/site/src/lib/docs.ts:70-81`).
- **`doc/safety.md:21`**: the table cell says "Lingtai gives it no filesystem sandbox (`README.md`, *Not contained*)." Drop the parenthetical. The same page's own *What Lingtai does at every tier* (`doc/safety.md:39`) is now the source.
- **`doc/safety.md:66-67`**: "The `settings.json` that closes a path for Claude Code is in the [README](../../doc/README.md#what-an-agent-can-reach)." The same JSON block, word for word, is in `doc/operating.md:893-903` ("Put exactly this in `~/.claude/settings.json` (row c4b)"). Point it at `operating.md#what-your-own-runtime-configuration-can-narrow`. On the site, `resolveHref` sends a non-public slug to GitHub (`docs.ts:67-68`: "a link from the tutorial to `operating.md`, say — resolves to the file on GitHub instead"), so no 404 results.

Nothing else outside `doc/decisions*` and `doc/design/` links into the removed sections. `git grep 'what-an-agent-can-reach\|Not contained'` finds only these. Old design notes (`tickets/660/design.md`, `665.md`, `711.md`) cite README lines that will move. Leave them: they record what was true when they were written.

Everything the deleted section says already lives somewhere else, so no other content has to move:

- The *Contained* list is `doc/safety.md:43-50`.
- The Codex `default_permissions` text and the measurements are in `doc/operating.md` around `:880-905`.
- *What to do* is `doc/safety.md:59-64`.

The GitHub paragraph (`README.md:114-124`) is already in tutorial Part 2 (`doc/tutorial.md:230-246`), including the `user.name`/`user.email` sentence. The `--check-build` paragraph (`README.md:57-59`) is already a row of the tutorial's options table (`doc/tutorial.md:97`).

## Where the two moved paragraphs go in `doc/tutorial.md`

**The per-stack rules (`README.md:61-71`) go in Step 1, as a second `<details>` right after the existing one closes (`doc/tutorial.md:107`).** Use the summary *Using your own repository?* and copy the paragraph as it is. It belongs to the `init` command, and the tutorial already promises the case at `:6` ("You can use another Git project with its own install and build commands"). A collapsed block keeps the first-run path readable. Do not add a heading: `docs.test.ts:133-145` pins the exact list of `##` headings.

**The `VISUAL` trick goes in Step 2, after `:143-145`** (the "Save and quit … `created #N`" paragraph). Write it with no heredoc. The request text is already the ```` ```text ```` block at `:134-141`, so the paragraph says: save that request to a file, then run

```
VISUAL="cp <path-to-the-file>" lingtai ticket new --project chapter-garden
```

which stands in for the editor. That one line works in both POSIX shells and Fish 3.1+. The README's `<<'EOF'` and `${TMPDIR:-/tmp}` do not work in Fish, and the tutorial gives every command in both shells. It also avoids printing the request twice. The README's pointer to the bookshelf and the table (`:91-94`) is not needed, because Step 2 already has both (`:119-130`).

## The word caps: raise both, as the operator answered

Both moves land before `## Optional`. Everything above that heading counts toward the first-run cap: `proseOf(body.slice(0, optional))` < 1100 at `apps/site/unit/docs.test.ts:126`, today 1046. Everything counts toward the whole-file cap: `words` < 2000 at `:130`, today 1942.

The operator answered yes: raise them to **1300** and **2250** in the same commit. Put a comment beside them that says the README's per-stack rules and `VISUAL` paragraph moved into Steps 1–2 in #959. Leave the Optional (350) and Part 2 (600) caps alone; nothing lands in those slices. `pnpm test` runs this file, so it is the check.

## The README

Follow the ticket's skeleton. Decisions it leaves open:

- **Keep the README's local-origin setup**: the bare clone, `--base main` (`:38-55`), and step 5's `git pull`. The tutorial does it differently: no bare clone, and `--base lingtai-base` (`doc/tutorial.md:26-28`, `:60`). The skeleton says to keep the existing blocks, and making the two agree is wording beyond the moves (Out of scope). The *Every option, Fish, and GitHub instead* line is honest enough as it stands.
- **The Install line** should keep the Node.js and npm clause from `:21-22`. Step 2 runs `npm ci`, and a reader without npm fails there. Example: *You need Git and Claude Code or Codex, signed in, plus Node.js and npm for the example. The rest is on [requirements](https://lingtai.hczhang.com/docs/requirements/).*
- **Step 3 is still commands only**, but it opens an empty editor. Give it a few words telling the reader to write the request; the tutorial's Step 2 has one to paste.
- **Every link** to tutorial, concepts, guide, safety and requirements is `https://lingtai.hczhang.com/docs/<slug>/`, with the trailing slash. `why` links to `doc/why.md` (relative, so GitHub renders it). `SECURITY.md` and `LICENSE`/`NOTICE` stay relative. The skeleton drops the old *Next* list (`the-attempt.html`, `architecture.html`, `operating.md`, `reference.md`, `roadmap.md`); do not bring any of it back.
- **The slogan and opening paragraph**: copy `README.md:8-17` and `README.zh-CN.md:10-14` across untouched. Check with a diff of those line ranges against `git show HEAD:README.md`, not by eye. The line-1 language switcher, and the Chinese README's `> 这是 … 英文本是正本` note (`README.zh-CN.md:3`), stay too.

## The Chinese README

Line for line, it has the same skeleton. Its `##` headings are English today (`## Install`, `## Quickstart`, `## Next`, `## License`, `README.zh-CN.md:16-141`), so keep the new headings English as well (`Try it in five minutes`, `Before you run it`, `Learn more`). Translate the body lines:

- Where an existing Chinese sentence translates a line that survives (the Install sentence, the clone and register explanations), reuse it.
- Write new Chinese only for lines the skeleton adds: the step one-liners, the four *Before you run it* bullets and the link labels.
- Caption and alt: *看板：排队、运行、等你处理、已落地*.
- Link targets are the same site URLs. The site has no Chinese pages.

## Checks

The `build` step runs `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test`. Only `docs.test.ts` reads any of these files, and the tamper-watch test's `README.md` (`packages/actions/unit/tamper-watch.test.ts:93`) is a path string, not the file. Before committing, check by hand:

- `wc -l README.md README.zh-CN.md`: at most 90 each.
- `grep golangci doc/tutorial.md`: finds the moved rules.
- `grep -o 'lingtai.hczhang.com/docs/[a-z-]*/\?' README*.md SECURITY.md`: every slug is in `PUBLIC_SLUGS` and ends in `/`.

No unit test can check how GitHub renders the page; that is the operator's last box.
