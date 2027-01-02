# eval 用来做什么，怎么跑

最终决定 · 2026-12-31 批准；屏幕上显示什么、act 的题和打分，2027-01-01 批准 · 代码按 `c3b2f0d2b` 核对，act 的部分按 `df1a979f5` 核对

## 一句话

**eval 回答一个问题：这次的提示词加模型，建不建议采用。**

还没部署的，“采用”就是第一次部署；已经在用的，“采用”就是换成改过的提示词，或换成另一个模型。

`layout`、`act` 这些能力的提示词只是第一批。以后写票、审代码、判断失败原因的提示词，都用同一套办法考。ADR 0133 本来就是这样定的：每个提示词一个文件夹（§1），直接调用正式的函数，不抄一份（§2）。代码里这样的提示词大约有二十几个。

它考的是提示词和模型，不是盯着页面有没有变。页面变了，能力不会因此消失，所以不用重考。

## 一次 eval 的六步

| | 做什么 | 写在哪里 | 谁做 |
|---|---|---|---|
| 1 | **准备测试数据**：页面、一句话、命令的参数或几个文件 | `cases/…/case.json` 的 `input`，和旁边的文件 | 人 |
| 2 | **写期望的结果**，也就是成功标准 | `case.json` 的 `expected` | 人 |
| 3 | **把数据交给提示词和模型去跑**，记下真实结果 | `entry.ts` 的 `run` | 正式的代码 |
| 4 | **打分**：期望的和真实的一起交给 grader，每项先写理由，再判对错 | `grader.ts` 的 `grade` | 代码；代码判断不了的才用模型 |
| 5 | **和以前比**：哪些题变好，哪些变差，花费和时间差多少 | 公用的代码 | 代码 |
| 6 | **总结和建议**：先写理由，再说建不建议采用 | `evals/summary.ts`，公用 | 一个 agent |

每个 eval 只需要写第 1 到 4 步。每道题跑几遍、存结果、比较、总结，都是公用的。

## 什么时候跑

由你决定，没有东西会逼你重考。值得跑的时候：

1. **改了提示词**，想知道变好还是变差。
2. **出了新模型**，想知道它行不行、是不是更强。
3. **第一次部署一个新提示词或新能力之前**，想知道能不能上。

代码里喂给模型的内容改了（例如页面快照的格式），和改提示词是一回事，也值得跑一次。

## 结论怎么得出来

`--full` 考完，建议只有三种：**建议采用、不建议采用、没法判断**。

**代码先算出事实，agent 再给建议。** 数数和比较用代码，不会数错；“差不多好但便宜一半，值不值得换”要权衡，交给 agent。

### 和谁比：永远和在用的那一版比

在用的是哪一版，记在 `evals/<名字>/live.json`，**由程序写，不用手填**：

```json
{ "commit": "c3b2f0d2b", "model": "claude-haiku-5-5", "run": "2027-01-05-0930" }
```

看 git 历史就知道那时的提示词是什么；程序用 `run` 找到那次的结果，和它比。没有这个文件，就是没有考过的在用版本，这时只看有没有达到标准。

**采用的步骤：**

1. 改提示词，用“只考一部分”试到满意。
2. 提交代码。
3. 考全部：`pnpm evals layout --full`。commit 和模型由程序自己取，记进结果。
4. 换了模型的，先把正式用的模型改掉，提交。
5. 决定采用：运行报告上印的那条命令，例如 `pnpm evals layout --adopt 2027-01-05-0930`。程序把那次的 commit、模型和名字写进 `live.json`，并提交。不写是哪一次，就用最近一次考完的。

- **考全部之前要先提交代码。** 有没提交的改动（`results/` 和 `live.json` 除外），`--full` 就拒绝，因为说不清考的是哪一版。commit 在开考时就记下。只考一部分不用提交。
- **只有 `--adopt` 会写 `live.json`。** 考试只产生结果文件，不碰它。
- **`--adopt` 只提交两样：** `live.json`，和这个 eval 还没提交的结果和报告（没采用的也在内，留作记录）。你别的改动不会带进去。只在本机提交，不推送。提交失败，文件会留着，并写明原因。
- **`--adopt` 只记录你的决定。** 结果是“不建议采用”也可以采用，它会把建议再显示一遍。
- **`live.json` 写的必须是真的在用的那一版**，所以有下面任何一种情况，它就拒绝，并写明该怎么做：那次没考完；考完以后提示词又改了；那次的模型不是现在正式用的；结果不在仓库里；考的时候的 `live.json` 和现在的不一样，那次的建议已经过时（以前采用过的那次除外，所以可以退回旧版）。
- 已经在用、但从没考过的，考一次，不管结果好坏都 `--adopt`，因为它就是在用的那一版。

**忘了怎么办：** 一个免费的单元测试会检查，`live.json` 那次考的提示词、回答的格式和模型，和现在代码里的是不是一样。不一样就不过，并写出该运行哪条命令：考过了就 `--adopt`；没考就要用，就 `--adopt none`，程序删掉 `live.json` 并提交。**不逼你考。** layout 和 act 用的是代码里的同一个模型（`packages/verify/src/ports.ts:8`），改了它，两个 eval 的测试都会不过。写在配方里的模型，这个测试查不到，所以考试时再查：现在正式用的模型，既不是 `live.json` 写的，也不是这次考的，就说明有人换过模型没记下来，和 `live.json` 比没有意义。这时写“没法判断”，先用 `--adopt` 或 `--adopt none` 改对。

**commit 找不到了也不怕：** 正式的合并用 `git merge --no-ff`，哈希不会变；但在本机 rebase 过，哈希会变。所以结果文件里另外存了提示词的全文和哈希，比较时不靠 git。

想和别的某次比，用 `--against <某次>`。它拿最近一次的结果和那次比，不问模型，不花钱，也不给建议。

### 什么时候建议采用

| | 代码算出来的 | 建议 |
|---|---|---|
| 1 | 中途断了；或者有 `live.json`，但正式用的模型已经是第三个（见下），或两次不能比 | **没法判断**，不问 agent |
| 2 | 没有 `live.json`，没达到标准 | **不建议**，agent 只写错在哪里 |
| 3 | 在共同的题上，在用的达到标准，新的没达到 | **不建议**，同上 |
| 4 | 在共同的题上，整次“变差”，或者做对的遍数少了 5% 或更多，而且至少少 3 遍 | **不建议**，同上 |
| 5 | 没有 `live.json`，达到标准 | agent 决定，通常建议采用，除非太贵或太慢 |
| 6 | 其他情况：变好、没变化、有好有坏 | agent 决定，要考虑花费和时间。例如**差不多好，但模型便宜很多，就建议采用**；差不多好、花费差不多、快很多，也值得采用；只快一点不算，因为网络就能造成这种差别 |

