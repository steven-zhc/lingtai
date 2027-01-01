# eval 用来做什么，怎么跑

> 已过时。请看 `solution-v8.md`。

版本 6 · 2026-12-31 · 等你批准 · 代码按 `c3b2f0d2b` 核对

这一版在第 5 版上补了一节：**考的是什么，在哪里指定**；还可以一次考几种能力。其他内容没变。整份方案还没有独立审查过。

## 一句话

**eval 回答一个问题：用现在的提示词和模型，Lingtai 有没有某种能力，比以前强了还是弱了。**

它考的是能力，不是盯着页面有没有变。页面变了，能力不会因此消失，所以不用重考。

## 什么时候跑

由你决定，没有东西会逼你重考。值得跑的时候：

1. **改了提示词**，想知道变好还是变坏。
2. **出了新模型**，想知道它行不行、是不是更强。
3. **要打开一种能力之前**，想知道准备好了没有。

代码里喂给模型的内容改了（例如页面快照的格式），和改提示词是一回事，也值得跑一次。

## 和第 2 版不同的地方

| | 第 2 版 | 现在 |
|---|---|---|
| 考题的页面或题目变了 | 要重考 | 不用重考，以前的结果仍然有效 |
| `--dry` | 说哪些能力“要重考” | 只检查标准答案对不对，不再说要不要重考 |
| `--list` | 列出上次的完整结果 | 再加一句：那次用的提示词和模型，和现在是不是一样 |
| 用别的模型考全部题 | 不允许 | 允许，结果只说明那个模型行不行 |
| 一次考几种能力 | 不允许 | 允许，一种一种地考，结果分开放 |

判断“提示词和模型是不是一样”，代码里已经有了：`measured()`（`packages/verify/src/abilities.ts:331-339`）。第 2 版另外设计的那套“要不要重考”的规则，整套去掉。

## 怎么跑

1. **题目分三层：能力、场景、题目。** 每个场景一个文件夹，例如 `act/click`、`layout/align`。
2. **可以只考一部分**，改提示词时用，很快看到结果。这时不碰留到最后的题，也不算通过。
3. **`--full` 考全部，只有它能说明“准备好了”。** 每道题考三遍，误报不超过上限，其他错误一个都不能有。先考平时题，没过就停。一种能力花到 $5 也停，算没跑完。
4. **分项打分，每项写理由，全对才算对，不算总分。**
5. **考试本身出错，不算模型的错。** 记为“没跑完”，写明原因。
6. **结果存成 JSON**，格式见下面。展示（Markdown、HTML）以后再做，从 JSON 生成。

## 考的是什么，在哪里指定

一次考试是这样走的：

```
case.json + page.html      题目，和期望值（成功标准）
        ↓
能力的提示词 + 模型          程序把 step 和页面填进提示词，交给模型
        ↓
Lingtai 正式的执行程序       照模型的回答去测量或点击
        ↓
这种能力的 grader            实际结果和期望值逐项比
        ↓
result.json                结论和理由
```

每样东西只在一个地方指定：

| 要指定的 | 在哪里 | layout 的例子 |
|---|---|---|
| 考哪种能力 | 命令里的名字，也就是 `evals/` 下的文件夹名 | `pnpm evals layout` |
| 用哪个提示词 | 能力清单 `packages/verify/src/abilities.ts` 里，这种能力的 `asks` | `placePrompt`（清单 `:226`，原文 `packages/verify/src/run.ts:139`） |
| 用哪个模型 | 默认是正式在用的那个，`--model` 可以换 | `claude-haiku-5-5` |
| 检查什么，期望什么 | 每道题的 `case.json` | 应该 `fail`，元素是标题和按钮 |
| 用哪个 grader，分哪几项 | 考试清单 `apps/cli/src/evals/list.ts`（新的） | `gradeLayout`：答得出来、元素对、结果对 |
| 误报上限 | 能力清单里的 `falseAlarms` | 1 |

**考试清单是新加的。** 现在这些是散的：代码里只写死了一个 `layout`（`apps/cli/src/evals/run.ts:29`、`:268`），看不出用了哪个提示词和哪个 grader。以后每种能力在清单里占一项：

