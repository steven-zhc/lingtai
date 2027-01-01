# Approvals

| When | What | By | Words |
|---|---|---|---|
| 2026-12-31 05:28 UTC | `solution.md` version 2, sha256 `c8e7ca39e3278124c8318c8ef08887e629043d8da79399890f68843f7991c793` | the owner, in the Chair's chat | "都按建议" |

The same answer settled the open decisions, each as recommended:

1. Version 2 is approved. Next come ticket **drafts**; publishing them needs a separate approval.
2. Layout passes with two large pages before it can be turned on.
3. No choosing by difficulty across scenarios now; it goes in the case's name.
4. `pnpm evals act` leaves the held-out cases out.
5. The trial files are copied to `LINGTAI_HOME/evals/trials-2026-12-30/`, outside the repository. They hold real tickets and spending and are
   never committed or put in a packet.

Not approved: any ticket on GitHub, any code change, any paid eval.

## 2026-12-31, on ticket draft 4

The owner, in the Chair's chat: "可以单独开个小会，然后大页面也同意你的建议。开完小会之后，哦，同意开第三次评审。"

- The large pages come from the script (E8), as recommended.
- A third audit of draft 4 is approved, after the separate small council.
- Publication of draft 4 is **not** approved by these words; it is asked again after the audit.

## 2026-12-31 分项打分（owner, in chat）

“基本上我这个是满意的。我们把这个落到文档当中”。Approved: the grading structure in `grading-research.md`, with a reason for every score.
Not approved by this: publishing tickets, the result format (being asked), or any code.

## 2026-12-31 Results are data (owner, in chat)

The owner did not accept a Markdown summary as the result: data and display are to be separate, the data saved as JSON now, the display later,
with a hash that says which prompt it is about. Written down in `results-format.md`. No ticket publication, code or commit is approved by this.

## 2026-12-31 Words of the evals (owner, on the item)

"同意，改好后提交并推送", for `doc-edit-held-out.md` version 1. Done: commit `ddfa1ae1c` on `steven-zhc/studio`, two files, read back from the remote.

## Waiting: publication of ticket plan draft 8

`tickets/draft-8.sha256` = `b9669dbde6773efdf1216d1c816081811fdb726460fcb545f40aafb6e235cfcc`, ten tickets, four edits, and `evals/grading.md` first. Asked on the item 2026-12-31. Not approved yet.

## 2026-12-31 Each run is compared (owner, in chat)

Every run should end with a comparison: better or worse than before. Draft 8 is therefore not published; draft 9 adds it.

## Asked, not answered: publication of draft 10

Draft 10 (`tickets/draft-10.sha256`, sha256 `36112f682e22e41e4ff4354af65f823e9c5c5b42d2558a8048e4fa3ad195e19c`) passed audit 7. Asked on the item and in chat: publish the eleven tickets, make the four edits and push `evals/grading.md`; and approve that a changed page file needs a new full run (changes design version 2, §3.4).

## Draft 10: not published; the owner corrects what an eval is for (chat, 2026-12-31)

The design is approved first, tickets are decided after. An eval says whether the prompt is good and whether the model gives us an ability; it is run when the prompt changes or a new model is tried. A changed page does not mean a new run: the ability has not gone.
So the freshness rule of version 2 (§3.4) and draft 10's stricter one are both withdrawn. `solution-v3.md` (sha256 `e6a02602ab16fd4237a5eec3e8a88da6594f02a729d44b6f3e017d31852bdf87`) says it; asked for approval. Draft 10 is out of date (E3 most, and E2b's refusal of `--model` with `--full`).

## Version 3: not approved, not complete enough (chat, 2026-12-31)

The owner: the idea is there, but the JSON of a result and how the folders are managed are missing. `solution-v4.md` (sha256 `a54356dfd46d70f04c9d842906714ee6724d37c55eab7f66605701420b83b2c1`) adds both; asked for approval.