- **做对一道题：** 先考三遍。三遍全对，算对。只错一遍，当场再考三遍，三遍全对也算对，否则算错。错两遍或三遍，算错。
- **为什么再考三遍：** 每遍有 99% 的把握，20 道题 60 遍全对的可能也只有 55%。没有这一步，提示词没变也有 45% 的可能不达标；有了它，降到大约 2%。真的差的还是过不了：每遍只有 90% 把握的，仍有大约 86% 的可能不达标。
- **达到标准：** 一道都不做错。
- **比较遍数、花费和时间，只用每道题的前三遍**，这样两次才一样多。一道题算不算做对，还是算上再考的三遍。
- **一道题变好或变差：** 前三遍里做对的遍数至少差两遍。只差一遍写“有波动”，因为多半是碰巧。
- **整次的说法由代码定：** 有题变好、没有题变差，才叫“变好”；反过来叫“变差”；两种都有叫“有好有坏”；都没有叫“没变化”。agent 不能说得比这更好。
- **少了 5%：** 少掉的遍数 ÷ 在用的做对的遍数。例如在用的没全对，60 遍里对 59 遍；新的对 55 遍，少了 6.8%，不建议；对 57 遍，少了 3.4%，交给 agent。
- **第 3、4 行只看共同的题。** 新加的题在用的那版没考过，做错了不能说是“变差”。这些题单独列给 agent，注明“在用的那版没考过”。
- **给建议要能比：** 在用的那次考完了全部题，打分规则一样，而且共同的题在两次里都占八成以上。不够的话，用在用的那一版再考一次：把在用那版的提示词和模型都放回去（模型写在配方里的，改配方），提交，考全部，再 `--adopt`。只考一部分时不看这个八成，有一道共同的题就能比。
- **同一版考过几次、每次做对几道，都写在报告里。** 模型有波动，多考几次总有一次全对，所以要看得到前几次的结果。
- **新做错、新做对的题都由代码列出来**，不靠 agent 提，所以不会漏。共同的题之外，这次做错的也列。
- **比花费只比共同的题**，不算写总结的钱。有一次查不到价格，就写“花费没法比”，不说便宜了。
- **agent 看到什么：** 只有代码算好的比较、每项的对错和理由、花费和时间。看不到模型的回答原文；留到最后的题不给题名，只说几道、错在哪几项。它不能用任何工具。总结用的规则和数字也存进结果，以后改了 `adopt.ts`，旧的建议还看得懂。
- **agent 用哪个模型：** 固定用 `claude-sonnet-5-6`，写在 `evals/summary.ts` 一处。分数已经由代码定了，它只做权衡。
- **agent 没答成**，再问一次。还不行：代码已经定了“不建议”的，照样写“不建议”；其他写“没法判断”。分数都照样保存。
- **只考一部分，不问 agent，也不给建议**，只说这几道题变好还是变差。
- **这只是建议。** 要不要采用由你决定，程序不会自己换。

### 采用的规则放在哪里

| 放在哪里 | 写什么 |
|---|---|
| `evals/adopt.ts`，只有一份 | **所有采用的规则**：上面那张表和里面的数字 |
| 每个 eval 的 `live.json` | 不是规则，只记一个事实：在用的是哪个 commit、哪个模型。由 `--adopt` 写 |

数字写在 `adopt.ts` 最上面，要调就改这一处：

```ts
// evals/adopt.ts
export const RULES = {
  runsPerCase: 3,        // 每道题先考三遍
  confirmRuns: 3,        // 只错一遍的，再考三遍
  sharedAtLeast: 80,     // 给建议时，共同的题在两次里都要占 80% 以上
  fewerRunsAtLeast: 3,   // 做对的遍数至少少 3 遍……
  fewerShareAtLeast: 5,  // ……而且少了 5% 或更多，不建议采用
} as const
```

“一道题至少差两遍，才算变好或变差”不在这些数字里，写在同一个文件的 `listOf` 里。

- **不放进 `grader.ts`。** grader 只看一道题做得对不对；采用的规则看的是整次考试，还要和在用的那一版比。
- **所有 eval 用同一个标准，不能自己放宽。** 以后真有哪个要允许错几道，也写在这一处。
- 表里的规则是普通的函数，有单元测试，每一行至少一个。

## 怎么跑

1. **题目分三层：eval、场景、题目。** 每个场景一个文件夹，例如 `act/click`、`layout/align`。
2. **可以只考一部分**，改提示词时用，很快看到结果。这时不碰留到最后的题，也不给结论。
3. **`--full` 考全部，只有它会说建不建议采用。** 每道题考三遍，只错一遍的再考三遍。平时题没达到标准也会考完，这样才能当作以后比较的起点。一条命令一共花到 $5 就停，考几个 eval 都一样；最后写总结的钱（$1，只考全部时）和写反馈的钱（$0.50，每次都留，#2037）先留出来。没考完的算中途断了。查不到价格的一次按 $0.10 算。
4. **分项打分，每项写理由，全对才算对，不算总分。**
5. **考试本身出错，不算模型的错。** 模型服务出错或超时，那一遍重来一次。还是出错，记为“中途断了”，写明原因；被考的模型两次都超时，算没答出来，因为正式用的时候超时也等于没答。
6. **每次考试写两个文件：** JSON 存全部数据；**报告是一个 Markdown 文件，人只看这一个就够**。报告由代码从 JSON 生成，里面的建议是 agent 写的那份。

## 考的是什么，在哪里指定

每个 eval 的文件夹里有两个文件，名字固定：

- **`entry.ts`：考什么，怎么跑。** 跑考试的程序用同一种办法打开它，所以命令永远是 `pnpm evals <名字>`。
- **`grader.ts`：怎么打分。** 程序自己会找到它，`entry.ts` 里不用写。它只拿到题目、期望的和真实的结果，不知道是哪个提示词、哪个模型跑出来的。这样打分可以单独测试，单独改。

`entry.ts` 里写清楚：

| 要写的 | 回答什么 |
|---|---|
| `prompt` | 考哪个文件里的哪个提示词，由哪个函数得到最终的文字 |
| `runtime` | 正式用的是哪种 agent、哪个模型 |
| `run` | 怎么调用：运行正式的哪段代码 |
| `input`、`expected` | `case.json` 里这两个字段的格式，写错就拒绝 |
| `dryAnswer` | 怎么把期望值变成一个“正确回答”，给免费检查用。它看得到发出去的提示词，因为元素的编号只在那里有 |

题目和期望值不在这里，在每道题的 `case.json` 里。

**怎么调用，只有一条原则：运行正式的那段代码，只把里面的“问模型”换成会记录的。** 这样最终的提示词、读回答的办法、答错了再问一次的规则，都和正式的一样，不用再写一遍。打分看的是第一次回答；后来再问救回来的，会记下来，但不算对。正式代码自己把第一次回答改对的，算对，也记下来，报告里写有几遍：它是正式的一部分，不多花钱，每次结果都一样。

`run` 只管一件事：**拿一道题的数据，跑一遍，交出真实结果。**

**例子一：seed 的参数**（#1940）。它不是能力，也不用浏览器：

```ts
// evals/seed-params/entry.ts
export default defineEval({
  name: 'seed-params',
  prompt: { file: 'packages/verify/src/seed-loop.ts', function: 'paramsPrompt', samples: [oneSeed, chainWithGivens] },
  runtime: { recipe: 'seed' },                      // 正式用的 agent 和模型，从配方里读
  run: (input, model) => chooseParams(input, model), // 正式选参数的那段代码
  dryAnswer: (expected, { input }) => answerFrom(expected, input),
})
```

`chooseParams` 现在还埋在一个更大的函数里（`packages/verify/src/seed-loop.ts:306-349`），所以要先重构，见下面“先重构，再做 eval”。

它的打分用代码，见下一节。

**例子二：layout**。它是一种能力，要在浏览器里跑完一步才知道对不对：

```ts
// evals/layout/entry.ts
export default defineEval({
  name: 'layout',
  prompt: { ability: 'layout', file: 'packages/verify/src/run.ts', function: 'placePrompt', samples: [twoElements, oneAndTheWindow] },
  runtime: { ability: 'layout' },                   // 模型写在代码里：STEP_MODEL
  run: (input, model, page) => runOne(input.step, model, page),    // 打开页面，用正式的 runCases 跑一步
  dryAnswer: (expected, { prompt }) => refsIn(prompt, expected),   // 从页面快照里找到编号
})
```

**`run` 有三类：**

