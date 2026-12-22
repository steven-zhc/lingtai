# 按用例验收：一个读得懂用例的轻量测试子系统（中文讨论稿）

*2026-11-29 起草，11-30 改成"自己的测试子系统"；12-01 加上原型 022 的结果、Playwright Test Agents 的调研，以及样式检查和 `look:` 观察模式两项决定。§一 列出的是已经定的；还没开票。定稿后翻成英文。上游：[why-big-tickets-stop.md](why-big-tickets-stop.md) §3.3–§3.4，[0.18 起草票](../../milestone/0.18.0/0.18-zh.md)，[acceptance.md](../acceptance.md)，[0.17 讨论稿](../../milestone/0.17.0/0.17-zh.md)。*

*12-04：epic #1639 已经落地（只剩 #1642），怎么用、一步一步怎么跑，见 [acceptance-guide.md](acceptance-guide.md)。*

*12-12：用例改在 implement 由验收 agent 与实现者并行写；小模型检查用例只含运行器做得了的步骤；红了两个 agent 都再跑；`do: open /path at <W>×<H>` 设窗口。见 0132 §7。下面 §十三 的 3b 和图已按此改写，前面各节记录的是当时怎么定的，不改。*

*12-13：seed 改成**一个 seed 造一种数据**，状态是参数不是名字；frontmatter 多了 `needs`，一行 `given:` 点名最低的 seed 并跑完它的 `needs` 链，每个 seed 先用自己的参数跑 `taken-if` 再决定跳过还是执行；新增 `seed show`；`seed write` 先给造这种数据的 seed 加参数。见 0132 §12、§13。下面 §十二 的“seed 是一个目录”和“让 agent 帮着写 seed”已按此改写，前面各节记录的是当时怎么定的，不改。*

*12-05：测试前的环境和数据怎么给，定了三层和 `SEED.md`，见 §十二；一张票从头到尾的完整例子见 §十三。§七、§八 里关于 `seed:` 单个入口程序的写法，由 §十二 取代。*

## 一、要做成什么

票里写用例；design 阶段把用例写成一份**人和 AI 都读得懂的验收脚本**（介于用例和代码之间的"伪代码"）；实现做完、lint / typecheck / 单元测试都过了以后，由 AI 读这份脚本，在 Playwright 驱动的真浏览器里一步步跑，判定这张票做没做完。绿了才进 review。

以后再加一步：脚本跑通一次后，**导出成普通的 Playwright 代码**。用户可以选：

- **AI 跑**：读脚本，每一步让 AI 找元素、取值，有模型费用（缓存命中的步骤不花）。
- **Playwright 跑**：跑导出来的代码，完全是 Playwright，没有任何 AI 费用。

这件事做成 **Lingtai 里一个单独的子系统**（暂名 `verify`，§五），不和 conductor 绑死，以后也能单独给别的项目用。

已经定的（11-28 到 11-30）：

- **先只做网页（Playwright）**。手机只定义接口，不实现。
- **验证在本地跑**。这一点改掉了 0.17 讨论稿 §1 里"在外部 CI 上跑"的说法：CI 以后可以作为第二个地方再跑一遍，但不是第一步。
- **两种模式：`spec` 和 `brief`**。标签由系统在分析票之后贴上，不用用户自己选（§二）。
- **运行环境抽象成一个接口，配置往 GitHub Actions 靠**（§七）。0.17 只做 **`local`**（就地运行，也叫 ad hoc），**`docker`** 放到 0.18。**不考虑 `act`**。
- **浏览器用 Playwright 自带的 Chromium**，不接 Obscura 一类的其他引擎（§十）。
- **模型走用户的订阅**：通过本机已登录的 `claude -p --json-schema` 调用，不要 API key（§五）。setup 不因为这个功能多一步。
- **自己实现，不依赖任何现成框架**（11-30 定）。要的功能不多，代码量不大。**Stagehand 和 AutoQA-Agent 是学习对象**：读它们的库，看它们在做什么、怎么做的，再做取舍；成熟的部分可以按 MIT 许可拿来改（§六）。
- **分两期**：0.17 做"脚本 → AI 跑 → 判定"，先在 Lingtai 自己身上跑通；0.18 做"导出 Playwright 代码"和"选择跑法"（§九）。
- **`check:` 能检查样式**（12-01 定，A）：AI 只负责找到元素，代码读实际的计算样式再比较（§四）。018 里页面类的缺陷大多是靠样式抓到的，只看文字和结构抓不到。
- **`look:` 先用观察模式**（12-01 定，B）：照常判断，同时记一条事件，写明"如果它是门禁，这次会不会拦"，但不真的拦。跑满 20 张带 `look:` 的票后，拿这些事件和人后来的判断对照，再决定要不要改成门禁（§四、§九）。
- **导出交给 Playwright 的 generator agent**（12-01 定）：0.18 验收绿了以后，把验收脚本当成测试计划交给它，它在已经绿的代码上生成 `.spec.ts`。**healer 不用**：它的定义允许改断言和期望值（§十）。
- **原型做完了**（12-01）：[022](../../experiments/022-an-acceptance-script-run-by-claude-p.md)。它改了几处细节，记在 §五。

## 二、两种模式

| | `lingtai:spec` | `lingtai:brief` |
|---|---|---|
| 给谁用 | 要稳的票：功能、改页面、动数据 | 小票、bug，用户想要的是"说一句就开工" |
| 用户感觉 | 起草时多答几个问题，之后不管 | 就像直接和 Claude Code、Codex 对话 |
| 用例从哪来 | 起草时写好，人看过（0.18） | 系统按自己的假设补，写进结果里 |
| 验收脚本 | 必须有，写不出就不领票 | 尽量写；写不出就照常开工，并说明没写 |
| 验收红了 | 算没做完：买修复轮，修不好交给人 | 也买修复轮；用完了照样落地，在 PR 上标明"验收没过" |
| review 以什么为准 | 验收结果（§3.3 按验收审） | 和现在一样 |
| 用户接受什么 | 慢一点、贵一点 | 可能有 bug |

两种模式**走的是同一套流程**，区别只在两处：用例是谁确认的，以及缺了或红了拦不拦。

**谁贴标签**：系统在 `admit` 这一步（`packages/conductor/src/attempt-steps.ts:717`）读完票后决定，贴到 GitHub 的票上，看板也显示出来。用户看到标签就知道系统会怎么做；不同意就改标签，以人改的为准。默认规则先写死，以后再让 agent 判断：

- 种类是 `bug`，或者票很短、没有用例 → `brief`
- 种类是 `feature`、改了页面，或者票里已有用例 → `spec`
- `spec` 票缺用例 → 不领，看板显示"还不能开工：缺用例"，入口打开起草页（0.18）

## 三、票里的用例

票加一节 `## Use cases`，放在 `## Done when` 前面。每条用 Given / When / Then 写，写的是**用户看得到的行为**，不写选择器：

```
### UC1: a stopped ticket shows why on its card
- Given a ticket whose last attempt stopped at review with 2 blocking findings
- When I open the board home page
- Then its card is in the "Needs you" column
- And the card says "stopped at review" and "2 blocking"
```

规则：

- 每条用例必须能单独跑，自己准备数据。
- `Given` 写数据状态，不写"先点 A 再点 B 去造数据"。
- `Then` 只写看得到的东西：文字、在哪一列、URL、按钮能不能点。
- 一张票一般 1–3 条。超过 5 条说明票太大，要拆。

## 四、验收脚本：介于用例和代码之间

design 阶段，验收 agent 把每条用例改写成下面这种脚本，一张票一个文件，放在 `e2e/tickets/<票号>.md`。它就是 Markdown，人能直接读；每一行以一个固定的词开头，子系统据此决定怎么执行：

```
# 1543: a stopped ticket shows why on its card

## UC1
- given: stoppedAtReview { ticket: 1543, blocking: 2 }
- do: open the board home page
- check: the column that holds the card for ticket #1543 = "Needs you"
- check: the status line on the card for ticket #1543 contains "stopped at review"
- check: the blocking count on the card for ticket #1543 = 2
- look: the card for ticket #1543 shows its status in the fail colour
```

| 开头 | 谁来做 | 决定红绿？ |
|---|---|---|
| `given:` | **代码**：调 `e2e/env/seed/` 里同名的准备数据函数，带上参数。不经过 AI | 准备失败算环境故障 |
| `do:` | **AI 加 Playwright**：AI 从页面快照里找到元素和动作，Playwright 执行（§五 `act`） | 找不到元素就红 |
| `check:` | **AI 取值，代码比较**：AI 只负责把"描述的那个东西"的值取出来（§五 `extract`），比较由代码做。支持 `=`、`contains`、`matches`、`count =` | **是** |
| `check: style` | **AI 找元素，代码读样式**：AI 只返回元素，代码用 `getComputedStyle` 读出那个属性再比较。期望值可以写 `var(--名字)`，由代码在同一个页面上解析成实际的值 | **是** |
| `look:` | **AI 看截图**，回答 YES / NO，并说明理由（§五 `judge`） | **0.17 不决定**：观察模式，判断结果作为证据交给 review 和人，同时记一条事件（见下） |

样式检查这样写：

```
- check: style background-color of the header of PR 2's card = var(--pr-closed)
- check: style font-size of the column headings = 11px
- check: style overflow of any chip in the paths box = none
```

