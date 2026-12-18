# 0.17.0 验收手册

*2026-12-07，0.17.0 合进 `main`（#1718）之后写的；2026-12-09 改成在 **Foundry** 那台机器上走，代码是 `main` 的 `a2eb1a0`（PR #1728、#1732 合进之后）；2026-12-13 按 0132 的最新设计改了第 1 块和第 1A 块：cases 挪到 `implement`，种子按数据种类分（PR #1756）。按顺序走，每一步写了做什么、应该看到什么。看到的不一样，记下步骤号和实际输出，交给 Claude 开票。*

0.17.0 一共关了 90 多张票，分成十块。第 1 块（验收主线）最大，也最值得仔细看；第 1A 块（种子）在 **Studio** 上用 lingtai 走，因为 chapter-garden 没有可造的状态；第 9 块（每张票一个文件夹）是 12-07 之后才加进来的；其余几块大多看一眼页面或跑一条命令就能确认。

**12-07 之后合进来的**：#1719、#1720（Chromium 第一次用时自己下载）、#1722–#1724（每张票一个文件夹，第 9 块）、#1726（`verify` 的输出上色）、#1727（review 的 diff 里纯改名不占篇幅）、#1729–#1731（PR 的 CI 修好、`ci-timeout` 说出哪个检查没来）。另外 design 的几个 action 改回**按顺序一个一个跑**（`4fd1cbfdb`）：两个 action 同时往一次 attempt 里追加事件，每次都撞版本号，#1719、#1722 卡在 design 十几次。

**12-12、12-13 改了设计，已落地的**：#1752（cases agent 挪到 `implement`，和实现者同时起，看不到实现代码；`acceptance:` 写在 `design` 下按名字拒绝）、#1713（cases 提交前小模型检查每一步都是 runner 能做的）、#1714（红了以后修复 agent 和 cases agent 一起再跑，cases 只能引着票改）、#1751（`do: open /path at W×H`）、#1753（文档）、#1754（`seed show`）。

**12-13 改了设计、已落地的**：种子一种数据一个，状态是参数，用 `needs:` 串起来（0132 §12–§13，PR #1756）。#1757（`needs` 和拒绝）、#1758（一条 `given:` 从顶上跑整条链）、#1759（灵台自己的种子换成 `project`、`ticket`、`attempt`、`pr-history`，删掉 `attempts-past-admit`）、#1760（write-seed 技能）、#1761（文档）。

**12-15 第 1A 块重新规划**：1A.3 连着失败三次，最后一次种子都 took 了，看板上却看不到那张票。原因不在流程，在种子造出来的状态和环境：见第 1A 块开头和记录。

**12-17 Studio 自测**：重启到新代码后，Claude 走了第 1C 块和第 1B 块（到 1B.6 为止）。每一步标题下面的“测过没有”写了测没测、哪天、结果；看到的问题写在文末记录里，带票号。1B.6 卡在 build（沙箱里跑不起要本地数据库的测试），等 #1843 落地、重启后接着走。

还没做、这次**不验**的：#1642（`check: style`）、#1725（`verify --branch` 另建 worktree）。

## 两台机器

| | Foundry（这次验收） | Studio |
|---|---|---|
| 灵台 | `~/workspace/lingtai` 检出，跟 `main` | 同左，conduct 灵台自己 |
| 项目 | `github-weekly-rank`（team，`steven-zhc/foundry`，只有 markdown）；**加上 `chapter-garden`**（Astro 网站，第 1 块用它） | `lingtai`（第 1A 块的种子用它）；`chapter-garden` 已于 12-09 **暂停**（`lingtai pause chapter-garden`） |

`chapter-garden` 从 Studio 挪到 Foundry：同一个仓库只能有一台机器领票，两个 daemon 会抢同一张票，所以 Studio 那边已经暂停了它。验完要还回去：Studio 上 `lingtai resume chapter-garden`，Foundry 上 `lingtai pause chapter-garden`。

`github-weekly-rank` 没有网页，起不了浏览器环境，所以第 1 块全在 `chapter-garden` 上走；`github-weekly-rank` 的 #1 已经落地过一次，第 2、3 块可以拿它对照。

---

## 第 0 步：准备（在 Foundry 上）

> **测过没有**：没有记录（Foundry 上的准备，Studio 自测不走）。

| # | 做什么 | 应该看到 |
|---|---|---|
| 0.1 | `cd ~/workspace/lingtai && git pull --ff-only && pnpm install` | `HEAD` 是 `a2eb1a0` 或更新 |
| 0.2 | `pnpm lingtai restart "0.17.0 acceptance"`（在你自己的终端里跑，不要在 Claude 的 shell 里） | 排空、重启；`pnpm lingtai doctor` 不再说 daemon 落后于 main |
| 0.3 | 看板：`cd apps/board && pnpm build`，停掉 `:17820` 上的看板，`pnpm start` 重起 | http://127.0.0.1:17820/ 打开，健康点绿。编译版不热更新，`main` 再动就再 build 一次 |
| 0.4 | `pnpm lingtai verify install` | 第一次下载约 100 MB，最后一行 `Chromium 1255 is installed in ~/.lingtai/browsers`；再跑一次什么也不下载；doctor 里没有“Chromium is not installed yet”（#1719、#1720） |
| 0.5 | `pnpm lingtai status github-weekly-rank` | recipe 不是 `INVALID`。如果说 `` `file:` is retired `` 或 `verify.cases` 被拒，按提示改成 `ticket: tickets/{{issue}}`（Studio 12-09 就碰到过，见记录） |
| 0.6 | `git clone https://github.com/steven-zhc/chapter-garden ~/workspace/chapter-garden && cd ~/workspace/chapter-garden && npm ci` | 第 1 块的 `verify` 命令都在这个目录里用 `lt` 跑。`lt` 已经装好（fish 函数 `~/.config/fish/functions/lt.fish`，就是 `node ~/workspace/lingtai/apps/cli/src/entry.ts`），在任何目录里都像装好的 `lingtai` 一样用：`verify` 在当前目录的 git 根里起应用（`apps/cli/src/verify.ts:174`），而 `pnpm lingtai` 会先切到灵台的目录 |
| 0.7 | 在 `~/workspace/lingtai` 里 `pnpm lingtai add`，选 `steven-zhc/chapter-garden`，**team**，个人分支 `steven-zhc/foundry`，只领指派给 steven-zhc 的票 | 向导中途提出帮你配好 recipe 要用的凭据（#1613）；还没配 build 检查时最后一问是“no checks run on a change before review — add this project anyway?”（#1618）。加好后 `pnpm lingtai status chapter-garden` 有这个项目 |

---

## 第 1 块：验收主线（#1639 下的票，#1694–#1709），在 chapter-garden 上

一张票从写到落地，中间多了三件事：`implement` 时另一个 agent 和实现者**同时**起，只看票、设计笔记和种子的说明，根据票写 **cases**（`tickets/N/cases.md`），小模型检查过才提交；`build` 时在真浏览器里跑 cases；看板上按用例显示结果。红了，修复 agent 和 cases agent 一起再跑一轮。chapter-garden 现在什么都没配，所以顺序是：先让灵台给它起草环境（1.1），然后改 recipe（1.4），让一张真票走完（1.5），最后用那张票的 cases 手工跑一次（1.6）。

**这一块不写种子。** chapter-garden 的内容只有一种：章节，字段是 `title`、`order`、`author`、`translator`（它的 `src/content.config.ts`）。没有草稿/发布这种状态，没有用户，没有数据库；测试要的内容签出时就在仓库里。所以这里走的是“项目不需要种子”的路：cases 里不该有 `given:` 行。种子的几步挪到第 1A 块，在 Studio 上用 lingtai 走。

本机注册了两个项目，所以每条 `verify` 命令都带 `--project chapter-garden`。`verify` 认的检出目录是你当前所在目录的 git 根，所以命令都在 `~/workspace/chapter-garden` 里跑，用 0.6 说的 `lt`（`pnpm lingtai` 会先切到灵台的目录，起错应用）。

### 1.1 `verify init`：给 chapter-garden 起草环境（#1706）

> **测过没有**：Foundry 上**没测**。12-17 在 Studio 上用 LocalLibrary 走过同一个命令，见 1B.3。

```
cd ~/workspace/chapter-garden
lt verify init --name web --project chapter-garden
```