## Version 4: not approved, not complete enough (chat, 2026-12-31)

The owner: nothing says what goes in a case's files, how to write them, or how to test. `solution-v5.md` (sha256 `090cc07d7eeb8730070129c4be6e5e5f7f16eaf35f4bd441d588a37c43bb7d24`) adds both; asked for approval. New in it, not reviewed: the field names of act's `case.json`.

## Version 5: not approved, one part missing (chat, 2026-12-31)

The owner: what a result holds is enough. Missing: where the ability, the prompt, the model and the grader of an eval are named, how a prompt is tuned, and where the results go when some or all abilities run.
`solution-v6.md` (sha256 `54f9c15d5c7c8ee7d80b15d053d68bdf8d06ad169ea4cb90116221d06cf61107`) adds them; asked for approval. New in it, not reviewed: one list of evals in code, and several abilities in one command, one result file each.

## Version 6: not approved, too narrow (chat, 2026-12-31)

The owner: evals must grow to every prompt in Lingtai, not only the abilities. An eval names which file and prompt, or which function gives the final prompt, and how it is called.
`solution-v7.md` (sha256 `bb85395a7d9e7dbf947186210924cf39c236d442cb9e930c8b86fcddd60919c6`) does that. It changes the design enough to need a fresh review, so it went to one before the owner is asked to approve it.

## Version 7 reviewed; version 8 asked

The review of version 7 (`ctx_86b65b9208af`, codex) said revise, 2.95 of 5. `solution-v8.md` (sha256 `a9741b53c2ec4c90943752655c7f83a538187de374086e9e5553dcbd7a2e6e68`) takes every finding but one: layout's 20 case files are rewritten to the one form, since they move anyway. Not reviewed again. Asked for approval.
On act, the finding that the model's original action be graded stays with the earlier ruling (grade what the runner sent, from the first answer), and goes to the act ticket.

## Version 8: not approved; one conclusion for every eval (chat, 2026-12-31)

The owner: "pass" does not suit a prompt that is not an ability. One term for all: is an upgrade recommended. For a new ability or prompt that means the first deployment; after that, a changed prompt or model.
`solution-v9.md` (sha256 `b13730021951061f959d3cd360dad15de2a09f49cf2c67b68205861b2061d082`) says it; asked for approval. The Chair's own choices in it, not reviewed: the `live` field, two of three runs as a clear change, "no change" means not recommended, and which run is the baseline. (Version 8 was marked out of date after its hash was recorded.)

## Version 9: not approved; three changes (chat, 2026-12-31)

The owner asks for: (1) an agent at the end that reads the result and advises, so that "as good but cheaper" can be an upgrade; (2) one script with a fixed name in each eval's folder (`entry.ts`), started one way, for Lingtai's own TypeScript prompts only, and a result that holds the prompt, its hash, the model, the model's answer and the grader's score; (3) the standard to say that the reason comes before the score.
`solution-v10.md` (sha256 `3212efed836a9c4581c0771a00314094e4ab9a965cc44086d18d458a0410cedf`) does all three; `doc-grading-guide.md` is version 6. Asked for approval. The Chair's own choices, not reviewed: code limits what the agent may advise, `claude-sonnet-5-6` writes the summary, `evals/` becomes a workspace package. Dropped from the result: `measured`, `snapshotLines`, `grade`, `verdict`.
Read for this: Anthropic's docs on developing tests (a grader reasons before it scores) and on structured outputs (required fields keep the schema's order). The claim that scores crowd in the middle was not found on those pages.

## Version 10: one review before approval (chat, 2026-12-31)

The owner sees no concrete problem left and asks whether a council should discuss the design. That is not an approval. The Chair: no full council, since the direction is settled; one fresh reviewer (`packets/review-5.md`, `ctx_29bb9065193a`), because nothing since version 7 has been reviewed. Approval is asked again after it.