最后一行是一种特殊情况："有没有东西溢出"不是某一个属性，由代码比较元素和它容器的边界。0.17 先只支持这一种几何检查。

**`look:` 的观察模式**：conductor 每跑一个 `look:`，就往这张票的流里追加一条事件，带上 attempt、脚本、用例、这一步的原文、`verdict`（YES / NO / INVALID）、理由、截图在运行目录里的位置、模型，以及 `mode: observe`。花费照常另记一条花费事件。跑满 20 张带 `look:` 的票后，把"它说 NO、如果是门禁就会拦下"的事件逐条对照人后来的判断（这张票有没有再开修复票，PR 有没有被打回），算出误拦和漏拦的比例，再决定要不要改成门禁。所以以后改成门禁只是把 `mode` 换成 `gate`，不用改事件的结构。

**防作弊的三条规矩**：

1. **期望值写在脚本里，脚本在 design 阶段就提交，实现 agent 改不了**（implement 的 diff 碰到这个文件就拒绝）。
2. **取值时，AI 看不到期望值。** `extract` 的提示词里只有"描述"，没有 `= "Needs you"`；比较在代码里做。这样 AI 没法"顺着答案取值"。
3. **取到的值必须有出处**：AI 同时返回它是从哪个元素取的值，代码检查这个值确实出现在那个元素的文字里。对不上就算没取到，不算通过。

**没有"agent 模式"**：子系统不提供"给一个目标，让 AI 自己想办法完成"的接口。AI 每次只做一步，绕不了路。

以后（0.18 起草票）票里的 `## Use cases` 可以直接按这个格式写，design 阶段就不用再改写一遍：票本身就带着能跑的验收。

## 五、`verify` 子系统

### 它由哪几块组成

| 模块 | 做什么 | 来源 |
|---|---|---|
| 脚本解析 | 把 `e2e/tickets/*.md` 解析成步骤；格式不对就在跑之前报错 | 自己写 |
| 页面快照 | 把当前页面变成带编号的元素树，交给 AI | Playwright 1.64 起自带：`page.ariaSnapshot({ mode: 'ai' })` 给元素编号，`page.getByRef()` 按编号操作。022 里够用，不用再搬 Stagehand 的 |
| 样式读取 | `check: style` 用：按 AI 返回的编号，用 `getComputedStyle` 读属性；`var(--x)` 在同一页面上解析；溢出用边界比较 | 自己写，很小 |
| `act` | 给一句"要做什么"和快照，AI 按 schema 返回"哪个元素、什么动作、什么参数"，没有匹配就返回 null | 改 Stagehand 的 `inference.ts` / `prompt.ts` |
| `extract` | 给一句描述和一个 schema，AI 返回值和出处元素 | 同上 |
| `observe` | 找元素，不执行；缓存和导出要用它返回的定位方式 | 同上 |
| `judge` | 给一个问题，带上截图，AI 回答 YES / NO / INVALID 加理由 | 改 Stagehand 的 evaluator |
| 模型接口 | 一个函数：系统提示、用户提示、schema 进去，结构化结果和用量出来 | 自己写；第一个实现是 `claude -p --json-schema`，走订阅 |
| 缓存 | "这一步 + 这个页面"对应到一个已经定位好的元素（优先 role 和名字，其次文字，最后 XPath）。命中就直接执行，不调模型；执行失败才重新问模型 | 自己写 |
| 结果和证据 | 每步的结果、截图、Playwright trace，输出 Allure 格式（0132 §10） | allure-js-commons |
| 导出（0.18） | 生成 `getByRole(...).click()` 这样的标准 Playwright 代码；`check:` 变成 `expect` | **交给 Playwright 的 generator agent**（§十）：验收绿了以后，把脚本当成测试计划交给它，它在绿的代码上生成 `.spec.ts`。期望值来自锁死的脚本，所以生成的测试不是"照抄实现" |

估计 0.17 部分 600–800 行，加上测试。

### 原型（022）定下的细节

- **页面就绪是看板自己的规则，不是 Playwright 的默认值。** 看板一直开着 `/api/stream`，"网络空闲"永远等不到。就绪 = `load` 加上"快照不再变化"；点了链接，如果发起了 Next.js 的 `_rsc` 请求，就等到地址变了再继续。这条规则由环境提供（§七）。
- **失败的 `check:` 换一份新快照再取一次**，两次都失败才算红。022 里 7 次有 1 次把列标题读成了带计数的 "Merged 1"；再取一次只多花 $0.0006。
- **一个 `check:` 失败，不中断这条用例。** `check:` 不改页面，所以全部跑完，每个都报告；只有 `given:` 或 `do:` 失败才中断。
- **出处校验读 `textContent`，不读 `innerText`。** `innerText` 会套用 CSS 的大写变换。
- **缓存不能直接用 `normalize()` 的结果。** 它会给出没限定在卡片里的 `getByText('closed')`，和带时间戳的文字。缓存的定位方式必须限定在描述里说的那个容器里，带会变的文字的不收。
- **速度和花费**：每个 `check:` 中位数 3.5 秒、$0.0006（Haiku），`look:` 3.9 秒、$0.013（Sonnet）；一张两条用例的票 29–58 秒、约 $0.02。§十一 3 的担心不成立，0.17 不需要常驻会话。

### 模型走订阅

本机的 `claude` 2.1.332 有 `--json-schema`，可以按 schema 返回结构化结果，正好是 `act` / `extract` 每一步要的东西。模型选便宜的就够了，不开任何工具。返回里带用量和花费，子系统把它交给调用方；在 Lingtai 里就记成一条花费事件，受每日上限管。

子系统自己不认识 Lingtai：模型接口和花费回调都是传进去的，以后换成 Codex，或者换成用户自己的 API key，只是多一个实现。

**速度**：每一步启动一次 `claude -p`，要几秒钟。一条 6 步的用例第一次跑可能要半分钟到一分钟；缓存命中的步骤几乎不花时间。0.17 能接受。以后嫌慢，可以改成一个常驻会话连续问。

### 一张票的验收怎么跑

```
lingtai verify run e2e/tickets/1543.md        # AI 跑（0.17）
lingtai verify export e2e/tickets/1543.md     # 导出成 1543.spec.ts（0.18）
```

在流水线里由 conductor 调它，不由 agent 调。

## 六、向 Stagehand 和 AutoQA-Agent 学什么

两个都是 MIT 许可。**AutoQA-Agent**（`terryso/AutoQA-Agent`，TypeScript，136 星，最后一次提交 2026-01-15）和我们最像：Markdown 用例、Claude Agent SDK、可以用 Claude Code 登录、能导出成 `@playwright/test`。要读的是：它的用例格式和解析、断言怎么判定、导出怎么生成代码、用 Claude Code 登录时遇到过什么问题。它更新不多，所以只当参考，不当依赖。

下面是 Stagehand 的部分。

Stagehand 根目录是 MIT 许可（`Copyright (c) 2024 Browserbase Inc.`），`packages/extension` 和 `packages/evals` 没有单独的许可证，适用根目录这一份。Lingtai 是 Apache-2.0，可以包含 MIT 的代码。做法：

- 拷进来的文件放在子系统里单独一个目录，旁边放 Stagehand 的 LICENSE 原文；
- 每个文件头写明来源和上游 commit；
- `NOTICE` 里列一行"包含 Stagehand 的代码（MIT）"。

拿什么、不拿什么：

| 拿 | 不拿 |
|---|---|
| `act` / `observe` / `extract` 的提示词和 schema（`packages/extension/prompt.ts`、`inference.ts`） | 它自己的 CDP 驱动（v4 的 understudy 驱动部分），我们用 Playwright |
| | 页面快照（`understudy/a11y/snapshot/`）：Playwright 1.64 起自带（022） |
| | `agent()` 模式 |
| evaluator 的问答形式（question + 截图 → YES/NO/INVALID + 理由） | Browserbase 云端、服务器端缓存 |
| 跑分套件的思路（`packages/evals`）：拿来评估我们自己的子系统 | 它的公开基准数据集、TUI |
| | 断言工具（`evals/framework/assertions.ts`）：我们有 `expect` |

**评估子系统自己**：用 Lingtai 看板的页面做一组固定任务（打开某张卡、读某个数字），每次改子系统都跑一遍，看成功率和花费有没有变差。这是照 Stagehand `evals` 的思路。

## 七、环境：在哪跑、怎么搭

### 放哪、怎么跑

```
e2e/
  env/
    seed/                  # 准备数据的函数，given: 按名字调它们
  tickets/
    1543.md                # 一张票一份验收脚本
    1543.spec.ts           # 0.18 导出的 Playwright 代码
  example.md               # 给验收 agent 看的示例脚本
```

它**不进 `pnpm test`**：要起进程、开浏览器，按 0060 §1 属于集成测试那一半。build 阶段只跑这张票自己的那一份脚本。

### 以 Lingtai 自己为例（`local` 实现）

在 `local` 下，"一个干净的环境"就是一个新的 home 目录：

1. **每次运行一个临时 `LINGTAI_HOME`**，不碰 `~/.lingtai`。`packages/env/src/index.ts:107` 已经支持一个环境自带 `LINGTAI_HOME`。
2. **`store: sqlite`**，库就是临时目录下的一个文件，不连 Postgres，不需要任何密码。
3. **准备数据**：`given:` 调的函数往这个库写事件，用领域里现成的事件构造函数，不靠点页面造数据。
4. **看板用随机端口**：`BOARD_PORT`（`apps/board/serve.ts:3`），两个尝试同时跑也不冲突。
5. **守护进程默认不启动**。用例真要它时，在 `given:` 里写明。

