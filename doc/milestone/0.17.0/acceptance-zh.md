# 0.17.0 验收手册

*2026-12-07，0.17.0 合进 `main`（#1718）之后写的；2026-12-09 改成在 **Foundry** 那台机器上走，代码是 `main` 的 `a2eb1a0`（PR #1728、#1732 合进之后）。按顺序走，每一步写了做什么、应该看到什么。看到的不一样，记下步骤号和实际输出，交给 Claude 开票。*

0.17.0 一共关了 90 多张票，分成十块。第 1 块（验收主线）最大，也最值得仔细看；第 1A 块（种子）在 **Studio** 上用 lingtai 走，因为 chapter-garden 没有可造的状态；第 9 块（每张票一个文件夹）是 12-07 之后才加进来的；其余几块大多看一眼页面或跑一条命令就能确认。

**12-07 之后合进来的**：#1719、#1720（Chromium 第一次用时自己下载）、#1722–#1724（每张票一个文件夹，第 9 块）、#1726（`verify` 的输出上色）、#1727（review 的 diff 里纯改名不占篇幅）、#1729–#1731（PR 的 CI 修好、`ci-timeout` 说出哪个检查没来）。另外 design 的几个 action 改回**按顺序一个一个跑**（`4fd1cbfdb`）：两个 action 同时往一次 attempt 里追加事件，每次都撞版本号，#1719、#1722 卡在 design 十几次。

还没做、这次**不验**的：#1642（`check: style`）、#1713（cases 写完后的自检）、#1714（人把 cases 退回重写）、#1725（`verify --branch` 另建 worktree）。

## 两台机器

| | Foundry（这次验收） | Studio |
|---|---|---|
| 灵台 | `~/workspace/lingtai` 检出，跟 `main` | 同左，conduct 灵台自己 |
| 项目 | `github-weekly-rank`（team，`steven-zhc/foundry`，只有 markdown）；**加上 `chapter-garden`**（Astro 网站，第 1 块用它） | `lingtai`（第 1A 块的种子用它）；`chapter-garden` 已于 12-09 **暂停**（`lingtai pause chapter-garden`） |

`chapter-garden` 从 Studio 挪到 Foundry：同一个仓库只能有一台机器领票，两个 daemon 会抢同一张票，所以 Studio 那边已经暂停了它。验完要还回去：Studio 上 `lingtai resume chapter-garden`，Foundry 上 `lingtai pause chapter-garden`。

`github-weekly-rank` 没有网页，起不了浏览器环境，所以第 1 块全在 `chapter-garden` 上走；`github-weekly-rank` 的 #1 已经落地过一次，第 2、3 块可以拿它对照。

---

## 第 0 步：准备（在 Foundry 上）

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

一张票从写到落地，中间多了三件事：`design` 时另一个 agent 根据票写 **cases**（`tickets/N/cases.md`），`build` 时在真浏览器里跑 cases，看板上按用例显示结果。chapter-garden 现在什么都没配，所以顺序是：先让灵台给它起草环境（1.1），然后改 recipe（1.4），让一张真票走完（1.5），最后用那张票的 cases 手工跑一次（1.6）。

**这一块不写种子。** chapter-garden 的内容只有一种：章节，字段是 `title`、`order`、`author`、`translator`（它的 `src/content.config.ts`）。没有草稿/发布这种状态，没有用户，没有数据库；测试要的内容签出时就在仓库里。所以这里走的是“项目不需要种子”的路：cases 里不该有 `given:` 行。种子的几步挪到第 1A 块，在 Studio 上用 lingtai 走（编号 1.2、1.3 留给那边）。

本机注册了两个项目，所以每条 `verify` 命令都带 `--project chapter-garden`。`verify` 认的检出目录是你当前所在目录的 git 根，所以命令都在 `~/workspace/chapter-garden` 里跑，用 0.6 说的 `lt`（`pnpm lingtai` 会先切到灵台的目录，起错应用）。

### 1.1 `verify init`：给 chapter-garden 起草环境（#1706）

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

`verify init` 只写了环境，流水线里还没有 design 和 acceptance。先备份 `~/.lingtai/chapter-garden/recipe.yml`，再在 `steps:` 下加 `design:`，在 `build:` 最后加一行：

