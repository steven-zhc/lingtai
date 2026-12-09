## Shape for #1621

The change is confined to `unpricedRow`'s `detail` in `apps/cli/src/doctor.ts:2978-2983` and its one test in `apps/cli/unit/limits-row.test.ts:58-66`. The call site at `doctor.ts:3767`, the `title`, the `name` and the `info` status stay as they are. `doctor-scope.test.ts:36` only checks `row.project`, so it needs no edit.

**Build the bound clause once and use it in both branches.** Today the bound is a separate `·` segment after either branch (`doctor.ts:2982`). In the new text it is the end of the sentence, so compute it once, before the branch:

- `ceiling.turns === UNBOUNDED` → `its ${wall} wall time and has no turn limit`
- otherwise → `its ${turns}-turn limit and its ${wall} wall time`

`ceiling.wall` is always set (ticket, Edges), so there is no third case. The trailing segment becomes `Used at ${keys.join(', ')}.`, with sentences separated by spaces instead of `·`.

**The antigravity branch.** The ticket gives this sentence's meaning but not its words. Keep the three facts that `doctor.ts:2980` states today and that `tickets/1302/design.md:85` set out:
- it names its model;
- a fetched rate row lets the daily dollar limit count its spend;
- the per-run dollar limit never stops it.

The ACP bound is cited there as `packages/agent/src/acp.ts:53–54`. Something like: *antigravity's runs report tokens but no cost, though they name their model: with a fetched rate row the daily dollar limit counts their spend, but the per-run dollar limit never stops one, so each run is stopped only by …* followed by the shared bound clause. Do not reuse the copilot wording *the dollar limits do not count them*. For antigravity that is false, and it is the trap in the ticket's Watch out.

**The docstring at `doctor.ts:2965-2970`** still says *"names no model, so `run.usd` and the day's ceiling do not see its runs"* for every ACP agent. Since #1302 that is wrong for antigravity, and this ticket is the wording pass for that row. Fix it in the same edit (one clause: *except antigravity, which names its model*).

**Tests.** Replace the `toContain` checks in `limits-row.test.ts:63-64` with exact `toBe` matches:
- copilot with `turns: 300`;
- copilot with `turns: unbounded`;
- antigravity.

The Done when fixes the copilot strings exactly. For antigravity, test exactly whatever sentence you write. Nothing else in the repo pins the old text. `tickets/1302/design.md` and `doc/milestone/0.16.0/0.16.md:104` are historical and are left alone.

**Checks.** This is a string-only change, and `pnpm typecheck` plus `HOME=/nonexistent pnpm test` cover it. No integration test reaches it.
