# Council record: estimate a ticket's size and cost before it is claimed

**Stage: closed.** Track 1 is published as #2007 (open, on hold). Track 2 was declined by the owner before any labelling; #938 is closed as not planned. See `approvals.md` section 5 and `cleanup.md`.

## Route and why

Focused: three independent proposals, one anonymous review round, at most one
targeted revision with its own review.

- Not Direct or Mini: the issue leaves seven questions open, and the credible
  answers are different mechanisms (a statistic shown to a person, an agent's
  judgement, a gate, better ticket writing, or nothing).
- Not Full: one bounded feature. Nothing irreversible has to be built to learn more.
- Risks that rule out a lighter route: a stop near the claim touches ticket
  ownership, may add persistent events, and a split writes to GitHub.

| Role | Work | Why it was chosen |
|---|---|---|
| Architect | proposal, then reviews others in a new session | step order, events and ownership |
| Pragmatic | proposal, then reviews others in a new session | smallest thing that works |
| Contrarian | proposal | the evidence questions the premise |
| Reliability | cold review of all three | false stops, races and recovery; has written none |

Product is left out: the owner's need is stated in the issue, and the operator's
cost is a review question every reviewer is asked. Chair does not propose or vote.

## Frozen inputs

| File | SHA-256 |
|---|---|
| `brief.md` | `9de053078e828beb53b7917c833cbdb39502e69533a2a85faf087f8c80662f53` |
| `context.md` version 1 | `892a10ace2d4e20c0cd05b9a77516930aa02d1bb4249dcad0c158891e49ae91f` |

Code baseline: `edc5e24075b11b7a4523d710a7fc2aa0f143163d`, confirmed as the
published tip of `steven-zhc/studio` with `git ls-remote` at 06:47 UTC. Studio's own
checkout stays at `20acbf32d`, 41 commits behind. Only its tracking ref was
fetched. The Chair read code in a separate Orca worktree, `council-938-evidence`.

## Placement samples

Orca memory diagnostics. macOS memory pressure and Linux available memory are
different measures.

| Sampled (UTC) | Studio | Foundry | Harbor |
|---|---|---|---|
| 06:42:49 | 4.2 of 16 GiB available, load 3.6 on 10 cores, swap 8.6 of 9.2 GiB | 27.8 of 32 GiB, load 1.4 on 12 | 10.5 of 15.3 GiB, load 0.3 on 4 |
| 06:47:07 | 6.2 GiB available, load 3.7, swap 8.2 GiB | 27.8 GiB, load 1.9 | 10.6 GiB, load 0.2 |

Project setup is `ready` on all three. Agents able to run now: Studio has Claude,
Codex and Antigravity; Foundry has Codex (no Claude model list, Antigravity signed
out); Harbor has Codex only. `gpt-6.3-astra` is on Harbor and Studio, not Foundry.
Remaining quota was not checked anywhere.

## Proposal dispatches

Run `run_573c6ad66456`, started together 06:48:15 to 06:48:26 UTC. Every receipt
says `ready`, structured chat, base ref `edc5e24075b11b7a4523d710a7fc2aa0f143163d`.
Before that the Chair fetched `steven-zhc/studio` on Foundry and Harbor and
confirmed the commit exists there. Their checked-out branches did not move.

| Role | Host | Agent and model, from the receipt | Task / dispatch | Why this host |
|---|---|---|---|---|
| Architect | Harbor | codex, `gpt-6.3-astra`, high | `task_7d57bee9073b` / `ctx_42f5f81afb85` | the requested model is there and not on Foundry; healthy |
| Pragmatic | Foundry | codex, `gpt-6.1-sol`, medium | `task_85bb4573ac34` / `ctx_014d812a7fe0` | most free memory, no swap |
| Contrarian | Studio | antigravity, `gemini-helium`, no effort set | `task_5e7ed2425ee5` / `ctx_cb314d77af06` | only host with this agent signed in; Studio is strained, so one worker at a time there |

- These are supervised Orca workers given the role prompts. They are **not** the
  registered `lingtai-council-*` bots, which were not used.
- Orca's placement guide would keep work on Studio when the project is usable
  there. The owner's instruction to schedule across the Fleet replaces that.
