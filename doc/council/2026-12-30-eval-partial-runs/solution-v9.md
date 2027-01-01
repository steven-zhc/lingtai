# eval 用来做什么，怎么跑

版本 9 · 2026-12-31 · **已过时，见 `solution-v10.md`** · 代码按 `c3b2f0d2b` 核对

这一版只改一件事：**考完的结论不再说“通过”，统一说“建议升级”或“不建议升级”**，能力和其他提示词用同一套规则。其余和第 8 版一样。第 7 版请人独立审查过，之后的改动没有再审。

## 一句话

**eval 回答一个问题：这次的提示词加模型，建不建议升级上去。**

第一次用，“升级”就是第一次部署；已经在用的，“升级”就是换成改过的提示词，或换成另一个模型。

`layout`、`act` 这些能力的提示词只是第一批。以后写票、审代码、判断失败原因的提示词，都用同一套办法考。ADR 0133 本来就是这样定的：每个提示词一个文件夹（§1），直接调用正式的函数，不抄一份（§2）。代码里这样的提示词大约有二十几个。

它考的是提示词和模型，不是盯着页面有没有变。页面变了，能力不会因此消失，所以不用重考。

## 什么时候跑

由你决定，没有东西会逼你重考。值得跑的时候：

1. **改了提示词**，想知道变好还是变坏。
2. **出了新模型**，想知道它行不行、是不是更强。
3. **第一次部署一个新提示词或新能力之前**，想知道能不能上。

代码里喂给模型的内容改了（例如页面快照的格式），和改提示词是一回事，也值得跑一次。

## 结论怎么得出来

`--full` 考完，结论只有三种：**建议升级、不建议升级、没法判断**。看的是这个提示词现在有没有在用，写在定义的 `live` 里：

| 情况 | 什么时候建议升级 |
|---|---|
| **第一次部署**（`live: false`） | 达到标准：做错的题不超过 `tolerance` 允许的，默认一道都不能错 |
| **已经在用**（`live: true`） | 比在用的那一版好：明显变好的题，比明显变差的题多 |

- **明显变好或变差：** 每道题考三遍，做对的遍数至少差两遍才算。只差一遍当作碰巧，算没变化。
- **没变化，就是不建议升级。** 屏幕上会一起写花费和时间。如果只是想换个更便宜的模型，看到“一样好，花费少一半”，你可以自己决定换。
- **有好有坏**，按哪边多来定，变差的题一定列出来。
- **没法判断：** 没跑完；或者已经在用，但以前没考过全部，没有东西可比。后一种就把这次当作以后比较的起点。
- **和哪一次比：** 最近一次“建议升级”的那次；没有的话，用第一次跑完全部题的那次。建议了但你没有升级，下次就用 `--against` 指定。
- **只考一部分，不给结论**，只说这几道题变好还是变坏。
- **这只是建议。** 要不要升级由你决定，程序不会自己换。第一次部署时，把 `live` 改成 `true`，和部署放在同一个提交里。

## 和第 2 版不同的地方

| | 第 2 版 | 现在 |
|---|---|---|
| 考题的页面或题目变了 | 要重考 | 不用重考，以前的结果仍然有效 |
| `--dry` | 说哪些能力“要重考” | 只检查标准答案对不对，不再说要不要重考 |
| `--list` | 列出上次的完整结果 | 再加一句：那次用的提示词和模型，和现在是不是一样 |
| 用别的模型考全部题 | 不允许 | 允许，结果只说明那个模型行不行 |
| 考什么 | 能力清单里的能力 | 任何一个提示词，能力是其中一类 |
| 结论 | 通过、没通过 | 建议升级、不建议升级、没法判断 |
| 一次考几个 eval | 不允许 | 允许，一个一个地考，结果分开放 |

判断“提示词和模型是不是一样”，代码里已经有了：`measured()`（`packages/verify/src/abilities.ts:331-339`）。第 2 版另外设计的那套“要不要重考”的规则，整套去掉。

## 怎么跑