**起、停环境的是 Lingtai（conductor），不是 agent。** agent 只拿到结果。环境里只放一次性的测试值，不放真的密钥。

### recipe 里怎么写

结构照 GitHub Actions 的一个 job 来：`runs-on` 选在哪跑，`setup` / `start` 是步骤，`test` 只跑一张票。以后 `docker` 再加 `image`、`services`，写法和 GitHub Actions 的 `container:`、`services:` 一样。

```yaml
steps:
  design:
    - acceptance: claude-code        # 验收 agent：用例 → 验收脚本
  build:
    - run: pnpm lint
    - run: pnpm typecheck
    - run: pnpm test
    - verify: web                    # 前面都绿了才跑

verify:
  scripts: e2e/tickets/{{issue}}.md  # 验收脚本放哪，每个项目可以改；不写就是这个默认值
  example: e2e/example.md            # 给验收 agent 看的示例
  environments:
    web:                             # 一个环境，名字自己取
      runs-on: local                 # 0.17 只有 local；0.18 加 docker
      workdir: .
      env:
        LINGTAI_HOME: "{tmp}/home"   # {tmp}：每次运行一个新的临时目录
        BOARD_PORT: "{port}"         # {port}：随机分配的空闲端口
      setup:
        - pnpm e2e:init              # 写配置（store: sqlite）
      start: pnpm --filter @lingtai/board dev
      ready: http://localhost:{port}
      seed: e2e/env/seed/index.ts    # 准备数据的入口
      run: ai                        # 0.17 只有 ai；0.18 加 playwright
      # 0.18，runs-on: docker 时才有：
      # image: node:22
      # services:
      #   postgres: { image: postgres:17, health: pg_isready }
```

**声明放在哪，和 GitHub 不一样**：GitHub 的 workflow 在仓库里，一个 PR 可以顺手改掉自己的测试流程，靠人来审。我们是 agent 写代码，所以**怎么验**放在 recipe 里，recipe 在任何工作树之外（#180），agent 改不到；**环境用到的文件**（准备数据的函数，以后的 Dockerfile）放在仓库里，一张票改了它们就在 review 里单独标出来（tamper watch 的思路，#31）。

每个环境实现的接口都一样：起、等它就绪、跑一张票、出结果、清理、环境自检。起不来算环境故障，不算验收红。

**页面就绪的规则也由环境提供**（022）：`ready` 只说服务起来了；每一步之后页面什么时候算准备好，按应用而定。看板是"`load` 加上快照不再变化，客户端跳转等到地址变"（§五）。

**准备数据的函数走领域里现成的 record 函数**（022）：直接写原始事件，会造出系统永远写不出来的状态（022 里关了 PR，票却没回到 draft）。只有领域里没有对应函数的地方，才直接追加事件。

**冷启动**（022）：一棵全新的树第一次起 `next dev` 要 61 秒，有编译缓存后是 4–19 秒；每个页面第一次打开还要编译一次。attempt 的工作树每次都是新的，所以每次都要付这 60 秒。先用 dev 跑；第 2 步量一下"先 build 一次再 start"要多久，再决定换不换。

### 证据

每步截图、Playwright trace、`judge` 的回答和理由，存到本地运行目录（`~/.lingtai/runs/<project>/`，和 run log 放一起），task 页给一个链接。

## 八、流水线里怎么走

1. **design**：和设计 agent **并行**（§十三 第 3 步）。验收 agent 只拿到票正文、`e2e/example.md` 和 `e2e/env/seed/` 的函数清单，**不看实现**，写出 `e2e/tickets/<票号>.md`，单独提交一次。它不用跑浏览器：页面可能还不存在，脚本里也没有选择器。
2. **implement**：实现 agent 看得到脚本，但**不能改它**。implement 的 diff 碰到这个文件就拒绝。
3. **build**：lint、typecheck、单元测试都绿了，才起环境跑验收。
   - 绿 → 进 review。
   - `check:` 不成立，或 `do:` 找不到元素 → 和单元测试红一样，买一轮修复，把失败的那一步、截图和 AI 的说明交给修复 agent。
   - 环境起不来 → 环境故障，单独报，不买修复轮。
4. **review**：拿到验收结果和 `look:` 的回答。`spec` 票按 §3.3 的规则：意见要么变成一条新的失败用例，要么在固定清单里，否则进 backlog。
5. **脚本写错了怎么办**：修复 agent 可以说"这一步和票矛盾"，交给 judge；judge 只能退回给验收 agent 改脚本，不能让实现去改。

## 九、分两期做

### 0.17：脚本 → AI 跑 → 判定

1. **原型**：挑一张已经落地的看板票，手写一份验收脚本，用一个最小的 `act` / `extract`（`claude -p` 加 Playwright）在本地跑通。记下每步多慢、花多少、准备数据多麻烦、看板冷启动多慢，写成实验记录，参照 018。**12-01 做完**：[022](../../experiments/022-an-acceptance-script-run-by-claude-p.md)，#1547 在 base 上 3/3 红、落地后 4/4 绿，一次 29–58 秒、约 $0.02。
2. **`verify` 子系统**：脚本解析、快照、`act` / `extract` / `observe` / `judge`、**`check: style`**、模型接口（`claude -p`）、缓存、Allure 格式的结果和证据、自评任务集（§六），以及 022 定下的细节（§五）。
3. **`e2e/` 骨架和 recipe 的 `verify:`**：`runs-on: local`、准备数据函数、示例脚本。
4. **票模板加 `## Use cases`**，write-ticket 跟着改。
5. **验收 agent 放在 design**，写脚本；implement 不能改它。
6. **build 跑验收**，红了买修复轮。`look:` 以观察模式跑，每一步记一条事件（§四）。
7. **`spec` / `brief` 标签**，在 `admit` 时贴。
8. **证据链接**放到 task 页。

1 不依赖其他东西，可以马上开始；1 的结果决定 2 的细节。

### 0.18：导出和选择跑法

- **导出成 Playwright 代码**：验收绿了以后，由 Playwright 的 generator agent 生成 `e2e/tickets/<票号>.spec.ts`（§十），跟着票一起提交，以后就是不花钱的回归测试。
- **选择跑法**：recipe 的 `run: ai | playwright`；导出的代码跑红时，可以退回到 AI 跑，重新定位后再导出一次。
- **票里直接带验收脚本**：0.18 的起草页按 §四 的格式写 `## Use cases`。
- **`docker` 环境实现**。
- **`look:` 要不要升级成门禁**：跑满 20 张带 `look:` 的票后，拿观察模式记下的事件和人后来的判断对照，误拦、漏拦都少才升级（§四）。

## 十、调研结论

### 主流的做法和我们的位置

1. **agent 写出确定的测试代码，测试照常运行**：Playwright 官方的 test agents、QA Wolf、Slack 的实验。
2. **agent 在运行时直接操作页面**：KaneAI、mabl、Midscene.js、Shortest。
3. **自然语言步骤，AI 跑，成功的步骤缓存或导出**：Bug0 qa-agent（缓存，FSL 源码可见许可）、AutoQA-Agent（Markdown 写验收，AI 加 Playwright 跑）、Kane CLI（导出原生 Playwright，商业、按 API 收费）、Stagehand（缓存，没有官方的导出）。

第 3 种里各家的具体做法（11-30 读过各自的页面）：

| | 测试长什么样 | 谁判定 | 缓存 / 导出 | 模型 |
|---|---|---|---|---|
| Bug0 qa-agent | 两种都有：有序步骤加断言，或一句目标让 agent 自己做 | **模型判**：Claude 和 Gemini 各判一次，不一致再请第三个模型 | 单步缓存在 Redis；**不导出** | 要 Anthropic 和 Google 两个 API key |
| AutoQA-Agent | **Markdown 用例**，编号步骤，`Verify` 开头的是断言 | agent 循环（observe → act → recover），页面没说断言怎么判 | **能导出**成 `@playwright/test`；没提缓存 | Claude Agent SDK，可以用 Claude Code 登录 |
| Kane CLI | 一句目标，可以存成 `test.md` 重放 | 页面没说清楚 | 重放走缓存；能导出成 Python Playwright | 自家账号，按积分收费 |

AutoQA-Agent 和我们最像：Markdown 用例、走 Claude Code 登录、能导出。

我们属于第 3 种，方向已经有人在走。我们和它们的区别：**长在票的流水线里**（用例在 design 阶段写出，期望值锁死，作为门禁）；**走订阅**；**AI 只做动作和取值，比较在代码里做**；**跑通后导出成普通 Playwright**。

### 逐个看

