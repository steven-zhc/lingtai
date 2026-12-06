# 按用例验收（epic #1639）使用手册：现在做成了什么，怎么一步步跑起来

*2026-12-04 写给操作者。每条关于代码的说法都标了 `文件:行`，可以对照着验证。上游：[ADR 0132](../../decisions/0132-a-ticket-is-accepted-by-a-script-written-from-it.md)，讨论稿 [e2e-acceptance.md](e2e-acceptance.md)，插件文档 [`acceptance:`](../../plugins/acceptance.md)、[`verify:`](../../plugins/verify.md)。*

---

## 〇、一句话

票里用大白话写"用户做什么、看到什么"（`## Use cases`）。到了 `design` 这一步，一个 agent 按这些用例写一份**验收脚本**，放在 `e2e/tickets/<票号>.md`。实现做完、检查都过了之后，`build` 这一步起一份真的应用，由 AI 加 Playwright 在 Chromium 里一步步执行脚本，**最后由代码判定**红还是绿。红了跟 `pnpm test` 红一样，买修复轮。

```
票（## Use cases）
  │ admit：贴 lingtai:spec 或 lingtai:brief
  ▼
design：acceptance agent 写 e2e/tickets/<n>.md，单独提交
  │       test(acceptance): the script for #<n>
  ▼
implement：agent 写代码；改了验收脚本就算失败
  ▼
build：install → format → lint → typecheck+test → verify（起环境，AI 逐步执行，代码判定）
  │ 绿 → review
  │ 红 → 修复轮；修复轮用完以后：spec 等人处理，brief 照样落地，PR 上写明"验收没过"
  ▼
看板：这次尝试的 build 行里，每个用例一行，附截图和 trace；结果保留 30 天
```

---

## 一、现在做到了哪一步

epic 的 20 张子票，**19 张已经落地，只剩 #1642（`check: style`）还 hold 着**。

| 环节 | 状态 | 在哪儿 |
|---|---|---|
| 脚本格式和解析器（`given:` `do:` `check:` `look:`） | ✅ #1640 | `packages/verify/src/script.ts` |
| 执行器，和 `lingtai verify run` 命令 | ✅ #1641 | `packages/verify/src/run.ts`、`apps/cli/src/verify.ts` |
| `look:`：模型看截图回答 YES / NO | ✅ #1643、#1649。**只记录，不拦**（0132 §9），攒满 20 张票再决定要不要拦 | — |
| `check: style`：比较元素的计算样式 | ❌ #1642 还 hold 着。**现在脚本里写了会被跳过**（见 `lingtai verify --help`） | — |
| recipe 里的 `verify:` 配置块和本地环境 | ✅ #1644 | `packages/recipe/src/verify-block.ts`；只支持 `runs-on: local`、`run: ai` |
| Lingtai 自己的 `e2e/` | ✅ #1645 | `e2e/example.md`、`e2e/tickets/1547.md`、`e2e/env/` |
| seed（准备测试数据的函数） | ⚠️ 只有两个：`project`、`prHistory` | `e2e/env/seed/seeds.ts:120` |
| `design` 阶段的 `acceptance:` | ✅ #1646；brief 票可以不写脚本，回一句理由（#1676） | `packages/actions/src/acceptance-action.ts` |
| `implement` 不准改验收脚本 | ✅ #1647 | — |
| `build` 阶段的 `verify:` | ✅ #1648 | `packages/actions/src/verify-action.ts` |
| 结果保留 30 天，看板能下载、能开 trace | ✅ #1650 | 存在 `~/.lingtai/runs/<project>/<runId>/verify/` |
| 看板的 build 行：每个用例一行，附截图 | ✅ #1651 | 任务页 → 这次尝试 → build 行 |
| `admit` 时贴 spec / brief | ✅ #1657 | `packages/conductor/src/labels.ts:104-121` |
| 红了之后 spec 和 brief 各怎么走 | ✅ #1658 | `verify-action.ts:212-233` |
| `## Use cases` 怎么写 | ✅ #1659 | `CLAUDE.md:137` |
| **在本项目里真正打开** | ✅ **2026-12-05 打开**：运行中的 recipe（`~/.lingtai/lingtai/recipe.yml`，hash `fe78d4a1f312`）加了 `verify.environments.web`，`design:` 最后加了 `script`（`acceptance: claude-code`），`build:` 最后加了 `acceptance`（`verify: web`）；GitHub 上建好了 `lingtai:spec` 和 `lingtai:brief` 两个标签 | 改之前的备份：`~/.lingtai/lingtai/recipe.yml.bak-20261205-verify` |

