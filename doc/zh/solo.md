---
source: doc/solo.md
blob: f90b506826fb33bbbd04143b41efe7b27f00551a
---

# Solo 模式

当没有别人在这个仓库上工作时,选 solo。`lingtai add` 会问 `Does anyone else work on this repository?`,并提供 `team` 或 `solo`;solo 这个选项写的是"Solo — just me: each ticket lands on main by itself"。按回车会得到 team 项目,第 1–3 章教的就是它。

与那几章相比有什么变化:

- 每一张有 kind 标签且没有 hold 的票都会被接手,新的 solo 配方不要求指派人。从 team 切换过来的配方保留它的 `source.assignee.take`,所以用 `mine` 时,未指派的票仍会被跳过;把它设为 `all` 就能去掉这一点。
- 工作落地到 `branch.main`。
- 落地的票会被关闭。
  在 #1562 之前设置的本地项目,配方里没有 `end:` 关闭动作,所以落地的票会保持打开:在 `~/.lingtai/<project>/recipe.yml` 的 `steps.end` 下加上两个 `END_ACTIONS` 条目(`close the ticket when landed`、`close the ticket when a person ended it`),或者用 `lingtai ticket close <n>` 关闭已落地的票。
- 没有 PR 页面,也没有 `lingtai pr` 这一步:solo 项目里 `lingtai pr submit` 会被拒绝。

## 工作落地在哪里

solo 总是落地到 `branch.main`。不同的是 `lingtai add` 写在那里的值,所以答案取决于项目是怎么添加的。

- **本地项目**(`init --local`、`add --local`):`lingtai-base`,一个在不存在时从你当前检出的分支切出的分支。solo 不改变这一点,所以你回答 `solo` 的第一个项目仍然落地到 `lingtai-base`,和 team 一样。`--main <branch>` 可以指定另一个分支。
- **GitHub 项目**:仓库的默认分支,通常是 `main`。`--main <branch>` 可以指定另一个分支;`--base` 会被拒绝。

两种情况下,这个值都在配方里,编辑那里的 `branch.main` 就能移动它。

## 切换

编辑配方;没有任何东西会自行把项目在两种模式之间移动。没有写明 `mode` 的配方就是 solo,已有的项目在你修改之前保持原样。切换到 team 的 YAML 见[升级到 0.16](upgrading-to-0.16.md#4-switching-to-team-if-you-want-it),各个键见[配方](recipe.md)。team 拒绝 `take: all` 和 `take: unassigned`;solo 拒绝 `branch.personal`。

## 下一章

[设置智能体](agents.md)