- **Playwright Test Agents（官方，1.56 起；12-01 装上 1.65.2 读过它生成的定义）**：`npx playwright init-agents --loop=claude` 生成三个 Claude Code 子 agent（`.claude/agents/*.md`，默认 Sonnet）、一个 MCP 服务（`npx playwright run-test-mcp-server`）、一个空的 `seed.spec.ts` 和 `specs/` 目录。三个都是多轮的完整 agent。
  - **planner**：自己在已有的页面上探索，写出 `specs/*.md` 测试计划（编号场景，每个场景有 Steps 和 Expected Results）。它写的是通用覆盖（正常路径、边界、错误处理），不是"这张票要什么"；design 阶段新页面还不存在，它也探索不了。**以后可以用来给 PR 层 verify 生成功能地图**（0.17 讨论稿 §三 第 2 条）。
  - **generator**：拿计划里的一个场景，在真浏览器里一步步执行，执行时就核对断言，然后读执行日志，写出用推荐定位方式的 `.spec.ts`。**期望值是从当时的页面上读的**，所以在实现之后的代码上直接用它，就是"实现显示什么就断言什么"。在验收已经绿、期望值来自锁死的脚本时，它正好是导出要的东西，**0.18 的导出交给它**。断言工具只有四个：元素可见（角色加名字）、文字可见、列表可见、表单控件的值；**没有读样式的工具**。
  - **healer**：跑测试、调试、改测试代码直到通过，改不好就标 `test.fixme()` 跳过。**之前这里写的"社区经验：healer 只能修定位器，不能改断言"是错的**：它的定义原文写着 *"Fixing assertions and expected values"* 和 *"do the most reasonable thing possible to pass the test"*。它违反 §四 的第 1 条，**不进门禁，也不用**；0.18 导出的代码跑红时，照 §九 退回 AI 跑一遍、再导出一次。
- **Playwright CLI（给 coding agent 用）**：官方现在推荐 coding agent 用 CLI 而不是 MCP，理由是省 token。报出来的节省有 4 倍到 40 倍，但 Checkly 独立测过，两者差不多。
- **Shortest（Antiwork，开源）**：测试写成一句英文，运行时由 Claude 操作浏览器。每次运行都要调模型，结果也不完全确定，不当门禁。
- **Stagehand（Browserbase，MIT）**：`act` / `extract` / `observe` 三个 AI 方法，加上 evaluator。缓存：官方 v3 文档说设了 `cacheDir`，成功的动作存到本地文件，之后重放不调模型；按"指令加页面"匹配，页面变了就重新调。**没有官方的导出功能**：v2 的 agent 记录了 Playwright 参数，官方示例自己拼重放脚本；Browserbase 平台的 *Optimize* 能生成脚本，但那是付费平台。模型可以换成自定义客户端（Vercel AI SDK），社区有一个走 Claude Code 订阅的 provider（ai-sdk-provider-claude-code，非官方），但已经有人报告 AI SDK 版本对不上。所以我们不直接依赖它，只借代码（§六）。
- **Obscura（开源，Rust，Apache-2.0）**：自己写的无头浏览器引擎，不是 Chromium，Playwright 用 `connectOverCDP` 连上去。它自己的文档写明，长尾 CSS、部分 Web API、合成效果和字体光栅化可能和 Chromium 不一样。**不当门禁的浏览器**：换一个引擎，红绿就可能是引擎差异造成的，截图证据也不是用户看到的。
- **Maestro MCP（手机）**：agent 读界面层级、截图，写 YAML 流程并运行，流程存在 `.maestro/`。手机驱动的接口按它来定。
- **Google 的"契约先行"研究**：先写前置条件、后置条件和未定义行为，再生成测试，真实 bug 检出率高 9.8 个百分点。说明"先写用例、再写测试"要分成两步，和 §三、§四一致。
- **WebTestPilot**：把自然语言规格拆成步骤，每步推断前置、后置条件做判定依据，减少幻觉。
- **Req2Test-Bench**：给一条需求，看 agent 能不能写出完整、能在项目里跑的测试。可以用它的办法评估我们的验收 agent。
- **工业案例**：用户故事 → Gherkin 场景 → Cypress 脚本，也是两步。我们的脚本格式就是一种由 AI 解析步骤的 Gherkin。

### 订阅条款

官方的 legal and compliance 页面允许终端用户用自己的订阅登录**未经修改的 Claude Code**；禁止第三方产品"提供 claude.ai 登录"或"代用户转发订阅凭据"；并说订阅的用量上限按"普通的个人使用"来定。页面没有直接说"在自己的脚本里跑 `claude -p`"算不算。Lingtai 现在每个 agent 步骤都是这样调用户自己登录的 `claude`，验收只是多了很多次小调用，性质一样，但次数多。有报道说程序化调用改成从每月一笔单独的 Agent SDK 额度里扣，官方页面上没找到。**0.17 往外推之前要向 Anthropic 确认。**

## 十一、还要定的

1. **改已有页面的 `spec` 票，要不要在 base 上先跑一次验收？** AI 比选择器宽容，"点停止按钮"在旧页面上可能点到另一个相似的按钮，然后通过，这样的验收什么也没测。代价是一次 AI 跑。倾向：改已有页面的 `spec` 票在 design 结束时对 base 跑一次，和 implement 同时进行；新页面和 `brief` 票省掉；把"base 上居然绿了"的次数记下来。0.18 有了导出以后，这一步几乎不花钱。
2. ~~**准备数据的函数谁来写？**~~ 12-05 定了，见 §十二：0.17 用户写 `SEED.md`，AI 写 seed 放 0.18。原文：**准备数据的函数谁来写？** 0.17 人写几个常用的；验收 agent 缺函数时，能不能自己加在 `e2e/env/seed/` 下？加的话它就改到了脚本以外的代码。倾向：可以加，review 单独看。
3. ~~**每步启动 `claude -p` 太慢怎么办？**~~ 022 量过：每步 3.5 秒左右，不慢，0.17 不需要常驻会话。
4. **缓存放哪？** 0.17 放在 `~/.lingtai/<project>/` 下，不进仓库，实现 agent 改不到。0.18 导出以后，导出的代码进仓库。
5. **看板冷启动慢不慢？** 022 量过：全新的树 61 秒，有缓存后 4–19 秒。attempt 每次都是全新的树，所以每次 60 秒左右。还要量"先 build 一次再 start"要多久，再决定换不换（§七）。
6. **`brief` 票红着落地，PR 上怎么标？** 倾向：PR 描述里单独一节"验收没过"，列出用例和截图。
7. **整套验收什么时候跑？** build 只跑这张票的。全部回归在 PR 层的 verify 跑（0.17 讨论稿）。
8. **标签规则写死多久？** 先写死，记录人改标签的次数，改得多了再换成 agent 判断。
9. **子系统叫什么？** 暂名 `verify`。
10. **读源码排在哪一步？** 原型先做了，没读。快照不用搬了（Playwright 自带），导出交给 generator；还值得读的只剩 Stagehand 的 `act` / `extract` 提示词（`prompt.ts` / `inference.ts`），022 自己写的提示词已经能用。倾向：第 2 步写提示词时再读，不单独排一天。
11. **样式检查支持哪些写法？** 0.17 原定支持"某个属性 = 值"（值可以是 `var(--x)`）和"有没有溢出"两种（§四）。前一种在 #1642 上两次都没做成，judge 和 triage 都判为方向错。而且写脚本的 agent 和实现页面的 agent 会选不同的写法和结构，所以比 CSS 属性值本身就不可靠。#1642 已 hold（2026-12-02）。调研见 [research/style-checks-in-acceptance.md](../../research/style-checks-in-acceptance.md)。倾向：断言只描述渲染结果（几何、颜色对色板），整体像不像交给 `look:`。等写过几个页面的脚本再定。

## 十二、测试前的环境和数据（12-05 讨论定的）

0.17 的验收要让用户**用起来顺手**：给一个应用配好环境、写几个 seed、写一张带用例的票，就能在任务页上看到结果。缺了这一节，"用户提供 seed"就说不清怎么提供，功能用不起来。

### 三层

| 层 | 是什么 | 改得多不多 | 谁定 |
|---|---|---|---|
| **环境** | 被测应用和一个人使用它要搭的一切：Web 是应用加数据库，后台是服务加数据库，CLI 是一条命令，手机是模拟器跑 App | 项目定了基本不动 | **AI 读代码和配置起草，用户确认**；之后 AI 不改它 |
| **数据和状态** | 每个用例开始前系统里有什么：数据库里的行、一个目录和里面的文件、应用自己的对象 | 每张票都可能要新的 | **0.17 用户提供 seed，由 agent 帮着写（`write-seed`）；流水线里 AI 自己写放 0.18** |
| **外部依赖** | 时间、GitHub、第三方 API | 偶尔改 | 逻辑上单独一层，**实现落在环境里**：项目自己的 mock 服务或测试服务，在 `env` 里指过去，或在 `start` 里一起起来。系统不另外提供替身 |

**环境不交给 AI 维护，是因为环境就是门禁。** 写代码的 agent 能改环境，就能把环境改成让自己通过的样子（#180 把 recipe 移出仓库是同一个道理）。环境起不来算环境故障，交给人，不买修复轮（ADR 0132 §6）。**每次一份干净的环境**定成原则，不让用户配：新的 `{run:dir}`、新端口、新库，跑完删掉。

**数据最难**：只靠需求描述，AI 不一定知道怎么造出"一个处于某种状态的 PR"，要读很多代码；Lingtai 是领域封装得好才读得出来，很多项目做不到。所以 0.17 由用户提供 seed，系统负责让它好写、好试、好找。

### seed 是一个目录，像 skill 一样自己说明自己