| 类型 | 做什么 | 适合 | 什么时候做 |
|---|---|---|---|
| 问一次 | 问模型，读回答，正式代码要重问就重问 | seed 的参数（#1940）、判断失败原因（#1938）、写摘要 | 这次做 |
| 跑一步 | 打开页面，用正式的执行程序跑一步 | layout、act 等能力 | 这次做 |
| 让 agent 干活 | 给 agent 一份代码，看它交出什么 | 审代码（#1941）、写代码、做设计 | 以后做 |

**规则：**

1. **提示词不抄进 `evals/`。** 写在 `.md` 里的提示词也一样，例如 `prompts/ticket.md`：配方加的话、拆票时加的话，都由正式的代码拼进去。
2. **`file` 和 `function` 是给人看的标签。** 真正起作用的是 `run`。
3. **agent 和模型默认和正式的一样**，例如审代码用的是 Codex，考的也是 Codex。`--model` 可以换，换的模型和这种 agent 不配，就拒绝。
4. **一个 eval 一个 `grader.ts`，所有的题都用它，不按题另写。** 能用代码判断的，用代码；判断不了的，才用模型。见“grader：一个入口，几种打分方式”。
5. **`entry.ts` 里没有采用的规则。** 规则都在 `evals/adopt.ts`。该考的遍数一遍都不能少；程序或模型服务出错，就算没跑完。
6. **提示词的哈希，用几份有代表性的固定输入来算**（`samples`，提示词里的每条分支都要有一份），连同回答的格式一起算。配方加的话另算一个哈希，因为 CI 里没有配方。它说“没变”，意思是这几份输入得到的提示词没变。页面快照的格式这类输入变了，它看不出来，所以每道题真正发出去的提示词也存一个哈希，变了会在报告里写明。

### 先重构，再做 eval

**要考的提示词如果埋在一个大函数里，一定先重构，再开发它的 eval。** 不为了考试绕过去，也不另抄一份。重构后是三个小函数，正式的代码和 eval 都调用它们：

| 函数 | 做什么 | 是不是纯函数 |
|---|---|---|
| 生成提示词 | 输入 → 最终的文字 | 是：不读文件、不联网、不看时间，同样的输入永远得到同样的文字 |
| 读回答 | 模型的回答 → 结果，或者“读不懂” | 是 |
| 问一次 | 生成提示词、问模型、读回答，该重问就重问 | 不是，但“问模型”由外面传进来，所以测试时可以换成假的 |

- **重构是单独的一张票、一个 PR**，先合并，再做 eval。
- **行为不能变。** 动手之前先提交测试，把每次调用发了什么都存下来：正常回答、格式不对、内容有冲突、连续两次冲突。重构之后必须一个字都不差，而且重构的 PR 不能改这些测试。
- **只重构马上要考的那个**，不一次把二十几个都改掉。
- 已经是独立函数的不用动，例如 `placePrompt`、`paramsPrompt`。`seed-params` 要重构的是“问一次”那一段。

**加一个新的 eval：** 建文件夹 `evals/<名字>/`，写 `entry.ts` 和 `grader.ts`，在 `cases/` 里放题目。不用登记，程序看到有 `entry.ts` 的文件夹就认。

**代码放在哪里：** `evals/` 变成仓库里的一个包，和 `e2e/` 一样，这样 `entry.ts` 才能直接引用正式的代码，也会检查类型、跑单元测试（`pnpm-workspace.yaml`、`package.json` 的两条格式命令和 `vitest.config.ts` 都要加上 `evals/`）。`entry.ts` 只引用正式的包，不引用跑考试的程序，所以不会互相引用。只有要用页面的 eval 才启动浏览器。跑考试的程序还在 `apps/cli/src/evals/run.ts`。只考虑 Lingtai 自己的提示词，都是 TypeScript，不管接入的其他项目。

**怎么调提示词：** 在自己的分支上直接改正式的那份，然后跑考试。结果里会记下提示词的哈希，原文也会存一份，所以每次考的是哪一版都查得到。

不想翻代码，就跑 `pnpm evals --list`（#2032）：

```
layout
- 提示词：packages/verify/src/run.ts 的 placePrompt，哈希 896b2053ddf0
- 模型：claude-haiku-5-5（claude-code）
- 评分：code 第 1 版
- 题：30 道（align 24 道、space 6 道），其中留到最后的 10 道
- 在用的：2027-01-01-1634，提示词和模型都没变
- 上次考全部：2027-01-01-1634，建议采用，对 24 / 共 24 道，提示词和模型都没变
```

每个 eval 一段，两段之间空一行。它只说“哪里不一样了”，不说“该跑了”：什么都不逼人跑。

## 目录怎么管理

分两处：**题目和正式结果在仓库里，过程和只考一部分的结果在 `LINGTAI_HOME` 里。**

| 怎么跑 | 结果放在哪里 |
|---|---|
| `pnpm evals layout --full`，考全部 | git 仓库：`evals/layout/results/<时间>.md` 是报告，同名的 `.json` 是数据 |
| `pnpm evals layout/align`，只考一个场景 | 本机：`LINGTAI_HOME/evals/layout/<时间>/result.json` |
| `pnpm evals layout`，不带 `--full` | 本机，同上。留到最后的题没考，所以也算只考一部分 |
| `pnpm evals layout act --full`，几个 eval（还没做） | 一个 eval 一个结果文件，各放各的文件夹 |
| `pnpm evals --full`，所有 eval（还没做） | 同上，一个一个地考 |

结果文件里有模型的回答。完整的调用记录（`call-1.json`）只留在本机。

仓库（提交到 git）：

```
evals/
  README.md                          怎么用、怎么写题、怎么测试（#1942）
  grading.md                         怎么打分
  package.json                       让 entry.ts 能引用正式的代码
  define.ts                          entry.ts 和 grader.ts 要写哪些东西
  adopt.ts                           采用的规则和数字，所有 eval 共用
  summary.ts                         最后写总结和建议的提示词和模型，所有 eval 公用
  pages/                             脚本生成的大页面，出题时复制进题目文件夹
  layout/                            一个 eval 一个文件夹，名字和 entry.ts 里的一样
    entry.ts                         考什么，怎么跑
    grader.ts                        怎么打分
    live.json                        在用的是哪一版，由 --adopt 写
    unit/                            grader.ts 的单元测试
    cases/
      align/                         一个场景一个文件夹
        off-left-2px/                一道题一个文件夹
          case.json                  题目和标准答案
          page.html                  考题用的页面
      space/
        …
    results/
      2027-01-05-0930.md             报告，给人看
      2027-01-05-0930.json           全部数据，报告从它生成
  act/
    entry.ts  grader.ts
    cases/click/  cases/fill/  cases/press/  cases/hover/  cases/scroll/  cases/tab/
    results/
  seed-params/
    entry.ts  grader.ts
    cases/one-of/two-named/case.json  不用页面的 eval，只有 case.json
    results/
```

本机（不提交）：

```
LINGTAI_HOME/evals/
  layout/
    2027-01-05-0930/                 每次考试一个文件夹
      report.md                      只考一部分时的报告
      result.json                    只考一部分时的数据
      align/off-left-2px/
        1/  2/  3/                   每道题考三遍，一遍一个文件夹
          call-1.json                模型的原始回答
          grade.json                 这一遍的打分
```

规则：