- Packets are held outside this folder until reviews are frozen. SHA-256:
  architect `2133563b…`, pragmatic `077a2be3…`, contrarian `10ad8b69…`.

## Isolation, as it really is

- Separate sessions and separate worktrees. The published commit holds no
  council folder, so the two remote workers cannot read this meeting's files.
- The Studio worker runs as the same user as the Chair and could read this
  folder. The packet tells it not to look. That is a rule, not an access control.
  No proposal is written here until all three are in.
- Which proposal came from which role is kept out of this file until reviews are frozen.

## Transport observations

- The voice-outline hook **did** run on the first `worker_done` mail to the Chair:
  the body arrived with a machine-made outline and a "to confirm" line added. It
  did not block. The `raw:` marker and the V2 patch therefore do not cover this
  worker route. The Chair uses the worker's original text, never the outline, and
  treats the added "to confirm" line as no request to the owner.

## Proposals, frozen

All three workers reported `succeeded` by 06:50:58 UTC. Files are the mailed text,
unchanged except that the `raw:` transport line is removed. Letters were drawn at random.

| File | SHA-256 |
|---|---|
| `proposals/proposal-a.md` | `243dcc2c33276b21e05510954488ad86da8140a111c4f5210342cbb29a5bb4df` |
| `proposals/proposal-b.md` | `50db5bc161f490346df373499bf8375749eebaa41bd328bd62e608a3973d9811` |
| `proposals/proposal-c.md` | `096bb8d05876e4fb7db5be21a69d461cf19193b9cabc749c5889a5dee27d9455` |

All three advise against a pre-claim estimator. Because one evidence packet fed all
three, reviewers are asked whether the packet led them there, and must argue the other side.

A proposal corrected two statements in `context.md`. The Chair confirmed both in
code and sent reviewers the corrections beside the unchanged version 1:
the body is fetched twice before a claim, not once; and #1727 leaves renames and
long lines a little room, not none. Neither changes the measured figures.

## Review dispatches

| Reviewer | Reviews | Host | Agent and model |
|---|---|---|---|
| 1, Architect role, new session | the two it did not write | Harbor | codex, `gpt-6.3-astra`, high |
| 2, Pragmatic role, new session | the two it did not write | Foundry | codex, `gpt-6.1-sol`, high |
| 3, Reliability role, wrote none | all three | Studio | claude, `claude-opus-5-6`, high |

Hosts sampled 06:51:26 UTC: Studio 5.9 GiB available, load 3.7; Foundry 27.8 GiB,
load 2.2; Harbor 10.3 GiB, load 0.7. The Studio proposer had finished before the
Studio reviewer started. Claude runs only on Studio, so that placement had no alternative.

Limits of the blinding: each remote reviewer's host holds only the saved session of
the proposal that reviewer does **not** review. The Studio reviewer could reach this
folder and the Studio proposer's temporary file; it is told not to. No access control
enforces that.

## Review dispatch receipts and late evidence

| Reviewer role | Task | Dispatch | Addendum 2 message |
|---|---|---|---|
| Architect | `task_b2308c814036` | `ctx_b2a9787edf73` | `msg_cd154f2d89f3` |
| Pragmatic | `task_d904fc497a51` | `ctx_a2eb8b154453` | `msg_2aacf0753d94` |
| Reliability | `task_9affe865b7c9` | `ctx_8476525cdb8c` | `msg_14449e9e8abb` |

While the reviews were running, the Chair found that context version 1 had not counted tickets that ran out of rounds, which the issue names. The measurement is `context-addendum-2.md` (SHA-256 `d6c977536eb281c9a355e1a58da9889c82b2a72010924137c0901ef10ee3bb9d`). The proposals were already frozen and did not have it. The same text went to all three reviewers; the receipts show the messages were accepted, not that they were read. Each reviewer was asked to state its effect on scores and verdict.


## Blind reviews, frozen

All three workers reported `succeeded`, and each review says it took addendum 2 into
account. Files are the mailed text without the `raw:` line.

