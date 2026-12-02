# 验收里的样式检查：比什么，怎么比

**开始于** 2026-12-02 · **状态** 调研完，未决定。#1642 hold 着，等写过几个页面的验收脚本、看到实际出现的样式问题再定。

## 问题

[ADR 0132](../decisions/0132-a-ticket-is-accepted-by-a-script-written-from-it.md) §2 定了一种检查：`check: style <property> of <description> = <value>`。由模型找到元素，代码读 `getComputedStyle`，值可以写成 `var(--x)`，在同一页面上解析。#1642 按这个做，两个 attempt 都没做成。第二个 attempt 的 judge 和 triage 都判为**方向错**（seq 81155、81177），三个 blocker 都来自同一个做法：

- 期望值先写到一个探针元素上，再读探针的 computed style，拿来和目标比；
- 探针和目标的布局上下文不同，`%`/`em` 宽度、flex 收缩、`!important` 规则、border 默认值，算出来都不一样；
- 写入无效值时 `setProperty` 不报错，探针保留旧值，所以 `display = nonsense` 也能通过；
- `var()` 是用字符串拼接替换的，`var(--n)px` 被拼成 `20px`，而浏览器会判它无效。

修掉探针还不够。**比某条 CSS 属性的值，这个尺子本身就有问题**：

1. 写验收脚本的 agent（`design`）和实现页面的 agent（`implement`）不是同一个。同一个视觉效果，两边很可能选不同的写法。
2. **元素结构**也会不同。宽度可能写在 wrapper 上，颜色可能是从父元素继承来的，层级也可能多一层或少一层。断言绑定在"某个元素的某条属性"上，实现一换结构就红，哪怕页面看起来完全一样。
3. 单位本身问题不大：`getComputedStyle` 返回的布局长度都是 px，实现写 `15rem` 和写 `240px` 读出来一样；颜色也一律是 `rgb(…)`。单位之所以出问题，是因为 0132 允许**期望值**写 `%`、`em`、`var()` 拼接，于是需要一个东西来解析期望值，探针就是这么来的。

所以真正的问题是：**一张票的样式要求，要用什么尺子来量，才能不管实现怎么写都量得准？**

## 业界和文献的三种做法

| 做法                   | 代表                                                                                                                                                           | 比的是什么                     | 放到我们这里                                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 截图像素对比           | Playwright `toHaveScreenshot`（`maxDiffPixels` / `maxDiffPixelRatio` 作容差）；Applitools 的 Strict 级别                                                       | 同一个页面，这次的截图和基准图 | **不适合做验收。** 它回答的是"和上次一样吗"，适合防回归。验收时还没有实现后的基准图；拿设计稿截图去比，字体、数据、结构的任何差别都会变成红 |
| 渲染后的几何和颜色断言 | Galen：用 DSL 写元素之间的**相对**关系（在谁下面、和谁对齐、宽度范围），出错时截图标出元素；Design2Code 的低层指标：按文字把两边的块配对，再比位置、文字、颜色 | 浏览器排版**之后**的盒子和颜色 | **最适合。** 不看 CSS 怎么写，也不看 DOM 层级，只看用户看到的结果                                                                           |
| 视觉模型看截图         | Design2Code、UI2Code^N 用 VLM 给"渲染图和参考图像不像"打分，或者做成对比较；WebRISE 把 DOM 断言和截图判断合在一起，**拿不准算不通过**                          | 整体像不像                     | 适合整体判断，就是我们的 `look:`。但它对细小差异看得不准（DiffSpot），不能拿来判"这个颜色差了一点"                                          |

支持这个划分的几条证据：

- **DOM 比较在结构变动时误报很多。** Mahajan 等人（ICST 2016）用感知图像差分定位视觉缺陷，并指出：DOM 结构大改时，DOM 比较的方法会给出大量错误的根因；只有结构没怎么变时它才可靠。
- **同一个页面有很多种写法。** Design2Code 的作者说，很多不同的实现会渲染出同一个页面，代码上的小差别又可能造成渲染上的大差别。所以他们评估时比渲染结果，不比代码。
- **只看 DOM 会漏掉 CSS 造成的视觉 bug。** 一份视觉回归工具的专利写到，UI 自动化测试通常只检查 DOM 元素在不在，CSS 造成的视觉问题查不出来。Porto 的论文从另一面说：DOM 变了但外观没变时（例如照着设计稿对齐），基于 DOM 的方法也有局限。
- **拿不准就不算过。** WebRISE 把含糊、证据不足的视觉判断记为 UNCERTAIN，不当作通过。这和我们"一个人兜底"的规则一致。
- **商业工具也分了级。** Applitools 有 Strict、Layout（忽略内容，只看布局和结构）、Ignore Colors 等级别，建议全局用 Strict，再按区域放宽。这说明"比什么"本身就要选。