应该看到：
- agent 只读仓库，起草一份 `verify.environments.web`（大概是 `astro dev` 或 `astro preview`，端口用 `{port:<名字>}`）；
- 灵台把草稿真的启动一次，直到 `ready` 应答（失败会退回给 agent 改，最多三次）；
- 打印草稿、每次尝试的结果、拿到的端口，然后问你 yes / no；
- 灵台自己的话按调色板上色，子进程的输出缩在一条暗色竖线后面、颜色调暗（#1726）。

回答 **yes**，然后检查：
- `~/.lingtai/chapter-garden/` 下多了一个 `recipe.yml.<时间>.bak`；
- recipe 里多了 `verify.environments.web`；
- 看它对种子怎么说。合理的结果是说这个项目用不着种子、不写示例种子；如果它照样写了 `e2e/seeds/<名字>/SEED.md` 或 `.claude/skills/write-seed/`，看那个种子有没有意义，没意义就记一条发现（`verify init` 不会判断项目要不要种子）。

想看“不写”那条路：再跑一次换个名字（`--name trial`），回答 no，什么都不写，草稿打印出来可以复制。

### 1.4 把验收接进 chapter-garden 的 recipe

> **测过没有**：Foundry 上**没测**。同样的 recipe 改法 12-17 在 LocalLibrary 上走过，见 1B.5。

`verify init` 只写了环境，流水线里还没有 design 和 acceptance。先备份 `~/.lingtai/chapter-garden/recipe.yml`，再在 `steps:` 下加 `design:`，在 `implement:` 里实现者后面加 `cases`，在 `build:` 最后加一行：

```yaml
steps:
  design:
    - name: shape it
      agent: claude-code
      prompt: ""
    - name: keep the note
      ticket: tickets/{{issue}}

  implement:
    # …原来写代码的 agent 保持不动，下面这条放在它后面
    - name: cases
      acceptance: claude-code

  build:
    # …原来的检查保持不动，下面这行放最后
    - name: acceptance
      verify: web
```

然后跑 `pnpm lingtai status chapter-garden`：recipe 能算出来，不是 `INVALID`。看板 `/p/chapter-garden/recipe` 上，design 有两步，implement 里有 `cases`，build 的最后一步是 `acceptance`。

再试一次反的：把 `cases` 挪回 `design:` 下，`status` 应该按名字拒绝，说 `acceptance:` 现在在 `implement`（#1752）。**试完改回来。**

> 改 recipe 之前先确认 daemon 跑的代码已经包含 #1752（`pnpm lingtai doctor` 不说落后于 main）。Studio 12-13 先改了 recipe 后重启，旧 daemon 不认 `implement` 下的 `acceptance:`，从 12:44 起整个项目不接活，直到重启（见记录）。顺序是：合代码、重启、再改 recipe。

### 1.5 一张真票走完整条路（#1646–#1651、#1657、#1658、#1700–#1702、#1712–#1715、#1722、#1724、#1751、#1752）

> **测过没有**：Foundry 上**没测**。12-17 在 Studio 上用灵台自己的 #1823、#1740 走完过（见 1C.2）。

这一步要花一张票的钱。在 `steven-zhc/chapter-garden` 上挑一个**页面上看得见的小功能**，按 CLAUDE.md 的格式写票，带 `## Use cases`，标 `feature`，指派给 steven-zhc，不带 `lingtai:hold`。可以让 Claude 帮你写。

依次看：

| # | 时候 | 在哪看 | 应该看到 |
|---|---|---|---|
| 1.5.1 | admit | GitHub 上的票 | 自动打上 `lingtai:spec`（有 Use cases 才是 spec，没有是 brief；你手打的标签优先） |
| 1.5.2 | design | 任务页这次 attempt 的 design 行 | 两个 action **按顺序**跑：shape it → keep the note；分支上设计笔记在 `tickets/N/design.md`。design 里**没有** cases 了 |
| 1.5.3 | implement | 任务页 implement 行 | 实现者和 `cases` **同时**起（#1752）。cases agent 不碰 worktree、看不到实现代码；它写完先给小模型（Haiku）检查，每一步都得是 runner 能做的，被拒一次会退回给它改，第二次被拒就停下来等你，不算修复轮（#1713）。两个都完了，分支上多一个单独的提交 `test(acceptance): the cases for #N`，文件在 `tickets/N/cases.md`，里面**没有** `given:` 行（chapter-garden 没有种子），有的话记下来看它指向了什么；要看不同窗口大小的用例写成 `do: open /path at W×H`（#1751）。实现者改了 cases 会被判 `AgentFailed`（#1647、#1701） |
| 1.5.4 | build | build 行的 acceptance | 每个用例一行；失败的那条展开，显示是哪一行、读到了什么、截图；点 trace 用 Playwright 自己的查看器打开（#1650、#1651） |
| 1.5.5 | review | review 的发现 | 没有任何一条是关于 `tickets/N/cases.md` 的（#1712） |
| 1.5.6 | 红了的话 | 任务页、PR 描述 | 每个修复轮修复 agent 和 cases agent **一起**跑（#1714）：修复 agent 改代码，认为某一步写错了就回 `Disputed` 指出哪一行，交给 cases agent；cases agent 要么说 cases 不变，要么说“第 N 行改，因为票里写着……”并**引用票的原话**，不引用就被拒。改过的 cases 单独提交 `test(acceptance): the cases for #N, round K`，PR 描述列出每轮改了哪几行、引的是哪句。一轮里两边都没改东西，就停下来等你。修完还红：spec 票停下来等你；brief 票照样落地，PR 描述写 *acceptance not passed*（#1658） |
| 1.5.7 | 落地 | `steven-zhc/foundry` 上这次的合并提交 | 多一个 `tickets/N/TICKET.md`：开头的 YAML 是日志里的事实（标题、领了几次、花费——报的和估的分开、日期），正文是一段 Haiku 写的总结，链到同目录的 `design.md`、`cases.md`（#1724）。总结那次调用失败时照样落地，只是没有总结 |
| 1.5.8 | PR | 看板 PR 页 | 这张票进了 chapter-garden 的草稿 PR；提交 PR 后，CI 绿了才从 draft 变 ready |

### 1.6 手工跑那张票的 cases（#1640、#1641、#1644、#1695、#1696）

> **测过没有**：Foundry 上**没测**。

1.5 的票落地后，在 `~/workspace/chapter-garden` 里 `git pull origin steven-zhc/foundry`，然后：

```
lt verify run tickets/<N>/cases.md --env web --project chapter-garden
```

应该看到：
- 起一个全新的网站（自己找空闲端口），等 `ready`；
- 每个用例从干净的环境开始；
- 每一步一行结果，最后打印 `allure-results/` 的路径和 `npx allure serve <路径>`，退出码 0；
- `look:` 步骤被跳过（命令行里本来就不跑）；
- 颜色同 1.1。

可选：`npx allure serve <路径>` 打开报告，每个用例点进去有每步截图和 trace。

---

## 第 1A 块：种子（#1697–#1699、#1703–#1705、#1754、#1757–#1760、#1808、#1815），在 **Studio** 上用 lingtai

种子的设计没变（0132 §12–§13）：一个种子只造**一种数据**（项目、票、attempt），这份数据处在什么状态是**参数**；`SEED.md` 开头用 `needs:` 写它要先有哪些种子的数据（`attempt` 要 `ticket`，`ticket` 要 `project`）。一条 `given: attempt <一句话>` 由代码顺着 `needs` 往上找到整条链，用一次模型调用把每个种子的参数一起定下，再从顶上往下跑：每个种子先用自己的参数跑 `taken-if`，已经有了就跳过，没有才造。上一层的数据不存在时种子不替它造，直接说先跑哪个。

**12-15 改了三件事**，都是 1A.3 跑出来的：

1. **种子造的是灵台自己会造的状态。** 以前 `project` 种子写的 recipe 说票存在项目自己的票表里（`tickets: db`），却没写 `repo.remote`；`ticket` 种子又按 GitHub 的方式直接往日志里写了一张 201 号票。这两样拼在一起是灵台永远造不出来的状态，看板的队列先说没有 `repo.remote`，补上以后又说 *source.tickets is db, but the log already has GitHub-numbered work items*。现在：
   - `project` 按 `lingtai add --local` 的样子注册：项目有自己的 git 检出（`main` 和 `lingtai-base`），它就是 `repo.remote`；
   - `ticket` 先在项目的票表里开票，再认领。票表**从 1 开始编号**，参数给的号不是下一个就拒绝，并说该用几号；
   - `pr-history` 每个 PR 落地的票也在票表里开，不再写 101、102。
