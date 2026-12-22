# 按用例验收（epic #1639）使用手册：现在做成了什么，怎么一步步跑起来

*2026-12-04 写给操作者，2026-12-07 按 #1694–#1706 落地后的代码改写。每条关于代码的说法都标了 `文件:行`，可以对照着验证；ADR 和代码不一致的地方，这里写代码做的。上游：[ADR 0132](../../decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md)，讨论稿 [e2e-acceptance.md](e2e-acceptance.md)（§十二、§十三是环境、seed 和一张票从头到尾），配置键的完整表格在 [`doc/reference.md`](../../reference.md#where-acceptance-cases-run--verify-the-recipes)，插件文档 [`acceptance:`](../../plugins/acceptance.md)、[`verify:`](../../plugins/verify.md)，命令的每个参数在 [`doc/cli.md`](../../cli.md#lingtai-verify)。*

---

## 〇、一句话

票里用大白话写"用户做什么、看到什么"（`## Use cases`）。到了 `implement` 这一步，一个 acceptance agent 按这些用例写一份**用例文件**（cases），放在 `tickets/<票号>/cases.md`；它和写代码的实现者**同时开始**，看不到代码，也不改工作树（`packages/recipe/src/recipe.ts:1585`、`:1823-1829`）。用例交给一个小模型（`verify.checkModel`，`acceptance-action.ts:105`）检查：每一步都得是运行器能做的，否则带着步骤号退回去重写一次，第二次还不行就归人处理，不买修复轮；检查本身超时、出错或答得读不懂时不拦，用例照样提交，证据里写 `check skipped`，这时提交不等于运行器兼容性已通过。实现者做完后，Lingtai 把用例单独提交。需要先有数据的用例，用 `given: <seed> <一句话>` 从项目自己的 seed 里选一个。实现做完、检查都过了之后，`build` 这一步起一份真的应用，先按每条 `given:` 造好数据，再由 AI 加 Playwright 在 Chromium 里一步步执行，**最后由代码判定**红还是绿。红了跟 `pnpm test` 红一样，买修复轮。

```
票（## Use cases）
  │ admit：贴 lingtai:spec 或 lingtai:brief
  ▼
implement：两个 agent 同时开始。实现者写代码，改了用例文件或 verify.seeds 下的任何文件就算失败；
  │       acceptance agent 写 tickets/<n>/cases.md，小模型检查后单独提交（检查跳过时也提交）
  │       test(acceptance): the cases for #<n>   （packages/conductor/src/keep-port.ts:68）
  │       没有合适的 seed：spec 票停下来等人，brief 票可以回 no-cases 加理由
  ▼
build：install → format → lint → typecheck+test → verify（起环境；每个用例：reset、given 造数据、AI 逐步执行、代码判定）
  │ 绿 → review
  │ 红 → 修复轮，修复者和 acceptance agent 一起再跑（修复者的 `Disputed` 交给 acceptance agent，不直接找人）；修复轮用完以后：spec 等人处理，brief 照样落地，PR 上写明"验收没过"
  ▼
看板：这次尝试的 build 行里，每个用例一行，附截图和 trace；结果保留 30 天
```

"脚本"这个词留给 seed：seed 里跑的才是脚本，验收文件叫用例（0132 §1）。

---

## 一、现在做到了哪一步

epic 的子票除 #1642（`check: style`）以外都已落地，包括这次改写所说明的 #1694–#1706：用例路径改名、`{run:dir}` 和 `{port:<name>}`、`reset` 与 `clean`、`SEED.md` 形式的 seed 和它的执行器、`seed run`、`seed write` / `merge`、`verify init`、在 `implement` 与实现者并行的 acceptance agent。

