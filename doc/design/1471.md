## Design: #1471, the shape of the change

This is three edits plus the untracking: `.gitignore`, a new `## Images` section in `CLAUDE.md`, and `git rm --cached` on the 28 files. Nothing under `apps/`, `packages/` or `scripts/` changes. The findings below are what the ticket does not tell you. They show that nothing else has to move, and they name one defect to leave alone.

### Untracking does not hide a file from upload or from the site

- **Upload reads the disk, not git.** `nodeFs(root).walk` uses `readdir(root, { recursive: true, withFileTypes: true })` (`apps/cli/src/doc-images.ts:251-253`). Ignored files stay visible to `pnpm images:upload`, so neither `scripts/doc-images.ts` nor `apps/cli/src/doc-images.ts` needs to change.
- **The site checks the disk too.** `docImageSrc` defaults to `existsSync(path.join(docRoot, file))` and returns `DOC_IMAGES_BASE + file` when the file is absent (`apps/site/src/lib/docs.ts:527-548`). Its comment: *"the local file when there is one, and its R2 copy otherwise (#1470)"*. `DOC_IMAGES_BASE` is `'https://lingtai-img.hczhang.com/'` (`docs.ts:51`).
- **The `/img/docs/[name]` route** lists `doc/img/` with `readdir(dir).catch(() => [])` (`apps/site/src/app/img/docs/[name]/route.ts:20-23`). A checkout with no PNGs gives that route no PNG params. That is correct.
- **The deployed site is built from a fresh checkout.** `deploy-site.yml:37` runs `actions/checkout@v7`, then `pnpm --filter @lingtai/site build` (`:47-48`). After this change that checkout contains none of the 28, so every raster on the deployed site comes from R2. That is the ticket's *Want* as it applies to the deployed site.

### The tests cannot tell you whether a test depends on the files

The files stay on disk here (`--cached`). So `HOME=/nonexistent pnpm test` in this worktree runs against the same disk as before, and a green result says nothing about tests that assume the files exist. The witness for that is `check.yml`'s fresh checkout, after the push.

What stands in for it at unit level is already in the tree:

- `apps/site/unit/docs.test.ts:379-392` calls `docImageSrc` with injected `yes`, `no` and a throwing `exists`.
- `apps/site/unit/page.test.tsx:456-457` builds its expectation from `docImageSrc(...)` itself rather than from a fixed path.
- `apps/site/unit/document-images.test.tsx:11` does the same.

None of these read a PNG off disk. Do not move the 28 files aside to simulate a clean checkout: the worktree must keep them. If `check.yml` later goes red on a missing PNG, the ticket's edge applies: fix the test, not the files.

### The GitHub-blob path: leave it, report it

A raster that *is* on disk but is not a flat `doc/img/<name>.png` goes through `local()` → `resolveHref` → `` `${GITHUB_BLOB}doc/${rel}` `` (`docs.ts:536-539`, `:514`). Here `GITHUB_BLOB` is `.../blob/main/` (`docs.ts:48`).

`imageType` accepts only `^[a-z0-9-]+\.(svg|png)$` (`apps/site/src/lib/doc-images.ts:9`). So 17 of the 28 take this path on a machine that has them on disk:

- `doc/img/016/*`
- `doc/img/film-poster.jpg`
- the milestone, experiments and design PNGs
- `doc/logo*.png`

Once this merges to `main`, those blob URLs will 404 for a *local* build (`next dev` on the operator's machine). The deployed build is unaffected, as shown above.

Whether to fix this here is decided: the ticket's *Fix* ends *"Nothing else"*, and `docs.test.ts:380` pins today's behaviour (`docImageSrc('milestone/0.16.0/pr.png', yes)` → `GITHUB_BLOB…`). Do not change `docImageSrc`. Name this in the PR as a finding for the backlog: *a raster present locally but outside the `/img/docs` route should fall to R2, not GitHub*.

### `.gitignore`

Add one commented block after the `.DS_Store` line. Follow the file's existing style, where every block says why it exists (`.gitignore:11`, `:23-26`, `:30-34`). The comment should cover three things:

- raster images under `doc/` live in R2 (`pnpm images:upload`);
- the site falls back to R2 when a local file is absent;
- SVGs stay in git.

The patterns use `**`, which matches zero directories. So `doc/**/*.png` already covers `doc/logo.png` and `doc/logo-dark.png` at the root of `doc/`; no separate `doc/*.png` line is needed. None of the five patterns reaches `apps/*/public/`, so the 5 app assets need no negation line.

### `CLAUDE.md`

Put a new `## Images` section between `## New IO is an Effect…` (`CLAUDE.md:480`) and `## Commits` (`:500`). It should be one paragraph, carrying the five points the ticket lists. Add one more sentence there, since this is the file people read when they write a ticket: *a ticket that adds a screenshot says the operator uploads it*. That is the ticket's "cost to later tickets" line, and it fits inside the paragraph rather than being new scope.

### ADR

Do not edit ADR 0112. Its §14 rule — *"Files live in `doc/img/`… The whole name matches `[a-z0-9-]+\.(svg|png)`, or the route will not serve it"* (`doc/decisions/0112-the-site-projects-the-repository.md:147-151`) — still says where a chapter's PNG goes on disk and what it is named. This change only stops git from carrying it, so nothing in 0112 becomes false.

### Commit

Use one commit: the 28 `git rm --cached`, `.gitignore` and `CLAUDE.md` together. Then `git ls-files 'doc/**' | grep -E …` and the `git status --ignored` check both pass on that single commit. Keep `#1470` out of any closing verb in the message.
