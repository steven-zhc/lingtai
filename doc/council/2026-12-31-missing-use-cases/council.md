# Council: a feature ticket that has no use cases

Opened 2026-12-31 at the owner's request. Status: **solution version 2, approved by the owner on 2026-12-31; meeting closed** (`cleanup.md`; `solution.md`, sha256 `2938e28c8e6703aebaa92fe7d7c7a05f1691199b614bae0a622b80cce2d29aeb`).

## Route

Mini: one proposal, one independent blind review.

- Why Mini: ADR 0134 §3 and §4 already hold most of a design; what is missing is bounded.
- Why not Direct: it changes which red results stop a ticket (ADR 0132 §8) and amends a proposed ADR.
- Would go to Focused if the owner's answers leave two credible mechanisms.
- Budget: one proposal round, one review, at most one revision. Nothing paid.

## Participants

| Part | Role | Agent, model, effort | Host | Why there |
|---|---|---|---|---|
| Proposal | Product | claude, claude-sonnet-5-6, high | Studio | the host with Claude's models; 44% memory used |
| Blind review of P-14 (the proposal) | Reliability | codex, gpt-6.3-astra, high | Harbor | a different model family; 29% memory used |

Memory read with `orca diagnostics memory` at 2026-12-31 07:19 UTC. Isolation: a fresh session and worktree each; staying
away from other meetings' files is an instruction, not an access control. The proposer is not given the Chair's opinions,
only the owner's settled answers.

## Record

- The review accepted P-14 with changes. Taken: `feature` only, the closed list of reasons for no cases, the test for a thin ticket, the judge
  seeing the claim's source, and what is reused on a new attempt.
- Not taken: hiding derived text from the PR. The Chair found that the cases are committed to the repository (ADR 0132 §1, §7), so "board only" cannot
  hold; the owner is asked. Neither the proposal nor the review had said so.
- The solution was not reviewed again; it says so.
