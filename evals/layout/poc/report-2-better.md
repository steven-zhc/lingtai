> **这份报告里的回答是脚本写的，没有问过任何模型。** 理由、花费和用时也是脚本给的，日期是拨快的；题目、页面、打分、比较和判断是真的代码跑出来的。由 `evals/layout/poc/flow.sh` 生成。

# layout：建议采用

**和在用的比：变好。** 2 道题变好，没有题变差。

**理由：** （这段理由是脚本写的）名字相近的标题，和页面上没有的元素，在用的那版常常认错，这次都认对了，花费差不多。`align/bar-middle` 有波动：有一遍说找不到 logo，可以留意。

**要采用，运行：** `pnpm evals layout --adopt 2027-01-01-0358`

## 考的是什么

|  | 这次 | 在用的 |
|---|---|---|
| git commit | `6b7149cb9` | `5fa7b1d3a` |
| 提示词 | `42e96ae09f73`，**改过** | `55815187583d` |
| 模型 | `claude-haiku-5-5`，写在 `packages/verify/src/ports.ts` 的 `STEP_MODEL` | 一样 |
| 哪一次 | 2027-01-01 03:58 | 2027-01-01 03:54 |

提示词在 `packages/verify/src/run.ts` 的 `placePrompt`。用代码打分，第 1 版规则。这一版提示词和模型是第 1 次考全部，没有更早的结果。

## 这次的结果

**20 道题全部做对，达到标准。** 全部考完，没有中断。

- 先考的 60 遍，做对 59 遍。
- 只错一遍、再考三遍的题：1 道。`align/bar-middle`，2 / 3，再考 3 / 3。

| 打分项 | 前三遍里过了几遍 |
|---|---|
| 答得出来 | 60 / 60 |
| 元素对 | 59 / 60 |

一共花了 $0.045，其中写总结 $0.010。

从开始到结束用了 14 秒。等模型的时间，各遍相加是 1 秒，同时考的几道题各算各的。

## 和在用的比

两次的 20 道题完全一样，都能比。遍数、花费和等模型的时间只算每道题的前三遍；做对的题，算上再考的。

|  | 在用的 | 这次 |  |
|---|---|---|---|
| 做对的题 | 18 / 20 | 20 / 20 | 多 2 道 |
| 做对的遍数 | 56 / 60 | 59 / 60 | 多 3 遍 |
| `align` 场景 | 14 / 16 | 16 / 16 | 多 2 道 |
| `space` 场景 | 4 / 4 | 4 / 4 | 一样 |
| 留到最后的题 | 6 / 6 | 6 / 6 | 一样 |
| 正式代码又问了一次的遍数 | 6 | 7 | 多 1 遍 |
| 花费 | $0.033 | $0.034 | 多 2% |
| 等模型的时间，各遍相加 | 1 秒 | 1 秒 | 多 1% |

### 变好的：2 道

| 题目 | 在用的 | 这次 | 在用的错在哪里 |
|---|---|---|---|
| `align/headings-near-names` | 1 / 3 | 3 / 3 | 元素：要的是 `heading "Queued"`，给的是 `heading "Queue"` |
| `align/missing-element` | 1 / 3 | 3 / 3 | 元素：页面上没有 `img`，却给了 `heading "Board"` |

### 变差的：没有

### 有波动的：1 道

只差一遍，不算变好或变差。

| 题目 | 在用的 | 这次 | 这次错在哪里 |
|---|---|---|---|
| `align/bar-middle` | 3 / 3 | 2 / 3，再考 3 / 3 | 元素：要的是 `img "Lingtai logo"`，说找不到 |

### 两次都错的：没有

## 提示词

### 改了什么

```diff
 If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.
+A name must match in full: "Queue" is not "Queued"; where the page has no such element, answer null.
```

### 发给模型的完整例子：比较两个元素

前面的说明是模板，每道题都一样；后面的内容每道题不同，这里填的是 `entry.ts` 里固定的样例。

```text
You name elements on a web page for an acceptance test.
You get one or two descriptions, A and B, and an accessibility snapshot where elements carry [ref=eN].
Return the ref of the one element each description names, taking the outermost element of the thing described. The two descriptions name two different elements.
If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.
A name must match in full: "Queue" is not "Queued"; where the page has no such element, answer null.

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
A name must match in full: "Queue" is not "Queued"; where the page has no such element, answer null.

Description A: the heading "Card"

Snapshot:
- heading "Card" [level=2] [ref=e1]
```

</details>

---

每道题每一遍的回答和打分在 `2027-01-01-0358.json`。
