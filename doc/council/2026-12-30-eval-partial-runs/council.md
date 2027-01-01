# Council: running the evals part by part

Opened 2026-12-30 at the owner's request. Status: **closed 2026-12-31** (`cleanup.md`): design approved (`solution.md`), ADRs 0133 and 0134 committed, tickets #2010-#2017, #1942 and #2019 published under epic #2018 and released.

## Route

Focused: two independent proposals, then each is reviewed blind by a fresh session.

- Why not Mini: question 1 (folder or tag), 2 (held-out cases), 4 (what makes a result stale) and 5 (choice or effect)
  each have more than one credible answer.
- Why not Full: it is a developer's tool, it changes no event, and it can be undone.
- Budget: one proposal round, one review round, at most one targeted revision. No eval that costs money.
- Grilling: skipped, with the reason in `grilling.md`.

## Participants

| Part | Role | Agent, model, effort | Host | Why there |
|---|---|---|---|---|
| Proposal 1 | Pragmatic | codex, gpt-6.3-astra, high | Harbor | 30% memory used, load 0.33 on 4 cores; has the model |
| Proposal 2 | Reliability | claude, claude-opus-5-6, high | Studio | the only host with Claude's models; 36% memory used, load 2.3 on 10 cores |
| Blind review 1, of P-62 (proposal 2) | Architect | codex, gpt-6.3-astra, high | Harbor | a different model family from the author's |
| Blind review 2, of P-37 (proposal 1) | Product | claude, claude-opus-5-6, high | Studio | the same |
| Review 3, of the combined design | Reliability | codex, gpt-6.3-astra, high | Harbor | the Chair, who combined it, runs on Claude |

Resources were read with `orca diagnostics memory` at about 2026-12-31 04:01 UTC.

The Chair discussed the draft with the owner before the council and gave opinions there. They are not in the packets.

## Limits of isolation

Each proposer has a fresh session and its own worktree at `c3b2f0d2b`. They are told not to look for each other's work;
this is an instruction, not an access control.

## Not to be done without the owner

A commit of this directory (the owner said no commits in this discussion), any ticket, any code change, any paid eval.

## Record

- Both proposals reached the same main shape without seeing each other: three levels, one scenario a case, one full run for a pass.
- The blind copies drop the `raw:` marker and the notes to the Chair, and nothing else but one sentence about a missing file, which became "No paid eval was run."
- Proposal 2's author ran the free `layout --dry` twice; pnpm then installed packages in that worktree. Nothing was paid for.
- The combined design differs from both proposals, so it gets one fresh review. That is the last review in the budget.
- Review 3 asked for a revision. The Chair confirmed its first defect in the code, and in the saved answers that neither layout run had met it.
- Version 2 makes the fixes and keeps the shape, so no further round is run; the owner is told it was not reviewed again.
- Authors: P-37 is proposal 1, P-62 is proposal 2.