**第一次用时发现的三个工具 bug 已经修好，并合进了 `main`：**

- #1685：不加 `--keep` 就跑不起来；
- #1686：`count = 0` 永远失败；
- #1687：中文页面上出处核对误判。

修好以后，附录里的脚本 9 个用例全绿。

`doc/reference.md:345` 说"This repository's own, in the conducting recipe"，下面贴了一个 `web` 环境。2026-12-05 之前运行中的 recipe 里其实没有这一块；现在照这段原样加上了。

---

## 二、第一步：不动流水线，手动跑一份脚本（约 5 分钟）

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

脚本我今天写好了一份，共 9 个用例，测中英双语和新 slogan，全文在本文末尾的**附录**。第一条命令把附录里的脚本取出来存成 `/tmp/site-zh.md`（在仓库根目录运行）：

```bash
awk '/^````markdown/{f=1;next} /^````/{f=0} f' doc/design/zh/acceptance-guide.md > /tmp/site-zh.md
pnpm -s lingtai verify run \
  /tmp/site-zh.md \
  --base http://localhost:3300 \
  --out /tmp/verify-site
```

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

### 2.4 例 2：测看板，需要 seed 造数据（`--env web`）

看板要读数据库，所以不能直接对着你在用的看板跑：seed 会往数据库里写东西。`--env` 会做这些事：
1. 建一个一次性的 `{tmp}` 目录和一个 SQLite 文件；
2. 在空闲端口上起一个新看板；
3. 跑脚本里 `given:` 指定的 seed 灌数据；
4. 跑脚本；
5. 跑完把进程组关掉，临时目录删掉。

**前提：运行中的 recipe 里要有环境的定义。** 只加 `verify:` 这一块，不在任何步骤里声明 `acceptance:` 或 `verify:`，流水线就不会有任何变化：

```bash
cp ~/.lingtai/lingtai/recipe.yml ~/.lingtai/lingtai/recipe.yml.bak-$(date +%Y%m%d)
```

在 `~/.lingtai/lingtai/recipe.yml` 顶层（和 `steps:` 同一级）加上：

```yaml
verify:
  environments:
    web:
      runs-on: local
      run: ai
      env:
        LINGTAI_HOME: '{tmp}/home'
        LINGTAI_BOARD_PORT: '{port}'
        LINGTAI_BOARD_HOST: 127.0.0.1
        NEXT_TELEMETRY_DISABLED: '1'
      setup: pnpm e2e:init
      start: pnpm --filter @lingtai/board dev
      ready: http://127.0.0.1:{port}/
      seed: e2e/env/seed/index.ts
      timeout: 180s
```

这份配置照抄 `doc/reference.md:348-362`。`pnpm e2e:init` 只会在 `{tmp}` 里建一个新的 home，**它拒绝写 `~/.lingtai`**（`e2e/env/init.ts:5-14`）。

然后跑仓库里现成的那份脚本：#1547，"一个没合并就关掉的 PR"。

```bash
pnpm -s lingtai verify run e2e/tickets/1547.md --env web --out /tmp/verify-1547
npx allure serve /tmp/verify-1547/allure-results
```

`e2e/tickets/1547.md` 有两个用例：
- 第一个用 `prHistory` 造出一个已合并的 PR、一个关掉的 PR，然后打开 `/p/demo/pr`，检查最后一列的标题、卡片顺序和状态标签；
- 第二个点开关掉的那张卡片，检查跳到的地址和页面上的说明。

**不要在你平时跑看板的那个仓库里跑 `--env web`**：Next 16 不允许同一个目录同时跑两个 `next dev`，环境会起不来（`⨯ Another next dev server is already running`），算环境故障。要另开一个 worktree 再跑：

```bash
git worktree add --detach /tmp/wt-verify origin/main && cd /tmp/wt-verify && CI=true pnpm install --frozen-lockfile
pnpm -s lingtai verify run e2e/tickets/1547.md --env web --project lingtai --out /tmp/verify-1547
cd - && git worktree remove --force /tmp/wt-verify
```