| File | Mail | SHA-256 |
|---|---|---|
| `reviews/review-01.md` | `msg_79ea0e17fc23` | `f23055fba729415b58fdca8dad54714a5c1f0a8cf6b617a4637db7f2ad75f7ff` |
| `reviews/review-02.md` | `msg_f7b07e1ed44c` | `c19d850bb23f3d53016604b64478b47742b46a26f8c7399a7e553d54d16a4c07` |
| `reviews/review-03.md` | `msg_3fbf4a0bfbf0` | `f2385667651ce1db1ff97cfebe31d4b29e24d18c3d9d149e2c49563d57e45290` |

Weighted totals out of 5, checked by the Chair against the listed scores:
A 4.65 and 4.35; B 3.30, 4.00 and 3.65; C 4.45 and 4.15.

Authors, revealed only after the reviews were frozen: **A** Pragmatic role (Foundry,
`gpt-6.1-sol`), **B** Contrarian role (Studio, `gemini-helium`), **C** Architect role
(Harbor, `gpt-6.3-astra`). No reviewer scored a proposal from its own role.
Reviewer 3 reported that its session loads an index of operator notes by itself and
that it did not use them. The voice-outline hook again added an outline to two of
the mails; the originals were used.

## Combined design and its fresh review

The reviewers' offline test was in no proposal as a recommendation, so the combined
design is materially new and workflow section 5 requires a fresh review. Facts checked
first are in `context-addendum-3.md`
(`763cbd04f31abaa33c1e1ba0bf28b65fe462ddb0108648ca5dd38518cc37ab63`).

- Draft reviewed: `solution.md` version 1, `72f07df8ae61fce9fd04ca6995941f59712f07b9de19cb7e7c7da8bd06162cbf`.
- Reviewer: new codex session, `gpt-6.3-astra`, high, on Harbor. `task_5cc0fa537a09` /
  `ctx_cde165c4ed05`, receipt `ready`, base `edc5e240`. Packet SHA-256 `ef34bf97…`.
- Sampled 14:48:42 UTC: Harbor 10.6 GiB available, load 0.75 on 4 cores; Foundry
  27.8 GiB, load 1.39 on 12. Both had room. Harbor was chosen for its model: the
  design's base came from the model on Foundry, and the Chair drafted it with Claude.
- Limit: the same model wrote proposal C, which supplied part of the wording, and
  reviewed A and B. The session is new, not the model. Earlier reviews, scores and
  dissent were withheld and the packet says so. Older sessions exist on that host and
  the reviewer is told not to open them; no access control enforces it.

## Fresh review result and version 2

- `reviews/review-04-combined.md`, mail `msg_d659d80e1aa3`, SHA-256 `e774ef50b42a8b27670555c9d4a9c6f59977c9b363e7e8d56b0ed22244ffd6a0`.
  Outcome: **rejected**, 3.25 of 5. It recommends the guidance alone and closing #938 as unmeasured.
- The Chair checked its blockers. The pass-rule gap follows from the text of version 1.
  The mixed dollar sum breaks the brief; the split figures are in `context-addendum-4.md`
  (`0544c87165544a64e11e1bdf869a7c6e8d39dccda2097c0cd676c53aa31bc5f6`). The other two were
  accepted on reading the design and the cited code.
- Version 1 is kept as `drafts/solution-v1-rejected.md`.
- **Version 2, for decision:** `solution.md`, SHA-256 `74d17876d9090fde97956f44adbfa6e8605ece72f93249d1691a010b73c0da7f`.
- Version 2 only removes the test and uses wording and outcomes reviewers had already
  assessed, so no further review was ordered. Nobody reviewed version 2 as a whole.
- Dissent kept: all three round-one reviewers wanted an offline test before closing.

## After the owner's decision

The owner approved only the sizing passage of version 2, kept #938 open, and asked for a
stricter offline study with a new independent review. The two tracks do not wait for each
other. The exact scope is in `approvals.md`; `solution.md` version 2 is unchanged.

| Track | Work | Host | Agent and model | Task / dispatch | Base |
|---|---|---|---|---|---|
| 1 | Ticket Planner | Studio | claude, `claude-sonnet-5-6`, high | `task_109d8d887598` / `ctx_8aa38c4cd35a` | `c143265d` |
| 2 | Study design | Foundry | codex, `gpt-6.1-sol`, high | `task_a3240efcdbee` / `ctx_89b530df255c` | `edc5e240` |