借 Anthropic skill 的结构：每个 seed 一个目录，**只造一种数据**（一个账户、一张票、一个 attempt，不是一个场景），开头写**它造出什么、什么时候用、先要有什么（`needs`）、参数**，正文写**给 agent 的说明**，旁边放它要用的文件。系统不规定数据有几种类型，由 seed 自己说明；解析交给 agent。**数据处在什么状态是参数，不是名字**：`attempt` 的 `until`、`red` 是参数，不是“跑到 proposed 的 attempt”“build 红了的 attempt”两个 seed；新状态是在造这种数据的 seed 上加一个参数，只有新的数据种类才是新 seed。

```
e2e/seeds/                  # 可配置：verify.seeds，默认 e2e/seeds
  account/
    SEED.md
    create.sh               # 命令：收到 '<json>'
    accounts.sql            # create.sh 执行的 SQL
    plans.sh                # 执行 plans.sql
    plans.sql
    sample-home/            # 目录：原样复制过去
```

```markdown
---
name: account
description: 一个已登录用户和他的一个账户，余额可指定。用例里出现"账户""余额"时用它。
needs: [user]
params:
  user: 用户名
  balance: 数字，默认 0
---

先运行 create.sh 只建账户，挂在 `user` 参数指定的用户下，参数照 params 填（它用 $DATABASE_URL 执行 accounts.sql）；用户由 `needs` 里的 user seed 先造好，这里不建；用户不存在就以退出码 2 退出并说出该先跑 user seed。要带套餐时再运行 plans.sh。
余额是"可用余额"，冻结金额用 frozen 参数，不要算进 balance。
taken-if: curl -fb {run:dir}/cookies.txt http://127.0.0.1:{port:app}/api/accounts | jq -e --arg user "$user" --argjson balance "$balance" '.[] | select(.user == $user and .balance == $balance)'
```

最后一行**怎么确认生效**是推荐写的，两种写法都行（12-06 定）：写成**命令**（`curl -b {run:dir}/cookies.txt http://127.0.0.1:{port:app}/api/me` 返回 seed-user、查库有这一行），Haiku 在 shell 里查；写成**页面上看到什么**（"打开 / 右上角是 seed-user"），系统装好 cookie 后在浏览器里查一次，结果拦流程。命令的写法便宜、稳定，也不受这张票改页面的影响，`write-seed` 推荐它。没生效**算红、买修复轮**（见 §十三 5f）：seed 在主分支上试过，分支上变的只有代码。

**`needs` 和链。** `needs` 按 seed 名写出先要有哪些 seed 的数据；不写就是什么都不需要。`needs` 指向不存在的 seed、成环，读 `SEED.md` 时就连同原因拒绝；被别人 `needs` 的 seed 必须以 `taken-if:` 结尾，因为检查发生在没有页面的时候。`given:` 点名最低的 seed（`given: account …`），Lingtai 顺着 `needs` 往上走，先打印链（`chain: user → account`），再用**一次**小模型调用给链上每个 seed 定下参数；然后从最上游起，每个 seed 先用自己的参数跑 `taken-if`：造成了就跳过（`skipped (taken)`），没有才跑，模型拿到的是定好的参数，不再从那句话里重读。`taken-if:` 和正文里用 `{param:<名字>}` 引用参数，检查回答的就是这份数据：它查的必须是这个 seed 自己造的东西（上面的 `account` 查账户和余额），不能只查上游的结果（用户已登录），否则上游一造好，这个 seed 就被当成已造成而跳过。声明了参数、`taken-if:` 却没引用其中任何一个的 seed 从不被跳过，事后才检查。所以同一个用例里第二条 `given:` 不会再造同一个项目，换一个项目才会造。**缺了上游只说，不补**：seed 的命令发现上游数据不在，以退出码 2 退出并说出该先跑哪个 seed，不会自己造；没有任何 seed 造链上需要的那种数据时，`seed run` 和 `verify:` 停下来说出缺的种类，由人用 `seed write` 补上。

内存里的对象不单独算一种：进程一重启就没了，要么应用启动时从库或文件读进来（归 SQL 或目录），要么用应用自己的代码造（归命令，`bin/rails runner`、`loaddata`、`prisma db seed` 都是这一种）。

### design 写提示词，build 交给 Haiku 执行

不另外发明一种"编译后"的格式：**用例文件里的 `given:` 那一行就是保存下来的提示词。**

**design（验收 agent，一次）：**

1. 按票的 Use cases 写用例（已有）。
2. 扫 seed 目录里每个 `SEED.md` 的开头，给每个用例挑 seed，读正文，写出 `given:`：seed 名字，加上把参数和注意事项说清楚的一句话。

```markdown
## UC1: 余额足够时可以转账
- given: account —— 一个已登录用户，可用余额 100，没有冻结金额
- do: 打开 /transfer，向 bob 转 30
- check: 页面上的可用余额 = 70
```

找不到合适的 seed：`spec` 票停下来，看板写"缺测试数据：<描述>"；`brief` 票回 `no-cases` 并写明原因。

**build（Haiku，每次）：** 一个用例要几个 seed 就写几行 `given:`，按顺序执行。每一行，把那个 seed 的 `SEED.md` 正文和 `given:` 后面的话交给 Haiku。

**系统不规定造数据的方式，只给一个工具：在 seed 目录里跑 shell 命令。** 跑 SQL、复制目录、调 API、跑应用自己的 CLI，全由 `SEED.md` 写明怎么做（`sqlite3 "$DB" < accounts.sql`、`cp -r sample-home {run:dir}/home`、`curl -X POST http://127.0.0.1:{port:api}/api/login ...`）。系统不认识任何一种数据，新加一种方式不用改 Lingtai。

**安全不靠限制工具的形状，靠沙箱**（ADR 0127 那一套）：

| | |
|---|---|
| 工作目录 | seed 目录 |
| 能写 | 这次运行的 `{run:dir}`；seed 目录只读 |
| 看得到的变量 | 环境的 `env`（`DATABASE_URL`、`API_URL` 这些用户自己声明的名字）；看不到 daemon 自己的变量和密钥。Lingtai 不另外发明变量名 |
| 网络 | HTTP 只能连这次运行声明的端口（`ports:`），连不到别的主机；声明了 `/tcp` 端口时本机端口全开（见下面"占位符"一节） |

**它实际执行了什么都记进报告**（每条命令、退出码、输出的最后几行），造错了查得到；0.18 可以照这份记录直接重放，省掉模型调用。

**登录状态交给浏览器**：seed 用 `curl` 登录拿到的 cookie 到不了浏览器。约定：seed 把 cookie 写到 `{run:dir}/cookies.txt`（curl 的 `-c` 格式），系统在跑 `do:` 之前装进浏览器。`SEED.md` 里写一句"登录后把 cookie 存到 `{run:dir}/cookies.txt`"就行。

**环境里不加任何 seed 专用的项**，只加 seed 目录的位置：

```yaml
verify:
  cases: e2e/cases/{{issue}}.md       # 原来叫 scripts，可配置
  seeds: e2e/seeds                    # 新：seed 目录，可配置
  environments:
    web:
      env:
        DATABASE_URL: 'sqlite:{run:dir}/app.db'
      # ……setup / start / ready 不变
```

**"脚本"改叫"用例文件"（cases）**（12-06）：这个文件写的是一个个用例，每个下面几行 `given:`/`do:`/`check:`/`look:`，是描述，不是程序；叫 script 会和 seed 用的 SQL 脚本、项目的 `package.json` 脚本混在一起。所以配置项 `verify.scripts` → `verify.cases`，默认位置 `e2e/tickets/{{issue}}.md` → `e2e/cases/{{issue}}.md`，验收 agent 的 `no-script` → `no-cases`。和票正文的 `## Use cases` 是同一件事的两种样子：票里是人写的描述，文件里是一步一步能跑的版本。旧名字不留兼容，代码、ADR 0132、`reference.md`、我们的 recipe 一起改。

怎么造数据全由 `SEED.md` 说明：造出什么、参数、用哪个脚本或命令、复制到哪里、调哪个 API。**复制的目标**也由 `SEED.md` 写默认位置，`given:` 可以改，系统只管它落在 `{run:dir}` 里。
- seed 的命令看得到环境的 `env`（`DATABASE_URL` 等），和 `start` 看到的一样；看不到 daemon 自己的变量。

### 占位符：一种写法，到处一样

环境里会变的值只有两种，都用 `{类别:名字}` 写，**写在哪里都是同一个名字、同一个值**：

| 写法 | 是什么 | 谁给 |
|---|---|---|
| `{run:dir}` | 这次运行的目录：每次新建、跑完就删 | Lingtai 每次新建 |
| `{port:<名字>}` | 一个端口 | 用户在 `ports:` 里声明名字和值；值是 `free` 就由 Lingtai 每次挑一个空闲的 |

**没有"主端口"**，每个端口都有名字，名字由用户起。一个端口的应用也要声明 `ports: { app: free }`，用 `{port:app}`。

**`ports:` 是名字到值的表**：

```yaml
ports:
  app: free     # free：Lingtai 每次挑一个空闲端口，推荐这样写
  api: 8080     # 写了值：就用 8080
```