2. **环境里有了投影的写入者。** 看板的列表读投影，投影只有拿着 conductor 锁的进程写（0100 §13）。环境以前只起看板，种子造的票只能直接敲地址看到，首页和项目页都是空的。现在 `start:` 是 `pnpm e2e:start`（`e2e/env/start.ts`）：看板，加一个 `lingtai daemon --no-conduct`，只写投影，不领票、不花钱，用的是这次运行自己的 `LINGTAI_HOME`。在页面上点一下追加的事件，它也会写进投影。两个进程任何一个退出，整组一起停。
3. **长参数不再让模型重打一遍，参数是环境变量。** 每个参数都是同名的环境变量，命令里写 `"$名字"`，灵台不改写命令（#1815 之后发现：770 个字符的证据被模型重打成 920 个，检查读到的是另一个值；12-15 LocalLibrary 又发现：灵台替换 `{param:x}` 时加的引号，写种子的 agent 每次都再套一层）。读种子时只看代码块和 `taken-if:`，写成 `{param:x}` 或把 `$x` 放进单引号的直接拒绝并说该怎么写。参数那次调用也改了：每个参数都要给值，句子没说的就编一个，只有“说了省略时怎样”的和二选一的另一个可以留空（#1815 落地后仍然留空了 `project`）。

`seed run` 在自己的 worktree 里跑，这个 worktree 从 `steven-zhc/studio` **推上去的样子**切出来（#1808）：种子、`e2e:start` 都读那里的，不读你的检出。所以这些改动要先到 `steven-zhc/studio`，1A.3 才看得到。

`seed run` 不领票、不拿项目锁、不往你的日志追加事件，可以和 Studio 的 daemon 同时跑。命令都带 `--project lingtai`，在 `~/workspace/lingtai` 里用 `pnpm lingtai`。

### 1A.1 准备

> **测过没有**：12-15 测过，通过（12-15 的改动都在 `steven-zhc/studio` 上）。

| # | 做什么 | 应该看到 |
|---|---|---|
| 1A.1.1 | 12-15 的改动在 `steven-zhc/studio` 上：`git fetch origin steven-zhc/studio`，然后 `git show origin/steven-zhc/studio:package.json \| grep e2e:start` | 有 `"e2e:start": "node e2e/env/start.ts"`；`git show origin/steven-zhc/studio:e2e/seeds/ticket/SEED.md` 里 `number` 说“numbered from 1” |
| 1A.1.2 | 你跑 `pnpm lingtai` 的检出要有新的参数调用（`packages/verify/src/seed-loop.ts`）：在 `steven-zhc/studio` 的检出里走下面几步，或者等它合进 `main` 再 `git pull` | `grep -c 'write "\$name"' packages/verify/src/seed-loop.ts` 不是 0 |
| 1A.1.3 | recipe 的环境：`grep -n "start:" ~/.lingtai/lingtai/recipe.yml`（12-15 已改，备份 `recipe.yml.bak-20261215-pre-e2e-start`） | `start: pnpm e2e:start`；`pnpm lingtai status lingtai` 不是 `INVALID` |
| 1A.1.4 | daemon 跑的是新代码（`pnpm lingtai doctor` 不说落后） | 1A.5 里 `verify` 跑的种子链在 daemon 的代码里；1A.3 不需要 |

> 1A.1.3 先于 1A.1.1 改了 recipe：改动到 `steven-zhc/studio` 之前，daemon 手上的票走到验收时，worktree 里没有 `e2e:start`，环境起不来。所以改动要尽快推上去。

### 1A.2 看种子：`seed list`、`seed show`（#1754、#1757）

> **测过没有**：没有单独的记录；12-17 1B.4 里用过 `seed list`。

```
pnpm lingtai seed list --project lingtai
pnpm lingtai seed show ticket --project lingtai
pnpm lingtai seed show attempt --project lingtai
```

应该看到：

- `list`：四个种子，每个一行名字，下面是说明、`needs: …` 和每个参数一行；被拒的目录单独列出来，标 ✗，写着原因；
- `show ticket`：`needs: [project]`；`number` 说票**从 1 开始、按开票顺序编号**，第一张是 1；
- `show attempt`：`needs: [ticket]`，参数有 `project`、`ticket`、`until`、`red`、`evidence`、`worktree`；`red` 说是“代替 until”；正文最后一行是 `taken-if:`，里面用 `"$project"` 这样的环境变量。

想看拒绝：在一个临时检出里把某个种子的 `needs` 写成不存在的名字、或者两个种子互相 need，`seed list` 应该把它列为被拒，说清原因。**试完还原。**

### 1A.3 一句话跑一条链，在看板上看到它（#1697–#1699、#1703、#1704、#1758、#1808、#1815）

> **测过没有**：12-15 测过，改了三处后通过（见记录 12-15 1A.3 几条）。

```
pnpm lingtai seed run "a team project whose ticket's attempt went red at build, with an evidence line of 600 characters and no spaces" --project lingtai
```

它**不碰**你的数据：环境在 `{run:dir}` 里起，`LINGTAI_HOME` 是临时目录，不是 `~/.lingtai`。Ctrl+C 后整个临时目录删掉（加 `--keep` 才留下）。

命令行里应该看到：

- 先打印切出来的 worktree，再说选了哪个种子、为什么（应该是最低的 `attempt`），花一次小模型调用；
- `chain: project → ticket → attempt`，然后每个种子一行 `params <种子>: k="v", …`：
  - `project` 有名字（比如 `demo`），不是空的；
  - `ticket` 的 `number` 是 `"1"`，`attempt` 的 `ticket` 也是 `"1"`；
  - `red="build"`，`until=""`，两个不会同时有值；
  - `evidence` 是一长串没有空格的字符。长度模型数不准（12-15 两次是 770 和 970），差多少记一笔，不算失败；
- 环境起来时有两段输出：看板的 `Ready`，和 daemon 的 `daemon up — 4 projection(s)`、`projections only — no work will be taken and no question answered`；
- 从顶上往下，每个种子 `took`（全新的环境，看不到 `skipped (taken)`）。attempt 那条命令里证据已经是加了引号的原值，不是模型重打的；
- 每条命令、输出尾巴、退出码都打印出来；最后一行 `open: http://127.0.0.1:<端口>`。

打开那个地址，应该看到（这一步 12-15 之前是空的）：

| # | 页面 | 应该看到 |
|---|---|---|
| 1A.3.1 | 首页 | 有这个项目；Running 里是 `#1`，标题是参数里的那个 |
| 1A.3.2 | `/p/<项目>/ticket` | Queued 是 0，**没有**红色的 *the queue could not be listed*；Running 里是 `#1 · feature` |
| 1A.3.3 | 点进 #1 | build 那一行是红的，证据那一行很长（溢出就是 #1740 要修的样子）；admit 那一行是一条很长的 worktree 路径 |
| 1A.3.4 | 你自己 `:17820` 上的看板 | 没有这个项目，不受影响 |

Ctrl+C 之后环境停掉（看板和 daemon 一起）、worktree 和临时目录删掉，最后打印这次花了多少钱。颜色同 1.1（#1726）。

再试几次：

- 一句只要项目的话（"an empty team project"）：选 `project`，链只有一个；首页有这个项目，Running 是空的；
- 一句要 PR 历史的话（"a team project that already has a merged PR"）：选 `pr-history`，链是 `chain: project → pr-history`；PR 页有一个 merged 的 PR，它落地的票号是 1；
- 指定名字，不调模型选种子：`pnpm lingtai seed run "<一句话>" --name attempt --project lingtai`，没有“选种子”那一步，参数照样由一次模型调用定。

**跳过**要在一个用例里有两条 `given:` 时才看得到：同一个项目上的第二个 attempt，`project` 应该是 skipped，第二张票是 `2`（票表给的下一个号），再造它的 attempt；换一个项目名，从 1 重新编号。拿 1A.5 里 #1740 的 cases 看，或者自己写一个两条 `given:` 的 cases 文件，用 `pnpm lingtai verify run <cases 文件> --env web --project lingtai` 跑，`seeds.log` 里有每条命令。