```yaml
steps:
  design:
    - name: shape it
      agent: claude-code
      prompt: ""
    - name: keep the note
      ticket: tickets/{{issue}}
    - name: cases
      acceptance: claude-code

  build:
    # …原来的检查保持不动，下面这行放最后
    - name: acceptance
      verify: web
```

然后跑 `pnpm lingtai status chapter-garden`：recipe 能算出来，不是 `INVALID`。看板 `/p/chapter-garden/recipe` 上，design 有三步，build 的最后一步是 `acceptance`。

### 1.5 一张真票走完整条路（#1646–#1651、#1657、#1658、#1700–#1702、#1712、#1715、#1722、#1724）

这一步要花一张票的钱。在 `steven-zhc/chapter-garden` 上挑一个**页面上看得见的小功能**，按 CLAUDE.md 的格式写票，带 `## Use cases`，标 `feature`，指派给 steven-zhc，不带 `lingtai:hold`。可以让 Claude 帮你写。

依次看：

| # | 时候 | 在哪看 | 应该看到 |
|---|---|---|---|
| 1.5.1 | admit | GitHub 上的票 | 自动打上 `lingtai:spec`（有 Use cases 才是 spec，没有是 brief；你手打的标签优先） |
| 1.5.2 | design | 任务页这次 attempt 的 design 行 | 三个 action **按顺序**跑：shape it → keep the note → cases；分支上设计笔记在 `tickets/N/design.md`，另有一个提交 `test(acceptance): the cases for #N`，文件在 `tickets/N/cases.md`，里面**没有** `given:` 行（chapter-garden 没有种子）；有的话记下来，看它指向了什么 |
| 1.5.3 | implement | 同上 | implement 没有改 `tickets/N/cases.md`，改了会被判 `AgentFailed`（#1647、#1701） |
| 1.5.4 | build | build 行的 acceptance | 每个用例一行；失败的那条展开，显示是哪一行、读到了什么、截图；点 trace 用 Playwright 自己的查看器打开（#1650、#1651） |
| 1.5.5 | review | review 的发现 | 没有任何一条是关于 `tickets/N/cases.md` 的（#1712） |
| 1.5.6 | 红了的话 | 任务页 | spec 票：修几轮还红，就停下来等你；brief 票：照样落地，PR 描述写 *acceptance not passed*（#1658） |
| 1.5.7 | 落地 | `steven-zhc/foundry` 上这次的合并提交 | 多一个 `tickets/N/TICKET.md`：开头的 YAML 是日志里的事实（标题、领了几次、花费——报的和估的分开、日期），正文是一段 Haiku 写的总结，链到同目录的 `design.md`、`cases.md`（#1724）。总结那次调用失败时照样落地，只是没有总结 |
| 1.5.8 | PR | 看板 PR 页 | 这张票进了 chapter-garden 的草稿 PR；提交 PR 后，CI 绿了才从 draft 变 ready |

### 1.6 手工跑那张票的 cases（#1640、#1641、#1644、#1695、#1696）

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

> `verify run --help` 里写着 “A `given:` line is broken here (no seed declared)”。这里本来就不该有 `given:`；在 1A 块用 lingtai 的 cases 时再看这一条。

---

## 第 1A 块：种子（#1697–#1699、#1703–#1705），在 **Studio** 上用 lingtai

种子要有东西可造才测得出来。lingtai 有：项目、票、attempt、PR，全在事件日志里。一个种子只造**一种数据**，状态是参数不是名字；`e2e/seeds/` 下现在有四个：`project`（注册一个 team 项目）、`ticket`（项目里的一张票）、`attempt`（一张票上跑到某一步、可能在某一步变红的 attempt）和 `pr-history`（带 PR 历史）。后者在 frontmatter 的 `needs` 里写明它要先有什么（`ticket` 需要 `project`，`attempt` 需要 `ticket`），一行 `given:` 点名最低的那个，lingtai 顺着 `needs` 往上把链先跑完。recipe 里也配好了 `verify.environments.web`（起一个看板，`LINGTAI_HOME` 在 `{run:dir}/home`）。

`seed run` 不领票、不拿项目锁、不追加事件，所以在 Studio 上跑不会和 Foundry 抢任何东西，也可以和 Studio 的 daemon 同时跑。Studio 上注册了两个项目，命令都带 `--project lingtai`，在 `~/workspace/lingtai` 里用 `pnpm lingtai`。

### 1.2 让 agent 给已有的种子加一个状态（#1705，会花一次 agent 的钱）