1. **题目分三层：eval、场景、题目。** 每个场景一个文件夹，例如 `act/click`、`layout/align`。
2. **可以只考一部分**，改提示词时用，很快看到结果。这时不碰留到最后的题，也不给结论。
3. **`--full` 考全部，只有它会说建不建议升级。** 每道题考三遍。先考平时题；第一次部署的没达到标准，或者已经在用的变差了，就停，结论是不建议升级。一条命令一共花到 $5 就停，考几个 eval 都一样，没考完的算没跑完。查不到价格的一次按 $0.10 算。
4. **分项打分，每项写理由，全对才算对，不算总分。**
5. **考试本身出错，不算模型的错。** 记为“没跑完”，写明原因。
6. **结果存成 JSON**，格式见下面。展示（Markdown、HTML）以后再做，从 JSON 生成。

## 考的是什么，在哪里指定

每个 eval 有一份**定义**，一个文件：`apps/cli/src/evals/<名字>.ts`。里面写清楚：

| 要写的 | 回答什么 |
|---|---|
| `prompt` | 考哪个文件里的哪个提示词，由哪个函数得到最终的文字 |
| `runtime` | 正式用的是哪种 agent、哪个模型 |
| `run` | 怎么调用：运行正式的哪段代码 |
| `grade`、`items` | 用哪个 grader，分哪几项 |
| `live` | 现在有没有在用。决定结论按哪条规则得出 |
| `tolerance` | 第一次部署时，允许哪种错、几道。不写就是一道都不能错 |
| `dryAnswer` | 怎么把期望值变成一个“正确回答”，给免费检查用 |

题目和期望值不在这里，在每道题的 `case.json` 里。

**怎么调用，只有一条原则：运行正式的那段代码，只把里面的“问模型”换成会记录的。** 这样最终的提示词、读回答的办法、答错了再问一次的规则，都和正式的一样，不用再写一遍。打分看的是第一次回答；后来再问救回来的，会记下来，但不算对。

**例子一：seed 的参数**（#1940）。它不是能力，也不用浏览器：

```ts
export const seedParams = defineEval({
  name: 'seed-params',
  prompt: { file: 'packages/verify/src/seed-loop.ts', function: 'paramsPrompt', samples: [oneSeed, chainWithGivens] },
  runtime: fromRecipe('seed'),                      // 正式用的 agent 和模型，从配方里读
  run: (input, model) => chooseParams(input, model), // 正式选参数的那段代码
  grade: gradeSeedParams,
  items: ['answer', 'required', 'optional', 'one-of', 'parent'],
  grader: 1,
  live: true,                                       // 示意，做的时候按实际填
  dryAnswer: (expected, input) => answerFrom(expected, input),
})
```

`chooseParams` 现在还埋在一个更大的函数里（`packages/verify/src/seed-loop.ts:306-349`），要先单独拿出来，行为不变，正式的和考试的都调用它。

**例子二：layout**。它是一种能力，要在浏览器里跑完一步才知道对不对：

```ts
export const layout = defineEval({
  name: 'layout',
  prompt: { ability: 'layout', file: 'packages/verify/src/run.ts', function: 'placePrompt' },
  runtime: fromAbility('layout'),
  run: (input, model, page) => runStep(input.step, model, page),   // 打开页面，用正式的执行程序跑一步
  grade: gradeLayout,
  items: ['answer', 'element', 'result'],
  grader: 1,
  live: true,                                       // 示意，做的时候按实际填
  tolerance: { falseAlarms: 1 },                    // 实际从能力清单里取
  dryAnswer: (expected) => refsOf(expected),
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
4. **grader 按 eval 定，不按题定。** 能用代码判断的，用代码。代码判断不了的（例如摘要写得好不好），以后可以用模型打分，要先写好评分标准。见 `evals/grading.md`。
5. **定义只能说有没有在用、允许哪种错几道，改不了别的规则。** 每道题都要考完三遍，一遍都不能少；程序或模型服务出错，就算没跑完。layout 允许 1 道误报，平时题和留到最后的题合起来只有这 1 道。
6. **提示词的哈希，用几份有代表性的固定输入来算**（`samples`），连同回答的格式和配方加的话一起算。它说“没变”，意思是这几份输入得到的提示词没变。

**加一个新的 eval：** 写一份定义，在清单 `apps/cli/src/evals/list.ts` 里加一行，再在 `evals/<名字>/cases/` 里放题目。

**怎么调提示词：** 在自己的分支上直接改正式的那份，然后跑考试。结果里会记下提示词的哈希，原文也会存一份，所以每次考的是哪一版都查得到。

不想翻代码，就跑 `pnpm evals --list`：

```
layout        packages/verify/src/run.ts  placePrompt (bdae62c4535a)
              模型 claude-haiku-5-5   grader gradeLayout 第 1 版
              align 11 题，留到最后 5 题   space 3 题，留到最后 1 题
              上次考全部：2027-01-05-0930 建议升级；从那以后，提示词的哈希和模型没变