### 1A.4 让 agent 写种子（#1705、#1760，会花一次 agent 的钱）

> **测过没有**：12-17 在 LocalLibrary 上走过（1B.4、1B.6.2），通过；在灵台上没有单独再测。

write-seed 技能先找造**同一种数据**的种子，给它加参数；只有没人造的新**一种**数据才写新种子，并写好 `needs`。所以拿一句“已有种子换个状态”的话试：

```
pnpm lingtai seed write "an attempt that waits at proposed after a person approved it past two review findings" --project lingtai
```

应该看到：

- 在 `seed/<名字>` 分支、灵台自己的 worktree 里改，每轮写完都自己试一次，直到 took 或预算用完；
- 改的是 `e2e/seeds/attempt/`（加一个参数，比如人批准过、带几条发现），**没有**新建种子目录；新加的事件要是灵台自己会写的（和 12-15 的教训一样：不能拼出灵台造不出来的状态）；
- 打印 diff、took / not taken、花费，分支推上去了；
- `~/workspace/lingtai` 一个文件都没动；
- 这时 `seed show attempt` 读的是你自己的检出，新参数还在 `seed/<名字>` 分支上，所以**仍然只显示原来的参数**，这是对的；`seed merge` 合进 `steven-zhc/studio`、你的检出拿到之后才看得到。

然后二选一：

- 要它：`pnpm lingtai seed merge <名字> --project lingtai`，合进 `steven-zhc/studio`，删掉分支和 worktree；
- 不要：`pnpm lingtai seed drop <名字> --project lingtai`，分支和 worktree 都没了。

### 1A.5 #1740 用种子走一次

> **测过没有**：12-17 测过，通过：就是 1C.2.2。

#1740（attempt 卡片里步骤行溢出）在 design 被问住过，因为当时没有能造出带步骤行的 attempt 的种子。1A.3 过了、daemon 重启到新代码（1A.1.4）之后：

```
pnpm lingtai start-new-attempt lingtai --issue 1740
pnpm lingtai now lingtai --issue 1740
```

`attempt` 种子造得出它要的样子：`--until review` 的一张等在 proposed，`--red build --evidence <600 个没有空格的字符>` 的一张 build 红了，`--worktree` 给 admit 行一个很长的路径。两张票在同一个项目里，号是 1 和 2。

应该看到：implement 时 cases agent 写的 cases 用 `given: attempt …` 引这个种子，窄窗口的用例写成 `do: open … at W×H`；build 时 `verify run` 起看板和只写投影的 daemon、跑种子链、截图，修之前步骤行溢出、修之后不溢出。

