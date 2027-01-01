# 打分怎么做：资料和建议（2026-12-31，草稿，未批准）

## 资料说了什么

- Anthropic, Demystifying evals for AI agents: https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents
  - 三种打分：代码、模型、人。能用代码就用代码，需要时才用模型，人用来校准。
  - 一道题可以有多个打分项。汇总方式：全部都要过、加权过线、两者混合。
  - 看最后结果，不死板地检查过程；分项记录，部分做对也要看得出来。
  - 模型打分：标准写清楚，每个方面单独打分，允许回答“不知道”，和人的判断对照校准。
  - pass^k：同一题考 k 次，每次都对的概率。
- Claude 文档: https://platform.claude.com/docs/en/test-and-evaluate/develop-tests （多数用途需要从多个方面评）
- OpenAI, Evaluation best practices: https://developers.openai.com/api/docs/guides/evaluation-best-practices （模型打分用“过/不过”或两两比较更可靠；会偏向更长的答案）
- Hamel Husain: https://hamel.dev/blog/posts/llm-judge/ （先用“过/不过”加理由；1-5 分常常说不清 3 分和 4 分差在哪）

## 建议

1. 先看这次考试有没有效：题目、网页或测量出错，不打分。
2. 必须全过，由代码打分：答得出来；元素对；动作和内容对；结果对；没有弄坏别的（新，只用于 act）。
3. 只记录，不影响过不过：三遍是否一致；是否问了第二次；花费；时间。
4. 代码判断不了的才由模型打分：每个方面单独问，回答“过 / 不过 / 不知道”并写理由；先和人的判断对照。现在只用于“写题”（ADR 0133 §4、§5）和以后的外观。
5. 汇总：第 2 组全过才算这道题对；成绩单按项列出对了几道；不算一个总分。

## 对票单的影响

E2b（成绩单按项列出）和 E5（act 加“没有弄坏别的”）要改，改后这两张重新审查。ADR 0133 §3-5 要写明分项。layout 的通过标准不变。