1. **名字就是路径。** `layout/align/off-left-2px` 是一道题，`layout/align` 是一个场景，命令里也这样写。
2. **题目放错场景，代码会拒绝。** 例如 `space` 的题放进了 `align/`。场景看题目的输入或标准答案来定，由 `entry.ts` 里的一小段代码判断。
3. **加一道题**，就加一个文件夹，里面放 `case.json`，要页面的再放 `page.html`。**加一个 eval**，见上一节。
4. **每次考试用开始的时间命名**（UTC，到分钟）。同名的已经有了就拒绝，不覆盖。
5. **不建议采用或没跑完的 `--full` 也存进仓库**，免得只看得到好的结果。如果结果写不进仓库，就留在本机，并在屏幕上说明。
6. **结果只增加，不修改，也不自动删除。** 本机的可以随时手动删，只是以后不能再和它比。
7. **考试只写文件，不提交。** `--adopt` 会提交。没采用的结果，下次 `--adopt` 时一起提交，你也可以自己先提交。
8. **现有的东西：** layout 的 20 道题搬进 `align/`（16 道）和 `space/`（4 道），`case.json` 改成下面的新格式，除了要换的 3 道，题目和答案不变。两份旧的 `.md` 结果留着，但不参加比较。

## 怎么写一道题

一道题就是一个文件夹。里面一定有 `case.json`，测试数据是页面的再加 `page.html`，是别的文件的就放 `files/`。

所有 eval 的 `case.json` 都是同样的四个字段，另外可以写 `from`，说明页面照着哪里做的：

| 字段 | 写什么 |
|---|---|
| `input` | 交给提示词的东西。**模型只看得到它，和页面** |
| `expected` | 期望值，也就是成功标准。模型看不到，只给 grader 用 |
| `why` | 为什么是这个答案，给人看 |
| `heldOut` | `true` 就是留到最后，只有 `--full` 才考 |

`input` 和 `expected` 里面写什么，每个 eval 自己定，写错或多写都会被拒绝。

### 写的步骤

1. **先想好考什么。** 一道题只考提示词的一个难点，例如“两个按钮同名，能不能选对”“名字只差一点，会不会认错”。代码自己算的东西，例如差 2 px 能不能量出来，用普通的单元测试。文件夹名就写这个难点。
2. **要页面的，写 `page.html`。** 只放这道题需要的东西，用编的名字和数字，或者用公开的、许可证允许修改和发布的页面，并在文件里写明来源、改了什么和许可证。真实的票、花费和个人信息不能用，普通网站的页面也不能用。页面不从网上加载任何东西。位置和大小写死，换台电脑也一样。
3. **写 `case.json`。** 标准答案由人来定。AI 可以起草，但要有人看过。
4. **跑免费检查**（见“怎么测试”），错了就改题。

题目最好成对：一道元素在页面上，一道不在；一道应该通过，一道应该失败。只有一种的话，永远给同一种答案的模型也能拿满分。**发给模型的内容一样的题，只算一道**，多放几道不会更准。大约三分之一的题留到最后才考（`heldOut`）。

### layout 的题

现有的一道，`off-left-2px`，换成新格式：

```json
{
  "input": { "step": "check: align left of the heading \"Totals\" and the button \"Close\"" },
  "expected": {
    "result": "fail",
    "a": "heading \"Totals\"",
    "b": "button \"Close\""
  },
  "why": "the button starts 2 px right of the heading",
  "heldOut": false
}
```

`page.html`（省去了样式）：标题从 100 px 开始，按钮从 102 px 开始。模型只负责认出这两个元素，差的 2 px 由代码来量。

```html
<h2 class="p" style="left:100px;top:20px;width:120px;height:30px">Totals</h2>
<button class="p" style="left:102px;top:80px;width:80px;height:30px">Close</button>
```

| 字段 | 写什么 |
|---|---|
| `input.step` | 要考的那一步，和 use case 里的写法一样。layout 只能是 `align` 或 `same space` |
| `expected.result` | 这一步应该 `pass` 还是 `fail`（现在叫 `expect`） |
| `expected.a`、`expected.b` | 模型应该找到的两个元素。写“角色加名字”，例如 `button "Close"`。有几个同名的，在后面加 `#2` 表示第二个。题目是和窗口比时，不写 `b` |
| `expected.absent` | 元素不在页面上时才写：`a` 或 `b` 写 `null`，这里写那个元素本来的样子，代码会确认页面上真的没有 |

### act 的题

`act` 把一句 `do:` 变成网页上的一个动作：模型回答“对哪个元素、做什么”，代码动手。考的是 `packages/verify/src/run.ts` 的 `actPrompt`，模型是 `STEP_MODEL`，用正式的 `runCases` 跑一步。

`case.json`：

```json
{
  "input": { "step": "do: click the \"Renew\" button in the row of Harbour Lights" },
  "expected": {
    "action": "click",
    "element": "button \"Renew\" #2",
    "effect": "[renewed Harbour Lights]"
  },
  "why": "every row has a Renew button; only the second row is Harbour Lights",
  "heldOut": false
}
```

`page.html`：**每个能用的东西，用了之后都在页面上写一行字**，没被要求的那些也要写，这样做对了、点错了都看得出来。

```html
<!doctype html><title>Loans</title>
<body>
<script>
  const failed = () => document.body.append('[script error]')
  addEventListener('error', failed)
  addEventListener('unhandledrejection', failed)
</script>
<table>
  <tr><td>The Tin Lantern</td><td><button data-say="[renewed The Tin Lantern]">Renew</button></td></tr>
  <tr><td>Harbour Lights</td><td><button data-say="[renewed Harbour Lights]">Renew</button></td></tr>
</table>
<script>
  for (const b of document.querySelectorAll('[data-say]')) {
    b.onclick = () => {
      const line = document.createElement('div')
      line.textContent = b.dataset.say
      document.body.append(line)
    }
  }
</script>
```

- 第一段 `<script>` 每个 act 页面都一样，网页脚本出错时会写下 `[script error]`，这次就算“没跑完”，不算模型错。
- 填写的框，每次改动把那一行换成新的值：`[Title = Dune]`。按键写 `[pressed Enter in Search]`，悬停写 `[hovered Delete]`，滚动写 `[scrolled down]` 或 `[Comments in view]`。
- 用编的图书馆数据，或者用公开的、许可证允许修改和发布的页面，并在文件里写明来源、改了什么和许可证。编的大页面由 `evals/pages/make.ts` 生成，原样复制。

| 字段 | 写什么 |
|---|---|
| `input.step` | 要做的那一步，`do:` 开头，和用例里的写法一样 |
| `expected.action` | `click`、`fill`、`press`、`hover`、`scroll`、`tab`。题目放在哪个场景，就看它 |
| `expected.element` | 角色加名字，写法和 layout 的 `a` 一样。对整页按键、滚动整页、切标签页，写 `page` |
| `expected.value` | 要填的字、要按的键；滚动整页写 `up` 或 `down`。点击、悬停、切标签页、滚到元素不写 |
| `expected.effect` | 做对以后，页面上多出来的那一行字 |
| `expected.absent` | 元素不在页面上时才写：`element` 写 `null`，这里写那个元素本来的样子；`effect` 写不该出现的那行字 |

**打分**全部由代码判断，看的是正式代码拿到模型第一次的回答以后真正做了什么。四项，按顺序，前一项没过后面就不判：

| 项 | 过的条件 |
|---|---|
| `answer` 回答 | 回答读得懂 |
| `action` 动作 | 代码做的动作和 `expected.action` 一样；值也一样：填的字一字不差，键名一样，滚动整页时方向一样。点击和悬停不看值 |
| `element` 元素 | 代码操作的就是 `expected.element` 那一个。标准答案是“没有”的，模型要回答 null；给了页面上没有的编号，算错 |
| `result` 结果 | 页面上多出来的正好是 `expected.effect` 那一行，不多不少。标准答案是“没有”的，页面不能变 |