- **`free` 挑空闲端口**：两个 attempt 同时验收也不撞，一次运行一套端口。
- **写了数字的端口**：是"想要这个端口"，不是保证。端口被占着（另一个验收或别的程序），Lingtai 就换一个空闲端口，`environment.log` 里写明换成了几号；不加锁，也就没有等待和死锁。所有占位符拿到的都是这次实际用的端口，所以应用只要读 `{port:<名字>}` 就不受影响；真把端口写死在代码里、不读占位符的应用，被换端口时会起不来，算环境故障（12-06 定）。
- **值必须写**，只能是 `free` 或 1024–65535 的整数；空着、`auto`、`random` 或别的写法，recipe 解析时都拒绝。叫 `free` 不叫 `random`：Lingtai 是向系统要一个空闲端口，不是随便挑个数。也不用 shell 的 `${APP_PORT:-free}`：那样多出"进程环境"这第三个来源，daemon 和终端的环境不一样，同一份 recipe 会得到不同的端口（12-06 定）。现在的 `{tmp}` 和裸 `{port}` 去掉，不留旧写法（Lingtai 自己的 recipe 改成 `{run:dir}/home` 和 `{port:board}`）。`{run:dir}` 不叫 `{tmp}`，是因为它容易和系统的 `TMPDIR` 搞混；也不叫 `workdir`，那是环境里已有的字段（仓库里的工作目录）。以后要加别的运行期的值，也是 `{run:<名字>}`。

```yaml
environments:
  web:
    ports:                              # 声明有哪些端口；用了没声明的名字，recipe 解析时就拒绝
      app: free                         # 每次挑空闲端口
      api: free
    env:
      PORT: '{port:app}'
      API_PORT: '{port:api}'
      API_URL: 'http://127.0.0.1:{port:api}'
    start: pnpm dev:all                 # 一条命令起两个进程（项目自己的脚本或 concurrently）
    ready:                              # 都有回应才开始
      - http://127.0.0.1:{port:app}/
      - http://127.0.0.1:{port:api}/health
    open: http://127.0.0.1:{port:app}/  # 浏览器从这里开始，用例文件里的 /transfer 拼在它后面
```

**替换发生在哪**：`env`、`setup`、`start`、`ready`、`open`、`reset`、`clean`（前五个已有，只认 `{run:dir}` 和 `{port}`，`environment.ts:89-91`），**加上 `SEED.md` 的正文和 `given:` 那句话**——Lingtai 交给 Haiku 之前先换好。所以 `SEED.md` 里直接写 `curl -X POST http://127.0.0.1:{port:api}/api/login`、`cp -r sample-home {run:dir}/home`，和 recipe 里的写法一模一样，不用记另一套变量名。用 `env` 里的名字（`$API_URL`）也行，两种都通。

沙箱放行 `ports:` 里每个端口这次的值，别的照旧连不到。**HTTP 端口按端口号放行**（沙箱代理的白名单写 `127.0.0.1:<端口>`、`localhost:<端口>`）。数据库这类不走 HTTP 的端口，客户端不认代理，只能直连，而沙箱只能"本机端口全开"（`allowLocalBinding`），没法只开一个：所以这种端口在 `ports:` 里**标成 `/tcp`**，例如 `db: 5432/tcp`、`cache: free/tcp`；环境里有 `/tcp` 端口时，seed 的 shell 打开 `allowLocalBinding`，`seeds.log` 和报告里写明"这次本机所有端口都可达"。没有 `/tcp` 端口的项目保持只放行声明的端口（12-06 定）。

`seed:`（单个入口程序）去掉，由 `verify.seeds` 取代。

### 用例之间隔开：`reset` 和 `clean`（12-06 定）

一次验收起一份环境，几个用例依次跑。上一个用例留下的数据（转走的 30、已经建好的 seed-user）不能串到下一个，所以环境加两个可选的命令：

| | 什么时候跑 | 做什么 | 没写 |
|---|---|---|---|
| `reset` | 每个用例开始前（第一个除外） | 把数据恢复到 `setup` 刚做完的样子，应用进程不重启：清库重建、删掉 `{run:dir}` 里应用写的文件 | 每个用例之间**整个环境重起**（停进程、删 `{run:dir}`、重新 `setup` 和 `start`）：慢，但一样干净 |
| `clean` | 最后一个用例跑完、停掉 `start` 之后；验收中途失败也跑 | 清掉 `{run:dir}` 以外的东西：`dropdb app_{port:app}`、外部服务里建的测试账号 | 只删 `{run:dir}`（这一步一直做） |

```yaml
environments:
  web:
    setup: createdb app_{port:app} && pnpm prisma migrate deploy
    start: pnpm start
    reset: pnpm prisma migrate reset --force --skip-seed
    clean: dropdb app_{port:app}
```

`reset` 失败算环境故障；`clean` 失败只记进 `environment.log`，不改判定。两个都是环境的项，归用户定，AI 不改；`verify init` 起草时会试着写上。所以"每个用例从干净的数据开始"由系统保证，`reset` 只是让它更快。

### seed 也是考题

`implement` 不能改 seed 目录，和不能改用例文件一样（#1647 现在只守着用例文件）。seed 要改，在 design 改，或者由人改。

### 让第一次上手就顺

- **`lingtai verify init`**：AI 读 `package.json`、`docker-compose.yml`、`.env.example`、迁移目录和 README 的"本地运行"，起草 `verify.environments`，当场起一次看 `ready` 通不通，不通就改，通了交给用户确认；同时生成**一个示例 seed**（最小的 `SEED.md` 加项目第一张表的 SQL）。
- **`lingtai seed run "<一句话>"`**：不开票、不写用例，单独试 seed。起一份临时环境，找 seed、造数据，把地址给用户（或者停在那个页面），用户看一眼对不对。写完 `SEED.md` 马上能试。

用户在 0.17 的整条路：

> `verify init` → 确认环境、改示例 seed → `seed run "一个余额 100 的账户"` 看一眼 → 写一张带 Use cases 的票 → 在任务页上看截图和结果

### 让 agent 帮着写 seed（0.17）

0.17 不让验收 agent 在流水线里自己写 seed（那是 0.18），但**用户写 seed 时有 agent 帮**：说一句要什么，agent 读代码写出 `SEED.md` 和脚本，自己试到生效，交给用户看。

写法放在**一个 skill** 里，叫 `write-seed`，内容是：

1. `SEED.md` 的格式：开头 `name` / `description` / `needs` / `params`，正文写给执行 seed 的 agent，最后一行写"生效的样子"。
2. **找造数据的入口，按这个顺序**：应用自己的 API → 应用自己的 CLI 或框架的 seed 机制（`rails runner`、`loaddata`、`prisma db seed`）→ SQL 脚本 → 复制目录。越靠前越不容易造出应用自己写不出来的状态。
3. 脚本只用环境的 `env`、`{run:dir}`、`{port:<名字>}`；不碰 seed 目录以外的文件，**不改应用代码**。
4. 写完用 `lingtai seed run --name <名字> "<一句话>"` 试，按"生效的样子"核对；不生效就改，直到生效。
5. 先找造这种数据的 seed，往里加一个参数，不新建；只有没有任何 seed 造这种数据时才写新 seed，并写上它的 `needs`。

同一份 skill 用在两处：

- **`lingtai seed write "<一句话>"`**：Lingtai 起一个 agent，拿这份 skill 当提示词，在一个新 worktree 的新分支（`seed/<名字>`）上写好、试好、提交，打印 diff 给用户看（`lingtai seed list` 列出现有的 seed 和各自的 `needs`、参数，`seed show <名字>` 打印一个 seed 的全部）。用户满意就跑 **`lingtai seed merge <名字>`**，合回个人分支（team 项目是 `branch.personal`，solo 是 `main`），之后开始的 attempt 都从那里切出，就看得到这个 seed；不满意就丢掉分支。不动用户当前的工作区（12-06 定）。
- **`verify init` 把它放进项目的 `.claude/skills/write-seed/`**：用户在自己的 Claude Code 里说"帮我写一个余额 100 的账户 seed"，用的是同一套写法。

和 0.18 的区别：0.17 是**用户叫 agent 写、用户确认**；0.18 是验收 agent 在 design 阶段缺 seed 时**自己写**，跟用例文件一起进 PR。

### Lingtai 自己

`e2e/env/seed/seeds.ts` 里的 `project` 和 `prHistory` 改写成 `e2e/seeds/project/` 和 `e2e/seeds/pr-history/` 两个 `SEED.md` 目录，用命令入口（还是调 conductor 自己的 record 函数），作为第一个例子。

### 0.17 / 0.18

| 0.17 | 0.18 |
|---|---|
| `SEED.md` 格式、`verify.seeds` 可配置 | 验收 agent 在 design 缺 seed 时自己写，跟用例文件一起进 PR |
| `write-seed` skill、`seed write`：用户叫 agent 写 seed，试到生效，在新分支上提交，`seed merge` 合回个人分支 | |
| 一个工具：在 seed 目录里跑 shell 命令，放在沙箱里；怎么造数据全由 `SEED.md` 说 | 快照（导出再恢复） |
| design 写 `given:` 提示词，build 由 Haiku 执行，记录执行了什么 | 按记录重放，不调模型 |
| `verify init`（起草环境 + 示例 seed）、`seed run` | `runs-on: docker`，读项目的 `docker-compose.yml` |
| `implement` 不能改 seed 目录 | CLI 步骤类型（跑命令、查输出和文件） |
| Lingtai 的两个 seed 改成新格式 | |

### 还没定的

