# 0.17.0 验收手册

*2026-12-07，0.17.0 合进 `main`（#1718）之后写的。按顺序走，每一步写了做什么、应该看到什么。看到的不一样，记下步骤号和实际输出，交给 Claude 开票。*

0.17.0 一共关了 80 多张票，分成八块。第 1 块（验收主线）最大，也最值得仔细看；其余几块大多看一眼页面或跑一条命令就能确认。

还没做、这次**不验**的：#1642（`check: style`）、#1713（cases 写完后的自检）、#1714（人把 cases 退回重写）。

---

## 第 0 步：准备（Claude 已做完，你只需确认）

| # | 做什么 | 应该看到 |
|---|---|---|
| 0.1 | `pnpm lingtai service status` | `daemon  up, last beat Ns ago` |
| 0.2 | `pnpm lingtai status lingtai` | recipe 不是 `INVALID`；`at once 2`；没有“runtime.concurrency 2 is ignored”这句 |
| 0.3 | 打开 http://127.0.0.1:17820/ | 看板正常打开，健康点是绿的 |
| 0.4 | `pnpm exec playwright install chromium` | 已装好就什么也不下载 |
| 0.5 | `cd ~/workspace/lingtai-accept`（Claude 已用 `git worktree add --detach` 建好并 `pnpm install`） | 第 1 块的 `verify` 命令都在这里跑，不在 `~/workspace/lingtai` 里跑 |

**为什么要另一个目录**：`verify` 在你当前所在的检出目录里启动看板（`pnpm --filter @lingtai/board dev`），而常驻的看板（`:17820`）也是从 `~/workspace/lingtai/apps/board` 起的；Next 16 不让同一个目录跑两个 dev server，启动会直接失败（*Another next dev server is already running*）。真票不受影响，因为 attempt 有自己的 worktree。每次验收前在这个目录里 `git checkout --detach origin/main && pnpm install` 跟上最新代码。

recipe 已按新格式改过，备份在 `~/.lingtai/lingtai/recipe.yml.bak-20261207-pre-017`：`ports: { board: free }`、`{run:dir}/home`、`{port:board}`、`reset: pnpm e2e:reset`，删掉了 `seed:`；design 那一步的 action 叫 `cases`；build 最后一步 `acceptance`（`verify: web`）重新打开。

---

## 第 1 块：验收主线（#1639 下的票，#1694–#1709）

一张票从写到落地，中间多了三件事：`design` 时另一个 agent 根据票写 **cases**（`e2e/cases/N.md`），`build` 时在真浏览器里跑 cases，看板上按用例显示结果。下面先在手边把零件一个个试一遍（1.1–1.4），再让一张真票走完整条路（1.5）。

### 1.1 种子：一句话把应用放到某个状态（#1697–#1699、#1703、#1704）

```
pnpm lingtai verify seed "project demo, PR 1 merged and PR 2 closed without merging" --project lingtai
```

这台机器注册了两个项目（chapter-garden、lingtai），所以每条 `verify` 命令都要带 `--project lingtai`。

它**不碰**现在的灵台数据库：环境的 `LINGTAI_HOME` 是 `{run:dir}/home`，`pnpm e2e:init` 在那里写一份只用 SQLite 的 `config.yml`（`e2e/env/init.ts`），种子写进的是这个临时库；`verify seed` 自己不拿项目锁、不追加事件，可以和 daemon 同时跑。Ctrl+C 后整个临时目录删掉（加 `--keep` 才留下）。

应该看到：
- 先说它选了哪个种子、为什么（这里应该是 `pr-history`），花一次小模型调用；
- 打印每条命令、输出尾巴和退出码，然后说 **took**（种子生效了）；
- 给出一个地址，应用停在那里等你。打开 `<地址>/p/demo/pr`，最后一列 *Merged* 里有 PR 1 和 PR 2，PR 2 标着 closed；
- Ctrl+C 之后环境停掉、临时目录删掉，最后打印这次花了多少钱。