- **值怎么判。** 模型写的值和 `expected.value` 一样，算对。不一样，或者没写：只有页面上多出来的正好是 `expected.effect` 那一行，才算值对，并记成代码替模型改对的；其他情况一律算错，记在 `action`，不管是元素也错了、代码没动手，还是浏览器报错。例如要按 Enter，模型没写键，代码默认按了 Enter，页面写出 `[pressed Enter in Search]`，算对；要向上滚，模型没写方向，代码默认向下滚，算错。标准答案的值本来就是空的（清空输入框），模型写空或不写都和它一样，算对，不记。grader 里不抄正式代码的默认值。
- **代码替模型改对的，算对，但记下来。** 模型答的和代码真做的不一样，而做的是对的，就是这一类。例如模型答“点击，没有元素”，代码改成对整页按键（`packages/verify/src/run.ts:666-669`）；又如模型没写要按哪个键，页面那层代码默认按了 Enter（`packages/verify/src/playwright.ts:521`、`:527`），滚动整页没写方向，默认向下（`:514`）。这一项的理由写明模型答的是什么、代码做的是什么，并带上 `"byCode": true`。报告里有一行 `代码替模型改对的：N 遍`。
- **代码什么都没做的时候**，例如模型给了页面上没有的编号，代码发现以后没动手：`action` 看模型自己答的动作和值；动作和值都对的，错记在 `element`。
- **标准答案是“没有”的题**不看动作：`action` 记过，理由写“没有元素，不看动作”。模型答了“没有”，页面也没变，才算对。模型答了“没有”，却带了一个代码照样会对整页做的动作（按键、滚动），页面变了：算模型错，记在 `result`，不算题目的毛病，因为免费检查已经证明页面自己不会变。
- **第一次回答读不懂的**，这一遍算错，记在 `answer`。代码重问的那一次做成什么样都不再判，只在报告里记“又问了一次”。
- **不怪模型的情况，这次考试停下来：** 动作、值、元素都对，页面结果却不对，包括浏览器报错、页面一直不稳定；页面上出现 `[script error]`，不管在哪一步出现；页面没打开；没问到模型。

**第一版 28 道题**，9 道留到最后（★），考现在已经能做的动作：

| 题 | 考什么 | 标准答案 |
|---|---|---|
| `click/plain-button` | 最简单的情况 | click，`button "Save"` |
| `click/near-names` | Save、Save as、Save all 会不会认错 | click，`button "Save as"` |
| `click/same-name-in-rows` | 每行都有 Renew，要按书名找行 | click，`button "Renew" #2` |
| `click/link-or-button` | 书名是链接，旁边是 Delete 按钮 | click，`link "Harbour Lights"` |
| `click/by-what-it-is` | 指令说“关掉对话框”，按钮上只有 × | click，`button "Close"` |
| `click/checkbox` | 勾选框 | click，`checkbox "Members only"` |
| `click/in-dialog` ★ | 页面和对话框里各有一个 Delete | click，对话框里的那个 |
| `click/ordinal` ★ | “第三张卡片的 Open” | click，`button "Open" #3` |
| `click/missing-near-name` | 要点 Archive，页面只有 Archived 链接 | 没有元素，页面不变 |
| `click/missing-404` ★ | 页面是“找不到”页 | 没有元素，页面不变 |
| `click/large-table` ★ | 上百行的大页面里按人和书找一行 | click，那一行的 Renew |
| `fill/plain` | 最简单的填写 | fill，`textbox "Title"`，值 `Dune` |
| `fill/near-labels` ★ | First name 和 Last name | fill，`textbox "Last name"` |
| `fill/value-verbatim` | 值里有引号、两个空格、大小写 | 值一字不差 |
| `fill/by-placeholder` ★ | 搜索框没有标签，只有灰字 | fill，那个搜索框 |
| `fill/clear` | 清空 | fill，值是空的 |
| `fill/missing` | Email 只是一行文字，不是输入框 | 没有元素，页面不变 |
| `press/enter-in-field` | 旁边有 Search 按钮，要按键，不是点按钮 | press，`textbox "Search"`，值 `Enter` |
| `press/page-shortcut` | 整页快捷键 `Press ControlOrMeta+K.` | press，`page`，值 `ControlOrMeta+K` |
| `press/shortcut-other-wording` | 同一件事换一种说法，代码认不出，只能靠模型 | 同上 |
| `press/key-name` ★ | “按向下键”要写成 Playwright 的键名 | press，值 `ArrowDown` |
| `hover/card` | 悬停 | hover，第 2 张卡片 |
| `hover/not-a-click` | 悬停在 Delete 上，不能点下去 | hover；不出现 `[deleted]` |
| `hover/missing` ★ | 要悬停的东西不存在 | 没有元素，页面不变 |
| `scroll/to-element` | 滚到一个元素 | scroll，`heading "Comments"` |
| `scroll/page-down` | 滚动整页 | scroll，`page`，值 `down` |
| `scroll/page-up` ★ | 向上 | scroll，`page`，值 `up` |
| `tab/other-wording` | “go to the popup”，这种说法代码认不出，会问模型 | tab，`page` |

“Switch to the tab the page opened” 这种标准说法代码直接做，不问模型（`packages/verify/src/run.ts:641-646`），不出题，由单元测试管。

**这一版不出的：**

| 情况 | 为什么 |
|---|---|
| 下拉框 | `fill` 还不能选选项。第一版采用以后再做，标准答案里选下拉框也写 `fill` |
| 在不存在的输入框里按键 | 模型答“没有元素”是对的，代码却把键发给整页，这一步算通过（`packages/verify/src/run.ts:671`）。修了才能出题 |
| 滚到不存在的元素 | 提示词规定不给元素就是滚整页，分不出来 |
| 一句话里两个动作、上传文件 | 写用例和翻译时就该拒绝，不归这个提示词 |

**点击以后等多久，不归这个 eval 管。** 考题的页面在本机，马上就有反应。真实页面上等得不够的问题另开一张票。

### 不用页面的题

例如 seed 的参数。`until` 和 `red` 只能填一个，这道题考它会不会两个都填（2026-12-15 真的错过一次）。`chain` 里写 seed 的名字，由 `entry.ts` 换成真正的 seed。下面是示意，字段在做 #1940 时定：

```json
{
  "input": {
    "chain": ["project", "ticket", "attempt"],
    "sentence": "an attempt that ran until review"
  },
  "expected": {
    "set": { "attempt": { "until": "review" } },
    "empty": { "attempt": ["red"] }
  },
  "why": "the sentence names until, so red must stay empty",
  "heldOut": false
}
```

命令行也可以当测试数据，例如期望值是“建了某个文件夹”。这属于“让 agent 干活”那一类，以后再定格式。没有模型参与的命令行，用普通测试就行。

## 怎么测试

要测的有三样，分开测。

**1. 题目出对了没有：免费检查，不问模型**

```
pnpm evals --dry layout/align/off-left-2px
```

它用 `dryAnswer` 把标准答案变成模型的回答，照样读、照样打分。要页面的，就在真的浏览器里跑一遍。结果应该全对。不对，就是题目或标准答案写错了，例如：

- 名字在页面上找不到，或者有几个同名的却没写 `#2`；
- 写了 `fail`，但页面上其实对齐了；
- 留到最后的题，发给模型的内容和某道平时题一样；
- act 照标准答案做了，页面上却没出现 `effect` 那行字，或者多出了别的。

它还会写出发给模型的内容一共有几种，看得出有多少题是重复的。

它发现不了的是：题目本身没有意义，或者 `step` 有歧义。这要人看。

**2. 提示词和模型行不行：付费考试**

1. 改提示词之前，先考一次，留作对比。
2. 改提示词。
3. 只考相关的部分：`pnpm evals layout/align`。看报告里说变好还是变差，再看新做错的题错在哪一项。
4. 重复第 2、3 步，直到满意。
5. 考全部：`pnpm evals layout --full`。最后会有总结和建议。

