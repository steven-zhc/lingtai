# 给 agent 看的文档怎么写、放哪里

2027-01-01 · 已批准，已做完

## 一句话

根目录的 `CLAUDE.md` 只留每次都要用的规则，其他内容放到用得上的地方，再用一个单元测试防止它们过时。

## 内容放哪里

| 内容 | 位置 |
|---|---|
| 命令、代码规则、提交规则、“改哪里先读什么”的表 | 根目录 `CLAUDE.md` |
| 看板 | `apps/board/CLAUDE.md` |
| 事件存储、数据库测试 | `packages/event-store/CLAUDE.md` |
| ADR、翻译、图片、生成的文档 | `doc/CLAUDE.md` |
| eval | `evals/CLAUDE.md` |
| 写 ticket 的全部步骤 | `.claude/skills/write-ticket/SKILL.md` |
| 运维 | `doc/operating.md` 和对应的 ADR |
| 参与开发 | `CONTRIBUTING.md` |

`AGENTS.md` 只指向 `CLAUDE.md`。

## 规则

1. **每个 `CLAUDE.md` 不超过 200 行。** 这是 Anthropic 的建议，太长时 agent 容易漏掉规则。
2. **根目录保留“先读什么”的表，写明路径。** Claude Code 会自动读子目录的 `CLAUDE.md`，Codex 不一定会。
3. **只写现在成立的事。** 不写事故经过，也不写会过时的数字。
4. **ADR 改变时，直接改那个主题的文件。** 归档的 ADR 不动。
5. **`doc/README.md` 只做导航。** ADR 表只写标题和状态，不写进度。
6. **首页 README 先说能做什么，再说限制。** 中英文内容一致，安全和合并的说法以代码为准。

## 怎么防止过时

`apps/site/unit/agent-docs.test.ts` 检查：

- 每个 `CLAUDE.md` 的行数；
- `CLAUDE.md`、`AGENTS.md`、`CONTRIBUTING.md` 和两份首页里的相对链接和标题，以及“先读什么”表里的路径；
- 首页不用 `doc/` 下的位图，因为它们不在 Git 里；
- 根目录 `CLAUDE.md` 里写的 `pnpm` 脚本都存在。

`apps/site/unit/docs.test.ts` 检查 ADR 表没有漏项，状态和 ADR 原文一致。

历史文档和里程碑不查，免得不相关的 ticket 变红。一句话的意思对不对，测试查不出来，仍然靠审查。

## 为什么不用别的办法

- **只改错字和数字：** 还是 573 行，很快又会过时。
- **用 `@文件` 拆开：** 导入的文件照样全部加载，不省上下文。
- **用 `.claude/rules`：** Codex 读不到。

## 限制

- 写验收用例的 agent 在空目录里启动，读不到 `CLAUDE.md`。它要的规则只能写在自己的提示词里。
- `doc/operating.md` 没有全面检查过，只改对了搬进去和查到的部分。