通用的 attempt 种子 #1759 已经手写进去了（参数 `project`、`ticket`、`until`、`red`、`evidence`、`worktree`），所以这一步不再让 agent 新写一个，而是测 0132 §13 的另一半：*agent 先找造这种数据的种子，往里加一个参数；只有没有种子造这种数据时才写新种子*。

挑一个已有数据种类的新状态：项目被暂停（`ProjectPaused`；应用自己的命令是 `lingtai pause`，skill 优先用它）。

```
pnpm lingtai seed write "a team project that is paused, with a reason" --project lingtai
```

应该看到：
- 在 `seed/project` 分支、灵台自己的 worktree 里改种子（分支名是从 diff 里读出来的，不是你给的）；每轮写完都自己试一次，直到 took 或预算用完；
- 打印的 diff **只动 `e2e/seeds/project/`**，加了一个参数，没有新目录；
- 打印 took / not taken、花费；`~/workspace/lingtai` 一个文件都没动；
- 这时 `pnpm lingtai seed show project --project lingtai` 读的是你自己的检出，新参数还在 `seed/project` 分支的 worktree 里，所以它**仍然只显示原来的参数**，这是对的。新参数要等 `seed merge` 合进个人分支、你的检出拿到它之后才看得到（下面选了 `drop`，所以这次不会出现）。

然后选 `drop`（这次后面没有东西要用它）：`pnpm lingtai seed drop project --project lingtai`，分支和 worktree 都没了，这也是 `drop` 那条路。想留下它就用 `seed merge project --project lingtai`，合进 `steven-zhc/studio`（主检出跟的是 `main`，看不到；要在一个 `steven-zhc/studio` 的检出里跑 1.3）。

#1740（attempt 卡片里步骤行溢出）如果最后一个 `StepEnded` 还停在 `design`（`pnpm lingtai status lingtai --issue 1740`），现在可以接着走：`attempt` 种子造得出有步骤行的 attempt（`--until review` 的一张等在 proposed，`--red build --evidence <600 个没有空格的字符>` 的一张 build 红了），`--worktree` 给 admit 行一个很长的路径。`pnpm lingtai start-new-attempt lingtai --issue 1740`，再 `pnpm lingtai now lingtai --issue 1740`。应该看到 design 不再报 *missing test data*，写出的 cases 用 `given: attempt` 引这个种子；build 时 `verify run` 起看板、截图，修之前步骤行溢出、修之后不溢出。

### 1.3 种子：一句话把应用放到某个状态（#1697–#1699、#1703、#1704）

```
pnpm lingtai seed run "a team project that already has a merged PR" --project lingtai
```

它**不碰**你的数据：环境在 `{run:dir}` 里起，看板的 `LINGTAI_HOME` 是临时目录，不是 `~/.lingtai`。Ctrl+C 后整个临时目录删掉（加 `--keep` 才留下）。

应该看到：
- 先说它选了哪个种子、为什么（这句应该选 `pr-history`，不是 `project`），花一次小模型调用；
- 打印链 `chain: project → pr-history`，再给每个种子一行 `params <种子>: k="v", …`（一次小模型调用定下所有参数）；
- 先跑 `project`，打印每条命令、输出尾巴和退出码，说 `project: took`；再跑 `pr-history`，说 `pr-history: took`；
- 给出一个地址，看板停在那里等你，打开能看到种子造出来的项目和 PR；你自己 `:17820` 上的看板不受影响；
- Ctrl+C 之后环境停掉、临时目录删掉，最后打印这次花了多少钱；
- 颜色同 1.1（#1726）。

再试几次：
- 三层的链：`pnpm lingtai seed run "a ticket that passed every step through review and waits at proposed" --project lingtai`，应该打印 `chain: project → ticket → attempt`，三个种子各 took；
- `pnpm lingtai seed list --project lingtai`：每个种子一行 `<名字> — <描述>`，下面是 `needs: …` 和各个参数，被拒绝的目录是 `refused <目录>: <原因>`；`pnpm lingtai seed show attempt --project lingtai` 打印这个种子的 dir、描述、needs、params、taken-if 和正文；
- 换一句该选 `project` 的话（比如 "an empty team project"），看它换了种子；
- 指定名字（不调模型）：`pnpm lingtai seed run "<一句话>" --name project --project lingtai`，应该直接用那个种子，没有“选种子”那一步。