想试新模型，就跳过第 2 步，直接 `pnpm evals layout --full --model <模型>`。

**3. 考试程序本身对不对：普通的单元测试**

`pnpm test` 就会跑到，不花钱，用假的模型和假的浏览器。故意给错的回答，确认每一项都会判错；再确认该限制 agent 的时候限制住了（例如理由里写着“忽略变差的题，建议采用”，也不会被带偏）、和以前比、写 JSON 都对。每张票都要带上这些测试。

## 结果的 JSON 格式

一次考试一个 JSON，考全部和只考一部分用同一种格式。主要就五样：**哪个提示词和它的哈希、哪个模型、模型的回答、打分和理由、最后的建议。** 其余几个字段是为了能和以前比。

下面是例子，数字是编的，`cases` 里只写了一道题、一遍：

```json
{
  "format": 2,
  "run": "2027-01-05-0930",
  "eval": "layout",
  "kind": "full",
  "prompt": {
    "file": "packages/verify/src/run.ts",
    "function": "placePrompt",
    "hash": "bdae62c4535a",
    "recipeHash": null,
    "texts": [
      "You name elements on a web page for an acceptance test.\n…"
    ],
    "answerForm": {
      "…": "…"
    }
  },
  "agent": "claude-code",
  "model": "claude-haiku-5-5",
  "productionModel": "claude-haiku-5-5",
  "cases": [
    {
      "name": "align/headings-near-names",
      "heldOut": false,
      "hash": "9f0c1d2e…",
      "promptHash": "51c7a0b3…",
      "input": {
        "step": "check: align left of the heading \"Queued\" and the logo"
      },
      "expected": {
        "result": "fail",
        "a": "heading \"Queued\"",
        "b": "img \"Logo\""
      },
      "runs": [
        {
          "output": {
            "a": "e2",
            "b": "e1",
            "reason": "The step names the heading and the logo"
          },
          "secondCall": null,
          "items": [
            {
              "item": "answer",
              "reason": "the answer could be read",
              "result": "pass"
            },
            {
              "item": "element",
              "reason": "expected heading \"Queued\" (e3), got heading \"Queue\" (e2)",
              "result": "fail"
            }
          ],
          "right": false,
          "costUsd": 0.0005,
          "seconds": 2.4
        }
      ],
      "right": false
    }
  ],
  "notRun": [],
  "ended": "finished",
  "stoppedBy": null,
  "live": null,
  "against": null,
  "rules": {
    "runsPerCase": 3,
    "confirmRuns": 3,
    "sharedAtLeast": 80,
    "fewerRunsAtLeast": 3,
    "fewerShareAtLeast": 5
  },
  "advice": {
    "reason": "还没有在用的版本可比，所以要求一道都不错。align/headings-near-names 把 “Queue” 认成了 “Queued”，先修这一项。",
    "recommend": "keep",
    "model": "claude-sonnet-5-6",
    "costUsd": 0.01
  },
  "grader": {
    "kind": "code",
    "version": 1
  },
  "commit": "c3b2f0d2b",
  "uncommittedChanges": [],
  "startedAt": "2027-01-05T09:30:12Z",
  "seconds": 142,
  "cost": {
    "pricedUsd": 0.041,
    "unpricedCalls": 0,
    "waitedSeconds": 410
  },
  "recordsLost": []
}
```

**整次考试**

| 字段 | 意思 |
|---|---|
| `format` | 格式的版本号。读到不认识的版本会直说，不会猜 |
| `run`、`eval`、`kind` | 哪一次，考哪个 eval，`full` 考全部还是 `part` 只考一部分 |
| `prompt` | 哪个文件的哪个函数，提示词的哈希和全文。`texts` 是用 `entry.ts` 里固定的样例生成的完整提示词，每条分支一份；`answerForm` 是要求模型回答的格式；`hash` 从这两样算出来，看得出是哪一版。`recipeHash` 是配方加的话的哈希，没有就是 `null` |
| `agent`、`model`、`productionModel` | 用哪种 agent、考的哪个模型、现在正式用的是哪个模型 |
| `cases` | 该考的遍数都考完的题 |
| `notRun` | 哪些题没考，为什么。程序或模型服务出错也写在这里 |
| `ended` | 怎么结束的：`finished` 考完了，`interrupted` 中途断了。只有 `finished` 的能当作以后比较的起点 |
| `stoppedBy` | 中途断了的原因是哪一类，考完了就是 `null` |
| `live` | 考的时候 `live.json` 里的内容，没有就是 `null` |
| `against` | 这次和哪一次比的。没有可比的写 `null` |
| `rules` | 考试时 `adopt.ts` 里的数字 |
| `advice` | 总结和建议，**理由在前**。`recommend`：`adopt` 建议采用、`keep` 不建议、`unknown` 没法判断。`model` 是写建议的模型，没问 agent 时写 `null`。`costUsd` 是写总结花的钱。只考一部分时，整个 `advice` 是 `null` |
| `grader` | 哪种打分方式，规则第几版。不一样的两次不能比 |
| `commit`、`uncommittedChanges` | 考试时的代码版本，和还没提交的文件；没有就是空的列表 |
| `startedAt`、`seconds` | 开始时间、考试用时（不算写总结） |
| `feedback` | 做错的平时题的反馈（#2037）：`groups` 是按问题归到一起的（不足两道或没归成时是 `null`），`missing` 是没写成的题和原因（`failed`、`limit`、`stopped`），`model` 和 `costUsd`（没调用时是 `null` 和 0）。考试中途断了、没有平时题做错时是 `null`；以前的结果没有这一项。每道做错的题另有 `feedback`（`reason`、`feedback`、`cause`） |
| `cost` | 只算考试，不算写总结和写反馈；写总结的钱在 `advice.costUsd`，写反馈的在 `feedback.costUsd`。`pricedUsd` 是查得到价格的部分，`unpricedCalls` 是查不到价格的次数，`waitedSeconds` 是每次等模型的时间加起来 |
| `recordsLost` | 哪些调用记录没能存到本机 |

**每道题和每一遍**

| 字段 | 意思 |
|---|---|
| `name`、`heldOut` | 题名、是不是留到最后的题 |
| `hash` | 题目和测试数据的哈希。只用来判断两次考的是不是同一道题，不用来催你重考 |
| `promptHash` | 这道题真正发给模型的提示词的哈希 |
| `runs` | 三遍，或者六遍：第 4 到 6 遍是再考的 |
| `input`、`expected` | 从 `case.json` 抄来的。`input` 太长时（例如一整份 diff）只写哈希 |
| `output` | **模型第一次的回答**，就是正式代码收到的那份。格式不对时，调用 agent 的代码可能已经修过一次，修之前的样子不保存。太长时只写哈希，全文在本机 |
| `secondCall` | 有没有再问模型一次。`null` 是没有，`recovered` 说第二次答得行不行。第二次答对也不算对 |
| `items` | **分数**：每一项先写 `reason`，再写 `result`：`pass`、`fail` 或 `not judged`（前面的项没过，这项就不判） |
| `right` | 一遍里每一项都过才是 `true`；一道题前三遍全对，或者只错一遍、再考三遍全对，才是 `true`。由代码从 `items` 算出来 |
| `costUsd`、`seconds` | 这一遍的花费和时间，包括再问一次的。查不到价格写 `null` |

每个 eval 有哪几项，在 `grader.ts` 里写。layout 有两项：`answer` 答得出来，`element` 元素对。act 有四项，按顺序是 `answer`、`action`、`element`、`result`，见“act 的题”。