- Both receipts say `ready`. Packet SHA-256: planner `ed66c442…`, study `6310b283…`.
- Sampled 17:26:05 UTC: Studio 4.5 GiB available, load 8.0 on 10 cores; Foundry 27.8 GiB,
  load 1.9 on 12; Harbor 10.7 GiB, load 1.5 on 4. The Planner prefers a Claude Sonnet model,
  which runs only on Studio. The study went to the host with the most room.
- `steven-zhc/studio` was published at `c143265d` by then. The Planner uses that tip. CLAUDE.md,
  `doc/tickets.md` and both ticket-writing skills are the same there as at `edc5e240`.
- Next: a fresh Auditor for the draft, and a fresh reviewer for the study. The study's
  reviewer should not use the model that designed it or the one that wrote review 4.
- The list of study cases is kept out of this folder and out of reports to the owner,
  because the owner is the likely labeller and should not see it early.

## Track 1: ticket draft and audit

- Planner reported `succeeded` (`msg_e36a5d78dc10`). Saved word for word as `tickets/plan.md`
  (`354807841ce45c09015fe262fdd146d27dcf941d5a8cd5f096509a327de0f569`) and `tickets/T1.md`
  (`df3c80c6c9727e057e878702f21e7ae12304c1acf235b2669ff587ded8c51949`). One documentation ticket, on hold by default.
- Planner's open question Q1: the passage asks for a wide change's reach in *Watch out*, a row
  CLAUDE.md keeps for traps. The Auditor is asked for an own view.
- Auditor: new codex session, `gpt-6.3-astra`, high, on Harbor. `task_27526f2c07f5` / `ctx_76bf29ff7746`, base
  `c143265d`. Packet SHA-256 `b94040ee…`. The model differs from the Planner's. It is the
  model that suggested the passage in review 4, so its view of the wording is not independent
  of that review; the wording itself is already approved by the owner.
- On Harbor only the remote-tracking ref for `steven-zhc/studio` was fetched. Its checkout and branch did not change.
- Audit of version 1: **ready**, no blocking findings (`msg_a5316161fde1`), saved as `tickets/audit.md`
  (`81dffc45799247fbf5dd062ad3768736d3fe7b61a2bae50516ff6128843c03f9`). It suggested shortening the ticket.
- The Chair applied the Auditor's own replacement text and cuts, nothing else, giving `tickets/T1.md`
  version 2 (`dce4206c3db0ad69d9ee1f6e7804cb4b2bf1b442cac8386284210d728d1575bf`). Version 1 is
  `tickets/T1-v1.md`. The approved passage is unchanged, checked by script against `solution.md`.
- The same Auditor is checking the exact version 2 text: `task_b18c1c6a85a6` / `ctx_6d24207d4af5`.
  This is a follow-up in the same session, not a fresh audit.
- Version 2 check: **ready** (`msg_4ab66f94ddae`), same digest, nothing the worker needs was lost. The
  diff command in Done when fails in the audit checkout, which has no local studio branch; the
  Auditor read the code and expects it to work for the agent Lingtai dispatches. Not run there.
- **Track 1 now waits for the owner's publication approval of `tickets/T1.md` version 2.** Nothing is published.

## Track 2: study protocol and review

- Designer reported `succeeded` (`msg_8fd9d8afd887`). Saved word for word as `research/protocol-v1.md`
  (`e83bfc2dc4a472304b387844497a9f5ef909f2bb970bd7f353c27b9439cc2511`).
- The Chair's free check found that version 1 leaves one usable case, so it cannot run as written:
  `research/feasibility-1.md` (`43e8b093961e3b3b2ab815cd163ad6ebe4359a8b41691eb8b2b338ac33c24f42`). Read-only; no model was called.
- Reviewer: new claude session, `claude-opus-5-6`, high, on Studio, 17:39:42 UTC. `task_5cfe0bcad861` / `ctx_1db7363365cd`,
  base `edc5e240`, packet SHA-256 `ac9d7dfb…`. Studio had 5.3 GiB available, load 5.9765625 on 10 cores.
- Why this model: it is neither the designer's (`gpt-6.1-sol`) nor that of review 4 (`gpt-6.3-astra`).
  Limits: it is the Chair's model, the model of review 3, and the one the protocol would test.
  Studio also holds this folder; the reviewer is told not to open it, and nothing enforces that.