```ts
export const EVALS = {
  layout: {
    ability: 'layout',                         // 提示词、模型、误报上限，都从能力清单的这一项来
    scenarios: ['align', 'space'],
    items: ['answer', 'element', 'result'],
    grade: gradeLayout,
    grader: 1,                                 // 打分规则改了就加一
  },
  act: {
    ability: 'act',
    scenarios: ['click', 'fill', 'select', 'press', 'hover', 'scroll'],
    items: ['answer', 'element', 'action', 'result'],
    grade: gradeAct,
    grader: 1,
  },
}
```

- **提示词不在 `evals/` 里另放一份。** 考的就是正式在用的那一份，不然考好了，正式用的却是另一份。
- **grader 按能力定，不按题定。** 同一种能力的题，用同一把尺子。现在的 grader 都是代码，不用模型打分。怎么写 grader，见 `evals/grading.md`。
- **怎么调提示词：** 在自己的分支上直接改那个提示词，例如 `placePrompt`，然后跑考试。结果里会记下提示词的哈希，原文也会存一份，所以每次考的是哪一版都查得到。

不想翻代码，就跑 `pnpm evals --list`，它会列出来：

```
layout   提示词 placePrompt (bdae62c4535a)   模型 claude-haiku-5-5   grader gradeLayout 第 1 版
         align 11 题，留到最后 5 题   space 3 题，留到最后 1 题
         上次考全部：2027-01-05-0930 通过；提示词和模型之后没变
```

## 目录怎么管理

分两处：**题目和正式结果在仓库里，过程和只考一部分的结果在 `LINGTAI_HOME` 里。**

| 怎么跑 | 结果放在哪里 |
|---|---|
| `pnpm evals layout --full`，考全部 | git 仓库：`evals/layout/results/<时间>.json` |
| `pnpm evals layout/align`，只考一个场景 | 本机：`LINGTAI_HOME/evals/layout/<时间>/result.json` |
| `pnpm evals layout`，不带 `--full` | 本机，同上。留到最后的题没考，所以也算只考一部分 |
| `pnpm evals layout act --full`，几种能力 | 一种能力一个结果文件，各放各的文件夹 |
| `pnpm evals --full`，所有能力 | 同上，一种一种地考 |

不管怎么跑，模型的原始回答都只留在本机。

仓库（提交到 git）：

