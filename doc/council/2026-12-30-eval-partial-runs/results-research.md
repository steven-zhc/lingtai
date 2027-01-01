# 结果怎么展示：资料（2026-12-31）

- Inspect AI: https://inspect.aisi.org.uk/log-viewer.html —— 每题可点开看输入、答案、打分解释；只记对错会丢掉“到底比较了什么”；可按分数筛选。
- promptfoo: https://www.promptfoo.dev/docs/usage/web-ui/ 和 https://www.promptfoo.dev/docs/configuration/outputs/ —— 可只看失败的；每个打分项有过不过、分数、理由；“答错”和“运行出错”分开。
- Braintrust: https://www.braintrust.dev/docs/evaluate/compare-experiments —— 和基准那次对比，标出变好和变差的题，变差的排前面。
- Hamel Husain: https://hamel.dev/blog/posts/evals-faq/ —— 先做错误分析，自己看 20-50 个输出。
- Anthropic: https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents —— 没过时要看得出错在哪、为什么；不看原始记录就不要轻信分数。

现状：成绩单只列没过的题名和错误类型（`apps/cli/src/evals/score.ts` 的 `summaryOf`）。模型自己的理由已存在 `LINGTAI_HOME/evals/layout/<run>/<case>/<n>/call-1.json`，但成绩单里没有。