流水线里没有这个问题：每次尝试都在自己的 worktree 里跑。2026-12-05 这样跑的结果：环境正常起来；UC2 通过；UC1 红，因为脚本期望 `PR 2, PR 1`，页面现在显示 `PR #2, PR #1`。#1547 落地之后卡片名字加了 `#`，旧脚本没跟着改。

看板第一次启动大约 60 秒（`timeout: 180s` 的注释里有）。起不来算**环境故障**，退出码 2，会打印出是哪一步、输出的最后 40 行，完整日志在 `<out>/environment.log`。环境故障不算红。

> **如果你想先看效果**：experiment 022 跑过这份脚本，在改之前的代码上 3 次都红，在落地后的代码上 4 次都绿，每次大约 $0.02、29–58 秒（`doc/experiments/022-an-acceptance-script-run-by-claude-p.md`）。

---

## 三、第二步：开一张会被验收的票（三个例子）

**规则**（`packages/conductor/src/labels.ts:104-121`，`CLAUDE.md:137`）：
- 人贴的 `lingtai:spec` 或 `lingtai:brief` 标签优先；
- 否则，kind 是 `bug` → **brief**；
- 否则，没有 `## Use cases` 一节 → **brief**；
- 其余 → **spec**。

| | spec | brief |
|---|---|---|
| 必须有脚本 | 是，没写出来就是红 | 不是，agent 可以回 `no-script` 加理由 |
| 修复轮用完还是红 | 等人处理 | 照样落地，PR 正文写"acceptance not passed"，附用例和截图 |

**写票最大的坑：** `## Use cases` 里**只写大白话**，不要写 `given:` / `do:` / `check:` 这些行。脚本是 agent 根据用例推出来的；你要是自己写了，期望值就变成写票的人给的，而不是从需求推出来的（`CLAUDE.md:144-148`）。

### 例 A：页面功能 → spec（照 #1547 的写法）

```markdown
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
```

agent 在 `design` 阶段根据这两段，写出来的就是 `e2e/tickets/1547.md` 那样的脚本。

### 例 B：后台改动但看板上能看到结果 → spec，前提是有对应的 seed

以 #1584 为例："还欠着、会自动重试的补同步，用普通颜色显示"：

```markdown
## Use cases

### An owed catch-up is drawn as owed, not as waiting on you
On a project whose last PR merged and whose catch-up was refused because the
project was paused, the PR page shows the catch-up as owed and retried
automatically, in the ordinary colour, with the pause's own sentence as the reason.
```

**这张票现在会卡住：** seed 只有 `project` 和 `prHistory`，造不出"补同步失败"。agent 写不出能跑的 `given:`，spec 票就会红。像这样的票，得**先开一张票补 seed**，或者先贴 `lingtai:brief`。

### 例 C：纯后台 / 重构 → brief，不写 Use cases

比如 #1688"push 规则集中到一处，行为不变"：这类票**不写** `## Use cases`。规则判为 brief，agent 读完票会回：

````
```no-script
A refactor with no behaviour a person can see in a browser.
```
````

这个理由会显示在 PR 上。`verify` 看到是 brief 且没有脚本，就直接通过（`verify-action.ts:229-233`）。

---

## 四、第三步：在流水线里打开（改 recipe，重启 daemon）

**先确认 daemon 跑的是包含 #1685–#1687 的代码**（`pnpm -s lingtai doctor` 的 `daemon: currency`），不是的话按下面的步骤重启。

在第二步那个 `verify:` 配置块的基础上，再改两处 `steps:`：

