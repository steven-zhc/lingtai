# eval 用来做什么，怎么跑

> 已过时。请看 `solution-v8.md`。

版本 4 · 2026-12-31 · 等你批准 · 代码按 `c3b2f0d2b` 核对

这一版在第 3 版上补了两节：**目录怎么管理**、**结果的 JSON 格式**。其他内容没变。整份方案还没有独立审查过。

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

判断“提示词和模型是不是一样”，代码里已经有了：`measured()`（`packages/verify/src/abilities.ts:331-339`）。第 2 版另外设计的那套“要不要重考”的规则，整套去掉。

## 怎么跑

1. **题目分三层：能力、场景、题目。** 每个场景一个文件夹，例如 `act/click`、`layout/align`。
2. **可以只考一部分**，改提示词时用，很快看到结果。这时不碰留到最后的题，也不算通过。
3. **`--full` 考全部，只有它能说明“准备好了”。** 每道题考三遍，误报不超过上限，其他错误一个都不能有。先考平时题，没过就停。花到 $5 也停，算没跑完。
4. **分项打分，每项写理由，全对才算对，不算总分。**
5. **考试本身出错，不算模型的错。** 记为“没跑完”，写明原因。
6. **结果存成 JSON**，格式见下面。展示（Markdown、HTML）以后再做，从 JSON 生成。

## 目录怎么管理

分两处：**题目和正式结果在仓库里，过程和只考一部分的结果在 `LINGTAI_HOME` 里。**

仓库（提交到 git）：

```
evals/
  README.md                          怎么用（#1942）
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
3. **加一道题**，就加一个文件夹，里面放 `case.json` 和 `page.html`。**加一种能力**，就在 `evals/` 下加一个文件夹。
4. **每次考试用开始的时间命名**（UTC，到分钟）。同名的已经有了就拒绝，不覆盖。
5. **没过或没跑完的 `--full` 也存进仓库**，免得只看得到好的结果。如果结果写不进仓库，就留在本机，并在屏幕上说明。
6. **结果只增加，不修改，也不自动删除。** 本机的可以随时手动删，只是以后不能再和它比。
7. **提交由你来做。** 命令只写文件，不会自己提交。
8. **现有的东西：** layout 的 20 道题搬进 `align/`（16 道）和 `space/`（4 道），内容不变。两份旧的 `.md` 结果留着，但不参加比较。

`case.json`，layout 的（现在就是这样）：

```json
{
  "step": "check: align left of the heading \"Totals\" and the button \"Close\"",
  "expect": "pass",
  "a": "heading \"Totals\"",
  "b": "button \"Close\"",
  "why": "the button starts 1 px right of the heading, which the 1 px tolerance allows",
  "heldOut": true
}
```

act 的（新的，`effect` 是做对之后页面上应该出现的字）：

```json
{
  "step": "do: click the title of PR #1960",
  "element": "link \"Fix login\"",
  "action": "click",
  "value": null,
  "effect": "[opened PR #1960]",
  "why": "only the title link opens the PR; the card around it does nothing",
  "heldOut": false
}
```

`heldOut` 是 `true`，就是留到最后的题，只有 `--full` 才考。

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
    { "name": "align/align-1px-apart", "heldOut": true, "why": "the ordinary cases fail" }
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
| `pnpm evals --list` | 有哪些能力，上次结果如何，提示词和模型之后变过没有 | 不花 |
| `pnpm evals --history act` | 历次结果，一行一次 | 不花 |
| `pnpm evals --dry` | 检查标准答案对不对 | 不花 |
| `pnpm evals act/click` | 只考一部分 | 花 |
| `pnpm evals act --full` | 考全部 | 花 |
| `pnpm evals act --full --model <模型>` | 用另一个模型考全部 | 花 |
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