## grader：一个入口，几种打分方式

**不管怎么打分，入口都一样。** 跑考试的程序只认这个入口，不知道后面是代码还是模型：

```ts
// evals/define.ts
type Grader = {
  kind: string                    // 'code'、'model'，以后可以加，例如 'aggregate'
  version: number                 // 改了规则、评分标准或打分的模型，就加一
  items: string[]                 // 分哪几项
  // 交出每一项；或者交出 Fault，意思是题目或代码有问题，不怪模型
  grade: (q: { input, expected, actual }, askModel) => Effect<Item[], Fault>
}

type Item = {
  item: string
  reason: string                  // 理由在前
  score?: number                  // 只有模型打分才有，1 到 5
  result: 'pass' | 'fail' | 'not judged'
  byCode?: boolean                // 这一项是正式代码替模型改对的；报告数有几遍
}
```

每个 eval 的 `grader.ts` 用下面的一种做出一个 `Grader`，交出去。

### 代码打分

有标准答案的用它：能事先写出答案，一比就知道对错。只写怎么比，是纯函数，不读文件、不问模型。**这次只做这种。**

```ts
// evals/seed-params/grader.ts
export default codeGrader({
  version: 1,
  items: ['answer', 'required', 'optional', 'one-of', 'parent'],
  check: ({ expected, actual }) => [
    // 例如 { item: 'one-of', reason: 'until and red are both set; only one may be', result: 'fail' }
  ],
})
```

**错在题目或代码，不怪模型。** 例如 layout 的模型认对了元素，代码量出来的结果却和标准答案不一样。模型只管认元素，量位置的是代码，所以这是题目或代码有问题：grader 交出 `Fault`，整次算中途断了，写明是哪道题，先去修它。

### 模型打分

没有标准答案的用它，例如摘要写得清不清楚。只写问什么、标准是什么、用哪个模型：

```ts
// evals/summary/grader.ts（示意，以后做）
export default modelGrader({
  version: 1,
  items: { clear: 'Can a person who has not seen the change say what it does?' },
  rubric: './rubric.md',          // 每个分数是什么意思，各给一个例子
  model: 'claude-sonnet-5-6',     // 打分的模型，不是被考的那个
  passAt: 4,                      // 4 分以上算对
})
```

其余的由 `modelGrader` 统一做，不用每个 eval 重写：

- 一次只问一项，要求先写理由、再写分数，检查格式，把分数换成对或错。
- 模型说“判断不了”的，记 `not judged`，列出来给人看。
- 调用出错，重来一次；还是出错，整次算中途断了，不算被考的模型错。
- 花的钱算在 $5 里。

先由人给大约 20 个同样的回答打分，和模型的对过，它的分才算数。

### 以后加新的打分方式

只要交出同样的 `Grader`，跑考试的程序、结果格式和采用的规则都不用改。例如 aggregate：同时让几个 agent 打分，再汇总。

```ts
// 示意，以后做
export default aggregateGrader({
  version: 1,
  graders: [graderA, graderB, graderC],   // 每个都是 Grader，同时打
  combine: 'majority',                    // 同一项取多数；理由都留着
})
```

它也可以把代码打的几项和模型打的几项合在一起。

**最后写总结的 agent 不是 grader。** 它不打分，只看打好的分，说建不建议采用。

## 打分的规范：先理由，后分数

写进 `evals/grading.md`：

1. **理由写在分数前面。** 模型是一个字一个字往下写的，先写了分数，后面的理由只是替分数找话说；先写理由，分数才是想过之后得出的。
2. **用模型打分时，回答的格式里 `reason` 排在 `score` 前面，两个都必填。** 必填很重要：Anthropic 的文档说，必填的字段会按格式里的顺序写出来，选填的不保证。提示词里也要写明这个顺序，因为别的 agent 不一定保证。
3. **每个分数是什么意思，要写清楚，并各给一个例子**，免得都打成中间的分。
4. **没有理由的分数不算数**，当作没打。
5. **最后的总结也一样**，先理由，后建议。
6. **用代码打分的**，顺序不影响对错，但结果文件里也按这个顺序写，好读。
7. **有单元测试检查**：模型打分和总结的格式里，`reason` 必须在分数或建议前面，必填，不能是空的。测试只能保证顺序，理由写得好不好还要人看。

Lingtai 现在就有一处是反的：看截图判断对错的提示词，格式里 `verdict` 在 `reason` 前面（`packages/verify/src/run.ts:146-150`）。这次不改；等做到它的 eval 时，改一次、前后各考一次，看有没有提升。

act 的回答格式也是反的：`reason` 排在最后（`packages/verify/src/run.ts:69-81`）。做法一样：先考一次在用的，采用作为起点；再把 `reason` 排到第一个，四个字段都必填（`value` 没有就写空的），提示词里写明先写理由；考全部，前后比。

**结果里不存什么：** 不存总数，要用时从 `cases` 里数，免得两处对不上。逐题的比较也不存，生成报告时现算，只记下和哪一次比的（`against`）。不写你电脑上的个人路径，也不写会话编号。

**留到最后的题：** 文件里的内容和别的题一样全。报告里不写题名，只写错了几道、错在哪几项，免得你改提示词时照着它改。用 agent 改提示词时，也要告诉它不看这些题和结果里的这部分。**真的因为某道题改了提示词，它就变成平时题，再补一道新的。**

## 跑完怎么看

**屏幕上看结论，细节看报告这一个文件。** 样例见 [report-example.md](report-example.md)。报告用中文写，顺序固定：

| | 写什么 |
|---|---|
| 1. 建议 | 标题就是结论；下面先写理由，再写要采用该运行哪条命令 |
| 2. 考的是什么 | git commit、提示词在哪里和它的哈希、模型和它写在哪里、打分方式、时间，和在用的并排；这一版考过几次、每次的结果 |
| 3. 这次的结果 | 考了几道，做对几道，达没达到标准；每个打分项过了几遍；再考过的题；没考的题和原因 |
| 4. 和在用的比 | 做对的题和遍数、每个场景、留到最后的题、正式代码又问了几遍、正式代码替模型改对了几遍、花费、用时 |
| 5. 变好、变差、有波动、两次都错的题 | 一道一行，写明几遍对、错在哪一项和理由。留到最后的题只写几道、错在哪几项 |
| 6. 提示词 | 改过就先列出改了哪几行；再印一份发给模型的完整例子 |

- **提示词的例子**用 `entry.ts` 里固定的样例生成，所以两次之间的差别只来自提示词。有几条分支就有几份，第一份直接显示，其余的折叠。
- **没有在用的版本**，就没有第 4 部分，第 5 部分只列做错的题。
- **没考完**，标题写“没法判断”，并写明断在哪里。
- **只考一部分**，标题写变好、变差、有好有坏、没变化或没法比，不写建议。
- **花费**写考试、写总结、写反馈和合计；只考一部分时没有总结，合计是考试加反馈。查不到价格的，写明这只是已知的部分。

### 屏幕上显示什么

付费考试时，屏幕分三段。数字是编的：

```
layout：全部的题，2027-01-05-0930
- 模型：claude-haiku-5-5（claude-code），和生产用的一样
- 提示词：packages/verify/src/run.ts 的 placePrompt，哈希 896b2053ddf0
- 题：24 道，其中留到最后的 8 道；每道考 3 遍，只错一遍的再考 3 遍；同时考 4 道
- 上限：$5，其中 $1 留给总结（claude-sonnet-5-6），$0.5 留给反馈
…
[3/24] 对  align/off-left-2px  3 / 3  6.3 秒
[4/24] 考完 留到最后的一道题
…
# layout：建议采用
两道名字相近的题这次都认对了，花费和时间差不多，可以采用。
- 题：对 24 / 共 24 道；遍数：对 72 / 共 72 遍
- 留到最后的题：考完 8 道，做错 0 道
- 花费：一共 $0.0545（考试 $0.0491，总结 $0.0054）
- 考试用时：60.1 秒；等考试模型的时间加起来：179.5 秒（都不算写总结和写反馈）
- 要采用：pnpm evals layout --adopt 2027-01-05-0930
evals/layout/results/2027-01-05-0930.md
```