再试一次指定名字（不调模型）：

```
pnpm lingtai verify seed "project demo" --name project --project lingtai
```

应该看到：直接用 `project` 种子，没有“选种子”那一步。

### 1.2 手工跑一份 cases（#1640、#1641、#1644、#1695、#1696）

```
pnpm lingtai verify run e2e/cases/1547.md --env web --project lingtai
```

应该看到：
- 起一个全新的看板（自己找空闲端口），等 `ready`；
- UC1、UC2 各自从干净数据开始（中间跑 `reset`），`given:` 那行由种子执行；
- 每一步一行结果，最后打印 `allure-results/` 的路径和 `npx allure serve <路径>`，退出码 0；
- `look:` 步骤会被跳过（命令行里本来就不跑）。

可选：`npx allure serve <路径>` 打开报告，每个用例点进去有每步截图和 trace。

> 如果 `given:` 那行被报成 broken（帮助文字里还有一句“A `given:` line is broken here”），记下来，这是要开票的发现。

### 1.3 让 agent 写一个新种子（#1705，会花一次 agent 的钱）

```
pnpm lingtai verify seed new "a project with one ticket waiting on a person" --project lingtai
```

应该看到：
- 在 `seed/<名字>` 分支、灵台自己的 worktree 里写种子，每轮写完都自己试一次，直到 took 或预算用完；
- 打印 diff、took / not taken、花费，分支推上去了；
- 你的工作目录一个文件都没动。

然后二选一：
- 要它：`pnpm lingtai verify seed merge <名字> --project lingtai`，合进 `steven-zhc/studio`，删掉分支和 worktree；
- 不要：`pnpm lingtai verify seed drop <名字> --project lingtai`。

### 1.4 `verify init`：从零给一个项目起草环境（#1706）

在灵台自己身上试，名字用一个新的，最后回答 **no**，这样什么都不写：

```
pnpm lingtai verify init --name trial --project lingtai
```

应该看到：
- agent 只读仓库，起草一份 `verify.environments.trial`；
- 灵台把草稿真的启动一次，直到 `ready` 应答（失败会退回给 agent 改，最多三次）；还会试一个示例种子；
- 打印草稿、每次尝试的结果、拿到的端口，然后问你 yes / no；
- 回答 no：什么都不写，草稿打印出来可以复制。

想看写入那条路，可以再来一次回答 yes，然后检查：
- `~/.lingtai/lingtai/` 下多了一个 `recipe.yml.<时间>.bak`；
- recipe 里多了 `trial` 环境；
- 仓库里多了示例种子和 `.claude/skills/write-seed/`，都没提交。

看完把 recipe 还原（用刚才那个 `.bak`），再删掉多出来的文件。

### 1.5 一张真票走完整条路（#1646–#1651、#1657、#1658、#1700–#1702、#1712、#1715）

这一步要花一张票的钱。挑一个**看板上的小功能**，按 CLAUDE.md 的格式写票，带 `## Use cases`。可以让 Claude 帮你写，不带 `lingtai:hold`，指派给 steven-zhc。

依次看：

| # | 时候 | 在哪看 | 应该看到 |
|---|---|---|---|
| 1.5.1 | admit | GitHub 上的票 | 自动打上 `lingtai:spec`（有 Use cases 才是 spec，没有是 brief；你手打的标签优先） |
| 1.5.2 | design | 任务页这次 attempt 的 design 行 | 两个 agent 同时跑：shape it 和 cases（#1702）；分支上多一个提交 `test(acceptance): the cases for #N`，文件在 `e2e/cases/N.md`，`given:` 用的是 `project` / `pr-history` 这样的种子名 |
| 1.5.3 | implement | 同上 | implement 没有改 `e2e/cases/` 和 `e2e/seeds/`，改了会被判 `AgentFailed`（#1647、#1701） |
| 1.5.4 | build | build 行的 acceptance | 每个用例一行；失败的那条展开，显示是哪一行、读到了什么、截图；点 trace 用 Playwright 自己的查看器打开（#1650、#1651） |
| 1.5.5 | review | review 的发现 | 没有任何一条是关于 `e2e/cases/N.md` 的（#1712） |
| 1.5.6 | 红了的话 | 任务页 | spec 票：修几轮还红，就停下来等你；brief 票：照样落地，PR 描述写 *acceptance not passed*（#1658） |