> **不在这次验收里**：拿一个不是灵台的项目演示种子和验收。灵台验收灵台自己，读的人分不清哪个是被测的应用。12-15 选了 MDN 的 [express-locallibrary-tutorial](https://github.com/mdn/express-locallibrary-tutorial)（作者 → 书 → 馆藏副本，副本有借出、可借等状态；`npm run demo` 起一个内存里的 MongoDB 并填好示例数据），clone 在 `/Volumes/Forge/workspace/express-locallibrary-tutorial`，作为本地项目（`lingtai add --local`）用。0.17.0 之后做。

---

## 第 1B 块：在 Studio 上拿 LocalLibrary 从头走一遍（第 1 块 + 第 1A 块）

第 1 块在 chapter-garden 上走，它没有数据，所以不写种子；第 1A 块在灵台自己身上走，被测的应用和测它的工具是同一个，读的人分不清。这一块换一个真的、小的应用，把两块连起来走一次：注册项目 → 起草环境 → 写种子 → 接上验收 → 开一张带用例的票 → 看它从 admit 走到落地，cases 里用种子造数据。

应用是 MDN 的 [express-locallibrary-tutorial](https://github.com/mdn/express-locallibrary-tutorial)（CC0，Node 24 + Express 5 + Pug + MongoDB）：作者 → 书 → 馆藏副本（`BookInstance`），副本有状态 `Available` / `Maintenance` / `Loaned` / `Reserved` 和归还日期（`models/bookinstance.js`）。`npm run demo` 起一个内存里的 MongoDB，用 `populatedb.js` 填好示例数据（7 本书、11 个副本、5 个可借），不用装 MongoDB。

它作为**本地项目**注册（`lingtai add --local`，0104 §15）：检出自己就是 remote，票在灵台的票表里（`source.tickets: db`），不需要 GitHub。**team 模式**：灵台只往检出里的 `lingtai-base` 分支落地，你的 `main` 和工作区它不碰；`lingtai-base` 进 `main` 走你提交的 PR（本地项目的 PR 是一个推好的分支加一段打印出来的说明）。**落地分支用默认的 `lingtai-base`，不要改成你正检出着的分支**（比如 `--land main`）：git 拒绝往一个普通仓库正检出着的分支推送，`seed merge` 和票的落地都会停下（2026-12-15 Claude 试走时传了 `--land main` 踩到，`add` 没拦）。solo 和 team 都默认落地 `lingtai-base`，区别只是 `lingtai-base` 进 `main` 是你自己合（solo）还是走 PR（team）；这里用 team，多走一段 PR。

所以本块里有两个分支要分清：你检出的 `main`（你自己的提交，比如 `verify init` 写的文件），和 `lingtai-base`（种子、票的落地）。`seed write`、`seed run` 和票都从 `lingtai-base` 切；`seed list`、`seed show` 读的是**当前检出**。

下面的命令里 `lt` 是 `node /Volumes/Forge/workspace/lingtai/apps/cli/src/entry.ts`：`verify` 和 `seed` 在**当前目录**的 git 根里起应用，`pnpm lingtai` 会先切到灵台的目录，起错应用。fish 里先跑一次 `alias lt 'node /Volumes/Forge/workspace/lingtai/apps/cli/src/entry.ts'`。项目名是目录名，下面是 `locallibrary`。

### 1B.1 准备

> **测过没有**：12-17 测过，通过：7 本书、11 个副本、5 个可借；daemon 包含 `b54947753`；doctor 有两条无关的警告。

| # | 做什么 | 应该看到 |
|---|---|---|
| 1B.1.1 | `git clone https://github.com/mdn/express-locallibrary-tutorial /Volumes/Forge/workspace/locallibrary && cd /Volumes/Forge/workspace/locallibrary && npm ci` | 装完没有报错 |
| 1B.1.2 | `PORT=3100 npm run demo`，打开 http://localhost:3100/catalog，看完 Ctrl+C | 首页统计 7 本书、11 个副本、5 个可借；副本列表里每个副本有状态，借出和维修的带 *Due:* 日期 |
| 1B.1.3 | `pnpm lingtai doctor`（在灵台目录） | daemon 不落后，跑的代码包含 `b54947753`（12-15 的种子修改和本地项目的 `start-new-attempt`） |

示例数据每次启动都一样，只有两样会变：没写归还日期的副本取**启动当天**（`Date.now`），网址里的 ID 每次随机。所以用例不能写死日期和详情页网址，要点链接进去。

### 1B.2 注册项目

> **测过没有**：12-17 测过，通过：试构建 9 秒，recipe 字段都对，`lingtai-base` 已建。#1817 已修，卡片的下一步提到了 `verify init`。

```
pnpm lingtai add --local /Volumes/Forge/workspace/locallibrary
```

向导里回答：票只能在票表（本地项目只有 `db`），模式 **team**（默认），个人分支用默认的 `lingtai-base`，准备工作区 `npm ci`，build 检查 `npm test`，试构建 **yes**。不想答向导的话，同样的回答是 `--tickets db --mode team --install "npm ci" --build "npm test" --check-build yes --defaults`。

应该看到：
- 试构建在一个临时 worktree 里跑 `npm ci` 和 `npm test`，通过（测试自己用内存 MongoDB），十秒左右；
- 最后打印项目卡片：步骤、检查、落地到 `lingtai-base`。卡片的下一步提到 `verify init`（#1817）；
- `pnpm lingtai status locallibrary` 有这个项目，Queued 是 0；
- `~/.lingtai/locallibrary/recipe.yml` 里 `repo.remote` 是这个检出，`source.tickets: db`，`mode: team`，`branch.main: main`，`branch.personal: lingtai-base`；
- 检出里有 `lingtai-base` 分支（`git branch`），从 `main` 建；没有的话记一条发现，先 `git branch lingtai-base main` 再往下走。

### 1B.3 起草环境：`verify init`

> **测过没有**：12-17 测过，通过：第一稿就起来，示例种子 `genre` took，$0.28。和本文原来写的不同：`verify init` 自己提交并推到 `lingtai-base`，下面已改。

```
cd /Volumes/Forge/workspace/locallibrary
lt verify init --name web --project locallibrary
```

应该看到（同 1.1）：agent 只读仓库，起草 `verify.environments.web`，灵台真的起一次直到 `ready` 应答，打印草稿和每次尝试，问 yes / no。回答 **yes**（默认是 No，要把光标移到 Yes；这一问要终端，脚本里跑不了）。

- 草稿：`start` 是 `node demo.js` 或 `npm run demo`，`env` 里 `PORT: "{port:web}"`，`ready` 是 `/catalog`，`setup: npm ci`。第一稿就应该起来；
- **没有 `reset`，这是对的**：每个用例之前，有 `reset` 跑 `reset`，没有就把整个环境重启一遍（`apps/cli/src/verify.ts:229-232`），内存 MongoDB 跟着重来，每个用例都从示例数据开始；
- **示例种子**：按数据种类起名（比如 `genre`，不是环境名 `web`），用应用自己的表单接口造数据（`curl` 发 `POST /catalog/genre/create`），不碰 MongoDB，所以内存库地址随机也没关系；命令里参数写成 `"$name"`（双引号里的环境变量），**第一次就 took**。种子只能用 `curl` 经沙箱的代理访问应用；种子里 `node` 自己发请求会被沙箱拒绝（`EPERM`）；
- recipe 里写进 `verify.environments.web`（另存一份 `recipe.yml.<时间>.bak`）；`e2e/seeds/<名字>/SEED.md`、`.claude/skills/write-seed/SKILL.md`、`e2e/example.md` 三个文件由 `verify init` **自己提交到 `lingtai-base` 并推上去**，你的 `main` 不动。看：`git log --oneline -1 lingtai-base` 是这次的提交，`git ls-tree -r --name-only lingtai-base e2e .claude` 有这三个文件。不用再手动提交和推送（12-15 试走时要，12-17 已经不用）。

被打断的 `verify init`（比如 Ctrl+C 在确认那一问）可能留下种子的认领锁 `locks/seed/<项目>/verify-init*.lock`，下一次 init 会说有人占着。现在要手动删掉，#1838 修。

### 1B.4 写种子：`seed write`（每个大约 $0.2）

> **测过没有**：12-17 测过，通过：author、book、bookinstance 都 took 并合进 `lingtai-base`，三个一共约 $0.93。`seed run` 那条链 author 是 skipped，下面已改。

这个应用的数据一种一个种子：`author`、`book`（needs author）、`bookinstance`（needs book），状态和归还日期是 `bookinstance` 的参数。**先写上游，再写下游**：种子的 `needs` 必须指向已经有的种子。先写下游的话，`seed write` 第一轮就停，说 `bookinstance needs book, which has no seed yet — write that one first`，这是对的，不是失败。

```
lt seed write "an author with a given first and family name" --project locallibrary
lt seed merge author --project locallibrary
lt seed write "a book with a given title by a given author" --project locallibrary
lt seed merge book --project locallibrary
lt seed write "a copy of a book that is on loan and due back on a given date" --project locallibrary
lt seed merge bookinstance --project locallibrary
```

每个 `seed write` 应该看到：
- 在 `seed/<名字>` 分支、灵台自己的 worktree 里写，`cut from lingtai-base`，每轮自己试一次 `seed run`，一般第一轮就 took；没 took 的轮，下一轮前打印 `sent back: <原因>`，同一个原因连着两次就停；
- `SEED.md` 的 `needs` 指向上游（`book` 写 `needs: [author]`），名字、书名、日期是参数，不是名字的一部分；
- 造数据用应用自己的表单接口（`curl` 发 `POST /catalog/<种类>/create`），下游先在列表页上查到上游的 id，查不到就 `exit 2` 并说是哪个上游没有；
- 试跑时的链：`chain: author → book`、`chain: author → book → bookinstance`，每一环 took。

`seed merge` 应该：`merged seed/<名字> into lingtai-base and removed the branch and its worktrees`。种子在 `lingtai-base` 上，不在你检出的 `main` 上，所以看它们用：

```
git ls-tree -r --name-only lingtai-base e2e/seeds
lt seed run "a copy of The Name of the Wind by Patrick Rothfuss on loan, due back 2027-01-15" --project locallibrary
```

`seed run` 应该：从 `lingtai-base` 切 worktree 起一个全新的应用；链是 `chain: author → book → bookinstance`；示例数据里**已经有** Patrick Rothfuss，所以 author 是 `skipped (taken)`；书名示例数据里的写法不同（带丛书后缀），book 和 bookinstance 是 took；最后给一个地址，打开 `/catalog/bookinstances` 能看到这本书的一个副本 *Loaned*，*Due: Jan 15, 2027*。看完 Ctrl+C。

`lt seed list --project locallibrary` 在你的检出（`main`）上跑时**列不出**这几个种子，它读的是当前检出：已知，记一条发现。

### 1B.5 接上验收

> **测过没有**：12-17 测过，通过（另加了 1C.1 的判官）。

备份 `~/.lingtai/locallibrary/recipe.yml`，`steps:` 下：

```yaml
  design:
    - name: shape it
      agent: claude-code
      prompt: ""
    - name: keep the note
      ticket: tickets/{{issue}}
  implement:
    - name: write the change
      agent: claude-code
      prompt: ""
    - name: cases
      acceptance: claude-code
  build:
    - name: test
      run: npm test
    - name: acceptance
      verify: web
```

（`implement` 和 `build` 是原来就有的，各加最后一项。）再加 1C.1 的判官，验收红了不停下等人：

```yaml
  proposed:
    - name: each red acceptance line is the code's, the cases', the tooling's or a flake
      judge: claude-code
      model: claude-sonnet-5-5
      when: acceptance-red
```

`pnpm lingtai status locallibrary` 不是 `INVALID`。daemon 读 recipe 用不着重启。

> **#1843 落地之前**：build 的 `run:` 在沙箱里跑，`npm test` 起不了内存 MongoDB（见 1B.6.4），这张票过不了 build。12-17 试过让测试用一个预先放好的 mongod（`MONGOMS_SYSTEM_BINARY=…`，放在状态目录外面，因为沙箱不让读状态目录），还是起不来：沙箱不让它监听本地端口。所以要等 #1843（项目自己的命令都在沙箱外跑，ADR 0127 §15）落地、重启 daemon，再把 `run:` 改回 `npm test`。

### 1B.6 开一张票，看它走完（会花一张票的钱，试走时两次 attempt 一共约 $1）

> **测过没有**：12-17 测到一半：1B.6.1–1B.6.3 通过；1B.6.5 停过，按下面的写法绕过；**1B.6.4 卡住**，build 的 `npm test` 在沙箱里起不了内存 MongoDB，等 #1843 落地、重启后接着走。1B.6.6、1B.6.7 还没走到。

票的正文存成一个文件，比如 `/tmp/ticket.md`：

```markdown
| | |
|---|---|
| **Problem** | The copy list (`/catalog/bookinstances`) shows copies in database order, so a copy that should have come back weeks ago looks the same as one due next month. |
| **Want** | Copies on loan come first, earliest due date first; a copy past its due date is red and says *Overdue*. |
| **Fix** | Sort in the list's controller (on loan before the rest, then by `due_back`), and mark an overdue copy in the list's view. |
| **Watch out** | "Overdue" is decided against today's date when the page is rendered, never a date written into the code. |

## Use cases

### An overdue copy is first, red, and says Overdue
With two copies of one book on loan, one due back next week and one that was due last month, the copy list shows the one due last month first. Its line is red and says *Overdue*; the one due next week is below it, not red, and does not say *Overdue*.

### A copy that is not on loan shows no due date
A copy that is *Available* is listed after the copies on loan, is not red, and shows no due date.
```

```
lt ticket new --project locallibrary --title "The copy list puts loaned copies first by due date and marks the overdue ones" --label feature --body - < /tmp/ticket.md
pnpm lingtai now locallibrary --issue 1
```

> **#1834 落地之前**：cases 的格式检查读不了一句里带否定或“并且”的检查（比如“不是红的，也不显示 *Overdue*”），会停下。12-17 的绕法是在票的正文末尾加一段（`ticket edit` 会打开编辑器）：
>
> ```
> ## How the checks are written (operator, 2026-12-17)
> Write every check as one positive statement about one thing: never a negative such as "does not say" or "is not red", and never two checks joined by "and" on one line. For the copy that is not overdue, check that its line says Loaned and shows its due date. For the Available copy, check that its line says Available. Leave the absence of Overdue and of red on those lines to a look: line.
> ```
>
> 停下以后 `start-new-attempt --into-body` 被拒（`not-offered`，#1835 修），所以是先用 `ticket edit` 改正文，再不带 `--into-body` 地 `start-new-attempt`。

`now` 之后一两分钟内 daemon 取票。按 1.5 的表看（admit 打 `spec`、design、implement 时 cases agent 同时起、build 时在浏览器里跑、review、落地）。和 chapter-garden 不同的地方：

| # | 时候 | 应该看到 |
|---|---|---|
| 1B.6.1 | 第一次 implement | **cases agent 答 `missing-seed`**：第二个用例要一个 *Available* 的副本，1B.4 的 `bookinstance` 只造借出的。票停下等人（`waiting for you: … start-new-attempt`），这是设计的路，不是失败 |
| 1B.6.2 | 补种子 | `lt seed write "a copy of a book that is available to borrow" --project locallibrary`：agent 不新建种子，而是给 `bookinstance` 加一个 `status` 参数（一种数据一个种子），took；`lt seed merge bookinstance --project locallibrary` |
| 1B.6.3 | 再来一次 | `pnpm lingtai start-new-attempt locallibrary --issue 1 --into-body "The bookinstance seed now takes a status param, so an available copy can be made."`，再 `pnpm lingtai now locallibrary --issue 1`。打印 `✓ new attempt queued`（12-15 之前本地项目在这里报 `no owner recorded`） |
| 1B.6.4 | implement、build | 写代码的 agent **跑不了 `npm test`**：测试要起内存 MongoDB 监听本地端口，agent 的沙箱不让，它会说没跑测试就提交（#1848 落地后，agent 可以请灵台在沙箱外跑 recipe 里声明的命令）。**`build` 的 `npm test` 现在也在沙箱里跑**（12-17 发现，原来这里写的“沙箱外”不对）：下载 mongod 被拒（403）、写 `~/.cache` 被拒（`EPERM`）、读状态目录被拒、监听本地端口被拒，build 红。base 也是红的，灵台自动开一张 `fix(base)` 票（12-17 是 locallibrary #2），这张票等 base 变绿。#1843 落地、重启以后 build 在沙箱外跑，这一步应该看到 build 绿 |
| 1B.6.5 | implement | `tickets/1/cases.md` 里有 `given: bookinstance` 行，日期是远离今天的固定日期（比如 2020 年过期、2099 年到期）或相对今天的，不是写死今天。12-15 和 12-17 都**停在这里**：用例里有“不是红的、不显示 *Overdue*”，cases agent 把它写成一句，格式检查读不了，票等人。#1834 之前按上面的绕法写成正面的检查（12-17 这样绕过去，cases 通过）；#1834 之后一句人话可以拆成几步，加了 `!=` |
| 1B.6.6 | build | `verify run` 起应用、跑种子链、再跑页面；`seeds.log` 里每个种子 took 或 skipped；失败的话截图里能看出是数据没造出来还是页面不对 |
| 1B.6.7 | 落地 | `git log --oneline lingtai-base` 有这次的合并提交；`git ls-tree -r --name-only lingtai-base tickets/1` 有 `TICKET.md`、`design.md`、`cases.md`。你的 `main` 不动 |

为什么停、在哪一步停，看任务页 `/p/locallibrary/ticket/1`：run 日志里 cases 只写 `failed`，原因只在任务页上。

### 1B.7 手工跑那张票的 cases

> **测过没有**：**没测**（1B.6 没落地）。

`lingtai-base` 不能检出在你的检出里（检出着的话灵台落地会停下），所以开一个分离的 worktree：

```
cd /Volumes/Forge/workspace/locallibrary
git worktree add --detach ../locallibrary-base lingtai-base
cd ../locallibrary-base && npm ci
lt verify run tickets/1/cases.md --env web --project locallibrary
```

同 1.6：起全新的应用，每个用例从干净的环境开始，先跑种子链再跑页面，退出码 0。

> **#1839 落地之前**：手工的 `verify run` **不跑 `given:`**，有 `given:` 的用例报 *no seed declared*。先用 `lt seed run "<那条 given: 的话>" --project locallibrary` 造好数据，记下它最后打印的地址，再 `lt verify run tickets/1/cases.md --base <地址> --project locallibrary`。#1839 之后 `--env` 会自己跑种子。`npm run demo` 打开副本列表，过期的标红。看完 `cd .. && git -C locallibrary worktree remove ../locallibrary-base`。

---

## 第 1C 块：验收红了以后的新流程，拿三张留着的票试（#1825–#1830），在 **Studio** 上用 lingtai

12-16 定的：单元测试红了按规则处理；验收（e2e）红了，由 AI 判官逐行判成**代码**、**用例**、**工具**或**偶发**四种（0108、0132）。判给工具的，自动开一张 hold 的 bug 票，attempt 照常落地（#1826）。agent 不认判给自己的那一行，判官再裁一次；第二次还不认才交给人（#1827）。design 的 `seeds:` 里点了名的种子，implementer 可以改（#1828）。

#1823、#1740、#1821 三张票是**故意留着**等这一块的，之前不要对它们 `start-new-attempt` 或 `redo-step`。

### 1C.1 准备

> **测过没有**：12-17 测过，通过：daemon 重启到新代码，两个 recipe 都加了判官。

1. #1825–#1830、#1733、#1734 都已落地到 `steven-zhc/studio`（`lingtai status lingtai` 里没有它们在跑或排队）。
2. 重启 daemon 到新代码（不要在 Claude 的 shell 里用 `lingtai restart`）：`pnpm lingtai shutdown "picking up #1825–#1830"`，等 `pgrep -f 'lingtai (start|daemon)'` 没有输出，再用 `nohup` 在它自己的进程组里 `pnpm lingtai start`。**先重启，再改 recipe**（见 1.4）。
3. 两个 recipe 的 `proposed:` 都加上判官：`/Volumes/Forge/lingtai/lingtai/recipe.yml` 和 LocalLibrary 的 recipe，先各备份一份：
   ```yaml
   proposed:
     - judge: claude-code
       model: claude-sonnet-5-5
       when: acceptance-red
   ```
4. `lingtai status` 不报 recipe 无效，队列列得出来。

### 1C.2 按这个顺序试，一张落地或停下了再开下一张

> **测过没有**：12-17 测过：#1823 通过，#1740 通过，#1821 跑满 6 轮后手工落地（原因见记录）。

| 步骤 | 票 | 试的是什么 | 应该看到 |
|---|---|---|---|
| 1C.2.1 | #1823（种子的参数可选 `name?:` / 二选一 `one-of:`） | #1828：票本身就是改种子的 | design 的 `design.md` 写了 `seeds: [pr-history, ticket, attempt]`；implementer 改这三个种子不再被拒（上次就是因为改了 `verify.seeds` 下的文件判 `AgentFailed`）；review 的 diff 里种子改动还在 |
| 1C.2.2 | #1740（attempt 卡片里步骤行溢出） | 判官逐行判红（#1825），种子造数据（同 1A.5） | cases 用 `given: attempt …` 引种子；红了的话 `/p/lingtai/ticket/1740` 上每一行有判官的归类；判给工具的自动开出一张 hold 的 bug 票，attempt 继续走 |
| 1C.2.3 | #1821（`do:` 能滚动、能跟进新开的标签页） | agent 不认判给自己的行（#1827） | 上次 implementer 修了 4 行里的 2 行，另 2 行说是用例错了。这次判官先判；agent 不认，判官再裁一次；第二次还不认才到“等你处理”。新标签页的修复要在真浏览器里过 |

每张开始：

```
pnpm lingtai start-new-attempt lingtai --issue <n>
pnpm lingtai now lingtai --issue <n>
```

看到的不一样，记下步骤号、票号和任务页上的原话，写进本文末的记录。

### 1C.3 然后从头再走第 1B 块

> **测过没有**：12-17 在走，到 1B.6 为止，见第 1B 块。

三张都过了以后，LocalLibrary 从 1B.1 重新走一遍，重点看 1B.3、1B.6、1B.7：这次验收红了有判官，不该再停在等人。走完，`steven-zhc/studio` 向 `main` 提 PR。

---

## 第 2 块：任务页重做（#1652–#1656）

> **测过没有**：没有记录。

打开 1.5 那张票的任务页（在 http://127.0.0.1:17820/p/chapter-garden/ 里），或者 `github-weekly-rank` 的 #1。

| # | 看什么 | 应该看到 |
|---|---|---|
| 2.1 | 整体布局 | 两栏：左边是 attempt；右边是票、数字、现在在哪、Discussion |
| 2.2 | 标签页 | 没有 *Ticket* 和 *Sandbox* 两个标签页了；整张票和事件在右栏展开，沙箱在 attempt 的 Recipe 下面 |
| 2.3 | 选 attempt | `← Attempt N of M →` 的步进器，每次 attempt 一个小圆片，颜色按结果 |
| 2.4 | 一次 attempt | 第一行说这次是什么；每个步骤一行，里面的 action 是小圆片；最后一行是记录 |
| 2.5 | Discussion | 输入框的占位文字写着它问的是步进器当前那次 attempt |
| 2.6 | 没见过的票 | 打开一个日志里还没有的票号，页面说“灵台还没见过它”，不是 404（#1620） |

---

## 第 3 块：PR 的 CI 红了，自动处理（#1609–#1611、#1632–#1637、#1730） — **通过**

> **测过没有**：12-15 测过，通过。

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

CI 一直不出必需的检查时：等到 `pr.ci.required` 的超时，PR 页说 `ci-timeout`，**并且点名哪几个必需检查从没报告过**，附上这个 head 的 runs 链接（#1730）。

这一块在 Studio 上已经真跑过一次，可以对照：灵台仓库的 PR #1728 先是两个 integration 检查根本没出来，一直是 draft；修好后 integration 红在 Chromium 下载上，灵台自动开了 pr-fix 票 #1731，落地后 PR 转绿、变 ready。

---

## 第 4 块：凭据、讨论 agent、doctor（#1612–#1618、#1621、#1638）

> **测过没有**：没有记录。

| # | 做什么 | 应该看到 |
|---|---|---|
| 4.1 | `pnpm lingtai token --help` | 有 claude、copilot、**codex** 三个；每个都先说怎么拿到凭据，再问你要（#1612） |
| 4.2 | `pnpm lingtai doctor` | 每个凭据那一行的修复建议只写一条 `lingtai token <runtime>` 命令（#1638）；不报价的 runtime 那句用大白话说什么在限制它的花费（#1621） |
| 4.3 | 看板 `/setup` 页 | 有一行写着讨论由哪个 agent 回答（#1616） |
| 4.4 | recipe 里没有 `discuss.agent` | 默认用本机能跑的第一个：claude-code、codex、copilot；都不能跑时 doctor 才警告（#1615） |
| 4.5 | 在任一任务页的 Discussion 问一句话 | 能回答；它在沙箱里跑（#1614） |
| 4.6 | 0.7 的 `lingtai add` | 已经顺带看过：中途提出帮你配凭据（#1613），最后一问的措辞（#1618） |

---

## 第 5 块：judge 的回答不再读不懂（#1622、#1671–#1675）

> **测过没有**：没有记录（被动的，等有票停在 judge 时看）。

这块是被动的，没法主动触发。以后有票停在 judge 那里时看一眼：

- judge 的回答是结构化的，不再出现“读不懂 judge 的回答”就直接停下；
- 真读不懂时会先把它的原话和读不懂的原因发回去，再问一次；
- 还是读不懂，任务页说明原因、显示 judge 的原话，**不会**出现 *Merge anyway* 按钮（#1675）。

---

## 第 6 块：一次跑两张（#1709） — **通过**

> **测过没有**：12-15 测过，通过。

| # | 做什么 | 应该看到 |
|---|---|---|
| 6.1 | chapter-garden 上同时放开两张票，看 `pnpm lingtai status chapter-garden` | 两张同时在跑（`at once 2`）。Foundry 设了 $100 的每日上限，不影响这一项 |
| 6.2 | 看板首页 | 在跑的数字也是 2 |

---

## 第 7 块：网站和文档的中文（#1427、#1660–#1670、#1625–#1627、#1707） — **通过**

> **测过没有**：12-15 测过，通过。

```
cd ~/workspace/lingtai && pnpm --filter @lingtai/site dev
```

打开 http://localhost:3300/

| # | 看什么 | 应该看到 |
|---|---|---|
| 7.1 | 首页 | 口号是 *Agents play. Lingtai conducts.*；Solo/Team 那一节是两张分支图加“团队的一天”四步，提到 Copilot（#1627、#1670） |
| 7.2 | 右上角切换语言 | 进入 `/zh/`，首页用你自己的诗经两句做 hero（#1663） |
| 7.3 | 中文的各章 | 第 1–12 章、requirements、upgrading、插件页都有中文（#1664–#1669） |
| 7.4 | 一页还没翻的 | 显示英文，不报错（#1660） |
| 7.5 | 英文改过、中文没跟上的一页 | 页面上说英文自那以后改过（#1661）；`pnpm docs:zh` 列出这些页 |
| 7.6 | 验收相关的文档 | reference、CLI、插件页、the pass、验收指南讲的都是 cases、`{run:dir}`/`{port:<name>}`、SEED.md 种子、`seed run`/`verify init`（#1707）。拿 1.1–1.4 实际做的对照，看文档有没有漏步骤 |

---

## 第 8 块：发版说明（#1623、#1624）

> **测过没有**：没测，等打 tag。

等打 0.17.0 的 tag 时看：

| # | 看什么 | 应该看到 |
|---|---|---|
| 8.1 | 发版说明 | *Tickets landed* 和 *Decisions* 两节，要包括经由合并 PR 进来的票和 ADR，不能漏 |
| 8.2 | 装好的 0.17.0 二进制上跑 `lingtai verify install` | 发行版里带着 `playwright-core`，二进制从自己旁边加载它；Chromium 下载到 `<LINGTAI_HOME>/browsers`（#1719、#1720、#1731） |

---

## 第 9 块：每张票一个文件夹（#1722–#1724） — **通过**

> **测过没有**：12-15 测过，通过。

| # | 做什么 | 应该看到 |
|---|---|---|
| 9.1 | 在 `~/workspace/lingtai` 里 `ls tickets \| wc -l`、`ls tickets/1547` | 约 1000 个文件夹；`tickets/1547/` 里有 `design.md`、`cases.md`；没有 `e2e/cases/` 了（#1723） |
| 9.2 | 备份 `~/.lingtai/chapter-garden/recipe.yml`，把 1.4 里的 `ticket: tickets/{{issue}}` 换成 `file: doc/design/{{issue}}.md`，跑 `pnpm lingtai status chapter-garden` | 按名字拒绝：`` `file:` is retired — write `ticket: tickets/{{issue}}` ``…（#1722）；`verify.cases` 同样被拒。**试完用备份还原** |
| 9.3 | 看板 `/p/chapter-garden/recipe` | design 那一步显示 `keep the note`（`ticket: tickets/{{issue}}`） |
| 9.4 | 1.5 那张票落地后 | chapter-garden 的 `tickets/N/` 里有 `design.md`、`cases.md`、`TICKET.md` 三个文件（见 1.5.7） |

---

## 记录

| 机器 | 步骤 | 结果 | 备注 |
|---|---|---|---|
| Studio | 旧 1.1 | 拒绝 | 不带 `--project` 时报 `name the project: lingtai pr <project> (chapter-garden, lingtai)`：提示里的 `lingtai pr <project>` 是错的。`chooseProject`（`apps/cli/src/pr.ts:406`）被 `verify`、`verify init`、`seed` 共用，命令名写死成了 `pr`，应说 `--project <p>`。12-13 在 `main` 上仍是原样。→ #1842（`chooseProject` 带上命令名） |
| Studio | 旧 1.1 | 失败 | 在 `~/workspace/lingtai` 里跑 `verify --env web`：Next 16 *Another next dev server is already running*（常驻看板也从这个目录起）。→ #1725（hold）。Foundry 上在 chapter-garden 的检出里跑，碰不到 |
| Studio | 旧 1.1 | 已修 | 输出里灵台的话和子进程的输出混在一起。→ #1726，已落地，Foundry 上 1.1 验 |
| Studio | 旧 1.2 | 已不在 | `verify --help` 里的 “A `given:` line is broken here (no seed declared)”：12-13 的 `main` 上已经没有这句 |
| Studio | 第 9 块 | 待处理 | #1724、#1726、#1727、#1729、#1730、#1731 的设计笔记还在 `doc/design/<n>.md`，不在 `tickets/<n>/design.md`：它们的 design 是在 0.17.0 合进 main 之前的 daemon 上跑的。要一张小票把这 6 个文件搬过去 |
| Studio | 12-09 | 已修 | daemon 换到 0.17.0 后 recipe 判无效（`file:` 已删），队列列不出来；改成 `ticket: tickets/{{issue}}`，备份 `recipe.yml.bak-20261209-pre-ticket-folder` |
| Studio | 12-09 | 已开票 | launchd 服务名带 Nextloom → #1733（改名 + doctor 提示旧 plist）、#1734（文档），都 hold |
| Studio | 12-09 | 已做 | `chapter-garden` 在 Studio 上暂停，改由 Foundry 领票 |
| Studio | 旧 1.2 | 改设计 | `seed write` 那句话 took 了，但 agent 是往 `attempts-past-admit` 的 `SEED.md` 里加了 4 行：一个种子一个场景，项目、票、attempt 全在里面，别的状态复用不了。→ 0132 §12–§13 改成一种数据一个种子、状态是参数、`needs` 串链（PR #1756），票 #1757–#1761。这个种子已经合进 `main`，由 #1759 删掉 |
| Studio | 旧 1.2 | 待定 | `seed write` 前两轮没 took，屏幕上什么都没说就进了下一轮：没 took 的原因只写进给 agent 的 notes（`apps/cli/src/seed-branch.ts:221`），不打印给人。**还没开票** |
| Studio | 12-13 | 已开票 | 想看一个种子要什么参数，没有命令 → #1754 `seed show <name>`，已落地 |
| Studio | 12-13 | 已修 | 看板说 recipe 无效：`acceptance:` 在 `design` 下，新代码只认 `implement`（#1752）。把 `cases` 挪到 `implement:`，备份 `recipe.yml.bak-20261213-cases-to-implement`。但 daemon 还是 #1752 之前起的，反过来拒绝新写法，12:44 起 lingtai 不接活；`lingtai shutdown` 后重启到 `11a752c` 恢复。教训写进了 1.4：先重启，再改 recipe |
| Studio | 12-15 1A.3 | 已修 | 参数调用让模型“每个参数都给值”，`attempt` 的 `until` 和 `red` 都给了值，检查拒绝 → #1815（PR #1816）。合进去后改成“句子没说的留空”，`project` 也被留空了，`taken.ts --project ''` 失败。本地重写：每个参数都要值，只有说了省略时怎样的、和二选一的另一个可以空 |
| Studio | 12-15 1A.3 | 已修 | 参数对了，attempt 还是没 took：_the red step's evidence is not the one asked for_。模型在命令里把 770 个字符的证据重打成了 920 个。改成命令里写 `{param:evidence}`，由灵台换成加引号的值 |
| Studio | 12-15 1A.3 | 已修 | 三个种子都 took，打开地址首页什么都没有：环境里没有写投影的进程，`lingtai.db` 里只有 `events`，没有投影表。补上项目的 `repo.remote` 后，队列又报 `TicketSourceConflict`（票表模式的项目里出现了 GitHub 编号的票）。根本原因是种子拼出了灵台造不出来的状态，每个种子的检查只看“我写进去了”，没人看“灵台读得懂”。改：种子按 `add --local` 和票表造（票号从 1 开始），环境的 `start:` 换成 `pnpm e2e:start`（看板 + `daemon --no-conduct`），recipe 备份 `recipe.yml.bak-20261215-pre-e2e-start` |
| Studio | 12-15 1A.3 | 待定 | 模型给的证据长度不准（要 600，两次给了 770、970）。模型数不了字符；可以加一种由灵台展开的参数写法（比如“重复 N 次”）。**还没开票** |
| Studio | 第 3 块 | 通过 | 12-15 验过。真跑的一次：PR #1813 的 integration（postgres、sqlite）红了，灵台自动开了 pr-fix 票 #1814，落地后 PR 转绿 |
| Studio | 第 6 块 | 通过 | 12-15 验过，并发开到 4，一次跑了 4 张（后来为了机器不卡又降回 2） |
| Studio | 第 7 块 | 通过 | 12-15 验过 |
| Studio | 第 9 块 | 通过 | 12-15 验过 |
| Studio | 12-17 1C.1 | 已知 | 改 seed 语法的票（#1825–#1830）落地后要重启 daemon 才生效；`#1828` 带进来的一个 `.js` import 让 CLI 起不来，当场修了（`320ea8412`） |
| Studio | 12-17 1C.2.1 | 通过 | #1823 落地。票正文里留着一段旧的回答，把 design 带偏过一次；改正文后过了。**这期不做**（12-17 定） |
| Studio | 12-17 1C.2.2 | 通过 | #1740 落地：判官把一行判给工具，自动开了 #1832、#1833（hold）。这两张的标题读着别扭（“the seed The …”）→ #1841 |
| Studio | 12-17 1C.2.3 | 手工落地 | #1821 跑满 6 轮还是红在第 25 行，判官每次判给代码。原因：验收用的是 daemon 里**旧的** verify runner，这张票改的正是 runner，自己的代码验不了自己。手工合进 studio（`78ed5a0`）并重启。定的规矩：改 daemon 验收时会用到的代码的票，写成 brief、用单元测试证明，落地后马上重启，**不开票**。任务页看不出每轮验收在哪个 commit 上跑 → #1840、#1849。UC4 本身写错了（demo 数据里没有会开新标签页的链接），而且搜索结果是后加载的、runner 没等到 → #1846 |
| Studio | 12-17 1C | 待讨论 | brief 票以 AgentCrashed 结束时不照样落地 |
| Studio | 12-17 1B.3 | 已改文档 | `verify init` 自己提交并推到 `lingtai-base`，本文原来写的手动提交不用了。确认那一问要终端，脚本里跑不了：要不要加 `--yes`，**待定** |
| Studio | 12-17 1B.3 | 已开票 | 打断的 `verify init` 留下种子认领锁，下一次被挡住，手动删了两个锁文件 → #1838 |
| Studio | 12-17 1B.4 | 已改文档 | `seed run` 那条链 author 是 skipped（示例数据里有这位作者），不是三环都 took |
| Studio | 12-17 1B.6.5 | 已开票 | cases 的格式检查读不了带否定或“并且”的一句，报错也不说是哪一行 → #1834。环境出错停下时 `--into-body` 不给用 → #1835。`ticket edit` 只能开编辑器，脚本改不了正文 → #1836 |
| Studio | 12-17 1B.6.4 | 已开票 | build 的 `npm test` 在沙箱里跑，起不了内存 MongoDB（下载 403、写 `~/.cache` 和读状态目录 `EPERM`、监听本地端口被拒，#1819 也没让它过）。定的：**只有 agent 在沙箱里**，项目自己的命令都在沙箱外跑，只给项目声明的变量（ADR 0127 §15 已改）→ #1843；agent 要跑测试时请灵台在沙箱外跑 recipe 里声明的命令 → #1848；沙箱外的命令读文件怎么限制，下一期讨论 → #1844（hold）。#1845 关了 |
| Studio | 12-17 1B.6 | 已开票 | base 红时提示让人 `start-new-attempt`，照做被拒 `not-blocked`；其实改了 recipe 或 base 往前走，票自己就回来 → #1837 |
| Studio | 12-17 1B.6 | 待讨论 | 关掉的 `fix(base)` 票（locallibrary #2）在 status 里还挂在“等你处理” |
| Studio | 12-17 1B.6 | 已开票 | `lingtai now` 不带参数只报 `Missing required argument: project` → #1842 |
| Studio | 12-17 1B.7 | 已开票 | 手工 `verify run` 不跑 `given:`，有种子的 cases 手工跑不了 → #1839；文档跟着改 → #1847 |
| | | | |