## Version 10 reviewed; version 11 asked

The review (`reviews/review-05.md`, `ctx_29bb9065193a`) said revise, 2.95 of 5, four blockers, all taken. `solution-v11.md` (sha256 `620bad847b300d904ebcca1b150ac09f83e5a09dae41c31f5bb81a64fe98bb52`) lists each finding and what was done; not taken: another summary model; taken in part: masking case names. Not reviewed again. Asked for approval.
The Chair's own numbers in it: a tenth of the right runs, and four fifths of the cases shared.

## Version 11: not approved; the document holds the final decision only (chat, 2026-12-31)

The owner: a design is the council's final decision, so it does not say how it differs from earlier versions. They also asked who grades.
`solution-v12.md` (sha256 `e2a9535f482205111a0cadd6b713370fef4e72023c3379d68632671bee30fc51`): the same rules, without version history and review handling (moved to `reviews/handling.md`), plus a section on who grades. Asked for approval.

## Version 12: not approved; a refactoring rule, a final council, then the ADRs (chat, 2026-12-31)

The owner: a prompt inside a large function is refactored first into a function of its own, and its eval comes after. The final design is reviewed by a council. Once it is settled it goes into the ADRs, English first, with Chinese beside it; the Chair says whether to edit or add.
`solution-v13.md` (sha256 `541cb9f492711352684303bb5fc2a340f039d43f587e3e46373cbbd39135af9b`) has the rule and the ADR plan: edit 0133 and 0134, no new one (CLAUDE.md: one ADR per topic). Three fresh reviewers, on their own: architect, reliability, pragmatic (`packets/final-*.md`).

## Version 13 reviewed by three; version 14 asked

All three say accept with changes: architect 3.75, reliability 3.75 (two blockers), pragmatic 3.85 (`reviews/final-*.md`). `solution-v14.md` (sha256 `2fa8162dd13ab4f5be1cd346c21320b9c48d861ab8621072d003e420f55a29ee`) takes them; `reviews/handling.md` says how. Not sent back to the reviewers. Asked for approval. After it: draft the ADR edits for the owner to read, then ask about tickets.

## Version 14: one word changed (chat, 2026-12-31)

The owner finds "升级" (upgrade) awkward, and takes "采用 / adopt" over their own "应用 / apply". They approved the word, not yet the design. `solution-v15.md` (sha256 `0ec8c9c60b612cfed3616535691d1f417b9e089db9c29886f1d7db9ea8f5ea09`) changes the word only. Asked for approval.

## Version 15: the grader gets its own file (chat, 2026-12-31)

The owner: `entry.ts` holds the grader too; it should be in a file of its own. `solution-v16.md` (sha256 `607e3c32a63961982cddae9a1ea6adb1fddb4dffd5807deef5529b29378793fb`): `entry.ts` says what is measured and how it runs, `grader.ts` says how it is graded. Asked for approval.

## Version 16: where the adoption rules live (chat, 2026-12-31)

The owner asks whether they go in each grader or in one configuration under `evals/`. `solution-v17.md` (sha256 `4db282b90c444caff2f526e477894c1af53df487870222372451a03919e00e97`): one shared `evals/adopt.ts`; an eval's own `tolerance` and `live` stay in its `entry.ts`. The rules are the same. Asked for approval.

## APPROVED: the design, version 17 (chat, 2026-12-31)

The owner: "同意", to version 17 (sha256 `4db282b90c444caff2f526e477894c1af53df487870222372451a03919e00e97`), and asks whether `entry.ts` needs to name the grader. It does not: `grader.ts` has a fixed name and the runner finds it. The final text, with that line gone, is `solution.md` (sha256 `be80688bd5bfcd08639e8593ee87a5e399e997019f5b8fd6c616cebd7542a8e3`); the old `solution.md` is now `solution-v2.md`.
Not approved by this: editing the ADRs in the repository, tickets, a commit or a push. Next: a draft of the ADR edits in `adr/`.