没找到直接比较"感知差分"和"computed style 断言"的论文。

## 我们可以怎么做（倾向，未决定）

**断言只描述渲染结果，不描述 CSS 写法。**

1. **元素按用户看到的方式找。** 用角色或文字，比如"PR 标题""摘要卡片"，不用选择器和层级。这一点 0132 已经是这样，由模型挑元素。
2. **只断言看得见的事实：**
   - **几何**：溢出（`overflow … = none` 已经是比盒子，没有这个问题）、对齐、上下左右次序、大致尺寸。尺寸一律按渲染后的 px 比，带容差。
   - **颜色**：文字或背景实际渲染出的颜色，对照设计稿的色板（style table）。期望值写色板里的名字或 `rgb(…)`，允许一点色差；不写 `var()` 拼接。
   - 不断言"某条 CSS 属性等于某个值"。
3. **整体像不像设计稿，交给 `look:`。** 和设计稿截图做成对比较；回答 INVALID 时交给人。0132 §9 规定，`look:` 要观察二十张票之后才决定是否把它作为门禁，在那之前它不会让验收变红，所以现阶段它只提供证据。
4. **像素对比留给回归。** 一个页面落地之后，它的截图才能当基准；这是 PR 层 verify 或者 0.18 的事，不进 `build` 的验收。

要是这样定，0132 §2 的 `check: style` 那一行要改：期望值只接受渲染后的量（px、`rgb(…)`、色板名），并增加几何类的检查。#1642 也要按改后的写法重写，可能缩成"颜色对色板 + 盒子几何"两种。

## 还要看的

1. 写几个页面的验收脚本，把 018 里的样式问题和新发现的都列出来，逐个看能不能用"几何 + 颜色 + `look:`"写出来，写不出来的是哪几种。
2. 颜色容差取多少？用哪种色差公式（例如 ΔE），还是只要求和色板里的某个颜色完全相等。
3. 几何断言的语法：参考 Galen 的写法（`below`、`aligned`、`width 200 to 240px`），还是只做我们真用得到的几种。
4. `look:` 的成对比较需要设计稿截图。设计稿从哪来（`doc/design/*.html` 的截图？），脚本里怎么引用？

## 来源

- [Mahajan et al., Using Visual Symptoms for Debugging Presentation Failures in Web Applications (ICST 2016)](https://viterbi-web.usc.edu/~halfond/papers/mahajan16icst.pdf)
- [Visual Regression Testing（Porto 论文）](https://repositorio-aberto.up.pt/bitstream/10216/160865/2/681769.pdf)
- [Visual regression testing tool（USPTO 专利）](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10146753)
- [WebRISE: Requirement-Induced State Evaluation for MLLM-Generated Web Artifacts](https://arxiv.org/pdf/2606.03220)
- [Beyond Pixel Diffs: Benchmarking Image Change Captioning for Web UI Visual Regression Testing](https://arxiv.org/abs/2607.01728v1)
- [DiffSpot: Can VLMs Spot Fine-Grained Visual Differences in Web Interfaces?](https://arxiv.org/pdf/2605.29615v1)
- [Design2Code: Benchmarking Multimodal Code Generation for Automated Front-End Engineering](https://arxiv.org/pdf/2403.03163)
- [UI2Code^N: UI-to-Code Generation as Interactive Visual Optimization](https://arxiv.org/pdf/2511.08195)
- [The Art Of Layout Testing With Galen Framework（Smashing Magazine）](https://www.smashingmagazine.com/2016/06/the-art-of-layout-testing-with-galen-framework/)
- [Testing Web Page Layouts Using Galen Framework Tests Generated By The Mockup Tool](https://www.researchgate.net/publication/338936872_Testing_Web_Page_Layouts_Using_Galen_Framework_Tests_Generated_By_The_Mockup_Tool)
- [Applitools: match levels](https://applitools.com/docs/eyes/concepts/best-practices/match-levels)
- [Playwright: SnapshotAssertions](https://playwright.dev/docs/api/class-snapshotassertions)