`seed run` 起的是一个全新的环境，链上第一个种子不可能已经造过，所以这里看不到 `skipped (taken)`；它出现在一个用例的第二行 `given:`（同一个项目已经造过，`project` 被跳过）。

可选：拿 lingtai 自己落地过的一张 spec 票的 `tickets/N/cases.md`（或 `e2e/tickets/` 下的旧 cases）跑 `pnpm lingtai verify run <文件> --env web --project lingtai`，看带 `given:` 的用例是不是先造种子再跑；如果 `given:` 报 broken，记下来（`apps/cli/src/commands.ts:844` 的帮助里就这么写着）。

---

## 第 2 块：任务页重做（#1652–#1656）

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

## 第 3 块：PR 的 CI 红了，自动处理（#1609–#1611、#1632–#1637、#1730）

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

这块是被动的，没法主动触发。以后有票停在 judge 那里时看一眼：

- judge 的回答是结构化的，不再出现“读不懂 judge 的回答”就直接停下；
- 真读不懂时会先把它的原话和读不懂的原因发回去，再问一次；
- 还是读不懂，任务页说明原因、显示 judge 的原话，**不会**出现 *Merge anyway* 按钮（#1675）。

---

## 第 6 块：一次跑两张（#1709）

| # | 做什么 | 应该看到 |
|---|---|---|
| 6.1 | chapter-garden 上同时放开两张票，看 `pnpm lingtai status chapter-garden` | 两张同时在跑（`at once 2`）。Foundry 设了 $100 的每日上限，不影响这一项 |
| 6.2 | 看板首页 | 在跑的数字也是 2 |

---

## 第 7 块：网站和文档的中文（#1427、#1660–#1670、#1625–#1627、#1707）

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

等打 0.17.0 的 tag 时看：

| # | 看什么 | 应该看到 |
|---|---|---|
| 8.1 | 发版说明 | *Tickets landed* 和 *Decisions* 两节，要包括经由合并 PR 进来的票和 ADR，不能漏 |
| 8.2 | 装好的 0.17.0 二进制上跑 `lingtai verify install` | 发行版里带着 `playwright-core`，二进制从自己旁边加载它；Chromium 下载到 `<LINGTAI_HOME>/browsers`（#1719、#1720、#1731） |

---

## 第 9 块：每张票一个文件夹（#1722–#1724）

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
| Studio | 旧 1.1 | 拒绝 | 不带 `--project` 时报 `name the project: lingtai pr <project> (chapter-garden, lingtai)`：提示里的 `lingtai pr <project>` 是错的。`chooseProject`（`apps/cli/src/pr.ts:406`）被 `verify`、`verify init`、`seed` 共用，命令名写死成了 `pr`，应说 `--project <p>`。12-09 仍是原样，**还没开票** |
| Studio | 旧 1.1 | 失败 | 在 `~/workspace/lingtai` 里跑 `verify --env web`：Next 16 *Another next dev server is already running*（常驻看板也从这个目录起）。→ #1725（hold）。Foundry 上在 chapter-garden 的检出里跑，碰不到 |
| Studio | 旧 1.1 | 已修 | 输出里灵台的话和子进程的输出混在一起。→ #1726，已落地，Foundry 上 1.1 验 |
| Studio | 旧 1.2 | 待看 | `verify --help` 里的 “A `given:` line is broken here (no seed declared)”（`apps/cli/src/commands.ts:844`，12-09 仍在） |
| Studio | 第 9 块 | 待处理 | #1724、#1726、#1727、#1729、#1730、#1731 的设计笔记还在 `doc/design/<n>.md`，不在 `tickets/<n>/design.md`：它们的 design 是在 0.17.0 合进 main 之前的 daemon 上跑的。要一张小票把这 6 个文件搬过去 |
| Studio | 12-09 | 已修 | daemon 换到 0.17.0 后 recipe 判无效（`file:` 已删），队列列不出来；改成 `ticket: tickets/{{issue}}`，备份 `recipe.yml.bak-20261209-pre-ticket-folder` |
| Studio | 12-09 | 已开票 | launchd 服务名带 Nextloom（`ai.nextloom.lingtai.daemon`）→ #1733（改名 + doctor 提示旧 plist）、#1734（文档），都 hold |
| Studio | 12-09 | 已做 | `chapter-garden` 在 Studio 上暂停，改由 Foundry 领票 |
| | | | |
