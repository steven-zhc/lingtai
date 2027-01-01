# council-evals-v19-rules

Source: the worker's saved chat `3d62fee3-b132-434b-b088-9c344a83effd` on this Mac, whole. Visible text only: no reasoning, tool calls or tool output.

---

**To the worker** · 2027-01-01T02:48:56

Do a read-only council review of the finished design for Lingtai's evals, checking its rules of comparing and adopting before the decision goes into the ADRs.

1. **Task and role**
   - Task title: "Council review: Lingtai's evals, the finished design", task `task_a8e5f9be101f`, dispatch `ctx_9a711722b0a2`.
   - You are a dispatched worker in Orca. Your session is `orca_session_id:2f100c94-d4f2-4b79-ac55-001f2b553b09` and the coordinator is `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`.
   - Configured `model=claude-opus-5-6`, `effort=high`; quote these if asked.
   - You took no part in the design. Do not look for other reviewers' work, or for earlier versions, reviews or drafts, in other worktrees, folders or chats.
   - You are in a fresh worktree of `origin/steven-zhc/studio`. The design cites `c3b2f0d2b`, and the one later commit only touches documents. Check the design's claims about the code against the files.
   - `doc/council/` may not be in the worktree; the packet stands in for it. The design is in Chinese; write the review in English.

2. **Settled by the owner (do not reopen, but say where the design fails to deliver)**
   - An eval measures whether a prompt with a model does its job and whether it got better. It runs when a prompt changes or a new model is tried; a changed page or case never demands a new run.
   - It must serve every prompt in Lingtai's own TypeScript, not only abilities, and not the projects Lingtai works on.
   - Six steps: test data, expected result, run the prompt, grade, compare, and an agent's summary. One script with a fixed name for each eval, started one way.
   - The conclusion is a recommendation to adopt (采用), for a first deployment and for a changed prompt or model. An agent gives it, so that "as good but much cheaper" can be adopted.
   - Code grades where the answer can be written beforehand, a model only where it cannot, reason before score. Every grader (code, model or aggregate) has one form, and lives in its own file, not in `entry.ts`.
   - A case is right when its three runs are, or when one is wrong and three more are all right. A case changed only when two of its first three runs did. No case may be wrong.
   - Every rule and number of adoption is in `evals/adopt.ts`. What is in use is in `live.json`, which only `--adopt` writes and commits; a run never writes it. Nobody types a hash. Uncommitted code needs no full run.
   - A prompt buried in a large function is refactored first, in its own PR.
   - Each run has one report, the only file the owner or a developer needs to read: advice, git version, model, this run's result, an example of the prompt, and a detailed comparison.
   - The decision goes into the ADRs, English first, with a Chinese version.

3. **Your part: the rules of comparing and adopting, in the design, sample report and patch**
   - Work through: a new prompt; a new model given by `--model`; a new model changed in the branch's code; a model held by a recipe; a first deployment; two branches; a model shared by two evals; a part; `--against`; `--adopt` with and without a run; `--adopt none`; a case right in 3, 2, 1 and 0 of 3; a fault of the case; a held-out case that is wrong.
   - Check the six rows for gaps and for two rows that disagree, every number in the sample report, and each probability stated.

4. **What to report**
   - Only what would make the built thing give a wrong result, cannot be built as written, or is false or contradictory. Leave out details a ticket can settle. "Nothing" is a fine answer.
   - At most about 400 words of Markdown:
     - must fix, each with the sequence of events or numbers that shows it, and the exact text with its replacement;
     - may wait for a ticket, one line each;
     - recommendation: commit, commit with the named fixes, or revise.

5. **Rules and delivery**
   - Read only: do not edit, commit, push, open issues, install anything, start agents, or run any eval (including `--dry`). Do not ask the owner.
   - Cite repository file and line references for code claims, never invent sources or tool results, and do not export secrets. Read CLAUDE.md in full and follow `doc/council/workflow.md`.
   - Prefix outbound machine-generated bodies with `raw:`.
   - Return the whole review as the body of the `worker_done` report (use a body file) and also as the last chat message. Send `worker_done` exactly once, using `orca orchestration send` with `--outcome succeeded` (`failed` only if you could not finish), then stop and return to idle.
   - Reach the coordinator only through `orca orchestration` (`ask`, or an escalation if blocked).

6. **Attached material**
   - The shared council prompt, the design `solution.md`, a sample report with made-up numbers, and the patch against `origin/steven-zhc/studio`.

---

**Worker** · 2027-01-01T02:49:14

I'll check the cited code and the stated probabilities first.

---

**Worker** · 2027-01-01T02:52:09

raw:
# Review: comparing and adopting

## Must fix

**1. A run that is only worse can be advised.** In use: case A 1/3, the rest 3/3, so 58/60. New: A 1/3, B 1/3, so 56/60. Row 3 misses (the one in use is short of the standard), and so does row 4 (2 runs, 3.4%). Code says *worse*, yet row 6 lets the agent advise adopting. The design's row 6 does not list 变差.
- Row 4, `solution.md` and zh ADR: `做对的遍数少了` → `整次“变差”，或者做对的遍数少了`
- Row 4, English ADR: `the right runs fell` → `the run is *worse*, or the right runs fell`

**2. Going back to an adopted version is refused.** B is compared with A and adopted, then B's prompt is reverted. The unit test fails and names `--adopt`. `--adopt A` refuses, since A was compared with A's predecessor, not B. That leaves a paid rerun, or `--adopt none`, which is for unmeasured versions.
- English ADR §7: after `since replaced` add `, unless that run was itself adopted before`
- zh ADR, after `后来被换掉了的`, and `solution.md`, after `那次的建议已经过时`: add `（以前采用过的那次除外）`

**3. Remeasuring the version in use forgets the model.** A branch changes only `STEP_MODEL` to M2, and under 80% of cases are shared. The old prompt is already in place, so the rerun measures M2. `--adopt` accepts it, and M2 becomes the baseline without being compared with M1.
- `solution.md`: `把旧的提示词放回现在的代码里` → `把在用那版的提示词和模型都放回去（模型写在配方里的，改配方）`

**4. "First three runs only" is false for cases.** The sample says so, then gives 20/20 and `align` 16/16. `bar-middle` was 2/3, so that count gives 19/20 and 15/16. Read literally, the ADR makes row 3 refuse a confirmed case.
- Sample: `下面都只算每道题的前三遍。` → `遍数、花费和用时只算每道题的前三遍；做对的题算上再考的。`
- English ADR §7, after `with the same page and labels.`: add `Whether a case is right still counts the second three.` Same in zh.

**5. One run has two verdicts.** `--list` says `2027-01-05-0930 建议采用`; that run's JSON says `keep`.
- `--list`: `建议采用` → `不建议采用`

## May wait for a ticket

- Layout: after a right `null`, production asks again (`packages/verify/src/run.ts:940-942`); a wrong second answer that measures as aligned must not become a fault.
- A case 3/3 in use, now 2/3 and failing its second three, shows only as *wavered*; mark it newly wrong.
- Adding a sample changes the hash of an unchanged prompt.

The stated probabilities and the sample's other figures are right.

## Recommendation

Commit with the five named fixes.

