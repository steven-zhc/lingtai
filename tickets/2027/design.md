# Design note: #2027, `evals/README.md` on the screen and on asking twice

The code behind the screen has landed, so write from it. The ticket was checked at `c0d11b190`, before that code landed. Only `evals/README.md` changes.

## Where each part of the screen comes from

Every string the new section describes comes from pure functions in `apps/cli/src/evals/terminal.ts`. `run.ts` only decides where those lines go.

- **Start block:** `before()`, `terminal.ts:57-77`. It has a title line (`全部的题` / `一部分的题`) and seven `- ` lines: 模型, 提示词, 评分, 提交, 题, 上限, 在用的. A part run's 上限 line reads `不做总结` ("no summary", `:74`). The page must say that a part run has no summary, so it has no summary cost. It is printed at `run.ts:1143`.
- **Waits:** a plain line when each wait begins, and a moving line over it (`terminal.ts:84-88`). There are three waits:
  - the free check: `先免费检查 N 道题，不调用模型` ("first a free check of N cases, no model called"), shown at `run.ts:729`;
  - the exam: `正在考：共 N 道题` ("examining: N cases in all"), with the moving `正在考：考完 D / N 道` ("examining: D of N done"), at `run.ts:1271`;
  - the summary: `正在写总结（model）` ("writing the summary (model)"), at `run.ts:1448`. Here the moving text is the same string as the plain line.
- **Finished case:** `finishedLine`, `terminal.ts:94-103`, shown as `[3/24] 对  align/a  3 / 3  6.3 秒`. A held-out case prints `[n/N] 考完 留到最后的一道题` ("done: a held-out case"). `run.ts:1261` passes it `{ heldOut: true, name: '', runs: [] }`, so the line cannot vary. Its doc comment says: *"its line is the same whatever it was asked and answered (ADR 0133 §8)"*.
- **When the moving line is drawn:** `movingLineAllowed = o.tty && o.coloured && !o.ci` (`run.ts:203-204`). So a terminal without colour also gets plain lines only, not just a pipe or CI. Say that the moving line needs a terminal that shows colour, outside CI.
- **End:** the report's first line, then `after()` (`terminal.ts:162-210`), then the report's path (`run.ts:1353-1363` for a full run, `:1382-1385` for a part). `after()` prints these, in order:
  1. the cleaned summary reason, on a finished full run only;
  2. `题` / `遍数`;
  3. `留到最后的题：考完 X 道，做错 Y 道` ("held-out cases: X done, Y wrong"). This is where how many held-out cases were wrong appears;
  4. the comparison;
  5. the cost line;
  6. the times;
  7. a stop line where the run did not finish;
  8. the `要采用` ("to adopt") line.

  A line reporting that the repository write failed may follow the path (`run.ts:1364-1366`).

## Decisions

1. **The held-out label.** The runner says `留到最后的` for a held-out case (`terminal.ts:64,100,175`). Literally it means "kept for last", but nothing is run last: cases are read in name order (`cases.ts:66-72`, `.sort()`). Quote the label as `留到最后的` (held-out), as `README.md:14-16` asks. Add one clause saying that the label is the runner's word and does not describe an order. Changing the label is code, which is out of scope.
2. **The glossary stays as it is.** `doc/glossary.md:103` also says a held-out case *"is run at the end"*. The ticket limits the change to one file, so leave the glossary alone. Say in the PR body that this sentence is now the only remaining copy of the claim, so it can get its own ticket.
3. **Held-out names in the saved JSON.** The wording in change 4 of the ticket covers summaries and progress only, and it should stay that narrow. A run that stops on a held-out case prints `名字在 \`<json>\` 里` ("the name is in `<json>`", `terminal.ts:192-195`). The saved result does hold the name. Do not write anything that implies the result or `--full` files are free of names.
4. **Times.** The report's labels are `这次一共用了` ("the whole run took") and `等模型的时间加起来` ("time spent waiting for the model", `report.ts:321-322`). The screen's labels are different: `考试用时` ("exam time") and `等考试模型的时间加起来（都不算写总结）` ("time spent waiting for the exam model (neither counts the summary)", `terminal.ts:186`). Both read `r.seconds` and `r.cost.waitedSeconds`. `r.seconds` is fixed at `run.ts:1306`, before the summary starts at `:1448`. *Reading a report* keeps the report's labels and says they measure the exam. *On the screen* quotes the screen's labels.
5. **Cost.** The report and the screen share one function, `costText` (`report.ts:33-42`). Its comment says: *"The summary is never added into `cost.pricedUsd` (two runs are compared without it, ADR 0133 §7)"*. The line takes three shapes:
   - exam only, with no summary;
   - `考试 $x，总结的价格不知道` (the exam is priced, the summary's price is unknown);
   - `一共 $t（考试 $x，总结 $y）` (a total, then the exam and the summary).

   A `已知的` ("known") prefix appears when some calls were not priced. The line always ends with a tail on the unpriced calls, which count $0.10 each against the cap but are not in the number. Describe this from the function, not from #2023.
6. **Asking twice.** Replace *"asks again only after getting nothing back"* with the four causes that `evals/layout/entry.ts:124-128` lists:
   - no answer;
   - a null;
   - a ref that is not in the snapshot;
   - one element named twice.

   Keep the fact at `:127-128` that a call another call followed scored a fail. The saved run backs 12 of 72 at `evals/layout/results/2027-01-01-1634.md:26`: `生产代码又问了一次的：12 遍，其中第二次答对了 12 遍` ("production asked again 12 times; the second answer was right 12 times"). This checkout has 4 `case.json` files with `absent`. That run also had `再考三遍的题：0 道` ("cases asked three more times: 0"), which is why 12 is exactly 4 × 3. Do not present that product as a rule: the ticket drops it. A reader counts such cases with a search for `absent` in `evals/layout/cases/*/*/case.json`.
7. **Call records.** `call-<n>.json` (`ask.ts:114-115`) and `summary-<n>.json` (`run.ts:1459-1461`) both hold `answer`, `failure`, `costUsd` and `unpriced`, plus `usage` only where the runtime gave one. `call-<n>.json` also holds `callId`. A missing `usage` means it was not recorded, not zero.

## Checks

- **Examples.** Build every example line on the page by calling the exported pure functions (`before`, `finishedLine`, `examMoving`, `costText`, `after`) on made-up input. Use a `node -e` that imports `terminal.ts`, or the existing unit tests of that file. Do not run a paid `pnpm evals`. Use ordinary-looking names such as `align/a`, and check that none of them belongs to a held-out case.
- **Held-out names.** Write a one-off `node -e` script that:
  - reads every `evals/*/cases/*/*/case.json` with `"heldOut": true` (8 in this checkout);
  - lowercases both the page and each name;
  - tests the whole `scenario/name` and the part after the `/`;
  - prints only the number of hits, which must be 0.

  It must not print a name, and no name may go into the commit or the PR.
- **Build.** No build step reads Markdown: `pnpm fmt:check` skips it, and no unit test reads this page. `pnpm test` therefore passes regardless of the page and does not check it. The grep checks above are what verify the change.
- **ADRs.** No ADR is contradicted. ADR 0133 §7 and §8 are what the code above cites, and the page only describes them.