seed-params   packages/verify/src/seed-loop.ts  paramsPrompt (…)
              还没考过全部
```

## 目录怎么管理

分两处：**题目和正式结果在仓库里，过程和只考一部分的结果在 `LINGTAI_HOME` 里。**

| 怎么跑 | 结果放在哪里 |
|---|---|
| `pnpm evals layout --full`，考全部 | git 仓库：`evals/layout/results/<时间>.json` |
| `pnpm evals layout/align`，只考一个场景 | 本机：`LINGTAI_HOME/evals/layout/<时间>/result.json` |
| `pnpm evals layout`，不带 `--full` | 本机，同上。留到最后的题没考，所以也算只考一部分 |
| `pnpm evals layout act --full`，几个 eval | 一个 eval 一个结果文件，各放各的文件夹 |
| `pnpm evals --full`，所有 eval | 同上，一个一个地考 |

不管怎么跑，模型的原始回答都只留在本机。

仓库（提交到 git）：

```
evals/
  README.md                          怎么用、怎么写题、怎么测试（#1942）
  grading.md                         怎么打分
  pages/                             脚本生成的大页面，出题时复制进题目文件夹
  layout/                            一个 eval 一个文件夹，名字和定义里的一样
    prompt.snapshot.md               上次考全部时发给模型的提示词
    cases/
      align/                         一个场景一个文件夹
        off-left-2px/                一道题一个文件夹
          case.json                  题目和标准答案
          page.html                  考题用的页面
      space/
        …
    results/
      2027-01-05-0930.json           考全部的结果，一次一个文件
  act/
    cases/click/  cases/fill/  cases/select/  cases/press/  cases/hover/  cases/scroll/
    results/
  seed-params/
    cases/one-of/two-named/case.json  不用页面的 eval，只有 case.json
    results/
```

本机（不提交）：

```
LINGTAI_HOME/evals/
  layout/
    2027-01-05-0930/                 每次考试一个文件夹
      result.json                    只考一部分时，结果在这里
      prompt.md                      只考一部分时发给模型的提示词
      align/off-left-2px/
        1/  2/  3/                   每道题考三遍，一遍一个文件夹
          call-1.json                模型的原始回答
          grade.json                 这一遍的打分