## Drafted: the ADR edits (2026-12-31)

`adr/changes.patch`, against `origin/steven-zhc/studio` at `ddfa1ae1c`, applies cleanly: ADR 0133 rewritten, a Chinese 0133 beside it, parts of 0134, the row in `doc/README.md`, two words in `doc/glossary.md`. Nothing in the repository's documents is changed yet. Asked: commit and push it? Not in the approved design: 0133's status becomes *accepted*. There is no Chinese 0134, and none was made.

## After approval: how many cases may be wrong moves to `adopt.ts` (chat, 2026-12-31)

The owner: `tolerance` is an adoption rule, so it belongs in `evals/adopt.ts` and not in `entry.ts`. Done in `solution.md` (sha256 `f51896ac2866499890d254d5a25d5b22a88d8bd1ad9826ebd02117b7044b9dc8`) and the ADR draft. `falseAlarms` in the list of abilities moves there too. The ADR draft is asked again; they have not said yes to committing it.

## After approval: `live` is a git commit, and graders share one form (chat, 2026-12-31)

The owner finds `live` hard to manage and proposes the git commit whose run it was; what is not committed needs no full run. They also want code and model graders behind one entry, so that another kind, such as an aggregate, can be added.
Taken. The Chair's additions: the model stands beside the commit; `'unmeasured'` is gone and `null` covers it; `--full` refuses uncommitted code while a part does not; a full run no longer stops early, so it can always be named; results keep the prompt's text, since a rebase loses a commit. `solution.md` sha256 `04025431e85e8d344ec74f9b018b763f1c6d2d8654a8260be92d68a41e859f37`. Not reviewed. The ADR draft is asked again.

## After approval: the program writes what is in use (chat, 2026-12-31)

The owner: nobody should type the hash; the program can get it. `live` leaves `entry.ts` for `live.json`, written by `pnpm evals <eval> --adopt` from the latest full run. `--adopt none` removes it. `solution.md` sha256 `b782553e7817c282855ac2130fbbfd355be4efb17ff03e05ae48ccf98774c95e`. Not reviewed. The ADR draft is asked again.

## After approval: `--adopt` also commits (chat, 2026-12-31)

The owner: a run does not write `live.json`; adopting does, and commits it, so later runs read from it what to compare with. Added: the commit holds only `live.json` and that eval's uncommitted results, and is not pushed. `solution.md` sha256 `0561308d8462581941c8210ac7b23cac94d1dbaefb7dea3701e612aa2e878685`. Not reviewed. The ADR draft is asked again.

## After approval: one report for people (chat, 2026-12-31)

The owner agreed that `--adopt` writes and commits `live.json`, and asked for one file that is enough for them or a developer: the advice, the git version, this run's result, an example of the prompt, and a detailed comparison with last time. Each run now writes a Markdown report beside its JSON; the separate `prompt.md` is gone and the prompt's text is in the JSON. Sample with made-up numbers: `report-example.md`. `solution.md` sha256 `51883e46a7455c6019cf3fc1da181b482af56eda213e42e962086bc45967e7c9`. Not reviewed. The ADR draft is asked again.

## Last review before the ADR (chat, 2026-12-31)

The owner asked for another council discussion of `solution.md` with more reviewers, and: if nothing is wrong, put it into the ADR and check nothing was left unsynced. Reviewed: sha256 `51883e46a7455c6019cf3fc1da181b482af56eda213e42e962086bc45967e7c9`. Architect 3.5 (revise), reliability 3.75 and measurement 3.85 (accept with changes), pragmatic 3.5 (revise), ADR check (commit with fixes). Blocking: the allowed false alarm cannot be computed and the sample misapplies it; `--adopt` can record the wrong run or model. So nothing was committed. Three questions that change settled rules went to the owner. Reviews: `reviews/v18-*.md`.

## The three questions answered (chat, 2026-12-31)