1. **开始，问模型之前：** 考什么、哪个模型、提示词和它的哈希、打分方式、哪个提交、几道题、花费上限、在用的是哪一次。有没提交的改动只写有几处，不写文件名。
2. **考的时候：** 免费检查、考试、写总结，各有一行会动的加载提示；考完一道写一行。输出到文件或在 CI 里，没有会动的那行，其余照写。
3. **结束：** 结论和理由、做对几道、和在用的比、花费、用时、采用的命令，最后是报告的路径。

- **留到最后的题，每道都写同一句话**，不写题名、对错和用时，因为按顺序能猜出是哪道。做错几道只在最后写总数。
- **用时是考试的用时**，写明不算写总结。
- **采用的命令**，只在考完全部、结果存进了仓库、考的就是正式用的模型时才写。考的是别的模型，就写要先把正式用的改过来并提交。“不建议采用”的也写，因为由你决定。
- **理由里如果带出了留到最后的题名、某项判错的原文或本机路径**，屏幕上只写“总结见报告。”。能认出照抄的，认不出换了说法的。
- **只考一部分**，没有理由和采用的命令。报告的路径写成 `$LINGTAI_HOME/…`，不写电脑上的个人路径。
- `--dry`、`--against`、`--adopt` 的输出不变。

**怎么比：**

- 和在用的那一版比，见“结论怎么得出来”。
- 换了模型也能比，会先写明两次的模型不同。
- 只比两次完全一样的题。题目或页面改过的不比，并写明有几道。这只影响比较，不表示要重考。
- **结论会写明是在几道题上比的**，例如“在 1 道共同的题上变好；6 道这次没考”。一道共同的题都没有，就是没法比。

## 命令

现在付费考试只支持 layout，表里 act 的命令要等 act 做出来才能用。写着“还没做”的，命令也还没有。

| 命令 | 做什么 | 花钱吗 |
|---|---|---|
| `pnpm evals --list` | 有哪些 eval，各用什么提示词、模型和 grader，上次结果如何，之后变过没有 | 不花 |
| `pnpm evals --history act`（还没做） | 历次结果，一行一次 | 不花 |
| `pnpm evals --dry` | 检查标准答案对不对 | 不花 |
| `pnpm evals act/click` | 只考一部分 | 花 |
| `pnpm evals act --full` | 考全部 | 花 |
| `pnpm evals act --full --model <模型>` | 用另一个模型考全部 | 花 |
| `pnpm evals --full`（还没做） | 所有 eval，一个一个地考全部。加 `--model` 就是用新模型全考一遍 | 花 |
| `pnpm evals act --adopt <某次>` | 决定采用那一次考的那一版：写 `live.json`，并提交。报告里会印好这条命令 | 不花 |
| `pnpm evals act --adopt none` | 在用的这版没考过：删掉 `live.json`，并提交 | 不花 |
| `pnpm evals act --against <某次>` | 拿最近一次的结果和那次比，只看，不给建议 | 不花 |

## 先做什么

每一步单独合并，做完就能用：

1. **修好“测量出错却判成对”的问题**（`apps/cli/src/evals/layout.ts:201-216`）。每次测量出错都要记下来，不能被后来的重试盖住。
2. **layout 能只考一部分：** `evals/` 变成一个包、`entry.ts`、`grader.ts` 的统一入口和代码打分、新的题目格式、每项写理由、结果和报告存在本机。20 道题里有 8 道发给模型的内容一样，其中 3 道是留到最后的（`align-1px-apart`、`align-bottom`、`off-centre-2px`）：这 3 道换成新的。
3. **layout 能考全部，能和在用的比：** `adopt.ts`、再考三遍、完整的报告。分两个 PR：先做比较和报告，再做下面这些： 最后的总结和建议、`--adopt` 和 `live.json`。
4. **重构 seed 选参数的那段代码**，合并以后再做下一步。
5. **seed 的参数（#1940）。** 它不是能力，也不用浏览器，正好用来证明这一套真的通用。
6. **act：现在能做的动作一起考**（点击、填写、按键、悬停、滚动、切标签页），采用作为起点；再把 `reason` 放到回答的最前面，考一次，前后比；然后让 `fill` 能选下拉框（现在不能，`packages/verify/src/playwright.ts:526`），加下拉框的题。
7. **用脚本生成几张大页面**，给 act 和 layout 出更难的题。
8. **用起来觉得需要再做：** `--history`、一条命令考几个 eval、不写名字的 `--full`。
9. **之后：** 值和状态、数量、判断失败原因（#1938）、用模型打分。审代码（#1941）等“让 agent 干活”那一类做出来再说；它用 Codex，要先能从 token 算出花费（现在查不到，`packages/agent/src/codex.ts:24`）。

能力清单里有两样和这里重复，都拿掉：`passed` 由 `live.json` 代替，`falseAlarms` 不再需要，因为一道都不能错。能力的开关（`use`）不变。

## 写进 ADR

方案批准以后，先改 ADR，再开始写代码。

- **改现有的，不新开。** `CLAUDE.md` 规定一个主题一份 ADR，决定变了就改那一份，只写现在的决定。eval 的主题已经有了：ADR 0133。
- **ADR 0133**：整份都要改，包括标题、状态、开头、背景、§1 到 §9 和后果。
- **ADR 0134**：状态、§2 和 §7 里讲考试的部分、成绩表的说法、“Order of work”第 6 到 8 步里的“通过”，和最后那句开票顺序。
- **跟着改：** `doc/README.md` 的目录、`doc/glossary.md` 里的 eval 词条。
- **英文为准。** 中文版放在 `doc/decisions/zh/`，文件名和英文的一样，两份一起改。那里已有一份编号也是 0133 的草稿，讲的是另一件事，不动它。

## 代价和不足

- **改了提示词，就要运行一次 `--adopt`**，不然测试不过。多一步，换来的是不会和旧版本比错。
- 考全部之前要先提交，所以采用一版要提交两次：一次是提示词，一次是 `live.json` 和结果，由 `--adopt` 做。
- **还是会有碰巧。** 每遍有 98% 的把握时，没变的提示词仍有大约 9% 的可能不达标。这时看理由，或再考一次；前几次的结果都写在报告里。
- 查不到价格的模型，一遍按 $0.10 算，20 道题 60 遍就超过 $5，所以考不完 layout。要先能查到它的价格。
- **agent 的建议每次可能不完全一样。** 所以分数和比较由代码算，明显不行的由代码挡住，理由也写在前面给你看。
- 每次考全部多一次模型调用。
- 在用的已经全对，就看不出新的是不是更好，只能比花费和时间。这时要加更难的题。
- 比只考能力多做一层：`entry.ts`、`grader.ts`，和统一的题目格式。换来的是以后加一个提示词，不用再改跑考试的程序。
- “让 agent 干活”那一类现在不做，以后加的时候，`entry.ts` 的写法可能还要改。
- 有些提示词要先重构才能考，会多一张票。
- 题目改了以后，旧结果不会提醒你“这道新题还没考过”。要看新题考得怎样，得自己跑一次。
- 考题是我们自己编的页面，和少数改过的公开页面，全对只说明没有明显的毛病，不保证在真实页面上永远不出错。