1. ~~一个用例要两个 seed 时怎么写？~~ 12-06 定了：多行 `given:`，按顺序执行。
2. ~~`seed run` 找到多个候选时？~~ 12-06 定了：选最像的一个并说明理由，`--name` 可以指定。
3. ~~沙箱能不能只放一个端口？~~ 12-06 在本机量过（`@anthropic-ai/sandbox-runtime` 0.0.83，macOS）：白名单写 `127.0.0.1:47811`，经沙箱代理的 HTTP 请求 47811 回 200、47812 回 403；直连本机端口一律不通；`allowLocalBinding: true` 时直连本机**所有**端口都通，没法只开一个。另外沙箱默认设 `no_proxy=localhost,127.0.0.1`，curl 会绕开代理直连然后被拦，Lingtai 执行 seed 时要把 `no_proxy`/`NO_PROXY` 清空。Linux 的沙箱是 bubblewrap，行为没量。所以定成上面"网络"那一行的规则。
4. 改 ADR 0132 §6（`seed:` 换成 `verify.seeds` 和 `SEED.md`）和 `doc/reference.md` 的环境一节，在开票之前做。

## 十三、一张票从头到尾（完整例子）

拿一个虚构的转账应用（Next.js + Postgres）走一遍，每一步写清楚**输入、做什么、产出什么文件、什么格式**。标 **【已有】** 的是现在代码里就这样；标 **【0.17 新】** 的是 §十二 定下、还没做的。

### 第 0 步：项目准备（只做一次）

| | |
|---|---|
| 输入 | 项目代码：`package.json`、`docker-compose.yml`、`.env.example`、`prisma/migrations/` |
| 做什么 | `lingtai verify init` 读这些，起草环境，当场起一次，`ready` 通了交给用户确认【0.17 新】；用户用 `seed write "一个余额可指定的已登录账户"` 让 agent 写 seed，`seed run --name account` 试到生效【0.17 新】 |
| 产出 | recipe 里的 `verify:` 块；仓库里的 `e2e/seeds/account/`、`e2e/example.md`、`.claude/skills/write-seed/` |

recipe（`~/.lingtai/<project>/recipe.yml`，在任何工作树之外）：

```yaml
verify:
  cases: e2e/cases/{{issue}}.md
  seeds: e2e/seeds
  environments:
    web:
      runs-on: local
      run: ai
      ports:
        app: free
      env:
        DATABASE_URL: 'postgres://localhost:5432/app_{port:app}'
        PORT: '{port:app}'
      setup: createdb app_{port:app} && pnpm prisma migrate deploy
      start: pnpm start
      reset: pnpm prisma migrate reset --force --skip-seed
      clean: dropdb app_{port:app}
      ready: http://127.0.0.1:{port:app}/health
      open: http://127.0.0.1:{port:app}/
      timeout: 120s
steps:
  design:
    - name: shape it
      agent: claude-code
    - name: keep the note
      file: doc/design/{{issue}}.md
  implement:
    - name: build it
      agent: claude-code
    - name: cases
      acceptance: claude-code
  build:
    - name: test
      run: pnpm typecheck && pnpm test
    - name: acceptance
      verify: web
```

仓库里的 seed：

```
e2e/seeds/account/
  SEED.md
  create.sh        # 用 $DATABASE_URL 执行 accounts.sql，参数从 $1 的 JSON 里取
  accounts.sql
```

```markdown
---
name: account
description: 一个已登录用户和他的一个账户，可用余额可指定。用例里出现"账户""余额""登录"时用它。
params:
  balance: 数字，默认 0
  frozen: 数字，默认 0
---

运行 create.sh，参数是 JSON，例如 '{"balance":100}'；它建用户 seed-user（密码 seed-pass）和一个账户。
建好以后登录：`curl -c {run:dir}/cookies.txt -X POST http://127.0.0.1:{port:app}/api/login -H 'content-type: application/json' -d '{"user":"seed-user","password":"seed-pass"}'`，浏览器就是已登录的。
冻结金额用 frozen，不要算进 balance。
生效的样子：打开 / 时右上角显示 seed-user。
```

### 第 1 步：用户写票

| | |
|---|---|
| 输入 | 用户的需求 |
| 做什么 | 写一张 `feature` 票，四行表加 `## Use cases`，**不写** `given:`/`do:`/`check:` |
| 产出 | GitHub issue #42 |

```markdown
| | |
|---|---|
| **Problem** | 用户没法在应用里给别人转账 |
| **Want** | 转账页能转账，余额不够时拒绝 |
| **Fix** | /transfer 页面加表单和 POST /api/transfer |
| **Watch out** | 冻结金额不能用来转账 |

## Use cases

### 余额足够时可以转账
一个可用余额 100 的用户打开转账页，向 bob 转 30，页面显示可用余额 70。

### 余额不够时拒绝
可用余额 100、另有 50 冻结的用户转 120，页面说余额不足，可用余额还是 100。
```

### 第 2 步：admit 贴标签【已有】

| | |
|---|---|
| 输入 | 票的 kind 标签和正文 |
| 做什么 | 按固定规则：人贴的标签优先；`bug` 或没有 `## Use cases` → `brief`；否则 `spec`（`labels.ts:104-121`） |
| 产出 | 标签 `lingtai:spec`。`spec` 的意思是：验收红了、修复轮用完，就停下等人，不落地 |

### 第 3 步：design 只有设计 agent，implement 才有两个 agent 并行跑【0.17 新】

`design` 里只剩设计 agent；验收 agent 写在 `implement:` 下（写在 `design:` 下 recipe 会被拒绝，`recipe.ts:1829`），与实现者**同时开始**，两个都完成了 implement 才算完。

- **验收 agent 不看实现**：它只看票正文、`e2e/example.md`、各 `SEED.md` 的开头，以及 design 写了的话那份设计稿；实现者看不到它写的用例。
- **两个都只在各自的范围里动手**：验收 agent 只**回答**，不在工作树里写文件、不提交（提示词写明 *do not edit a file … do not commit*，`acceptance-action.ts:142-144`）；提交由 Lingtai 在实现者最后一次提交之后做，用例文件单独一个提交。所以并行不会在同一个工作树里打架。
- **一个失败了**：重做 implement 时**两个都重跑**（0108 §12；12-06 定）。
- **红了两个都再跑**：`verify:` 红了，修复者和验收 agent 一起再跑；修复者对某一步的 `Disputed` 交给验收 agent，不直接找人（0132 §7）。
- **花费和并发**：同时多一个 agent 在跑，`runtime.concurrency` 不变（它数的是 attempt，不是 agent）。

**3a. 设计 agent（"shape it"）【已有】**

| | |
|---|---|
| 输入 | 票正文 + recipe 里的 prompt |
| 做什么 | 读代码，写这张票该怎么做 |
| 产出 | `tickets/42/design.md`（markdown），由下一个动作 `keep the note` 提交 |

**3b. 验收 agent（"cases"，在 `implement` 与实现者并行）**

| | |
|---|---|
| 输入 | **只有**票正文、`e2e/example.md`【已有】，加上 seed 目录里每个 `SEED.md` 的**开头**（name / description / params）【0.17 新】，以及 `design` 写了的话那份设计稿。**不看实现** |
| 做什么 | 每个 Use case 写成一个 `## UC`；给每个用例挑 seed、读那个 seed 的正文、写 `given:` 行【0.17 新】；不跑浏览器、不起应用 |
| 输出格式 | 它的**回答**就是整份用例文件（markdown）。Lingtai 解析它：解析不了退回一次，两次都不行就停下等人；能解析，再交给一个小模型（Haiku）检查每一步都是运行器做得了的（`do: open /path at <W>×<H>` 可设窗口，别的键盘、悬停、滚动要用文字写的 `do:` 会被退回一次），通过后（检查超时、出错或答不明白时跳过、不拦，用例照样提交，证据写 `check skipped`，所以提交不等于运行器兼容性已通过；红轮里改动用例时检查被跳过，证据里不写 `check skipped`）在实现者做完之后写到 `tickets/42/cases.md`，**单独一个提交**【已有】 |
| 找不到 seed | `spec` 票：停下，看板写"缺测试数据：<描述>"；`brief` 票：回一个 `no-cases` 代码块，写明原因【0.17 新，`no-script` 已有，改名 `no-cases`】 |

产出的 `tickets/42/cases.md`：

```markdown
# 42: a user can transfer from the available balance

## UC1: a transfer within the available balance goes through
- given: account —— 已登录用户，可用余额 100，没有冻结金额
- do: open /transfer
- do: fill the recipient field with bob and the amount field with 30, then press Transfer
- check: the available balance = 70

## UC2: a transfer above the available balance is refused
- given: account —— 已登录用户，可用余额 100，另有 50 冻结
- do: open /transfer
- do: fill the recipient field with bob and the amount field with 120, then press Transfer
- check: the error message contains "余额不足"
- check: the available balance = 100
```

四种步骤【已有】：`given:` 准备数据；`do:` 在页面上操作；`check:` 读一个值，由**代码**比较（`=`、`contains`、`matches`、`count =`）；`look:` 截图让模型看一眼，只记录，不拦。

### 第 4 步：implement【已有，seed 那条 0.17 新】

