我的答案是不写设计说明：这张票的改法已经足够清楚，不需要再给实施的 agent 一份文档。我读了工作树核对，确认了下面几点：

- **测试**：`apps/cli/unit/seed-branch.test.ts:152-154` 要求四个词按首次出现的位置依次排列：`API`、`CLI or its framework`、`SQL`、`copied directory`。第 157 行要求文中出现 `Never change the application`。
- **新文字的位置**：§2 在 `SKILL.md:40` 开头，这四个词从第 44 行开始依次出现。新文字放在 §4（`SKILL.md:83`，那句 *Never change the application's code* 在第 87 行）和 §8（`SKILL.md:142`），都在 §2 之后，所以不会打乱测试固定的顺序。
- **seed 目录**：这张票不改 `e2e/seeds` 下的任何目录，所以不需要 frontmatter。
- **不用提问**：票里的边界都已经写定了，要么在 Edges 里，要么在 Out of scope 里。没有哪一处能读出两种不同的写法。

关于你问的格式冲突：以任务书原话为准，也就是只回复文档或 question 块，这里两者都不需要。另外，引用确实可以核对，上面的行号都是我在工作树里读到的。