- Review 5: **rejected**, 3.05 of 5 (`msg_fce8be79c546`), saved as `reviews/review-05-protocol.md`
  (`fb10392ddbc51b1da13836f1f9e554e866f65ccb866d23791a337695fdf43a4b`). It would accept a smaller free stage on ticket
  text alone, with no money approved now. The Chair recomputed its figures and they match.
- Text-only sample checked: 18 pairs, readable by a person. `research/feasibility-2.md` (`17867e17c47595c0c5006a8c19cac1229b2fbf5fe0f6dd429958d2e4f6742db9`).
- One revision sent to the designer, same session: `task_e86d03e54343` / `ctx_dc2963aaba3a`. The reviewer of version 1
  then checks version 2. If that check still finds a blocker, the owner gets it as an open blocker.
- Version 2 arrived (`msg_a959411b4c1f`): `research/protocol-v2.md`
  (`c3de4bdf9dab9178fd33e393aab1e320cf6011816575c37efed6942a2d114090`). It asks only for a free, text-only labelling stage.
- Check of version 2 by reviewer 5, same session: `task_16b7690af2e9` / `ctx_7a9375e1b22d`. It supplied part of the
  new text, so this is a check of the fixes, not a fresh independent review.
- Check of version 2 (`msg_8dcfd8922915`): **ready with five small edits**, 4.15 of 5, no blocker once
  edited. Saved as `reviews/review-05-protocol-v2-check.md`
  (`16c4d9183ab8e9056506308218fd7d4d62b9f658bbd37bdcf25ad09d079cd43d`).
- The Chair applied those edits with the reviewer's text and adjusted the sentences they touch:
  `research/protocol-v3.md`, SHA-256 `0895632a8de3d06ecddaaa8bfdbfb05ada6cdfd523868c9ea8c3544824b2e7fd`.
  **This is the version for decision.** Nobody has reviewed version 3 as a whole.
- Dissent kept: the designer and the reviewer both say that declining the free stage is reasonable.

## Track 2: free stage

- Approved by the owner at 18:33:15 UTC (`approvals.md`, section 2). Prepared by the Chair between 18:33 and 18:38 UTC;
  no worker, no model call, no spending by the study.
- Run folder on this Mac, outside every worktree: `~/study-938-v2/2026-12-30-a/`. It holds the key and must not be copied here.
  Manifest SHA-256 `b27b0a568e562207bce553df48ec38a7e43211a66b84ff17eb24611cfa28923b`;
  script `1198b16fc7ee06c85582819ad436e8bdc926a0383945ae2c6c3c08f4d5fb264b`;
  export query `2d8e4ae7889d63675c0de351c9b20631c65db066edf28d305fd737d0a78cc55b`.
- Log cutoff: event sequence 121834, 2026-12-30T17:11:58.375Z. The registry holds exactly 20 tickets.
- Result: 18 pairs, 36 packets, 287,057 characters after masking, longest 21,299, all with a Problem row.
  No packet holds its own ticket number.
- 404 of 1360 first claims record no title, kind or body, 0 of them inside the window; none is in the registry.
  They were left out and logged. The Chair read "missing provenance stops preparation" as being about the log cut and the registry.
- The first export read split children from the wrong field. It was fixed before anything was frozen or shown.
- The script was rehearsed on made-up tickets, and its first screen on a copy of the real run. Nobody else reviewed it.
  It cannot change once the owner starts.

## Publication and labelling decision

- Track 1: the owner approved `tickets/T1.md` version 2 as it is (`approvals.md`, section 3). Published and read back as #2007 (`tickets/published.md`).
- Track 2: the owner chose to go on to labelling (`approvals.md`, section 4). The pre-check had not been started when this was read.
- No workspace cleanup yet: the study is still open.

## Free stage: no labels found

- The owner answered on item 4 (event e69) that the labels are frozen and asked for the report.
- At 22:31 UTC the run folder held only the files from preparation: no pre-check answers, times, sheets or freeze record.
  The folder had not changed since preparation, the script is not running, and there is no other study folder in the owner's home folder.
  On a copy of the run, the script saved an answer as it should.
- No report was written, because there is no data. The packets and key are unchanged. The Chair asked the owner what happened.
