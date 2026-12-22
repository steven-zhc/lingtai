**#1734: shape of the change**

**The ticket's grep matches three lines, not two.** Running its own `Done when` command in this worktree prints:

- `doc/operating.md:1470` and `:1471`: the two table rows the ticket names.
- `doc/milestone/0.17.0/acceptance-zh.md:551`, which the ticket does not mention. It is a row in the 0.17.0 acceptance log, dated 12-09:
  `| Studio | 12-09 | 已开票 | launchd 服务名带 Nextloom（`ai.nextloom.lingtai.daemon`）→ #1733（改名 + doctor 提示旧 plist）、#1734（文档），都 hold |`

There is no Chinese copy of `operating.md` under `apps/site`. The same grep finds nothing there, so the ticket's "any Chinese copy" clause has nothing to edit.

**The two rows in `doc/operating.md`.** Change only the filename in the macOS column, to `~/Library/LaunchAgents/lingtai.daemon.plist` and `~/Library/LaunchAgents/lingtai.board.plist`. Leave the systemd column as it is. The new names match the labels #1733 put in the CLI:

- `apps/cli/src/service.ts:140`: `export const LAUNCHD_LABEL = 'lingtai.daemon'`
- `apps/cli/src/service.ts:144`: `export const BOARD_LAUNCHD_LABEL = 'lingtai.board'`

Do not add a note about the old plist, or about moving off it. #1733 decided on 2026-12-16 that nothing warns about an old plist, so a migration paragraph here would document behaviour that does not exist.

**The milestone line (decision).** This line is a historical record, so change as little as possible. Delete only the backticked label in the parenthesis, `（`ai.nextloom.lingtai.daemon`）`. Keep everything else, so it still reads `launchd 服务名带 Nextloom → #1733（…）、#1734（文档），都 hold`. "带 Nextloom" already says what was wrong, so the row keeps its meaning.

- Do not put the new name in its place. On 12-09 the record was about the old name.
- Do not correct `doctor 提示旧 plist` to match the later decision. It records what was ticketed that day, and the record is not the place for what was decided afterwards.

This is the only edit that makes the `Done when` grep come back empty. Leaving the line alone would fail the ticket's one checkbox.

**Leave these alone.** Other files under `doc/` mention `nextloom` without the `ai.` prefix: `roadmap.md`, `design/*.md`, `decisions-archive/0018` and `0022`, `backlog.py`, and the `nextloom-ai-admin` reference in `operating.md`. The `ai\.nextloom` grep does not match them, they are project or brand names rather than the plist label, and `nextloom-ai-admin` is out of scope by name. Files in `decisions-archive/` are also kept unchanged by rule (`CLAUDE.md`: "kept unchanged in `doc/decisions-archive/`").

**Edges.** This changes docs only. There is no read, restart, concurrency, retry or null case to handle, and no later ticket pays for it.

**Checks.** No unit test reads these files, so the build steps (`pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`) only show that nothing else broke. The real check is the grep coming back empty. If `pnpm fmt:check` covers markdown, keep the column alignment the way `oxfmt` leaves it: the new filenames are shorter, so the rows may need re-padding.
