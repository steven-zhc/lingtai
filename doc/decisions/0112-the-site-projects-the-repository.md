# 0112 — The website: a static projection of the repository, showing the real board

**Status** accepted · 2026-10-01

The public site (`apps/site`) is a Next.js static export built from this
repository: its documentation pages are rendered from the files in `doc/` at
build time and never copied, and its front page shows Lingtai's own board as a
snapshot read from the log once at build time, with every card from a
non-public project withheld rather than dropped. Only an allow-list of docs is
public today (`PUBLIC_SLUGS`, behind the `DOCS_PUBLIC` switch). It is deployed
by `scripts/deploy-site.sh` to Cloudflare Pages, and it also serves the
installer.

## Context

A stranger needs one page that says what Lingtai does and a readable form of
the documentation that already exists as files. Documentation that drifts from
the repository is confidently wrong, so the site must have no second copy to
drift. A marketing page that queried the event store live would go down with the
database and could expose a private project's tickets. The product's claim is
that you can see what happened, so the page must not flatter: invented figures,
or a board with its stuck work removed, would contradict the pitch.

## Decision

1. **The site is `output: "export"`, with no server behind it.**
   `apps/site/next.config.ts` makes it a directory of files (`apps/site/out`,
   `trailingSlash: true`), so a page cannot grow a query without that line being
   deleted first. It is built with `pnpm --filter @lingtai/site build` from the
   repository root, and not by `pnpm build`. **One path has code behind it:**
   `/ingest/*` is a Cloudflare Pages Function (`apps/site/functions/ingest/`)
   that forwards analytics bytes to PostHog and nothing else. It binds nothing
   and reads no secret, so a page still cannot query the log; a Function that
   reads a binding or a secret reopens this clause. Wrangler reads `functions/`
   from its working directory, so both deploys run it from `apps/site`.
2. **The front page's board is the real board, frozen at build time.**
   `apps/site/scripts/snapshot.ts` reads `task_view` once from
   `LINGTAI_DATABASE_URL`, hands the rows to `takeBoard`
   (`apps/site/src/lib/snapshot.ts`) and writes `snapshot.json`, stamped with
   when it was taken and the commit. All lanes appear, the stuck one included.
   The hero above it is a labelled illustration of the loop, never fabricated
   board data.
3. **The generator refuses to invent a board.** It deletes any previous
   `snapshot.json` first. With no `LINGTAI_DATABASE_URL` it writes nothing and
   exits 0, and the page says it has no snapshot; an empty `task_view` is
   treated the same way. A URL that is set and cannot be read stops the build.
4. **A card is withheld, never dropped, and nothing is public by default.**
   Only projects named in `LINGTAI_SITE_PUBLIC_PROJECTS` (comma-separated
   `owner/repo`, empty by default) are named on the page. A withheld card keeps
   its lane, age, attempts and money and loses everything that identifies it, so
   lane counts and totals stay true; the page says how many were withheld.
5. **The docs are a projection of `doc/`, never a copy.**
   `apps/site/src/lib/docs.ts` reads the files at build time. Links are
   rewritten at render, never in the files; a link to anything not published
   resolves to the file on GitHub (`GITHUB_BLOB`). The index is generated, and
   each decision's status is read out of `doc/README.md`'s table. Hand-written
   HTML documents (`HTML_DOCS`) are copied as they are by
   `scripts/doc-assets.ts`, not converted. Neither generator's output is
   committed.
6. **What is published is an allow-list, and the remainder is listed.**
   `SECTIONS` names what each docs section takes; every markdown file in `doc/`
   that no section takes is listed on the docs index with a GitHub link.
7. **Only `PUBLIC_SLUGS` are public while `DOCS_PUBLIC` is `false`.** Today that
   is `tutorial` and `plugins` (and everything under it). `servable()` filters
   to them, and `scripts/prune-hidden-docs.ts` runs after `next build` and
   removes every other path under `out/docs/` and all of `out/doc/`, so hidden
   pages do not exist rather than 404 with a 200. Turning `DOCS_PUBLIC` on
   restores the index, every document route and the HTML drawings together.
8. **The site takes the product's palette and fonts, and adds coral only as the
   way in.** `layout.tsx` imports `apps/board/src/app/globals.css`, and the snapshot
   renders with the board's own `.col`, `.card` and `.pill` classes. Coral `#FD5D3F`
   (`--way-in`) is allowed at most twice per page: one `.way-in` action and one
   `.claim` panel that cannot be pressed. Faces are IBM Plex Sans and Mono, with
   no serif.