| | |
|---|---|
| 输入 | 票正文 + `tickets/42/design.md`；验收 agent 同时在写 `tickets/42/cases.md`，实现者不看它 |
| 做什么 | 写代码、写单元测试、提交 |
| 限制 | diff 碰到 `tickets/42/cases.md` 就拒绝（#1647）；碰到 `e2e/seeds/` 也拒绝【0.17 新】 |
| 产出 | 分支上的提交 |

### 第 5 步：build

先跑 install / fmt / lint / typecheck / 单元测试，**都绿了才跑验收**，红了省下验收的钱【已有】。然后 `verify: web`：

**5a. 读用例文件【已有】**：从工作树读 `tickets/42/cases.md`，解析成用例列表。读不到或解析不了算环境故障。

**5b. 起环境【已有】**

| | |
|---|---|
| 输入 | recipe 的 `environments.web` |
| 做什么 | 建 `{run:dir}`、给 `ports:` 里每个名字挑空闲端口，填进 `env`/`setup`/`start`/`ready`；跑 `setup`；在独立进程组里跑 `start`；等 `ready` 有回应。每个用例之间跑 `reset`（没写 `reset` 就整个重起），最后跑 `clean` |
| 看得到的变量 | 只有 `PATH HOME TMPDIR LANG USER LOGNAME` 和声明的 `env` |
| 失败 | 环境故障：交给人，不买修复轮，日志在 `environment.log` |

**5c. 每个用例：先造数据【0.17 新】**

build 阶段**不再找 seed**：`given:` 那行已经写明了 seed 名字（验收 agent 在 implement 阶段找好的）。对每一行：

| | |
|---|---|
| 输入 | `e2e/seeds/account/SEED.md` 的正文 + `given:` 后面那句话 |
| 谁做 | Haiku，只有一个工具：在 seed 目录里跑 shell 命令（沙箱：只写 `{run:dir}`，只连这次的应用） |
| 做什么（UC1） | `./create.sh '{"balance":100}'` → 退出码 0；`curl -c /var/…/lingtai-env-a1B2c3/cookies.txt -X POST http://127.0.0.1:53124/api/login ...`（`{…}` 已换好） → 200 |
| 核对 | 按 `SEED.md` 的"生效的样子"。这个例子写的是页面（"打开 / 右上角是 seed-user"），所以 cookie 装进浏览器后由系统在浏览器里查，结果拦流程；写成命令的（`curl -b {run:dir}/cookies.txt …/api/me` 返回 seed-user）由 Haiku 在 shell 里查 |
| 产出 | `seeds.log`：每条命令、退出码、输出的最后几行；`{run:dir}/cookies.txt` 装进浏览器 |
| 失败 | seed 没生效 → 算红，买修复轮（见 5f） |

**5d. 每个用例：跑步骤【已有】**

| 步骤 | 输入 | 做什么 | 判定 |
|---|---|---|---|
| `do:` | 页面的无障碍快照 + 这一行 | Haiku 选元素、操作（Playwright） | 找不到元素 → 红 |
| `check:` | 快照 + 这一行 | Haiku 回答**值和它读的元素**；代码核对值确实在那个元素的文字里，再比较 | 比较不成立 → 红 |
| `look:` | 截图 + 这一行 | Haiku 回答 YES/NO 和理由 | 只记录，不拦 |

每个用例在新的浏览器上下文里跑，每一步截图，整个用例一份 Playwright trace。

**5e. 产出的文件【已有，seeds.log 0.17 新】**

```
~/.lingtai/runs/<project>/<runId>/verify/<n>/   # 留 30 天
  environment.log            # setup / start 的输出
  seeds.log                  # 【0.17 新】seed 执行了什么
  allure-results/
    <uuid>-result.json       # 一个用例一份
    <uuid>-attachment.png    # 每步截图
    <uuid>-attachment.zip    # trace
```

`<uuid>-result.json`（Allure 格式，节选；字段是 Allure 的，message 的措辞是示意）：

```json
{
  "name": "UC2: a transfer above the available balance is refused",
  "status": "failed",
  "statusDetails": { "message": "check: the available balance = 100 — read \"80\" from 'text \"可用余额 80\"'" },
  "steps": [
    { "name": "given: account —— 已登录用户，可用余额 100，另有 50 冻结", "status": "passed" },
    { "name": "do: open /transfer", "status": "passed" },
    { "name": "check: the error message contains \"余额不足\"", "status": "passed" },
    { "name": "check: the available balance = 100", "status": "failed" }
  ]
}
```

（这个例子里实现把冻结的 50 也算进了可用余额，转 120 时扣掉了 20——正是 Watch out 写的那个坑。）

**5f. 判定【已有】**

| 结果 | 走向 |
|---|---|
| 全部用例 passed | build 绿，进 review |
| 有 failed（`check:` 不成立或 `do:` 找不到元素） | 和单元测试红一样，**买一轮修复**：修复 agent 拿到失败的那一步、读到的值、截图，回到同一个工作树改代码，再跑一遍 build |
| seed 没生效 | **算红，买一轮修复**（12-06 定）：seed 在主分支上试过，分支上变的只有代码，多半是代码把登录、迁移这类东西改坏了。修复 agent 拿到 `seeds.log`，提示里写明 seed 改不了、要改的是代码；真是 seed 自己坏了，修复轮用完就停下等人 |
| 环境故障（`setup`/`start`/`ready`/`reset` 失败） | 交给人，不买修复轮 |
| 修复轮用完还红 | `spec`：停下等人；`brief`：照样落地，PR 上写"验收没过" |

### 第 6 步：review、落地、看结果【已有】

| | |
|---|---|
| review 拿到 | diff + 验收结果 + `look:` 的回答 |
| 任务页 | build 那一行显示每个用例的结果，点进去看截图和 trace |
| PR | 描述里带验收结果；`brief` 红着落地时单独一节"验收没过" |
| 花费 | 每次模型调用一条 `RunSpent`，`for: Acceptance`，在 `/report` 看 |

### 一张图

```
票 #42（Use cases）
  │ admit：贴 spec
  ▼
design ─ 设计 agent ──────────→ tickets/42/design.md
  ▼
implement ┬ 实现者（改不了用例文件和 seed）──→ 代码提交      ┐ 同时开始，
          └ 验收 agent ─ 读 SEED.md 开头 → 小模型检查（尽力，可跳过）→ tickets/42/cases.md ┘ 都完成才往下
                        （given: 写好 seed 名和提示词）
  ▼
build ─ lint/typecheck/test 绿
      └ verify: 起环境 → 每个用例：Haiku 按 SEED.md 跑命令造数据（沙箱里） → 核对生效 → do/check/look
                 → allure-results + seeds.log + environment.log
  ▼
绿 → review → 落地          红 → 修复者与验收 agent 都再跑 → 再 build          环境坏 → 人
```

## 来源

- [Playwright: test agents](https://playwright.dev/docs/test-agents)
- [Playwright CLI](https://playwright.dev/agent-cli/introduction)
- [Checkly: CLIs are more token-efficient than MCP. Or are they?](https://www.checklyhq.com/blog/mcp-vs-cli-token-efficiency/)
- [Building Playwright agents: lessons from the trenches](https://dev.to/ben_weese/building-playwright-agents-lessons-from-the-deep-trenches-3mk7)
- [Shortest (Antiwork)](https://raw.githubusercontent.com/antiwork/shortest/main/README.md)
- [Stagehand 源码（MIT）](https://github.com/browserbase/stagehand)
- [Stagehand v3 caching](https://docs.stagehand.dev/v3/best-practices/caching)
- [Stagehand: custom LLM clients](https://docs.stagehand.dev/examples/custom_llms)
- [Stagehand issue: AISdkClient vs LanguageModelV3](https://github.com/browserbase/stagehand/issues/1296)
- [Browserbase: generating scripts (Optimize)](https://docs.browserbase.com/platform/agents/generating-scripts)
- [ai-sdk-provider-claude-code](https://github.com/ben-vargas/ai-sdk-provider-claude-code)
- [Bug0 qa-agent](https://raw.githubusercontent.com/bug0inc/qa-agent/main/README.md)
- [AutoQA-Agent 源码（MIT）](https://github.com/terryso/AutoQA-Agent)
- [AutoQA-Agent: acceptance tests in Markdown, run with AI + Playwright](https://dev.to/terryso/autoqa-agent-write-acceptance-tests-in-markdown-run-them-with-ai-playwright-3c1k)
- [Maestro MCP](https://docs.maestro.dev/get-started/maestro-mcp)
- [Obscura](https://github.com/h4ckf0r0day/obscura)，以及它的 [Playwright 指南](https://github.com/h4ckf0r0day/obscura/blob/main/docs/Use-with-Playwright.md)
- [Slack Engineering: agentic testing in the E2E stack](https://slack.engineering/agentic-testing-where-agents-fit-in-the-e2e-testing-stack/)
- [QA Wolf: AI testing tools 2026](https://www.qawolf.com/blog/the-12-best-ai-testing-tools-in-2026)
- [WebTestPilot](https://arxiv.org/abs/2602.11724)
- [Grounding AI Agents in Contracts（Google Research）](https://research.google/pubs/grounding-ai-agents-in-contracts-an-empirical-evaluation-of-spec-driven-test-generation/)
- [Req2Test-Bench](https://arxiv.org/pdf/2610.36584)
- [Acceptance test generation with LLMs: an industrial case study](https://arxiv.org/pdf/2504.07244)
- [Claude Code: legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)