```
evals/
  README.md                          怎么用、怎么写题、怎么测试（#1942）
  grading.md                         怎么打分
  pages/                             脚本生成的大页面，出题时复制进题目文件夹
  layout/                            一种能力一个文件夹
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
2. **题目放错场景，代码会拒绝。** 例如 `space` 的题放进了 `align/`。场景看题目那一步做什么来定。
3. **加一道题**，就加一个文件夹，里面放 `case.json` 和 `page.html`。**加一种能力**，就在 `evals/` 下加一个文件夹，并在考试清单里加一项。
4. **每次考试用开始的时间命名**（UTC，到分钟）。同名的已经有了就拒绝，不覆盖。
5. **没过或没跑完的 `--full` 也存进仓库**，免得只看得到好的结果。如果结果写不进仓库，就留在本机，并在屏幕上说明。
6. **结果只增加，不修改，也不自动删除。** 本机的可以随时手动删，只是以后不能再和它比。
7. **提交由你来做。** 命令只写文件，不会自己提交。
8. **现有的东西：** layout 的 20 道题搬进 `align/`（16 道）和 `space/`（4 道），内容不变。两份旧的 `.md` 结果留着，但不参加比较。

## 怎么写一道题

一道题就是一个文件夹，里面两个文件：`page.html` 是考题用的页面，`case.json` 是题目和标准答案。**模型只看得到页面和 `step`，看不到标准答案。**

### 写的步骤

1. **先想好考什么。** 一道题只考一个难点，例如“差 2 px 能不能发现”“两个按钮同名，能不能选对”。文件夹名就写这个难点。
2. **写 `page.html`。** 只放这道题需要的东西，用编的名字和数字，不用真实数据，也不从网上加载任何东西。位置和大小写死，换台电脑也一样。
3. **写 `case.json`。** 标准答案由人来定。AI 可以起草，但要有人看过。
4. **跑免费检查**（见“怎么测试”），错了就改题。

题目最好成对：一道应该通过，一道应该失败。例如差 1 px 算对齐，差 2 px 不算。只有一种的话，永远答“对”的模型也能拿满分。大约三分之一的题留到最后才考（`heldOut`）。

### layout 的题

现有的一道，`off-left-2px`。`case.json`：

```json
{
  "step": "check: align left of the heading \"Totals\" and the button \"Close\"",
  "expect": "fail",
  "a": "heading \"Totals\"",
  "b": "button \"Close\"",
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
| `step` | 要考的那一步，和 use case 里的写法一样。layout 只能是 `align` 或 `same space` |
| `expect` | 这一步应该 `pass` 还是 `fail` |
| `a`、`b` | 模型应该找到的两个元素。写“角色加名字”，例如 `button "Close"`。有几个同名的，在后面加 `#2` 表示第二个。题目是和窗口比时，不写 `b` |
| `absent` | 元素不在页面上时才写：`a` 或 `b` 写 `null`，这里写那个元素本来的样子，代码会确认页面上真的没有 |
| `why` | 为什么是这个答案，给人看 |
| `heldOut` | `true` 就是留到最后，只有 `--full` 才考 |
| `from` | 可以不写。页面照着哪个真实页面做的 |

字段写错或多写，现在的代码就会拒绝，并说明是哪道题（`apps/cli/src/evals/layout.ts:44-76`）。

### act 的题

这是新的格式。`case.json`：

```json
{
  "step": "do: click the title of PR #1960",
  "action": "click",
  "element": "link \"Fix login\"",
  "value": null,
  "effect": "[opened PR #1960]",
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
| `step` | 要做的那一步，`do:` 开头 |
| `action` | 应该做的动作：`click`、`fill`、`press`、`hover`、`scroll`。选下拉框也写 `fill` |
| `element` | 应该操作的元素，写法和 layout 的 `a` 一样 |
| `value` | 要填的字、要选的选项、要按的键或滚动方向。点击和悬停写 `null` |
| `effect` | 做对之后，页面上应该多出来的那行字 |
| `absent` | 元素不在页面上时才写，这时 `element` 写 `null`。什么都不做才算对，`effect` 写不该出现的那行字 |
| `why`、`heldOut` | 和 layout 一样 |

## 怎么测试

要测的有三样，分开测。

**1. 题目出对了没有：免费检查，不问模型**

```
pnpm evals --dry layout/align/off-left-2px
```

它打开真的浏览器，把标准答案当作模型的回答跑一遍。结果应该全对。不对，就是题目或标准答案写错了，例如：

- 名字在页面上找不到，或者有几个同名的却没写 `#2`；
- 写了 `fail`，但页面上其实对齐了；
- act 照标准答案做了，页面上却没出现 `effect` 那行字，或者多出了别的。

它发现不了的是：题目本身没有意义，或者 `step` 有歧义。这要人看。

**2. 提示词和模型行不行：付费考试**

1. 改提示词之前，先考一次，留作对比。
2. 改提示词。
3. 只考相关的部分：`pnpm evals layout/align`。看屏幕上说变好还是变坏，再看新做错的题错在哪一项。
4. 重复第 2、3 步，直到满意。
5. 考全部：`pnpm evals layout --full`。通过了，才算准备好。

想试新模型，就跳过第 2 步，直接 `pnpm evals layout --full --model <模型>`。

**3. 考试程序本身对不对：普通的单元测试**

`pnpm test` 就会跑到，不花钱，用假的模型和假的浏览器。故意给错的回答，确认每一项都会判错；再确认算总结论、和以前比、写 JSON 都对。每张票都要带上这些测试。

## 结果的 JSON 格式

一次考试一个文件，考全部和只考一部分用同一种格式。下面是例子，数字是编的，`cases` 里只写了一道题、一遍：

```json
{
  "format": 1,
  "run": "2027-01-05-0930",
  "ability": "layout",
  "kind": "full",
  "verdict": "fails",
  "why": "1 ordinary case is not right: align/off-left-2px (miss)",
  "model": "claude-haiku-5-5",
  "prompt": "bdae62c4535a",
  "measured": "never",
  "grader": 1,
  "commit": "c3b2f0d2b",
  "uncommittedChanges": false,
  "startedAt": "2027-01-05T09:30:12Z",
  "seconds": 100,
  "cost": { "pricedUsd": 0.03, "unpricedCalls": 0 },
  "snapshotLines": { "min": 2, "max": 412 },
  "notRun": [
    { "name": "align/…", "heldOut": true, "why": "the ordinary cases fail" }
  ],
  "cases": [
    {
      "name": "align/off-left-2px",
      "heldOut": false,
      "step": "check: align left of the heading \"Totals\" and the button \"Close\"",
      "expect": "fail",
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
| `run`、`ability` | 哪一次，考哪种能力 |
| `kind` | `full` 考全部，`part` 只考一部分 |
| `verdict` | `full`：`passes`、`fails`、`incomplete`。`part`：`right`、`wrong`、`incomplete`，不会写“通过” |
| `why` | 一句话说明为什么是这个结论 |
| `model` | 用的模型 |
| `prompt` | 提示词的哈希，看得出是哪一版提示词 |
| `measured` | 开始时，这个提示词和模型是不是登记过“通过”：`never` 从没有，`measured` 是，`changed` 之后变过，`unknown` 不知道用的什么模型 |
| `grader` | 打分规则的版本。规则不同的两次不能比 |
| `commit`、`uncommittedChanges` | 考试时的代码版本，有没有还没提交的改动 |
| `startedAt`、`seconds`、`cost` | 开始时间、用时、花费。`unpricedCalls` 是查不到价格的次数 |
| `snapshotLines` | 页面有多大：给模型看的行数，最少和最多 |
| `notRun` | 哪些题没考，为什么 |
| `cases` | 三遍都考完的题 |

**每道题的字段**

| 字段 | 意思 |
|---|---|
| `name`、`heldOut`、`step` | 题名、是不是留到最后的题、题目 |
| `expect` | 只有 layout 有：这道题应该 `pass` 还是 `fail` |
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

layout 有三项：`answer` 答得出来，`element` 元素对，`result` 结果对。act 多一项 `action` 动作对。

**不存什么：** 不存总数，要用时从 `cases` 里数，免得两处对不上。和以前的比较也不存，每次现算。不写你电脑上的个人路径，也不写会话编号。

**留到最后的题：** 文件里的内容和别的题一样全。屏幕上只显示题名和没过的项，免得你改提示词时照着它改。

## 跑完怎么看

**每轮跑完都和以前的一次比**，用一个词说变好、变坏、有好有坏、没变化或没法比，再列出新做错、新做对和仍然错的题，以及花费和时间。

- 默认和最近一次能比的比，也可以指定某一次，例如改提示词之前的那次。
- 换了模型也能比，会先写明两次的模型不同。
- 只比两次完全一样的题。题目或页面改过的不比，并写明有几道。这只影响比较，不表示要重考。
- 只差一道题可能是碰巧。

## 命令

| 命令 | 做什么 | 花钱吗 |
|---|---|---|
| `pnpm evals --list` | 有哪些能力，各用什么提示词、模型和 grader，上次结果如何，之后变过没有 | 不花 |
| `pnpm evals --history act` | 历次结果，一行一次 | 不花 |
| `pnpm evals --dry` | 检查标准答案对不对 | 不花 |
| `pnpm evals act/click` | 只考一部分 | 花 |
| `pnpm evals act --full` | 考全部 | 花 |
| `pnpm evals act --full --model <模型>` | 用另一个模型考全部 | 花 |
| `pnpm evals --full` | 所有能力，一种一种地考全部。加 `--model` 就是用新模型全考一遍 | 花 |
| `pnpm evals act --against <某次>` | 考完和指定的那次比 | 花 |

## 先做什么

1. 修好“测量出错却判成对”的问题（`apps/cli/src/evals/layout.ts:201-216`）。
2. 能只考一部分，分项打分，存结果，和以前比。
3. 做 act 的考试（点击、填写、下拉框，然后按键、悬停、滚动）。
4. 用脚本生成几张大页面，给 act 和 layout 出更难的题。
5. 之后是 seed 的参数（#1940）、值和状态，最后是数量。

## 代价和不足

- 题目改了以后，旧结果不会提醒你“这道新题还没考过”。要看新题考得怎样，得自己跑一次。
- 考题是我们自己编的页面，全对只说明没有明显的毛病，不保证在真实页面上永远不出错。

## 批准之后

现有的 11 张票是按旧规则写的，不能直接用。你批准这一版后，我改票、再审一次，然后单独问你要不要开票。