9. **What does not work yet is on the front page.** A limits section names the
   gaps plainly; hiding them would contradict the claim the product makes.
10. **No hosted service is implied.** Lingtai runs on the user's machine, and no
    copy may promise a signup.
11. **`scripts/deploy-site.sh` builds on the operator's machine and uploads to
    Cloudflare Pages.** It refuses a dirty working tree, runs the site build, and
    deploys `apps/site/out` with `wrangler pages deploy --branch main` to the
    project named by `LINGTAI_SITE_PAGES_PROJECT` (default `lingtai`). A board on
    the page requires running it beside the log with `LINGTAI_DATABASE_URL`
    set; no CI or hosting provider is given that credential. Creating the Pages
    project and custom domain is a one-time manual step.
12. **The site serves the installer.** `apps/site/public/install.sh` is
    published at `/install.sh`, and `apps/site/public/_headers` serves it as
    `text/plain`, `nosniff`, cached five minutes. `/install.sh` needs a WAF skip:
    bot protection can answer it with a 200 HTML page that `curl -f` does not
    catch. The root `.node-version` (`26`) lets a provider's build run the `.ts`
    scripts directly.
13. **The docs are a book, and a reader goes through it in order.** The reading
    path is ten chapters in four parts; a reader who goes page by page learns
    every feature they need, simple to deep, without jumping.

    | Part                  | #   | Chapter                                                                        | File                 |
    | --------------------- | --- | ------------------------------------------------------------------------------ | -------------------- |
    | Get started           | 1   | Land your first ticket — two questions choose one of four ways, about ten minutes | `tutorial/index.md` |
    |                       | 2   | The second day on your fork — more tickets, CI waits, check again, a review that asks for a change, back to the draft | `team.md` |
    | Understand it         | 3   | How an attempt goes — the ten steps, why a card stops where it does          | `concepts.md`        |
    |                       | 4   | The board — what each column means, the PR view, the keys                     | `board.md`           |
    | Every day             | 5   | Writing a ticket an agent can work                                             | `tickets.md`         |
    |                       | 6   | When something fails                                                           | `when-it-fails.md`   |
    | Fit it to your project | 7  | The recipe                                                                     | `recipe.md`          |
    |                       | 8   | Checks, review and spend                                                       | `checks-and-spend.md` |
    |                       | 9   | The sandbox and what an agent can reach                                        | `safety.md`          |
    |                       | 10  | Setting up the agents — install, sign in, the sandbox token and where each may be named | `agents.md` |

    Chapter 1 is an overview and four ways under it, one page each, with no
    number of their own: GitHub or local, team or solo
    (`tutorial/github-team.md`, `github-solo.md`, `local-team.md`,
    `local-solo.md`). The overview asks where the code is and whether anybody
    else works in it, and the reader follows one way only. Each way is the same
    example, a new chapter for a Chapter Garden story, and stands alone. Chapter
    2 continues the GitHub + Team way's fork.

    Before chapter 1, and before `install.md`, `fit.md` answers whether to
    use Lingtai at all: when an agent on its own is the better tool, when
    Lingtai earns its place, and how the two are used together. It has no
    number, so the book stays ten chapters.
14. **A chapter is 600–800 words and never more than 800**, counted as `wc -w`
    over the file with fenced code blocks removed. A chapter answers one
    question, and its first screen gives the answer. A shorter chapter is fine
    when it answers its question; a longer one is split or cut, never accepted.
    A chapter reads in 5–6 minutes, and in under 10 for a reader who runs its
    commands, which matches chapter 1's "about ten minutes" in §13. The reviewer
    judges the reading time as they judge the word cap; there is no words-per-minute
    figure, so it is not a second count. §21 says when a chapter uses a figure,
    and a figure never raises the 800.
15. **Each fact has one home.** A chapter that needs a fact another page owns
    links to it in one line; it does not explain it again.
16. **A chapter says what Lingtai is and what to do, not why it was designed
    so.** The reasons are the ADRs'; a chapter links to one at most.
17. **A chapter ends with one way on**: the next chapter. The site draws
    previous and next from the order in §13.
18. **Reference pages sit beside the path and may be long**: `cli.md`,
    `plugins/`, `requirements.md`, `events`, `upgrading-to-0.16.md`. They are
    looked up, not read through: a table or one fact per line, no long
    paragraphs.
