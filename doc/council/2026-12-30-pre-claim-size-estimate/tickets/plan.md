# Ticket plan: the sizing paragraph (one ticket, not published)

## Approved version

- Solution version 2, SHA-256 `74d17876d9090fde97956f44adbfa6e8605ece72f93249d1691a010b73c0da7f`. The digest is copied from the task packet. I did not recompute it, because the file sits in a council folder I was told not to open.
- Approved part only: the "Size it before filing" passage from section 4, added to "Opening an issue" in CLAUDE.md. The owner's decision overrides the rest of version 2 where they differ: #938 stays open, so section 1 item 3 and section 8 step 2 (close #938, post a closing note) have no ticket.
- Repository read at `c143265ddca52ea7b6e3255155acd60ea3b014ed` (checked first). Line numbers below are at that commit.
- Publication is not approved. Nothing was created, edited, labelled, commented on, committed or pushed.

## Requirement to ticket

| Requirement | Source | Where in T1 |
|---|---|---|
| R1. The passage is added word for word | owner item 1; section 4 | Fix; Done when 1 |
| R2. It goes in "Opening an issue", once, and nowhere else | section 4; section 8 step 1 | Done when 1 and 2 |
| R3. A placement is chosen and checked | this task | Fix; Done when 1 |
| R4. The repository skill still points to CLAUDE.md (`.claude/skills/write-ticket/SKILL.md:11`) | section 8 step 1 | Done when 2 (that file is not changed) |
| R5. No rule contradicts the passage | section 8 step 1 | Checked here; one tension, open question Q1 |
| R6. No estimate, warning or stop before a claim | owner items 2 and 3; this task | Out of scope |

## T1

- **Stable ID:** `T1`, marker `council:2026-12-30-pre-claim-size-estimate/T1`
- **Title:** `docs(claude): Opening an issue asks a ticket's writer to size it before filing`
- **Kind:** `documentation`
- **Labels:** `documentation`, `lingtai:hold` (default hold, `CLAUDE.md:71-74`; both labels exist in the repository). No assignee at publication; lifting the hold and assigning are the owner's.
- **Body:** the TICKET-T1 part below.
- **Dependencies:** none, so no blocked-by edge. The offline study does not block it (owner item 2). I searched the bodies of the 44 open issues for `CLAUDE.md`: only #1414 and #1335 mention it, and in the lines that do, neither asks to edit this section.
- **Epic:** none. **ADR:** none; no scheduler, event, recipe or board behaviour changes.
- **Why one landable unit:** one paragraph in one file, one decision, undone by reverting it. It is a documentation ticket of its own (`doc/tickets.md:95`).

### Placement

Between the hold paragraph (`CLAUDE.md:71-74`) and the blocked-by paragraph (`CLAUDE.md:76`).

Reason: how many tickets to file is settled before their dependencies are set and their bodies written. The passage ends on "Order dependent tickets with GitHub's blocked by", which leads straight into the paragraph that says how (`CLAUDE.md:76-117`). The cost: it names Watch out before the table that defines it (`CLAUDE.md:125-135`). The end of the section was the other candidate; a writer would reach it only after drafting the body.

## Duplicate check (GitHub, open and closed, 2026-12-30)

No open or closed issue found that adds this passage or a sizing rule to CLAUDE.md.

`gh search issues --repo steven-zhc/lingtai --limit 30`, once for each query: `"Size it before filing"`; `sizing`; `ticket size`; `"one sitting"`; `"one attempt" ticket`; `CLAUDE.md "Opening an issue"`; `split ticket CLAUDE.md`; `write-ticket`; `oversized ticket`; `too big ticket`; `smaller tickets`; `"before filing"`; `council:2026-12-30-pre-claim-size-estimate`. Also a title search for `CLAUDE.md`, the open `documentation` list (#1990, #1942) and the open-body search above.

Nearest, none a duplicate:

- #938 (open): asks Lingtai itself to estimate size before a claim. Different work, and not touched.
- #817 (closed, completed): rewrote `doc/guide.md`, with a section on sizing. Not CLAUDE.md.
- #1659 (closed): added the Use cases text to CLAUDE.md and the skill. No sizing rule.

## Open questions

**Q1. Watch out (not blocking; needs the owner's yes or a change to the wording).** The section defines that row as "the trap — what costs money, or fails silently, or has already been got wrong once" (`CLAUDE.md:130`) and says to leave it out when there is no trap (`CLAUDE.md:135`). The approved passage says to give a broad mechanical change's expected reach there. A writer who sees no trap in that reach could read the two either way. They agree if a wide reach counts as something that costs money. I did not reword anything; T1 leaves both texts as they are and puts reconciling them out of scope.

## Notes, not part of T1

- The passage writes "blocked by" without the italics the section uses (`CLAUDE.md:76`, `:93`). Kept as approved.
- `.claude/skills/write-ticket/SKILL.md:26` says the acceptance script is written at `design`; `CLAUDE.md:146` says `implement`. Seen on the way; unrelated to this ticket.
- There are two different skill files. I read both: `.claude/skills/write-ticket/SKILL.md` (this repository's, defers to CLAUDE.md) and `doc/skills/write-ticket/SKILL.md` (the one Lingtai's users copy, `doc/tickets.md:112`).
- #1118: I checked its body and comments on GitHub as they read today. I did not read the event log, so I have not verified what the body said at its claim; T1 does not claim it.
- Done when 1 was run on a scratch copy of CLAUDE.md outside the repository with the paragraph inserted (prints `ok`) and on the current file (fails).
- I opened no council folder and saw no other agent's files. The role asks for files under `tickets/`; this task is read-only, so both parts are delivered here instead.

## Added by the Chair after the audit

The plan above describes T1 version 1 and is unchanged. Version 2 shortened Want, Edges and Done when, using the Auditor's text. "Done when 1 and 2" in the table is now the single diff check, and the scratch run noted above was of the removed script.