```

规则：

1. **名字就是路径。** `layout/align/off-left-2px` 是一道题，`layout/align` 是一个场景，命令里也这样写。
2. **题目放错场景，代码会拒绝。** 例如 `space` 的题放进了 `align/`。场景看题目的内容来定，由定义里的一小段代码判断。
3. **加一道题**，就加一个文件夹，里面放 `case.json`，要页面的再放 `page.html`。**加一个 eval**，见上一节。
4. **每次考试用开始的时间命名**（UTC，到分钟）。同名的已经有了就拒绝，不覆盖。
5. **不建议升级或没跑完的 `--full` 也存进仓库**，免得只看得到好的结果。如果结果写不进仓库，就留在本机，并在屏幕上说明。
6. **结果只增加，不修改，也不自动删除。** 本机的可以随时手动删，只是以后不能再和它比。
7. **提交由你来做。** 命令只写文件，不会自己提交。
8. **现有的东西：** layout 的 20 道题搬进 `align/`（16 道）和 `space/`（4 道），`case.json` 改成下面的新格式，题目和答案不变。两份旧的 `.md` 结果留着，但不参加比较。

## 怎么写一道题

一道题就是一个文件夹。里面一定有 `case.json`，要在浏览器里跑的再加一个 `page.html`。

所有 eval 的 `case.json` 都是同样的四个字段，另外可以写 `from`，说明页面照着哪里做的：

| 字段 | 写什么 |
|---|---|
| `input` | 交给提示词的东西。**模型只看得到它，和页面** |
| `expected` | 期望值，也就是成功标准。模型看不到，只给 grader 用 |
| `why` | 为什么是这个答案，给人看 |
| `heldOut` | `true` 就是留到最后，只有 `--full` 才考 |

`input` 和 `expected` 里面写什么，每个 eval 自己定，写错或多写都会被拒绝。

### 写的步骤

1. **先想好考什么。** 一道题只考一个难点，例如“差 2 px 能不能发现”“两个按钮同名，能不能选对”。文件夹名就写这个难点。
2. **要页面的，写 `page.html`。** 只放这道题需要的东西，用编的名字和数字，不用真实数据，也不从网上加载任何东西。位置和大小写死，换台电脑也一样。
3. **写 `case.json`。** 标准答案由人来定。AI 可以起草，但要有人看过。
4. **跑免费检查**（见“怎么测试”），错了就改题。

题目最好成对：一道应该通过，一道应该失败。例如差 1 px 算对齐，差 2 px 不算。只有一种的话，永远答“对”的模型也能拿满分。大约三分之一的题留到最后才考（`heldOut`）。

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

`page.html`（省去了样式）：标题从 100 px 开始，按钮从 102 px 开始，差的 2 px 就是考点。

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

`case.json`：

```json
{
  "input": { "step": "do: click the title of PR #1960" },
  "expected": {
    "action": "click",
    "element": "link \"Fix login\"",
    "effect": "[opened PR #1960]"
  },
  "why": "only the title link opens the PR; Delete is the wrong control",
  "heldOut": false
}
```

`page.html`：**每个能点的东西，用了之后都在页面上写一行字**，这样才看得出点对了没有。

```html
<!doctype html><title>Pull requests</title>
<body>
<script>
  const failed = () => document.body.append('[script error]')
  addEventListener('error', failed)
  addEventListener('unhandledrejection', failed)
</script>
<article>
  <a id="title" href="#">Fix login</a> PR #1960
  <button id="delete">Delete</button>
</article>
<script>
  const say = (text) => {
    const line = document.createElement('div')
    line.textContent = text
    document.body.append(line)
  }
  document.querySelector('#title').onclick = (e) => { e.preventDefault(); say('[opened PR #1960]') }
  document.querySelector('#delete').onclick = () => say('[deleted PR #1960]')