"都按建议": three more runs after one wrong, two of three runs for a change, no allowed false alarm; and, where the changed text has no new problem, commit and push the ADR to `steven-zhc/studio`.

## ADR committed and pushed (2026-12-31)

After two fresh checks, "commit with fixes", all eleven fixes taken. Commit `481e3b1b6` on `steven-zhc/studio`, pushed; local and remote are the same. `solution.md` sha256 `1937eb1303d99f67a7027211054d4f113c9204268ed5bd6f5ef27df093a0b86f`. Tickets are a separate question, asked on the item.

## Tickets: the layout steps first (chat, 2026-12-31)

"按建议，先写 layout 这几步的票". Draft 11 is written afresh from the approved design; draft 10 is out of date. Nothing is published before the owner has seen it.

## A proof of concept before tickets (chat, 2026-12-31)

The owner: write it here first, get the flow working, then open tickets; "相当于先做一个POC". So code may be written, on a branch of its own, neither pushed nor merged. A paid run still needs their yes. The ticket draft was stopped.

## The proof of concept works on scripted answers (2026-12-31)

Branch `steven-zhc/evals-layout-poc`, `06b395302`, not pushed. The Chair read `evals/adopt.ts`, ran the eval unit tests again (99 passed) and ran the whole scripted flow again in a scratch folder: same results. Nothing was spent. Reports and notes are in `poc/`. Seen by the Chair: `--against` heads the other run's column "在用的" even where it is not the one in use. A first real run, about $0.10, waits for the owner's yes.

## The first real run (chat, 2026-12-31)

"可以，用真的模型跑一次". One full run of layout at `06b395302` on `claude-haiku-5-5`: 20 of 20 cases, 60 of 60 runs, nothing in use to compare with, advice: adopt. $0.095, of which the summary $0.058, about six times the sample's guess. 48 seconds. Saved as `poc/2027-01-01-0341.md` and `.json`; not committed on the branch, not adopted. The summary uses other words than the report (用例, 运行, 启用).

## 2026-12-31 — 采用第一次真跑，改三处，再写票

- Owner（对话）：「都按建议，先记下来，改好那三处再写票」。
- 已采用 `2027-01-01-0341`：POC 分支提交 `0b5ca120a`（`evals/layout/live.json` 加这次的 `.json`、`.md`），没有推送。
- 已交给写 POC 的 worker（dispatch `ctx_70572e17b011`，接 `ctx_1e2dd1fe24e0`）：总结的花费、总结的用词、`--against` 的栏目名；另外分清等待时间和运行时间。不花钱、不推送、不开票。
- 之后：写 layout 的票，先给 owner 看，同意后才开。再用真的模型跑，要先问 owner。

## 2026-12-31 — 三处改好，开始写票

- POC 分支到 `f7e1b0c2b`（四个提交，没有推送，没有花钱）。Chair 看了改动，重跑：eval 单元测试 104 项通过，`flow.sh` 整套通过，typecheck 和 lint 通过。
- 新的总结没有用真的模型试过；试一次不到 $0.01，在事项上问 owner。
- 写票：`ctx_b10caf2947f4`，任务书 `packets/plan-11b.md`，草稿放 `tickets/draft-11/`。owner 看过并同意之前不开票。

## 2026-12-31 — 草稿 11 写好，正在独立检查

`tickets/draft-11/`：八张票、#1942 的修改和 `plan.md`，校验值在 `tickets/draft-11.sha256`。没有发布。独立检查：Harbor，`ctx_1799e5ad32d9`，任务书 `packets/audit-11.md`。检查完再给 owner 看；owner 同意之前不开票。

## 2026-12-31 — 新的总结用真的模型试了一次

- Owner（事项）：「试一次」。在 `f7e1b0c2b` 上只问了一次 `claude-sonnet-5-6`：$0.0051，发出 1,934 个 token，回答 124 个，3 秒。用词和长度符合要求。输出在 `poc/summary-real-call.txt`。
- 没有试到：有在用的版本可比时，总结怎么写。再花钱要重新问。