| 环节 | 状态 | 在哪儿 |
|---|---|---|
| 用例格式和解析器（`given:` `do:` `check:` `look:`） | ✅ #1640 | `packages/verify/src/cases.ts`；`given: <seed> <一句话>` 在 `:111-118` |
| 执行器，和 `lingtai verify run` 命令 | ✅ #1641 | `packages/verify/src/run.ts`、`apps/cli/src/verify.ts` |
| `look:`：模型看截图回答 YES / NO | ✅ #1643、#1649。**只记录，不拦**（0132 §9），攒满 20 张票再决定要不要拦 | — |
| `check: style`：比较元素的计算样式 | ❌ #1642 还 hold 着。**现在用例里写了会被跳过**（见 `doc/cli.md` 的 `verify run`） | — |
| recipe 里的 `verify:` 配置块和本地环境 | ✅ #1644 | `packages/recipe/src/verify-block.ts`；只支持 `runs-on: local`、`run: ai` |
| 端口和占位符：`ports`、`{run:dir}`、`{port:<name>}` | ✅ #1695；旧写法（花括号里只写 `tmp`，或者只写 `port` 不带名字）已经不认，会报错并说该写什么 | `packages/verify/src/placeholders.ts`、`environment.ts:329-335` |
| 用例之间的 `reset` 和每个环境实例的 `clean` | ✅ #1696（`tickets/1696/design.md`） | `packages/verify/src/environment.ts:36-41`、`:531-541` |
| seed：`verify.seeds` 下每个目录一个 `SEED.md` | ✅ #1697；Lingtai 自己有四个：`project`、`ticket`、`attempt`、`pr-history`，各造一种数据 | `packages/verify/src/seeds.ts`、`e2e/seeds/` |
| seed 执行器（模型 + 沙箱里的 shell）和"有没有造成" | ✅ #1698、#1699 | `packages/verify/src/seed-loop.ts`、`apps/cli/src/seed-shell.ts` |
| Lingtai 自己的 `e2e/` | ✅ #1645 | `e2e/example.md`、`tickets/1547/cases.md`、`e2e/env/`（`init.ts`、`reset.ts`）、`e2e/seeds/` |
| `implement` 阶段的 `acceptance:`，与实现者并行，小模型检查用例，红了两个 agent 都再跑；`do: open /path at <W>×<H>` 设置窗口，默认 1280×720（`packages/verify/src/window.ts:1`） | ✅ #1646、#1702；brief 票可以不写用例，回一句理由（#1676）；没有合适的 seed 回 `missing-seed`（#1700） | `packages/actions/src/acceptance-action.ts` |
| `implement` 不准改用例，也不准改 seed | ✅ #1647；seed 目录同样受保护（0132 §7） | — |
| `build` 阶段的 `verify:` | ✅ #1648 | `packages/actions/src/verify-action.ts` |
| `lingtai seed run`、`seed write` / `merge` / `drop` / `list` / `show` | ✅ | `apps/cli/src/verify-seed.ts`、`seed-branch.ts` |
| `lingtai verify init` | ✅ #1706 | `apps/cli/src/verify-init.ts` |
| 结果保留 30 天，看板能下载、能开 trace | ✅ #1650 | 存在 `~/.lingtai/runs/<project>/<runId>/verify/` |
| 看板的 build 行：每个用例一行，附截图 | ✅ #1651 | 任务页 → 这次尝试 → build 行 |
| `admit` 时贴 spec / brief | ✅ #1657 | `packages/conductor/src/labels.ts:104-121` |
| 红了之后 spec 和 brief 各怎么走 | ✅ #1658 | `verify-action.ts:231-242` |
| `## Use cases` 怎么写 | ✅ #1659 | `CLAUDE.md` 的 *Opening an issue* 一节 |
| **在本项目里真正打开** | ✅ **2026-12-05 打开**：运行中的 recipe（`~/.lingtai/lingtai/recipe.yml`）加了 `verify.environments.web` 和 `build:` 最后的 `verify: web`；`acceptance:` 现在要声明在 `implement:` 下，仍写在 `design:` 下的 recipe 会被拒绝（`recipe.ts:1829`），仓库里看不出运行中那份 recipe 现在怎么写；GitHub 上建好了 `lingtai:spec` 和 `lingtai:brief` 两个标签 | 那份 recipe 在本机的 `~/.lingtai/` 下，改过它的人才看得到现在的写法；下面第二节的块是照仓库自己的命令写的**示例**，不是那份文件的拷贝 |

**第一次用时发现的三个工具 bug 已经修好，并合进了 `main`：**

- #1685：不加 `--keep` 就跑不起来；
- #1686：`count = 0` 永远失败；
- #1687：中文页面上出处核对误判。

修好以后，附录里的用例 9 个全绿。

---

## 二、第一步：不动流水线，手动跑一份用例（约 5 分钟）

这一步只读页面，不写入任何事件，也不影响 daemon。

### 2.1 准备

```bash
cd ~/workspace/lingtai
pnpm exec playwright install chromium   # 只需装一次；verify 不会帮你自动下载
claude --version                        # 模型调用走本机已登录的 claude -p，用你的订阅，不需要 API key
```

### 2.2 例 1：测一个已经启动好的网站（`--base`）

官网没有数据，最简单。先确认它在跑：

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3300/zh/   # 200 就行；不在跑的话：cd apps/site && pnpm dev
```

用例我今天写好了一份，共 9 个，测中英双语和新 slogan，全文在本文末尾的**附录**。第一条命令把附录里的用例取出来存成 `/tmp/site-zh.md`（在仓库根目录运行）：

```bash
awk '/^````markdown/{f=1;next} /^````/{f=0} f' doc/design/zh/acceptance-guide.md > /tmp/site-zh.md
pnpm -s lingtai verify run \
  /tmp/site-zh.md \
  --base http://localhost:3300 \
  --out /tmp/verify-site
