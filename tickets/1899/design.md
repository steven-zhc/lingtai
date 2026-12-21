The paragraph at `doc/plugins/run.md:18-25` already lists the six names and says "only the environment the action declared". So the new sentence adds **where** the command runs, not a second copy of the environment list. Append it to that paragraph, right after the six names: a `run:` runs on the host, outside the sandbox, even under `sandbox.required: true`. That is why a project's tests may start a database on a local port. For `LINGTAI_*`, add a short "never a `LINGTAI_*` name" next to the existing list rather than writing the list again. The header row already refuses that name at `doc/plugins/run.md:8`.

The Safety chapter is on disk in both languages, so the link is relative from each page:
- `doc/plugins/run.md` links `[Safety](../safety.md)`
- `doc/zh/plugins/run.md` links `[安全](../safety.md)`

`pnpm lint` checks `doc/`, so a wrong path there turns it red.

In the Chinese page, the same paragraph starts "`packages/actions/src/process-action.ts` 里的 `createProcessAction` 通过 shell 在这次 pass 的 worktree 里运行命令". Add the translated clause there, in the same position as in the English page.