19. **Pages off the path** — `guide.md`, `tutorial-more.md`, `operating.md`,
    `reference.md`, `design.md`, `roadmap.md`, `why.md`, `from-symphony.md` —
    stay in `doc/` and stay published under §6, but no chapter sends a newcomer
    to them. A chapter that takes over one of them (`tickets.md` from
    `guide.md`, a chapter from `tutorial-more.md`) says so in its own ticket.
20. **The slogan and the front page's hero intro are not chapters and are not
    edited under this rule.**
21. **A flow is drawn and a board page is shown, as a figure.** A chapter uses
    a figure where a picture is understood faster than the sentences that
    describe it, and has at most three.
    - A flow (a branch flow, team mode) is an SVG diagram drawn by hand in the
      house style of `doc/img/concepts.svg`: `role="img"`, `<title>` and
      `<desc>`, the `:root` colour variables and the dark-mode block. Its alt
      text equals the SVG's `aria-label` or `<desc>`, and the chapter keeps the
      line "Open the diagram at full size".
    - A board page is an annotated screenshot (PNG) from a real run on a real
      board, never from a mock or from `doc/milestone/…`. The numbers ①②③ are
      drawn into the image, and a numbered list under it gives one line per
      number. It carries no full-size link, because `resolveHref` rewrites only
      `img/*.svg` and the link would go to GitHub.
    - Files live in `doc/img/`, the one directory the site serves, and a new
      one is named `<chapter-file>-<what>.svg` or `.png`, where `<chapter-file>`
      is the chapter's file name without `.md`: `team-flow.svg`,
      `tutorial-board.png`. The whole name matches `[a-z0-9-]+\.(svg|png)`, or
      the route will not serve it. Existing `concepts.svg`, `sandbox.svg` and
      `recipe.svg` keep their names. A PNG is never named `shot-*`, which
      belongs to the front page (§20).
    - Alt text is one sentence. It counts toward the 800 words of §14, as does
      the image's path, because the count removes only fenced code.
    - A chapter takes on this rule when its own ticket rewrites it.
22. **The site reads in English and in Chinese, and English is the source.**
    - **What has both**: the front page, the book (§13), and the reference
      pages `requirements.md`, `upgrading-to-0.16.md` and `plugins/`. The
      generated pages (`cli.md`, events) and the pages off the path (§19) are
      English only.
    - **Where**: an English page keeps its URL; its Chinese page is the same
      path under `/zh/` — `/zh/`, `/zh/docs/tutorial/`. A switch in the header
      goes to the same page in the other language and remembers the choice;
      nothing redirects on the browser's language, so a first visit is English.
    - **A translation is a file in `doc/zh/`** at its English file's path —
      `doc/zh/tutorial/index.md`, `doc/zh/plugins/agent.md` — so §5 holds. It names
      the git blob of the English file it was translated from, and it never
      carries a fact the English page lacks.
    - **English changes first and never waits for a translation.** A Chinese
      page whose English file has changed since says so at its top and links to
      the English page, and one command lists every such page. No test fails
      because a translation is behind.
    - **A page with no translation** is the English page under `/zh/`, with one
      line saying so; never a 404.
    - **Figures are not translated**: a Chinese page embeds the same `doc/img/`
      file. Its alt text and the numbered legend under a screenshot are.
    - §14's word count is the English chapter's; a translation is not counted.
    - **The slogan and the hero intro in Chinese are the operator's words**
      (§20), never an agent's translation.

## Consequences

- `doc/` has a second reader. A document that reads badly on the site is a
  fault in the document; editing it to suit the site is the fork this forbids.
- The front-page board is only as current as the last deploy, and it is dated
  so it does not claim to be now.
- A board requires a deploy from a machine that can reach the log; a build
  anywhere else ships the *no snapshot* notice.
- The snapshot is taken only where `LINGTAI_DATABASE_URL` is set; the
  operator who runs the deploy decides, by setting it and
  `LINGTAI_SITE_PUBLIC_PROJECTS`, what the page shows.
- A new HTML document in `doc/` is unreachable on the site until it is added to
  `HTML_DOCS`.
- Every chapter is reviewed against §14–§17 and §21, and a reviewer may refuse a
  chapter over 800 words. A test counts the words of the chapters that have one;
  no test counts the reading time or the figures, so the reviewer is the check
  for those.
- Every change to an English page on the bilingual list leaves its Chinese
  page behind until a translation ticket catches it up; the page says so in
  the meantime (§22).

---
*Replaces archived 0035 in [decisions-archive](../decisions-archive/).*