```yaml
  design:
    - name: shape it
      agent: claude-code
      …                       # 原样保留
    - name: keep the note
      file: doc/design/{{issue}}.md
    - name: script            # ← 新增：按票写验收脚本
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

- **`acceptance:` 只能写在 `design`**，写在别的步骤会被拒绝（`doc/plugins/acceptance.md`）。
- **`verify:` 只能写在 `build`，而且要放在 `run:` 检查之后。** `pnpm test` 先红了，就省下这一步的钱（`doc/plugins/verify.md`）。
- **不能和 `sandbox.required: true` 一起用。** verify 要在本机起服务、绑端口，沙箱不允许，所以 recipe 会被拒绝。
- recipe 里的配置错误，在 recipe 解析时就会报出来，不花一分钱。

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
  - 每个失败的用例一行：失败在脚本第几行、读到了什么值、从哪个元素读的、截图缩略图、`trace ↗`（在看板的 `/trace/` 里打开）；
  - 通过的用例折成一行，点开能看列表。
- **磁盘上：** `~/.lingtai/runs/lingtai/<runId>/verify/`，30 天后由 reconcile 清掉（#1650）。
- **票上：** `design` 阶段会多出一个提交 `test(acceptance): the script for #<n>`，在 studio 上就能看到脚本本身。
- **花费：** 每次模型调用记一条 `RunSpent`，`for: Acceptance`，在 `/report` 里能看到（没有 `/spend` 页）。

---

## 六、已知的限制（第二部分要讨论的素材）

1. **只能测网页。** 只在 CLI 输出或日志里看得到的后台行为，没有对应的步骤类型。
2. **seed 只有两个。** 大部分看板场景造不出数据，后台类的 spec 票会因为这个红。
3. **一个 `verify:` 动作只对应一个环境。** 官网的票拿到 `web`（看板）环境去跑一定是红的，官网也还没有自己的环境。
4. **`check: style` 没做**（#1642），018 实验里样式类的缺陷暂时抓不到；**`look:` 只观察不拦。**
5. **我们现在的票几乎都没写 `## Use cases`。** 打开之后它们全是 brief，流水线不会被卡住，但验收也拦不住什么。
6. **旧票的脚本会过时。** 页面后来又改了，脚本没人更新，比如 #1547 的 `PR 2` 变成了 `PR #2`。
7. **`implement` 能改 seed。** #1647 只守着脚本文件，`e2e/env/seed/` 不在保护范围内，等于做题的人能改考题的前提。还没开票。

---

## 七、0.17.0 的边界（草案，2026-12-05，待定）

0.17.0 的代码基本做完了（72 张关闭，只剩 #1642 和 epic #1639）。收敛的重点不是再加功能，而是定一句承诺、划清边界、证明它真能用。

**一句话承诺：** 写票时用大白话写下用例，Lingtai 在动手之前写好验收脚本，做完后在真浏览器里跑一遍；红了交回 agent 去修，截图和过程回放留在看板上。PR 的 CI 红了，也会自动重跑、读出原因、开票去修。

| 0.17.0 支持 | 不支持（放 0.18） |
|---|---|
| 网页应用 | CLI、纯 API、手机 |
| 一条命令能在本地起来的应用（`runs-on: local`，每次一份全新临时目录） | Docker、多服务 |
| 数据由项目自己的 seed 准备，或在页面上点出来 | AI 自己写 seed |
| 一个项目一个环境 | 一个项目多个环境（看板和官网分开）、脚本里声明环境 |
| `check:`，以及只观察的 `look:` | `check: style`（#1642）、`look:` 做门禁、导出 Playwright 代码 |

**环境和数据（12-05 定了，详见 [e2e-acceptance.md](e2e-acceptance.md) §十二：三层、`SEED.md`、`verify init` / `verify seed`）：** 环境由用户在 recipe 里声明，AI 可以起草，但不改；每次测试一份干净、不可变的环境；数据优先用项目的 seed，其次在页面上点出来，都不行就交给人。

**发布前还差的四件：**

1. 在 Lingtai 自己身上跑通一张真票（epic #1639 的 Done-when）：一张带 `## Use cases` 的看板小功能，用现有的 `prHistory` seed，任务页能看到截图。
2. 补上第六节第 7 条的 seed 漏洞。
3. 新用户照着文档能跑通：给教程用的示例项目 Chapter Garden 配好 `verify:` 环境和 seed，教程加一节"写一张带用例的票，看它被验收"。（是否放进 0.17 待定；不放就在 0.17.1。）
4. #1642 移到 0.18.0，发布说明里写明 `check: style` 还没做。

**待你定的：** 承诺和边界是否可以；发布标准是不是"Lingtai 上跑通一张真票 + Chapter Garden 教程能跑通"；Chapter Garden 进 0.17 还是 0.17.1。

---

## 附录：官网中英双语的验收脚本（2026-12-04）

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