## 2026-12-31 — 草稿 11 的检查结果：先不能开

检查（`ctx_1799e5ad32d9`）认为八张票的数量合适，但有几处会让人做错。Chair 逐条核对，收下 16 处，没收的写了理由：`tickets/triage-11.md`。已交回写票的机器人改成 `tickets/draft-12/`，再由检查的机器人复查。没有开票。

草稿 12 写好（`tickets/draft-12/`，校验值 `tickets/draft-12.sha256`），16 处都改了；正由 `ctx_5c3ab058ef0f` 复查，任务书 `packets/audit-12.md`。

复查（`ctx_5c3ab058ef0f`）：草稿 12 仍不能开，四处都在出错时的处理上。Chair 收下七个小改动，两处没收，写在 `tickets/triage-12.md`，交回改成 `tickets/draft-13/`。

草稿 13 写好（`tickets/draft-13/`、`draft-13.diff`、`draft-13.sha256`），只复查改动的地方，任务书 `packets/audit-13.md`。

## 2026-12-31 — 草稿 14 给 owner 看

草稿 13 的复查（`ctx_e8ad9c06fbe2`）只剩一处矛盾（再次采用在用的那版时，新结果要不要提交）。Chair 照检查机器人给的文字改好，另改三处小措辞，成为 `tickets/draft-14/`（`draft-14.sha256`）；这几句改完后没有再查。
在事项上问 owner 五件事：开不开票、三道新题、机器人能不能自己 `--adopt none`、ADR 怎么改、POC 分支推不推。没有回答之前，不开票、不改 ADR、不推送。

## 2026-12-31 — 开票

Owner（对话）：「全部同意」。第一条消息写"全部放开"，随后更正为「把票之间的关系加上，先不放开」：以更正为准，都保留 `lingtai:hold`。已开 #2010 到 #2017，改了 #1942，ADR `90fd526e2` 已推送，POC 分支已推送。见 `tickets/published.md`。
Owner 还问 eval 一共要多少张票，旧票要不要改：估计和建议写在事项上，等回答。

## 2026-12-31 — 范围：eval 基础代码加 layout，做成一个 epic

Owner（对话）：大 epic 有三部分：eval 基础代码、layout、integration test；integration test 先放一边。要一共多少张票、哪些新开、哪些改，并建议开 epic 票汇总。
所以其余的票（seed 参数等）现在不写。epic 草稿：`tickets/epic/epic.md`，10 张子票（大页面那张还没写）。开不开 epic、大页面那张什么时候写，在事项上问。

## 2026-12-31: epic and large-page ticket

- Owner in chat: "都同意， 开始吧" (open an epic for eval infrastructure and layout, attach the nine tickets, write the large-page ticket now and show it first).
- Done: epic #2018 opened with sub-issues #2010-#2017 and #1942, held, read back.
- Not covered by this yes: publishing the large-page ticket, and releasing any hold.

## 2026-12-31: large-page ticket published

- Owner on item 7: "发布，先不放开"; "不等，采用命令做好就跑" (the first full run does not wait for the large pages).
- Published: #2019 from `tickets/large-pages/L9.md` (sha256 1cf528a8...), held, blocked by #2017, sub-issue of #2018, read back. Epic text updated.
- Not covered: releasing any hold.

## 2026-12-31: holds released

- Owner in chat: "放开". `lingtai:hold` removed from #2010-#2017, #1942 and #2019 after checking every blocked-by edge. Epic #2018 keeps its hold, since it is a container and never worked.

## 2026-12-31: closed

- Owner in chat: "都按建议": close this meeting and `2026-12-31-missing-use-cases`, and clean up; `evals-layout-poc` stays until #2017 is done. See `cleanup.md`.