---

## 第 2 块：任务页重做（#1652–#1656）

打开任意一张有过几次 attempt 的票，比如 http://127.0.0.1:17820/p/lingtai/ 里的 #1706。

| # | 看什么 | 应该看到 |
|---|---|---|
| 2.1 | 整体布局 | 两栏：左边是 attempt；右边是票、数字、现在在哪、Discussion |
| 2.2 | 标签页 | 没有 *Ticket* 和 *Sandbox* 两个标签页了；整张票和事件在右栏展开，沙箱在 attempt 的 Recipe 下面 |
| 2.3 | 选 attempt | `← Attempt N of M →` 的步进器，每次 attempt 一个小圆片，颜色按结果 |
| 2.4 | 一次 attempt | 第一行说这次是什么；每个步骤一行，里面的 action 是小圆片；最后一行是记录 |
| 2.5 | Discussion | 输入框的占位文字写着它问的是步进器当前那次 attempt |
| 2.6 | 没见过的票 | 打开一个日志里还没有的票号，页面说“灵台还没见过它”，不是 404（#1620） |

---

## 第 3 块：PR 的 CI 红了，自动处理（#1609–#1611、#1632–#1637）

这一块要等真的有 PR 的 CI 变红才能看全，没法人为造一个。先确认两件能马上看的：

| # | 做什么 | 应该看到 |
|---|---|---|
| 3.1 | `pnpm lingtai doctor` | GitHub App 的权限里要求 `Actions: write`；如果这个安装还没批准，会按名字指出来，并说去哪里批准 |
| 3.2 | 去 GitHub App 的安装页批准 `Actions: write`（如果 3.1 说没批准） | 再跑 doctor，这一行变绿 |

下次 PR 的 CI 红了，按顺序会发生（在 PR 页上看）：
1. 只重跑失败的 job，同一个提交。重跑绿了 → PR 页标 *flaky*，照常往下走（#1633）。
2. 还红 → 灵台读失败信息：哪个 job、哪一步、命令、注释、那一步的日志摘录。PR 页显示这些，**页面不再调 GitHub**（#1609、#1610、#1634）。
3. 自动开一张 `lingtai:pr-fix` 票，正文里带失败信息和命令；同一个提交只开一张（#1635）。
4. 最多自动开两张；第三次还红就等你，PR 页列出那两张票（#1636）。

---

## 第 4 块：凭据、讨论 agent、doctor（#1612–#1618、#1621、#1638）

| # | 做什么 | 应该看到 |
|---|---|---|
| 4.1 | `pnpm lingtai token --help` | 有 claude、copilot、**codex** 三个；每个都先说怎么拿到凭据，再问你要（#1612） |
| 4.2 | `pnpm lingtai doctor` | 每个凭据那一行的修复建议只写一条 `lingtai token <runtime>` 命令（#1638）；不报价的 runtime 那句用大白话说什么在限制它的花费（#1621） |
| 4.3 | 看板 `/setup` 页 | 有一行写着讨论由哪个 agent 回答（#1616） |
| 4.4 | recipe 里没有 `discuss.agent` | 默认用本机能跑的第一个：claude-code、codex、copilot；都不能跑时 doctor 才警告（#1615） |
| 4.5 | 在任一任务页的 Discussion 问一句话 | 能回答；它在沙箱里跑（#1614） |
| 4.6 | `lingtai add` 一个测试项目，走到最后一问 | 问的是“no checks run on a change before review — add this project anyway?”（#1618）；中途会提出帮你配好 recipe 需要的每个凭据（#1613）。最后回答 no，就不会真加 |

