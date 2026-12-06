# 0133 — 实现的 agent 通过 conductor 试跑自己的脚本，浏览器和环境都在沙箱外

**状态** 草稿（中文先写，定稿后翻成英文放到 `doc/decisions/`）· 2026-12-03 · 未实现

## 背景

[ADR 0132](../0132-a-ticket-is-accepted-by-a-script-written-from-it.md) 定的是**验收**：`design` 写脚本，`build` 由 conductor 在沙箱外起环境、开浏览器、跑脚本，结果算数。

这里定的是另一件事：**实现的 agent 在写代码的过程中，看到跑起来的页面。** 人写前端时会一边改一边打开页面看；`implement` 的 agent 现在只能读代码、跑单元测试。#1680 就是一例：agent 要调试一个会开浏览器的测试，Chromium 在沙箱里起不来，它只好停下来问人。

[实验 023](../../experiments/023-a-sandboxed-agent-reaches-one-port.md) 量过让 agent 在沙箱里自己访问：

- 沙箱里直接连本机端口，被拒；
- 经 srt 自己的代理、白名单写 `localhost:<端口>`，可以只放行这一个端口；
- Chromium 在沙箱里一启动就崩，要加 `--single-process` 才起得来；
- srt 的 `allowLocalBinding` 会放行本机所有端口，包括 board 和数据库，排除；
- 只在 macOS 上量过。Linux 上 srt 用 bubblewrap 的独立网络空间，情况不同。

所以不在沙箱里开浏览器，也不让 agent 自己起程序。

## 决定

1. **试跑是 conductor 提供的服务。** agent 发一个请求，conductor 在沙箱外用 agent 的工作树起环境、开浏览器、跑完，把结果交回给 agent。沙箱一点不放宽；Mac 和 Linux 的沙箱差异不影响它；浏览器正常多进程运行。环境和浏览器的代码与 `build` 的验收是同一套（`@lingtai/verify`、`verify.environments`，0132 §5、§6）。

2. **通道是 agent 已经在用的 hook socket。** `lingtai-hook` 在沙箱里连一个 unix socket，写一行、读一行（`packages/hook/src/lingtai-hook.ts:55-72`）；沙箱放行这个目录，并且对 agent 只读（`packages/sandbox/src/policy.ts:101-103`、`:156`）。agent 用的是一条命令 `lingtai-try <脚本文件>`，替它发请求、等回答、打印结果。

3. **请求只能带 agent 自己写的脚本。** 格式和验收脚本一样（`given:` / `do:` / `check:` / `look:`，0132 §1、§2）。conductor 不替它跑验收脚本，也不告诉它验收脚本里写了什么。

   | 请求字段 | 含义 |
   |---|---|
   | `runId` | 哪一次运行；conductor 用它找到 attempt 的工作树和环境 |
   | `script` | agent 写的脚本原文 |
   | `fresh` | 是否先按当前工作树重启环境；默认复用已经起好的 |

   | 回答字段 | 含义 |
   |---|---|
   | `status` | `passed` / `failed` / `broken`（环境起不来，或 `given:` 失败） |
   | `steps` | 每一步的结果；失败的那一步带模型读到的值和理由 |
   | `screenshots` | 每步截图的路径，在沙箱允许 agent 读的目录里 |
   | `spentUsd` | 这次请求花了多少 |
   | `left` | 这个 attempt 还剩几次、还剩多少钱 |

4. **环境从工作树起，包括还没 commit 的改动。** 第一次请求时起，之后复用，`fresh` 时重启；`implement` 那一次运行结束时停掉。进程组照 0132 的规矩记下来，daemon 死了由 reconcile 清理（#1648）。**健康检查通过之后才跑请求**（`verify.environments.<名>.ready`）；没通过时请求等着，不按时间间隔限制 agent 问的频率。

5. **限额在 recipe 里，有默认值，用户可改。** 写在 `verify.try` 下：

   | 键 | 默认 | 超出时 |
   |---|---|---|
   | `tries` | 10 次 / attempt | 拒绝，回答说已用完 |
   | `spend` | $2 / attempt | 拒绝；每次模型调用照常记一条 `RunSpent` |
   | `concurrency` | 1 | 排队 |
   | `timeout` | 5 分钟 / 请求 | 这次算 `failed`，理由写"超时" |
   | `ready` | 3 分钟 | 环境没起来，算 `broken` |

   环境要多久起来因项目而异，所以 `ready` 单独一项，不和 `timeout` 混在一起。

6. **试跑的结果不算数。** agent 自己跑出来的绿不是验收；`build` 照常跑验收脚本，只有那个结果决定红绿（0132 §4）。每次请求在 pass 的流上追加一条事件，带脚本、状态、花费和截图路径，供以后对照实验用。

7. **谁能看到验收脚本，按角色分。**

   | 角色 | 能不能看 |
   |---|---|
   | 写脚本的 agent（`design`） | 能，脚本是它写的 |
   | 实现的 agent（`implement`，包括修复轮） | **不能** |
   | 跑验收的一方（`build` 时的 conductor 和运行器） | 能 |
   | review 的 agent | 不限制 |

   这改了 0132：现在脚本在 `design` 提交进工作树，`implement` 读得到、改不了（0132 §1、§7）。改成实现的 agent 读不到，脚本就不能在 `implement` 期间留在它的工作树里。先这样跑，看测试能不能收敛；收不敛，再改成只读。

8. **修复轮拿到的是失败的那一步，不是整份脚本。** `build` 验收红了，修复的 agent 照 0132 §7 得到失败那一步的原文、截图路径和模型的理由。这会透露脚本的一行，接受这个代价：不知道哪一步红了，就没法修。

## 待定

- **脚本在 `implement` 期间放哪里。** 候选：`design` 把脚本写在运行目录（`~/.lingtai/runs/<project>/<runId>/`，沙箱外），`build` 验收通过后由 conductor 提交进分支，PR 里照样有这个文件；或者放在一个 agent 碰不到的 git ref 上。两种都要改 0132 §1 的"脚本是仓库里的文件"和 §7 的"`implement` 改了就 `AgentFailed`"。
- **`Disputed`（0132 §7）。** 修复的 agent 只看得到失败那一步，还能不能判断"脚本错了"？
- **`lingtai-try` 怎么给到 agent。** 是 PATH 上的一条命令，还是 MCP 工具；Codex、Copilot 这些 runtime 都要能用。
- **截图放哪个目录**，agent 读得到、又不在工作树里。
- **`tries` 和 `spend` 的默认值**：照实验 022 量过的单次脚本花费核一下再定。

## 后果

- `implement` 的说明里要告诉 agent 有 `lingtai-try`、怎么用、还剩多少额度。
- 没写 `verify.environments` 的项目没有试跑：请求直接拒绝，说明原因。
- 开浏览器的测试（像 `packages/verify/integration/`）agent 不在本地跑；它们由 CI 检查。

## 没做的

- 对照实验（试跑对实现质量和花费的影响），见 [研究](../../research/test-env-for-agents/README.md)。
- Linux 上的环境和浏览器在沙箱外跑，本身不受影响；但没在 Linux 上实际跑过一次完整的试跑。