```

（这条 `awk` 靠附录用四个反引号加 `markdown` 开头、四个反引号结尾；改本文时不要在别处再写这样的围栏。）

**你应该看到的**（2026-12-04 在合进修复后的 `main` 上实际跑出来的结果）：

```
passed  UC1: the English front page carries the new slogan and lede, and nothing Chinese
passed  UC2: the Chinese front page has the operator's hero, word for word
passed  UC3: the header switch goes to the same page in Chinese and back
passed  UC4: a reader who chose Chinese is sent from / to /zh/, and only from /
passed  UC5: switching back to English is remembered too
passed  UC6: a page that is English only says so under /zh/, and is not a 404
passed  UC7: a translation whose English changed says the English governs
passed  UC8: a page with no translation yet shows the English under a notice
passed  UC9: a current translation has no notice and is in Chinese
30 haiku calls $0.0900, 2.7s median, 84.3s total
results: /tmp/verify-site/allure-results
npx allure serve /tmp/verify-site/allure-results
```

退出码：`0` 表示全绿，`1` 表示有用例红了，`2` 表示根本没跑起来（比如 Chromium 没装、网站连不上）。

### 2.3 看截图和过程

```bash
npx allure serve /tmp/verify-site/allure-results
```

浏览器会打开 Allure 报告：每个用例一条，每一步是一个子项，**每一步都有一张截图**。失败的那一步会写明：模型读到了什么值、从哪个元素读的、为什么判失败。

每个用例还有一个 `trace.zip`，能把执行过程一帧一帧回放，看到 DOM、网络请求和每次点击：

```bash
ls /tmp/verify-site/allure-results/*.zip
npx playwright show-trace /tmp/verify-site/allure-results/<某个>.zip
```

### 2.4 例 2：用环境起一个干净的看板（`--env web`）

看板要读数据库，所以不能直接对着你在用的看板跑。`--env` 会做这些事：
1. 建一个一次性的 `{run:dir}` 目录，在里面放一个 SQLite 文件；
2. 给 `ports` 里每个名字找一个空闲端口（`{port:<名字>}`），起一个新看板；
3. 每个用例开始前，如果环境有 `reset`，就跑它把数据还原；没有就整个环境重起；
4. 跑用例；
5. 跑完把进程组关掉，`clean` 跑一次，临时目录删掉。

**前提：运行中的 recipe 里要有环境的定义。** 只加 `verify:` 这一块，不在任何步骤里声明 `acceptance:` 或 `verify:`，流水线就不会有任何变化：

```bash
cp ~/.lingtai/lingtai/recipe.yml ~/.lingtai/lingtai/recipe.yml.bak-$(date +%Y%m%d)
```

在 `~/.lingtai/lingtai/recipe.yml` 顶层（和 `steps:` 同一级）加上下面这个**示例**。它由本仓库自己的命令拼成（`pnpm e2e:init`、`pnpm e2e:reset` 在 `package.json:24-25`），端口的名字 `board` 是我取的，你可以换；各个键的含义和默认值看 `doc/reference.md` 的 *where acceptance cases run* 一节：

```yaml
verify:
  environments:
    web:
      runs-on: local
      run: ai
      ports:
        board: free
      env:
        E2E_HOME: '{run:dir}/home'
        E2E_BOARD_PORT: '{port:board}'
        E2E_BOARD_HOST: 127.0.0.1
        NEXT_TELEMETRY_DISABLED: '1'
      setup: pnpm e2e:init
      reset: pnpm e2e:reset
      start: pnpm --filter @lingtai/board dev
      ready: http://127.0.0.1:{port:board}/
      timeout: 180s
```

几个要点：

- **不再有 `seed:` 键。** 环境里写 `seed:` 会被拒绝；seed 是 `verify.seeds`（默认 `e2e/seeds`）下的目录，不属于某个环境（`packages/recipe/src/verify-block.ts:49-64` 的环境 schema 里没有它，`:226-239` 只在读旧的 `StepsResolved` 时丢掉它）。
- `env` 里的**值**不能读 `$LINGTAI_*` 变量；环境里不能声明任何 `LINGTAI_*` 名字（`verify-block.ts:97-108`，#1843）：环境声明 `E2E_*`，由 `e2e/` 下的脚本在它们启动的进程上设置 `LINGTAI_*`。
- `pnpm e2e:init` 只会在 `{run:dir}` 里建一个新的 home，**它拒绝写 `~/.lingtai`**（`e2e/env/init.ts`）；`pnpm e2e:reset` 同样要求 `E2E_HOME` 已设置，把那份 SQLite 里的行删光、文件留着，所以正在读它的看板不用重起（`e2e/env/reset.ts:1-12`）。
- 旧的目录占位符（花括号里只写 `tmp`）和不带名字的 `port` 会被拒绝，错误里写着该换成什么（`packages/verify/src/placeholders.ts:40-55`）。

**`--env` 下 `given:` 会跑 seed：** `verify run` 在 Lingtai 自己起的环境里执行 `given:` 的 seed，`seeds.log` 写在 `environment.log` 旁边，seed 模型的调用计入花费行（`apps/cli/src/verify.ts:317`，`doc/cli.md` 的 `--env` 一节，#1839）。所以带 `given:` 的用例文件，比如 `tickets/1547/cases.md`，可以直接手动跑：

```bash
pnpm -s lingtai verify run tickets/1547/cases.md --env web --out /tmp/verify-web
npx allure serve /tmp/verify-web/allure-results
```

**`--base` 下 `given:` 会失败：** 那个应用是你自己起的，没有 Lingtai 的环境可以让 seed 跑在里面，所以 `given:` 以 `baseSeed` 的消息失败，叫你改用 `--env` 或 `seed run`（`apps/cli/src/verify.ts:225-237`，接线在 `:657`）。它不是「没声明 seed」：代码注释写的是 *A seed that fails, not an absent one*。读者看到的结果是 `broken`，不是红：`given:` 只有 seed 试过而没有生效（`SeedNotTaken`）才算红，`SeedFailed` 一律是 `broken`（`packages/verify/src/run.ts:378-382`），浏览器步骤随之跳过。

`seed run`（2.5）仍在：它起环境、跑 seed、把应用留在那个状态，你自己打开 `/p/demo/pr` 用手看。它是留下一个状态去看的办法，不再是带 `given:` 用例文件的替代办法。

**不要在你平时跑看板的那个仓库里跑 `--env web`**：Next 16 不允许同一个目录同时跑两个 `next dev`，环境会起不来（`⨯ Another next dev server is already running`），算环境故障。要另开一个 worktree 再跑：

```bash
git worktree add --detach /tmp/wt-verify origin/main && cd /tmp/wt-verify && CI=true pnpm install --frozen-lockfile
pnpm -s lingtai seed run "a project demo, PR 1 merged and PR 2 closed without merging" --env web --project lingtai
cd - && git worktree remove --force /tmp/wt-verify
```

流水线里没有这个问题：每次尝试都在自己的 worktree 里跑。

看板第一次启动大约 60 秒（`timeout: 180s` 的注释里有）。起不来、`setup` 失败、重起失败、`ready` 不应答、用例文件解析不过，都算**环境故障**，退出码 2，会打印出是哪一步、输出的最后 40 行，完整日志在 `<out>/environment.log`。环境故障不算红。（写了具体端口号而它被占着，不是故障：Lingtai 换一个空闲端口并在 `environment.log` 里写明，`packages/verify/src/environment.ts:350-357`。）

> **如果你想先看效果**：experiment 022 跑过这份用例，在改之前的代码上 3 次都红，在落地后的代码上 4 次都绿，每次大约 $0.02、29–58 秒（`doc/experiments/022-an-acceptance-script-run-by-claude-p.md`）。

### 2.5 seed 是什么，怎么单独试一个

**seed 是一个自己描述自己的目录，只造一种数据**（0132 §12）：`verify.seeds` 下每个子目录放一个 `SEED.md` 和它用到的文件（一个命令、几条 SQL、一个要拷贝的目录）。看 `e2e/seeds/pr-history/SEED.md`：

- **开头的 frontmatter**：`name`（必须等于目录名，字母、数字、`_`、`-`）、`description`（它造出什么状态、什么时候用）、`needs`（先要有哪些 seed 的数据，写成 `needs: [project]`；不写就是什么都不需要。不是列表、指向不存在或被拒绝的 seed、成环，都会连同原因拒绝这个 seed，`packages/verify/src/seeds.ts:96`、`:218`、`:233-235`；被别人 `needs` 的 seed 必须以 `taken-if:` 结尾）、`params`（每个参数一行说明，只给模型看，不校验）。
- **一个 seed 造一种数据，状态是参数，不是名字。** 项目、票、attempt 各是一个 seed；“一个跑到 proposed 的 attempt”和“一个 build 红了的 attempt”是 `attempt` 的 `until` 和 `red` 两个参数，不是两个 seed。四个 seed 的参数：`project`：`project`；`ticket`：`project`、`number`、`title`、`kind`；`attempt`：`project`、`ticket`、`until`、`red`、`evidence`、`worktree`；`pr-history`：`project`、`merged`、`closed`。新状态是在造这种数据的 seed 上加一个参数，只有新的数据种类才是新 seed；
- **正文**：告诉模型怎么造这个状态。Lingtai 不认识任何一种数据，SQL、拷贝目录、应用自己的 API 或命令行，都只是正文里写的命令；
- **最后一行**说怎么确认造成了（`seeds.ts:107-113`）：`taken-if: <命令>`（在 seed 的 shell 里跑，退出码 0 就是造成了，`pr-history` 就是这样），或 `taken-when: <页面上应该看到什么>`（载入 cookies 之后在浏览器里查，由模型答 YES / NO）；两个都没有，就看模型说 done 且最后一条命令退出码是 0。每个参数都是同名的环境变量，`taken-if:` 和正文里的命令写 `"$名字"` 读它（`packages/verify/src/seed-lint.ts`），灵台不改写命令，所以检查回答的是这份数据，不是上一条命令。参数名只能是小写字母、数字和 `_`；代码块和 `taken-if:` 里写 `{param:名字}`、或把 `$名字` 放进单引号的，读的时候就拒绝，并说该怎么写。别的以 `taken-` 开头的最后一行会被拒绝；
- **缺了上游只说，不补。** seed 自己的命令发现上游数据不在，就以退出码 2 退出并说出该先跑哪个 seed（`e2e/seeds/lib/seeds.ts:52`），不会自己去造上游的数据；
- 需要登录的 seed 把 cookies 写到 `{run:dir}/cookies.txt`（curl 的 `-c` 格式），Lingtai 在用例第一条 `do:` 之前把它们装进浏览器。

**一条 `given:` 跑的是一条链。** 它点名最低的那个 seed（`given: attempt …`），Lingtai 顺着 `needs` 往上走，上游在前（`chainOf`，`seed-loop.ts:134`），先打印链：`chain: project → ticket → attempt`。然后一次 `verify.seedModel` 调用拿到链上每个 seed 的 `params` 和那句话，给每个 seed 定下参数（`seed-loop.ts:163-176`），打印成 `params <seed>: k="v", …`。再从最上游起，每个 seed 先用自己的参数跑 `taken-if`：造成了就 `<seed>: skipped (taken)`，没有才跑，跑完 `<seed>: took`。所以同一个用例里第二条 `given: attempt …` 不会再造一遍同一个项目，换一个项目才会造。声明了参数、`taken-if:` 却没用 `"$名字"` 提到其中任何一个的 seed，说不清检查的是哪份数据，所以从不跳过：它总是跑，事后才检查（`seed-loop.ts:470`）。

**链上每个要跑的 seed** 是这样跑的（`seed-loop.ts:1-14`）：`verify.seedModel`（默认 Haiku）读 seed 正文、定下的参数和那句话（占位符已展开），**一次提一条 shell 命令**，Lingtai 在沙箱里执行再把结果还给它。最多 20 轮、不超过环境的 `timeout`、不超过 $0.50，每条都说明是哪个界限停的。shell 是 Lingtai 的进程不是模型的，所以没有任何凭据（`apps/cli/src/seed-shell.ts:1-10`）：

- 只能写 `{run:dir}`，seed 目录只读；
- 只看得到环境的 `env`，看不到 conductor 的；
- 只能连这台机器；HTTP 只能走沙箱代理去本次声明的端口；
- 环境里如果声明了 `/tcp` 端口（比如数据库），数据库客户端不走代理，这时 shell 可以连本机的所有端口，`seeds.log` 和报告里会写明（`seed-loop.ts:27-28`）；
- 每条命令、退出码和完整输出都进 `seeds.log`。

**seed 没造成是红，会买修复轮**，不是环境故障：seed 是在它自己的分支上试过的，到了这个分支只有代码变了。

单独试一个 seed：

```bash
pnpm -s lingtai seed run "a project demo, PR 1 merged and PR 2 closed without merging" --env web
```

它起一份新环境，用一次小模型调用从所有 `SEED.md` 里挑最低的那个（并说明为什么挑它；`--name pr-history` 就不调模型直接用这个），打印链和每个 seed 的参数，逐个跑并说 `took`（新环境里链上第一个 seed 不可能已经造过，所以这里不会出现 `skipped (taken)`），跑完检查造成了没有，**然后把应用留在那个状态**，打印地址，直到你 Ctrl+C。没有合适的 seed 就什么都不起，退出码 2。它不拿项目锁、不写事件，可以和 daemon 同时跑（`apps/cli/src/verify-seed.ts`，每个参数见 `doc/cli.md`）。`pnpm -s lingtai seed list` 列出每个 seed：`  <名字> — <描述>`，下面是 `needs:` 和各个参数，被拒绝的目录是 `refused <目录>: <原因>`；`seed show <名字>` 打印一个 seed 的全部（dir、描述、needs、params、taken-if 和正文）。

### 2.6 没有合适的 seed：让 agent 加一个，你来合并

```bash
pnpm -s lingtai seed write "a signed-in admin with two open orders" --env web
pnpm -s lingtai seed merge admin-with-orders
```

`seed write` 用 `write-seed` 这个 skill 起一个 agent。**agent 先找造这种数据的 seed，往里加一个参数；只有没有任何 seed 造这种数据时才写新 seed，并写上它的 `needs`**。它在 Lingtai 自己的 worktree 里（从个人分支切出，solo 项目是 `main`）开分支 `seed/<名字>`，写 seed、用 `seed run` 试到它造成为止（或者 `runtime.limits.run` 用完），提交，推送，打印 diff 和"造成 / 没造成"（没造成退出码 1）。同名分支已经存在会被拒绝；它不开 PR，也不碰你的检出目录。skill 要求 seed 按这个顺序取状态：应用的 API，然后它的命令行或框架自带的灌数据，然后 SQL，最后才是拷贝一个目录。

`seed merge <名字>` 用合并提交把 `seed/<名字>` 并进个人分支，推送，删掉分支和 worktree；有冲突先交给 agent，解不开就留下 worktree 和手动收尾的命令。不要的 seed 用 `seed drop <名字>`（`apps/cli/src/seed-branch.ts`）。**合并之后才开始的尝试才看得到这个 seed**。

### 2.7 第一次给一个项目配环境：`verify init`

```bash
pnpm -s lingtai verify init
```

一个只能读仓库的 agent 读 `package.json`、compose 文件、`.env.example`、迁移和 README 里的运行说明，起草 `verify.environments.<名字>`（默认 `web`）；Lingtai 把草稿真的起一遍，等每个 `ready` 都应答（失败就带着原因让它重写，最多三次），再用一个示例 seed 试一次，然后把草稿、几次尝试和端口给你看。**只有你说 yes 才写**：先备份 `recipe.yml.<时间>.bak`，再写 recipe，再把那个 seed 和 `write-seed` skill 写进仓库，都不提交、不覆盖已有文件。展示之后 recipe 又变了会被拒绝；它要提问，所以需要终端（`apps/cli/src/verify-init.ts`）。写进去不等于打开：验收要等你把 `verify: <名字>` 加到 `build:` 下才开始（`verify-init.ts:489`）。

---

## 三、第二步：开一张会被验收的票（三个例子）

**规则**（`packages/conductor/src/labels.ts:104-121`，`CLAUDE.md` 的 *Opening an issue* 一节）：
- 人贴的 `lingtai:spec` 或 `lingtai:brief` 标签优先；
- 否则，kind 是 `bug` → **brief**；
- 否则，没有 `## Use cases` 一节 → **brief**；
- 其余 → **spec**。

| | spec | brief |
|---|---|---|
| 必须有用例 | 是，没写出来就是红 | 不是，agent 可以回 `no-cases` 加理由 |
| 没有合适的 seed | `implement` 停下来等人，看板写"缺测试数据"和缺的状态 | 当作"不写用例"，缺的状态就是理由 |
| 修复轮用完还是红 | 等人处理 | 照样落地，PR 正文写"acceptance not passed"，附用例和截图 |

**写票最大的坑：** `## Use cases` 里**只写大白话**，不要写 `given:` / `do:` / `check:` / `look:` 这些行。用例是 agent 根据票推出来的，`given:` 里选哪个 seed、写哪句话也是它定；你要是自己写了，期望值就变成写票的人给的，而不是从需求推出来的（`CLAUDE.md` 的同一节）。

### 例 A：页面功能 → spec（照 #1547 的写法）

````text
| | |
|---|---|
| **Problem** | … |
| **Want** | … |
| **Fix** | … |
| **Watch out** | … |

## Use cases

### A closed PR sits in the last column beside the merged one, newest first
On a project with one merged PR and one closed without merging, the PR page's
last column is *Merged* and holds both, the closed one first. Its pill says
*closed*, is muted rather than red, and its card says its tickets are back in
the draft.

### A closed PR's card opens its page
Clicking the closed card opens that PR's page, which says it was closed
without merging.

---

## Evidence
…
````

agent 在 `implement` 阶段根据这两段，写出来的就是 `tickets/1547/cases.md` 那样的用例：第一条是 `given: pr-history —— project "demo", PR 1 merged and PR 2 closed without merging`。这一行跑的链是 `project → pr-history`：`pr-history` 的 `needs` 是 `project`，已经造过的项目被跳过（`skipped (taken)`）。破折号可有可无，`——`、`—`、`--` 开头的一个会被当作标点去掉（`packages/verify/src/cases.ts:102-109`）。

### 例 B：后台改动但看板上能看到结果 → spec，前提是有对应的 seed

以 #1584 为例："还欠着、会自动重试的补同步，用普通颜色显示"：

````text
## Use cases

### An owed catch-up is drawn as owed, not as waiting on you
On a project whose last PR merged and whose catch-up was refused because the
project was paused, the PR page shows the catch-up as owed and retried
automatically, in the ordinary colour, with the pause's own sentence as the reason.
````

**这张票现在会停在 `implement`：** `e2e/seeds/` 下是 `project`、`ticket`、`attempt`、`pr-history` 四个，没有一个造得出"补同步被拒绝"这个状态。agent 不会瞎编一个 seed 名（写了不存在的名字，解析会拒绝并列出现有的 seed，`acceptance-action.ts:226-250`），也不会把这个用例悄悄删掉，而是整个回答只写一个围栏（`acceptance-action.ts:204-220`）：

````text
```missing-seed
a project whose last PR merged and whose catch-up was refused because it was paused
```
````

spec 票这时停下来等你，任务页写"missing test data"。**补法是先补 seed，再重新排队**（“项目被暂停”是 `project` 的一个新状态，所以 `seed write` 会给 `project` 加一个参数，不会新开一个目录）：

```bash
pnpm -s lingtai seed write "a project whose last PR merged and whose catch-up was refused"
pnpm -s lingtai seed merge <名字>
pnpm -s lingtai requeue #1584
```

重新排队是因为 `implement` 要在一个带着新 seed 的 worktree 里重做（`acceptance-action.ts:221-224`）。

### 例 C：纯后台 / 重构 → brief，不写 Use cases

比如 #1688"push 规则集中到一处，行为不变"：这类票**不写** `## Use cases`。规则判为 brief，agent 读完票会回：

````text
```no-cases
A refactor with no behaviour a person can see in a browser.
```
````

这个理由会显示在 PR 上。`verify` 看到是 brief 且没有用例文件，就直接通过（`verify-action.ts:247-263`）。理由为空，或者票是 spec，这个回答会被拒绝，agent 再被问一次，第二次还是这样就是 `AnswerUnreadable`（`acceptance-action.ts:296-300`）。

---

## 四、第三步：在流水线里打开（改 recipe，重启 daemon）

**先确认 daemon 跑的是包含 #1694–#1706 的代码**（`pnpm -s lingtai doctor` 的 `daemon: currency`），不是的话按下面的步骤重启。

在第二步那个 `verify:` 配置块的基础上，再改两处 `steps:`（`implement:` 和 `build:`）：

```yaml
  design:
    - name: shape it
      agent: claude-code
      …                       # 原样保留
    - name: keep the note
      file: doc/design/{{issue}}.md

  implement:
    - name: build it
      agent: claude-code
      …                       # 原样保留
    - name: cases             # ← 新增：按票写验收用例，和上面的 agent 同时开始
      acceptance: claude-code

  build:
    - name: install
      …
    - name: build
      run: pnpm typecheck && pnpm test
      timeout: 20m
      env: []
    - name: acceptance        # ← 新增：必须放在 build 的最后
      verify: web
```

- **`acceptance:` 只能写在 `implement`**，写在 `design` 或别的步骤会被拒绝，并说它搬到哪里了（`recipe.ts:1829`、`doc/plugins/acceptance.md`）。它和 `agent:` 同时开始，看不到代码；小模型检查是尽力而为：退回的步骤改过才提交，但检查超时、出错或答得读不懂时用例照样提交，证据里写 `check skipped`，提交不证明运行器兼容。`verify:` 红了，修复者和它一起再跑，每个只改自己的文件；修复者对某一步的 `Disputed` 交给它，它回“用例不变”或“第 N 行改，因为票上写……”（要引用票），这一轮两边都没改就找人。注意：红轮里改动用例的那次检查若被跳过，照样提交，但这一轮的证据里**不会**写 `check skipped`（只有第一次写用例的证据会写），所以从证据里看不出红轮里的检查被跳过了。
- **`verify:` 只能写在 `build`，而且要放在 `run:` 检查之后。** `pnpm test` 先红了，就省下这一步的钱（`doc/plugins/verify.md`）。
- **不能和 `sandbox.required: true` 一起用。** verify 要在本机起服务、绑端口，沙箱不允许，所以 recipe 会被拒绝。（`given:` 的 shell 是另外由 Lingtai 套沙箱的，和这个选项无关。）
- recipe 里的配置错误（旧的目录占位符、没声明的端口名、`seedModel` 不像模型名、路径里有 `..`……），在 recipe 解析时就会报出来，不花一分钱。

改完以后：

```bash
pnpm -s lingtai status | head -20     # recipe 能解析通过，项目那一块没有报错
pnpm -s lingtai shutdown "turning on acceptance and verify"
# 等 daemon 退出（service status 显示 not running），再在它自己的进程组里启动：
nohup perl -e 'setpgrp(0,0); exec @ARGV' pnpm lingtai start >> ~/.lingtai/daemon.nohup.log 2>&1 < /dev/null & disown
pnpm -s lingtai service status        # daemon  up
```

`lingtai:spec` 和 `lingtai:brief` 这两个标签，`admit` 往票上加的时候 GitHub 会自动建；新项目则在 `lingtai add` 时就建好（`apps/cli/src/add-labels.ts:38`）。

---

## 五、第四步：在哪里看结果

- **看板任务页 → 选中这次尝试 → build 行**（#1651）。上面依次是：
  - 一行汇总：用例数、耗时、花费、`allure-results.zip ↓`、保留到哪天；
  - 每个失败的用例一行：失败在用例文件第几行、读到了什么值、从哪个元素读的、截图缩略图、`trace ↗`（在看板的 `/trace/` 里打开）；
  - 通过的用例折成一行，点开能看列表。
- **磁盘上：** `~/.lingtai/runs/lingtai/<runId>/verify/`，30 天后由 reconcile 清掉（#1650）。目录里除了 `allure-results/`，还有 `environment.log`（`setup`、`start`、`reset`、`clean`）和 `seeds.log`（每条 seed 命令、退出码和输出）。
- **票上：** `implement` 阶段会多出一个提交 `test(acceptance): the cases for #<n>`，在 studio 上就能看到用例本身。
- **花费：** 每次模型调用记一条 `RunSpent`，`for: Acceptance`，在 `/report` 里能看到（没有 `/spend` 页）；每条 `given:` 也是一次小模型调用，同样记账。

---

## 六、已知的限制（第二部分要讨论的素材）

1. **只能测网页。** 只在 CLI 输出或日志里看得到的后台行为，没有对应的步骤类型。
2. **seed 现在只有四个，每个造一种数据，其余要人来补。** 大部分看板场景造不出数据，后台类的 spec 票会停在 `implement`（例 B）。补 seed 的路是 `seed write`（先给造这种数据的 seed 加参数）再 `seed merge`；让 acceptance agent 自己写缺的 seed 还没做（0132 *Not built yet*）。
3. **一个 `verify:` 动作只对应一个环境。** 官网的票拿到 `web`（看板）环境去跑一定是红的，官网也还没有自己的环境。
4. **`check: style` 没做**（#1642），018 实验里样式类的缺陷暂时抓不到；**`look:` 只观察不拦。**
5. **我们现在的票几乎都没写 `## Use cases`。** 打开之后它们全是 brief，流水线不会被卡住，但验收也拦不住什么。
6. **旧票的用例会过时。** 页面后来又改了，用例没人更新。
7. **seed 是考题的前提，已经守住了：** `implement` 改了 `verify.seeds` 下的任何文件，和改了用例文件一样是 `AgentFailed`，修复轮里也一样；用的是这次尝试自己的 recipe 记下的路径，所以中途改 recipe 不会让保护移位（0132 §7）。

---

## 七、0.17.0 的边界（草案，2026-12-05，待定）

0.17.0 的代码基本做完了（只剩 #1642 和 epic #1639）。收敛的重点不是再加功能，而是定一句承诺、划清边界、证明它真能用。

**一句话承诺：** 写票时用大白话写下用例，Lingtai 在动手之前写好验收用例，做完后在真浏览器里跑一遍；红了交回 agent 去修，截图和过程回放留在看板上。PR 的 CI 红了，也会自动重跑、读出原因、开票去修。

| 0.17.0 支持 | 不支持（放 0.18） |
|---|---|
| 网页应用 | CLI、纯 API、手机 |
| 一条命令能在本地起来的应用（`runs-on: local`，每次一份全新临时目录） | Docker、多服务 |
| 数据由项目自己的 seed 准备（`seed write` 帮你写），或在页面上点出来 | acceptance agent 自己写缺的 seed |
| 一个项目一个环境 | 一个项目多个环境（看板和官网分开）、用例里声明环境 |
| `check:`，以及只观察的 `look:` | `check: style`（#1642）、`look:` 做门禁、导出 Playwright 代码 |

**环境和数据（12-05 定了，详见 [e2e-acceptance.md](e2e-acceptance.md) §十二、§十三：三层、`SEED.md`、`verify init` / `seed run`，现在都已做成）：** 环境由用户在 recipe 里声明，AI 可以起草（`verify init`），但不改；每次测试一份干净的环境（`reset`，没有就重起）；数据优先用项目的 seed，其次在页面上点出来，都不行就交给人。

**发布前还差的三件：**

1. 在 Lingtai 自己身上跑通一张真票（epic #1639 的 Done-when）：一张带 `## Use cases` 的看板小功能，用现有的 `pr-history` seed（它跑的链是 `project → pr-history`，`project` 已造过就跳过），任务页能看到截图。
2. 新用户照着文档能跑通：给教程用的示例项目 Chapter Garden 配好 `verify:` 环境和 seed，教程加一节"写一张带用例的票，看它被验收"。（是否放进 0.17 待定；不放就在 0.17.1。）
3. #1642 移到 0.18.0，发布说明里写明 `check: style` 还没做。

**待你定的：** 承诺和边界是否可以；发布标准是不是"Lingtai 上跑通一张真票 + Chapter Garden 教程能跑通"；Chapter Garden 进 0.17 还是 0.17.1。

---

## 附录：官网中英双语的验收用例（2026-12-04）

用 `--base http://localhost:3300` 跑，9 个用例全绿。

````markdown
# 1427: the site reads in English and in Chinese, English by default

## UC1: the English front page carries the new slogan and lede, and nothing Chinese
- do: open /
- check: the main heading of the page = "Agents play. Lingtai conducts."
- check: the paragraph right under the main heading = "Lingtai runs each ticket's whole life: it hands the work to an agent, sends a failure back to be fixed, lands it only past your checks and an AI review, and leaves a receipt you can check."
- check: the small line above the main heading = "For Claude Code, Codex and Copilot"
- check: the address of the page now open matches /$
- check: the lines quoting 《诗经·大雅·灵台》 count = 0

## UC2: the Chinese front page has the operator's hero, word for word
- do: open /zh/
- check: the small line above the main heading = "支持 Claude Code、Codex 与 Copilot"
- check: the main heading of the page contains "经始灵台，经之营之。"
- check: the main heading of the page contains "庶民攻之，不日成之。"
- check: the source line under the main heading = "——《诗经·大雅·灵台》"
- check: the subtitle line between the source line and the lede = "群工并作，一台明鉴。"
- check: the lede paragraph under the subtitle = "Lingtai 管着每张票的一生：派给 agent 去做，出错交回去修，过了检查和评审才落地，最后留一张可核对的收据。"
- check: the notices saying this page is not translated count = 0

## UC3: the header switch goes to the same page in Chinese and back
- do: open /docs/tutorial/
- do: click the link labelled 中文 in the page header
- check: the address of the page now open matches /zh/docs/tutorial/
- check: the header link that switches to the other language = "English"
- do: click the link labelled English in the page header
- check: the address of the page now open matches /docs/tutorial/
- check: the header link that switches to the other language = "中文"

## UC4: a reader who chose Chinese is sent from / to /zh/, and only from /
- do: open /docs/tutorial/
- do: click the link labelled 中文 in the page header
- do: open /
- check: the address of the page now open matches /zh/$
- do: open /docs/tutorial/
- check: the address of the page now open matches /docs/tutorial/$

## UC5: switching back to English is remembered too
- do: open /zh/docs/tutorial/
- do: click the link labelled English in the page header
- do: open /
- check: the address of the page now open matches localhost:\d+/$
- check: the main heading of the page = "Agents play. Lingtai conducts."

## UC6: a page that is English only says so under /zh/, and is not a 404
- do: open /zh/docs/cli/
- check: the notice at the top of the document = "本页只有英文版。"

## UC7: a translation whose English changed says the English governs
- do: open /zh/docs/plugins/agent/
- check: the notice at the top of the document = "英文原文在本译文之后有更新，以英文版为准。"

## UC8: a page with no translation yet shows the English under a notice
- do: open /zh/docs/plugins/verify/
- check: the notice at the top of the document contains "本页尚未翻译"
- check: the main heading of the document contains "verify"

## UC9: a current translation has no notice and is in Chinese
- do: open /zh/docs/tutorial/
- check: the notices at the top of the document saying the page is untranslated, English-only or behind count = 0
- check: the first paragraph of the document matches [一-鿿]
````
