---
source: doc/plugins/run.md
blob: 857c4b03bd33424aa849c2acf8a895af42946798
---

# `run:`

| | |
|---|---|
| **作用** | 在 worktree 里运行一条命令,把它的退出码当作裁决——零为通过,其他一律拒绝。 |
| **写在** | `prepared`、`implement`、`build`、`proposed`、`merge`——红的 `run:` 只有在 `build` 才会买来一轮修复。 |
| **需要** | `run`:命令。`timeout` 默认为 `15m`;`env` 默认为 `[]`,即什么都没有。 |
| **拒绝** | 任何其他步骤、任何它没有声明的字段、`env` 里的 `LINGTAI_*` 名字、`merge` 上通道之后的 `run:`。 |
| **注意** | 红的命令要付出什么,由步骤决定:在 `build`,agent 得到一轮修复;在另外四个步骤,要么问一个人,要么谁也不问——在 `implement`,命令自己的退出码永远不会变成拒绝;见下文。 |

`run:` 是**不需要声明任何东西的扩展点**:Lingtai 自己不做的每一项检查,都是这样一个 `run:`。它阻止这样的变更落地:满足了票的要求,却破坏了构建,因为从来没人编译过它。

## 它做什么

`packages/actions/src/process-action.ts` 里的 `createProcessAction` 通过 shell 在这次 pass 的 worktree 里运行命令,环境只有这个动作声明的那些,外加 `PATH`、`HOME`、`TMPDIR`、`LANG`、`USER`、`LOGNAME`,绝不会有 `LINGTAI_*` 名字。**它在宿主机上运行,不在沙箱里**,即使 `sandbox.required: true` 也一样,所以项目的测试可以在本地端口上启动数据库([安全](../safety.md))。证据是退出码、时长和日志,日志取最后 60 行、不超过 8 000 字节。超时算 `failed`。**它只报告,什么都不发现**(`findings: []`);`pnpm test` 只运行单元那一半。

**`env` 是名字,从来不是值;缺省意味着什么都没有,而不是全部。** 名字从 recipe 的环境文件里解析,先于 `env.allow`/`env.deny`(那是 *agent* 的)。

## 可以声明在哪里

`runPlugin.at` 是 `{ prepared, implement, build, proposed, merge }`(不是 `"*"`:`end` 不运行任何流水线)。在 `merge`,检查放在通道**之前**;在 `implement`,它在 agent **之后**每次都运行,并提交它改动的内容(`doc/writing-a-plugin.md` 里的那一行)。
**红的 `run:` 要付出什么**——只有 `build` 会买一轮修复:

| 红的 `run:` 位于 | pass 怎么做 |
|---|---|
| `prepared` | `blocked`:还没有 agent 运行过,所以 `implement` 不在可选项里。**没有买修复轮。** |
| `implement` | 退回到 agent 自己的提交;`build` 里的那一份是后备。**没有买修复轮。** |
| `build` | 带着错误回到 agent。**一轮修复。** |
| `proposed` | 没有内置的 `judge:` 回应 `check-refused`,所以除非 recipe 声明了一个,否则它会 `blocked` 等一个人。没有声明时**不买修复轮**。 |
| `merge` | `action-refused` 不是任何内置 `judge:` 回应的方向,所以除非 recipe 声明了一个,否则会被 hold 等一个人。没有声明时**不买修复轮**。 |

diff 能够满足的检查属于 `build`;对 agent 所写内容的善后属于 `implement`;其余五个步骤会被拒绝。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 每个裁决、豁免和读取用它来指称这个动作。 |
| `run` | string | 是 | 命令。它的退出码是唯一的通道。 |
| `timeout` | 时长字符串 | 否,默认 `15m` | `30s`、`15m`、`2h`。**解析时不检查格式**:`parseDuration` 在 pass 内部抛出 `"soon" is not a duration like 30s, 15m or 2h`;`lingtai doctor` 能查出来。 |
| `env` | 字符串列表 | 否,默认 `[]` | 交给进程的变量的**名字**。`LINGTAI_*` 名字会被拒绝。 |

## 示例

```yaml
# ~/.lingtai/lingtai/recipe.yml — the install: `git worktree add` copies no node_modules
prepared:
  - name: install
    run: pnpm install --frozen-lockfile
    timeout: 10m
```

```yaml
# ~/.lingtai/lingtai/recipe.yml — the build, where a red one buys a fix round; the `pnpm-workspace` preset puts its check here too
build:
  - name: build
    run: pnpm typecheck && pnpm test
    timeout: 20m
```

```yaml
# packages/conductor/unit/pass.test.ts — a check that gates the merge goes above the lane
merge:
  - name: verify
    run: pnpm typecheck
  - name: land it
    merge:
      strategy: merge-commit
```

## 它拒绝什么

这些都发生在 recipe 解析时,在有 worktree 或花任何钱之前。

```yaml
# 1. a step it does not serve
review:
  - name: build
    run: pnpm test
---
# 2. a field it does not declare
build:
  - name: build
    run: pnpm test
    model: opus
---
# 3. one of Lingtai's own names
build:
  - name: build
    run: pnpm test
    env: [LINGTAI_DATABASE_URL]
```

1. > the "build" action is a "run" at the "review" step, and `run:` does not implement `review` —
   > it serves `prepared`, `implement`, `build`, `proposed`, `merge`: … A command that decides whether the diff stands is a `run:` at `build`.
2. > … "run" declares no "model" field — what it declares is "name", "run",
   > "timeout", "env". A plugin refuses a field it does not understand.
3. > … "LINGTAI_DATABASE_URL" is one of Lingtai's own names and cannot be declared
   > for an extension — every name Lingtai reads for itself begins "LINGTAI_".

`merge` 上通道之后的 `run:` 会被拒绝:*… Write it before the lane.*

## 相关

- [`plugins/index.md`](index.md)——这十四个插件,以及各自服务哪个步骤。
- [`watch.md`](watch.md)——在 `proposed` 上对 diff 的 glob 做 hold,这是 `run:` 做不到的。
- [`human.md`](human.md)——在 `proposed` 上问一个人。
- [`reference.md`](../reference.md)——`env` 和 recipe 的环境文件。
- [writing-a-plugin.md](../writing-a-plugin.md)——编写一个插件,而不是声明一个。
