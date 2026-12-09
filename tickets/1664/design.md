I haven't written a design note for #1664, because the ticket already settles the shape. Its edges are all decided or marked as not applying, so I have no questions either.

The worktree has everything the implementing agent needs:
- **Blocker #1661 is here:** `doc/zh/README.md` defines the front matter (`source:` and `blob:`, the blob taken with `git hash-object doc/<path>.md`) and has the term table.
- **The check script exists:** `pnpm docs:zh` runs `scripts/zh-status.ts` (`package.json:25`).
- **The source files are the right ones:** `doc/tutorial.md`, `doc/team.md` and `doc/local.md` are present and come to 812, 822 and 776 words, the 2410 the ticket expects.