---

## 第 5 块：judge 的回答不再读不懂（#1622、#1671–#1675）

这块是被动的，没法主动触发。以后有票停在 judge 那里时看一眼：

- judge 的回答是结构化的，不再出现“读不懂 judge 的回答”就直接停下；
- 真读不懂时会先把它的原话和读不懂的原因发回去，再问一次；
- 还是读不懂，任务页说明原因、显示 judge 的原话，**不会**出现 *Merge anyway* 按钮（#1675）。

---

## 第 6 块：一次跑两张（#1709）

| # | 做什么 | 应该看到 |
|---|---|---|
| 6.1 | 队列里同时有两张能跑的票时，看 `pnpm lingtai status lingtai` | 两张同时在跑；没设每日上限也照样跑两张 |
| 6.2 | 看板首页 | 在跑的数字也是 2 |

---

## 第 7 块：网站和文档的中文（#1427、#1660–#1670、#1625–#1627、#1707）

```
pnpm --filter @lingtai/site dev
```

打开 http://localhost:3300/

| # | 看什么 | 应该看到 |
|---|---|---|
| 7.1 | 首页 | 口号是 *Agents play. Lingtai conducts.*；Solo/Team 那一节是两张分支图加“团队的一天”四步，提到 Copilot（#1627、#1670） |
| 7.2 | 右上角切换语言 | 进入 `/zh/`，首页用你自己的诗经两句做 hero（#1663） |
| 7.3 | 中文的各章 | 第 1–12 章、requirements、upgrading、插件页都有中文（#1664–#1669） |
| 7.4 | 一页还没翻的 | 显示英文，不报错（#1660） |
| 7.5 | 英文改过、中文没跟上的一页 | 页面上说英文自那以后改过（#1661）；`pnpm docs:zh` 列出这些页 |
| 7.6 | 验收相关的文档 | reference、CLI、插件页、the pass、验收指南讲的都是 cases、`{run:dir}`/`{port:<name>}`、SEED.md 种子、`verify seed`/`verify init`（#1707） |

---

## 第 8 块：发版说明（#1623、#1624）

等打 0.17.0 的 tag 时看：发版说明的 *Tickets landed* 和 *Decisions* 两节，要包括经由合并 PR 进来的票和 ADR，不能漏。

---

## 记录

| 步骤 | 结果 | 备注 |
|---|---|---|
| 1.1 | 拒绝 | 不带 `--project` 时报 `name the project: lingtai pr <project> (chapter-garden, lingtai)`：本机注册了两个项目，手册漏了 `--project lingtai`（已补）；提示里的 `lingtai pr <project>` 是错的——`chooseProject`（`apps/cli/src/pr.ts:406`）被 `verify`、`verify init`、`seed` 共用，命令名写死成了 `pr`，应说 `--project <p>`。要开票 |
| 1.1 | 失败 | 在 `~/workspace/lingtai` 里跑：`start exited 1 before ready answered`——Next 16 *Another next dev server is already running*（PID 是常驻看板，`:17820`）。手工 `verify seed` / `verify run --env` 在操作者自己的检出目录里就跑不起来；改在 `~/workspace/lingtai-accept` 里跑（见 0.5）。→ #1725（`--branch` 另建 worktree；本地跑时核对 `origin`，撞车时说清原因） |
| 1.1 | 待改 | 输出里灵台自己的话和子进程的输出混在一起，看不清。→ #1726（按调色板上色，子进程输出缩进、调暗） |
| 1.2 | 待看 | `verify --help` 里还写着 “A `given:` line is broken here (no seed declared)”——1.2 说遇到这句就记下 |