</script>
```

第一段 `<script>` 每个 act 页面都一样，网页脚本出错时会写下 `[script error]`，这次就算“没跑完”，不算模型错。

| 字段 | 写什么 |
|---|---|
| `input.step` | 要做的那一步，`do:` 开头 |
| `expected.action` | 应该做的动作：`click`、`fill`、`press`、`hover`、`scroll`。选下拉框也写 `fill` |
| `expected.element` | 应该操作的元素，写法和 layout 的 `a` 一样。按键或滚动整个页面时写 `page` |
| `expected.value` | 要填的字、要选的选项、要按的键或滚动方向。点击和悬停不写 |
| `expected.effect` | 做对之后，页面上应该多出来的那行字 |
| `expected.absent` | 元素不在页面上时才写，这时 `element` 写 `null`。什么都不做才算对，`effect` 写不该出现的那行字 |

### 不用页面的题

例如 seed 的参数。`until` 和 `red` 只能填一个，这道题考它会不会两个都填（2026-12-15 真的错过一次）。`chain` 里写 seed 的名字，由定义换成真正的 seed。下面是示意，字段在做 #1940 时定：

```json
{
  "input": {
    "chain": ["ticket", "attempt"],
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

## 怎么测试

要测的有三样，分开测。

**1. 题目出对了没有：免费检查，不问模型**

```
pnpm evals --dry layout/align/off-left-2px
```

它用 `dryAnswer` 把标准答案变成模型的回答，照样读、照样打分。要页面的，就在真的浏览器里跑一遍。结果应该全对。不对，就是题目或标准答案写错了，例如：

- 名字在页面上找不到，或者有几个同名的却没写 `#2`；
- 写了 `fail`，但页面上其实对齐了；
- act 照标准答案做了，页面上却没出现 `effect` 那行字，或者多出了别的。

它发现不了的是：题目本身没有意义，或者 `step` 有歧义。这要人看。

**2. 提示词和模型行不行：付费考试**

1. 改提示词之前，先考一次，留作对比。
2. 改提示词。
3. 只考相关的部分：`pnpm evals layout/align`。看屏幕上说变好还是变坏，再看新做错的题错在哪一项。
4. 重复第 2、3 步，直到满意。
5. 考全部：`pnpm evals layout --full`。它会说建不建议升级。

想试新模型，就跳过第 2 步，直接 `pnpm evals layout --full --model <模型>`。

**3. 考试程序本身对不对：普通的单元测试**

`pnpm test` 就会跑到，不花钱，用假的模型和假的浏览器。故意给错的回答，确认每一项都会判错；再确认三种结论、和以前比、写 JSON 都对。每张票都要带上这些测试。

## 结果的 JSON 格式

一次考试一个文件，考全部和只考一部分用同一种格式。下面是例子，数字是编的，`cases` 里只写了一道题、一遍：

```json
{
  "format": 1,
  "run": "2027-01-05-0930",
  "eval": "layout",
  "kind": "full",
  "verdict": "keep",
  "live": false,
  "against": null,
  "why": "first deployment: 1 ordinary case is not right, align/off-left-2px (miss)",
  "model": "claude-haiku-5-5",
  "prompt": {
    "file": "packages/verify/src/run.ts",
    "function": "placePrompt",
    "hash": "bdae62c4535a"
  },
  "agent": "claude-code",
  "measured": "never",
  "grader": 1,
  "commit": "c3b2f0d2b",
  "uncommittedChanges": false,
  "startedAt": "2027-01-05T09:30:12Z",
  "seconds": 100,
  "cost": { "pricedUsd": 0.03, "unpricedCalls": 0 },
  "snapshotLines": { "min": 2, "max": 412 },
  "notRun": [
    { "name": "align/…", "heldOut": true, "why": "the ordinary cases do not meet the standard" }
  ],
  "cases": [
    {
      "name": "align/off-left-2px",
      "heldOut": false,
      "input": { "step": "check: align left of the heading \"Totals\" and the button \"Close\"" },
      "expected": { "result": "fail", "a": "heading \"Totals\"", "b": "button \"Close\"" },
      "case": "9f0c1d2e…",
      "page": "4b7a90c3…",
      "right": false,
      "runs": [
        {
          "right": false,
          "grade": "miss",
          "items": [
            { "item": "answer", "result": "pass", "expected": "an answer", "got": "an answer" },
            { "item": "element", "result": "pass", "expected": "heading \"Totals\", button \"Close\"", "got": "heading \"Totals\", button \"Close\"" },
            { "item": "result", "result": "fail", "expected": "failed", "got": "passed" }
          ],
          "modelReason": "The step names the heading and the button",
          "secondCall": null
        }
      ]
    }
  ]
}
```

**整次考试的字段**

| 字段 | 意思 |
|---|---|
| `format` | 格式的版本号。以后格式变了就加一，读到不认识的版本会直说，不会猜 |
| `run`、`eval` | 哪一次，考的是哪个 eval |
| `kind` | `full` 考全部，`part` 只考一部分 |
| `verdict` | `full`：`upgrade` 建议升级、`keep` 不建议升级、`unknown` 没法判断。`part`：总是 `null`，不给结论 |
| `live` | 考的时候，这个提示词是不是已经在用 |
| `against` | 结论是和哪一次比出来的。第一次部署不用比，写 `null` |
| `why` | 一句话说明为什么是这个结论 |
| `model` | 用的模型 |
| `prompt` | 考的是哪个文件的哪个函数，和提示词的哈希。哈希看得出是哪一版 |
| `agent` | 用的是哪种 agent，例如 `claude-code`、`codex` |
| `measured` | 只有能力才有。开始时，这个提示词和模型是不是登记过“建议升级”（代码里现在叫 `passed`）：`never` 从没有，`measured` 是，`changed` 之后变过，`unknown` 不知道用的什么模型 |
| `grader` | 打分规则的版本。规则不同的两次不能比 |
| `commit`、`uncommittedChanges` | 考试时的代码版本，有没有还没提交的改动 |
| `startedAt`、`seconds`、`cost` | 开始时间、用时、花费。`unpricedCalls` 是查不到价格的次数 |
| `snapshotLines` | 页面有多大：给模型看的行数，最少和最多 |
| `notRun` | 哪些题没考，为什么 |
| `cases` | 三遍都考完的题 |

**每道题的字段**

| 字段 | 意思 |
|---|---|
| `name`、`heldOut` | 题名、是不是留到最后的题 |
| `input`、`expected` | 从 `case.json` 抄来的题目和期望值。`input` 太长时（例如一整份 diff）只写哈希 |
| `case`、`page` | 题目和页面的哈希。只用来判断两次考的是不是同一道题，不用来催你重考 |
| `right` | 三遍全对才是 `true` |
| `runs` | 每一遍的结果 |

**每一遍的字段**

| 字段 | 意思 |
|---|---|
| `right` | 每一项都过才是 `true` |
| `grade` | 只有 layout 有，错在哪一类：`right`、`miss` 该发现的没发现、`false alarm` 误报、`wrong element` 找错元素、`not found` 没找到、`no answer` 没有答案 |
| `items` | 分项打分。`result` 是 `pass`、`fail` 或 `not judged`（前面的项没过，这项就不判）。`expected` 是应该的，`got` 是实际的 |
| `modelReason` | 模型自己说的理由。只给人看，不用来打分 |
| `secondCall` | 有没有再问模型一次。`null` 是没有，`recovered` 说第二次答得行不行。第二次答对也不算对 |

每个 eval 有哪几项，在定义里写。layout 有三项：`answer` 答得出来，`element` 元素对，`result` 结果对。act 多一项 `action` 动作对。

**不存什么：** 不存总数，要用时从 `cases` 里数，免得两处对不上。逐题的比较也不存，每次现算，只记下和哪一次比的（`against`）。不写你电脑上的个人路径，也不写会话编号。

**留到最后的题：** 文件里的内容和别的题一样全。屏幕上只显示题名和没过的项，免得你改提示词时照着它改。

## 跑完怎么看

**每轮跑完都和以前的一次比**，用一个词说变好、变坏、有好有坏、没变化或没法比，再列出新做错、新做对和仍然错的题，以及花费和时间。

- 考全部时，最上面先写结论：建议升级、不建议升级或没法判断，和一句理由。
- 默认和哪一次比，见“结论怎么得出来”。也可以用 `--against` 指定某一次。
- 换了模型也能比，会先写明两次的模型不同。
- 只比两次完全一样的题。题目或页面改过的不比，并写明有几道。这只影响比较，不表示要重考。
- **结论会写明是在几道题上比的**，例如“在 1 道共同的题上变好；6 道这次没考”。一道共同的题都没有，就是没法比。
- 总共只差一道题时会提醒一句：可能是碰巧。

## 命令

| 命令 | 做什么 | 花钱吗 |
|---|---|---|
| `pnpm evals --list` | 有哪些 eval，各用什么提示词、模型和 grader，上次结果如何，之后变过没有 | 不花 |
| `pnpm evals --history act` | 历次结果，一行一次 | 不花 |
| `pnpm evals --dry` | 检查标准答案对不对 | 不花 |
| `pnpm evals act/click` | 只考一部分 | 花 |
| `pnpm evals act --full` | 考全部 | 花 |
| `pnpm evals act --full --model <模型>` | 用另一个模型考全部 | 花 |
| `pnpm evals --full` | 所有 eval，一个一个地考全部。加 `--model` 就是用新模型全考一遍 | 花 |
| `pnpm evals act --against <某次>` | 考完和指定的那次比 | 花 |

## 先做什么

1. 修好“测量出错却判成对”的问题（`apps/cli/src/evals/layout.ts:201-216`）。每次测量出错都要记下来，不能被后来的重试盖住。
2. 通用的部分：eval 的定义、只考一部分、分项打分、存结果、和以前比。layout 先搬过来。
3. **接着做 seed 的参数（#1940）。** 它不是能力，也不用浏览器，正好用来证明这一套真的通用。第 2 版把它排在 act 后面，这里提前，和 ADR 0133 §5 的顺序一样。
4. 让 `fill` 能选下拉框（现在不能，`packages/verify/src/playwright.ts:512-528`），再做 act 的考试（点击、填写、下拉框，然后按键、悬停、滚动）。
5. 用脚本生成几张大页面，给 act 和 layout 出更难的题。
6. 之后是值和状态、数量、判断失败原因（#1938）。审代码（#1941）等“让 agent 干活”那一类做出来再说。

ADR 0133 的 §1、§3、§5、§7、§8、§9 和 ADR 0134 的 §2、§7 要跟着改，和对应的代码一起改。

## 代价和不足

- **在用的已经全对，就不可能“更好”**，结论总是不建议升级。这时要加更难的题，才分得出高低。
- 已经在用的，变好就建议升级，哪怕离全对还远。它说的是“比现在好”，不是“已经够好”。
- 比只考能力多做一层：eval 的定义，和统一的题目格式。换来的是以后加一个提示词，不用再改跑考试的程序。
- “让 agent 干活”那一类现在不做，以后加的时候，这份定义可能还要改。
- 有些提示词的正式代码埋在大函数里，考之前要先拿出来，例如 seed 的参数。
- 题目改了以后，旧结果不会提醒你“这道新题还没考过”。要看新题考得怎样，得自己跑一次。
- 考题是我们自己编的页面，全对只说明没有明显的毛病，不保证在真实页面上永远不出错。

## 审查意见怎么处理的

审查人用现有的几个提示词去套第 7 版，结论是“要改”，2.95 分（满分 5 分）。没有人反对大方向。

| 审查意见 | 处理 |
|---|---|
| “得到提示词、问一次、读回答”太简单。正式代码会换输入、会重问，另写一遍就和正式的不一样 | 接受。改成运行正式的那段代码，只换掉“问模型” |
| 写死了 Claude，也丢掉了纯文字的回答，别的 agent 考不了 | 接受。agent 写在定义里，回答原样保留 |
| 定义能自己决定怎样算通过，可能放过错的 | 接受。只能写允许哪种错、几道 |
| 提示词的哈希只用一份输入算，会漏掉有些改动 | 接受。用几份，连格式一起算 |
| 一个 eval $5，考几个就会翻倍 | 接受。一条命令一共 $5 |
| 只比了一道题，也会说“变好” | 接受。写明在几道题上比的 |
| 检查 `file` 里真有这个函数，没有用处 | 接受，去掉 |
| layout 的 20 道题不用改格式，读的时候转换就行 | **没接受。** 那样会一直有两种写法。这些文件本来就要搬，用脚本一起改 |

## 批准之后

现有的 11 张票是按旧规则写的，不能直接用。你批准这一版后，我重写票、再请人审一次（连“结论怎么得出来”这一节一起审），然后单独问你要不要开票。
