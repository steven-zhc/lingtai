> 样例：数字、commit 和模型的回答都是编的，题名是真的。实际的文件是 `evals/layout/results/2027-01-09-1410.md`。

# layout：建议采用

**和在用的比：变好。** 2 道题变好，没有题变差。

**理由：** 名字相近的标题，和页面上没有的元素，在用的那版常常认错，这次都认对了。花费和时间差不多。`bar-middle` 有一遍没认出 “Lingtai logo”，再考三遍都对，算波动，可以留意。

**要采用，运行：** `pnpm evals layout --adopt 2027-01-09-1410`

## 考的是什么

| | 这次 | 在用的 |
|---|---|---|
| git commit | `a1b2c3d4e` | `c3b2f0d2b` |
| 提示词 | `7d20e9b1c4f8`，**改过** | `bdae62c4535a` |
| 模型 | `claude-haiku-5-5`，写在 `packages/verify/src/ports.ts:8` | 一样 |
| 哪一次 | 2027-01-09 14:10 | 2027-01-05 09:30 |

提示词在 `packages/verify/src/run.ts` 的 `placePrompt`。用代码打分，第 1 版规则。这一版提示词和模型是第 1 次考全部，没有更早的结果。

## 这次的结果

**20 道题全部做对，达到标准。** 全部考完，没有中断。

- 先考的 60 遍，做对 59 遍。
- 只错一遍、再考三遍的题：1 道，`align/bar-middle`，再考的三遍都对。

| 打分项 | 前三遍里过了几遍 |
|---|---|
| 答得出来 | 60 / 60 |
| 元素对 | 59 / 60 |

一共花了 $0.043，其中写总结 $0.010。

## 和在用的比

两次的 20 道题完全一样，都能比。遍数、花费和用时只算每道题的前三遍；做对的题，算上再考的。

| | 在用的 | 这次 | |
|---|---|---|---|
| 做对的题 | 18 / 20 | 20 / 20 | 多 2 道 |
| 做对的遍数 | 56 / 60 | 59 / 60 | 多 3 遍 |
| `align` 场景 | 14 / 16 | 16 / 16 | 多 2 道 |
| `space` 场景 | 4 / 4 | 4 / 4 | 一样 |
| 留到最后的题 | 6 / 6 | 6 / 6 | 一样 |
| 花费 | $0.031 | $0.032 | 多 3% |
| 用时 | 142 秒 | 145 秒 | 多 2% |

### 变好的：2 道

| 题目 | 在用的 | 这次 | 在用的错在哪里 |
|---|---|---|---|
| `align/headings-near-names` | 1 / 3 | 3 / 3 | 元素：要的是标题 “Queued”，给的是 “Queue” |
| `align/missing-element` | 1 / 3 | 3 / 3 | 元素：页面上没有 logo，却给了一个 |

### 变差的：没有

### 有波动的：1 道

只差一遍，不算变好或变差。

| 题目 | 在用的 | 这次 | 这次错在哪里 |
|---|---|---|---|
| `align/bar-middle` | 3 / 3 | 2 / 3，再考 3 / 3 | 元素：要的是图片 “Lingtai logo”，说找不到 |

### 两次都错的：没有

## 提示词

### 改了什么

```diff
 If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.
+A name must match in full: "Queue" is not "Queued".
```

### 发给模型的完整例子：比较两个元素

前面的说明是模板，每道题都一样；描述和 Snapshot 每道题不同，这里填的是 `entry.ts` 里固定的样例。

```text
You name elements on a web page for an acceptance test.
You get one or two descriptions, A and B, and an accessibility snapshot where elements carry [ref=eN].
Return the ref of the one element each description names, taking the outermost element of the thing described. The two descriptions name two different elements.
If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.
A name must match in full: "Queue" is not "Queued".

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
A name must match in full: "Queue" is not "Queued".

Description A: the heading "Card"

Snapshot:
- heading "Card" [level=2] [ref=e1]
```

</details>

---

每道题每一遍的回答和打分在 `2027-01-09-1410.json`。
