> **这份报告里的回答是脚本写的，没有问过任何模型。** 理由、花费和用时也是脚本给的，日期是拨快的；题目、页面、打分、比较和判断是真的代码跑出来的。由 `evals/layout/poc/flow.sh` 生成。

# layout：不建议采用

**还没有在用的版本可比。** 20 道题，做错 2 道。

**代码的判断：** 还没有在用的版本可比，所以一道都不能错；这次错了 2 道，所以不建议采用。

**理由：** （这段理由是脚本写的）`align/headings-near-names` 把 “Queue” 当成了 “Queued”，`align/missing-element` 在没有 logo 的页面上给了标题，都错在元素。先让提示词说清楚名字要完全一样。

**已经在用，或者仍然要采用，运行：** `pnpm evals layout --adopt 2027-01-01-0354`

## 考的是什么

|  | 这次 |
|---|---|
| git commit | `5fa7b1d3a` |
| 提示词 | `55815187583d` |
| 模型 | `claude-haiku-5-5`，写在 `packages/verify/src/ports.ts` 的 `STEP_MODEL` |
| 哪一次 | 2027-01-01 03:54 |

提示词在 `packages/verify/src/run.ts` 的 `placePrompt`。用代码打分，第 1 版规则。这一版提示词和模型是第 1 次考全部，没有更早的结果。

## 这次的结果

**20 道题做对 18 道，没达到标准。** 标准是一道都不错。全部考完，没有中断。

- 先考的 60 遍，做对 56 遍。
- 没有只错一遍、要再考三遍的题。

| 打分项 | 前三遍里过了几遍 |
|---|---|
| 答得出来 | 60 / 60 |
| 元素对 | 56 / 60 |

一共花了 $0.043，其中写总结 $0.010。

从开始到结束用了 13 秒。等模型的时间，各遍相加是 1 秒，同时考的几道题各算各的。

## 做错的题

### 做错的：2 道

| 题目 | 做对几遍 | 错在哪里 |
|---|---|---|
| `align/headings-near-names` | 1 / 3 | 元素：要的是 `heading "Queued"`，给的是 `heading "Queue"` |
| `align/missing-element` | 1 / 3 | 元素：页面上没有 `img`，却给了 `heading "Board"` |

## 提示词

### 发给模型的完整例子：比较两个元素

前面的说明是模板，每道题都一样；后面的内容每道题不同，这里填的是 `entry.ts` 里固定的样例。

```text
You name elements on a web page for an acceptance test.
You get one or two descriptions, A and B, and an accessibility snapshot where elements carry [ref=eN].
Return the ref of the one element each description names, taking the outermost element of the thing described. The two descriptions name two different elements.
If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.

Description A: the heading "Totals"
Description B: the button "Close"

Snapshot:
- generic [active]:
  - heading "Totals" [level=2] [ref=e1]
  - button "Close" [ref=e2]
```

<details>
<summary>另一种：一个元素和窗口比，没有描述 B</summary>

```text
You name elements on a web page for an acceptance test.
You get one or two descriptions, A and B, and an accessibility snapshot where elements carry [ref=eN].
Return the ref of the one element each description names, taking the outermost element of the thing described. The two descriptions name two different elements.
If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.

Description A: the heading "Card"

Snapshot:
- heading "Card" [level=2] [ref=e1]
```

</details>

---

每道题每一遍的回答和打分在 `2027-01-01-0354.json`。
