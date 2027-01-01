# 给 agent 看的文档：讨论记录

现在有效的决定见 [solution.md](solution.md)。

## 2027-01-01 `CLAUDE.md` 和 README 全面检查

- owner 要求对照 Anthropic 的建议，检查全部 `CLAUDE.md` 和 README。
- 五份扫描之后写出计划。独立审查否决了第 1 版，第 3 版由 owner 批准。
- owner 决定不开 ticket，直接由 worker 开 PR，由 owner 合并。前三个 PR 都由没参与写的 agent 审查；最后一个只有两行，由主持人对照代码核对。
- 已合并：#2028（`CLAUDE.md`）、#2029（README）、#2030（防过时的测试）、#2034（跑 eval 要先装 Chromium）。
- 新开的 Codex 和 Claude 各读一遍审查前的 `CLAUDE.md` 新稿，答 8 道题，全对。
- 正在用的 recipe 里有一句话，说 ADR 只能新增文件；owner 同意后，改成了直接改原文件。
- 没有剩下的事。
