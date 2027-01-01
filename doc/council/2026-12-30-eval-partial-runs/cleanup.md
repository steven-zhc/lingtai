# Closure and cleanup

Closed 2026-12-31 on the owner's word in chat, "都按建议" (`approvals.md` of this meeting and of `2026-12-31-missing-use-cases`).

**Basis.** The design is approved, ADRs 0133 and 0134 are committed, and the approved tickets are published and released: #2010-#2017, #1942 and #2019, under epic #2018. Doing them is outside the meeting. Still to come, by a reminder in the Chair's chat: the owner's first full run once #2017 is merged.

## Discussion archive

In `discussion/`: visible text only, no reasoning, tool calls or tool output. Searched for e-mail addresses and keys; none found.

- `chair.md`: the Chair's whole conversation, for both meetings. Orca's own notes and the repeated standing instructions are left out.
- One file for each worker on the Studio, taken whole from its saved chat.
- `harbor-*.md`, `foundry-*.md`: what Orca could still read. Long messages on Harbor were clipped and older ones left out.
- **Missing:** the chats of the Harbor workers up to and including the review of version 13. Orca answers `archive_unavailable`. Their proposals, reviews and audits are in this folder, and their final reports are in `chair.md`.

## Workspaces

Removed one by one with `orca worktree rm`, without force; each was clean and its session had ended. Orca answered `removed: true`, and the lists read afterwards no longer have them. Their branches are kept.

- Studio: `council-evals-p2`, `-r2`, `-final-reliability`, `-v18-reliability`, `-v18-measurement`, `-v19-rules`, `-plan-11`, `-plan-11b`.
- Foundry: `council-evals-v18-pragmatic`.

Already gone from Harbor before closure, not by the Chair, who does not know what removed them: `council-evals-p1`, `-r1`, `-r3`, `-audit`, `-audit3`, `-audit4`, `-r4`, `-r5`, `-final-architect`, `-final-pragmatic`, `-v18-architect`, `-v18-adr`, `-v18-pragmatic` (its second start), `-v19-sync`, `-audit-11`.

Kept:

- `council-evals-plan` (Studio): it has untracked files, 14 ticket drafts in `council-out/`. All are byte for byte in `tickets/draft-3/`, but removing the workspace needs force, which the Chair may not use.
- `evals-layout-poc` (Studio) and its pushed branch: the proof of concept, kept until #2017 is done, as the owner agreed.
