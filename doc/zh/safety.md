---
source: doc/safety.md
blob: c3a5839bc01b4f3183dc1b1e65b7ae1f0c0486f4
---

# 安全

*智能体能读什么、写什么、触达什么*

Lingtai 启动的智能体可以运行在一个沙箱边界之内:[`srt`](https://github.com/anthropic-experimental/sandbox-runtime),使用 Lingtai 写下的策略([ADR 0127](decisions/0127-what-an-agent-can-reach.md))。新项目默认启用沙箱;没有 `sandbox:` 块的配方不带沙箱运行。

![每次智能体运行都处在同一个 srt 沙箱之内:它读写自己的 worktree 和临时目录,只能访问允许列表中的主机,并且拿不到你的密钥、登录凭据和 Lingtai 自己的状态。被拒绝的连接会被记录,并显示在看板的 Sandbox 标签页上,遥测主机除外;被拒绝的文件读取不会被报告。](img/sandbox.svg)

[以完整尺寸打开这张图](img/sandbox.svg)。

## 沙箱拒绝什么、允许什么

<!-- site: cards -->
- **读取。** 除下列之外的一切:`~/.ssh`、`~/.aws`、`~/.config/gh`、`~/.gnupg`、`~/.netrc`、`~/.docker/config.json`、`~/.kube`、`~/.npmrc`、`~/.claude/.credentials.json`、整个 `~/.lingtai`,以及项目自己的 `deny`。macOS 的 `~/Library/Keychains` 和 Linux 的 `/var/run/docker.sock` 也一样。这次运行的 worktree、仓库镜像(`~/.lingtai/repos/<project>.git`)和缓存,会在 `~/.lingtai` 之内重新被允许;镜像里有每一个提交和引用,而不只是检出的内容。

- **写入。** 一份允许列表:worktree、镜像、临时目录、项目的缓存和它的 `write`。每个运行时再加一个目录:Claude Code 加它自己的配置目录,Codex 加 `~/.codex` 的全部,但 `config.toml`、`AGENTS.md` 和 `rules` 除外,所以 Codex 运行即使配方里没有任何 `write`,也能修改 `~/.codex/auth.json`。镜像的 `config`、`hooks/` 和 `info/` 不可写,所以运行无法让 git 执行它的代码。

- **网络。** 内置主机(Anthropic、OpenAI、`claude.ai`、npm、GitHub)加上项目的 `network.allow`,别无其他。Copilot 运行,且只有它,还会访问 `*.githubcopilot.com` 并写入 `~/.copilot`。被拒绝的连接会显示在任务页面的 Sandbox 标签页上,如果运行随后失败,该步骤会停下来等你处理,不给修复轮(无论如何都成功的运行会继续往下走);`sentry.io` 之类的遥测主机会被拒绝,但不显示。

- **被包裹的。** Claude Code、Codex、每一个 `run:` 命令和基线检查。**不被包裹的:**订阅者,以及合并通道自己的 `git`,它负责推送和合并。

## 打开它

setup 会为新项目询问并写下答案;它从不写 `required`,也不碰已有的配方。手动操作时,把这个块加到 `~/.lingtai/<project>/recipe.yml`:

```yaml
sandbox:
  enabled: true # default true inside a present block; false is the explicit off
  required: true # default false; true refuses the project on a host that cannot sandbox
  network:
    allow: [pypi.org, files.pythonhosted.org] # added to the built-in hosts, never removing one
  write: [~/work/fixtures] # added to the writable paths
  deny: [~/secrets] # added to the unreadable paths
```

条目只增不减,路径是 `~/…` 或绝对路径,受保护的路径会被拒绝;每条规则见[参考](reference.md#what-a-run-may-reach--sandbox-the-recipes)。沙箱中的 Claude Code 或 Copilot 运行无法使用你的登录;它改用的令牌只需创建一次:[要求](requirements.md#tokens-for-a-sandboxed-run)。`lingtai doctor` 会检查主机(同样见那里)。

## 沙箱不覆盖什么

- **运行自己的凭据在沙箱里是可读的**:Claude Code 运行的长期令牌、Copilot 运行的令牌,以及 Codex 的登录(`~/.codex/auth.json`)。每次运行都只能访问允许列表中的主机,而吊销令牌要由你来做。
- **被拒绝的文件读取不会被报告。**`srt` 会报告被拒绝的连接,而不报告被拒绝的文件访问,所以运行会看到一个错误,而你什么也看不到。
- **`srt` 是研究预览版**,固定在一个版本,并在每次运行时记录。
- **在 macOS 上,一次运行可以读取其他进程的命令行**,因此片刻之间也能读到另一次运行的网络 id,它给出的是那个项目的允许列表,仅此而已。
- **在 Linux 上每个 Unix 套接字都可以访问**,按名字被禁止读取的除外,例如 `/var/run/docker.sock`。在 macOS 上只有钩子套接字目录可以。

`gh` 对沙箱中的智能体是关闭的:`~/.config/gh` 被拒绝,所以它无法以你的身份在 GitHub 上行动。Lingtai 自己在沙箱之外推送和合并。

## 当主机无法使用沙箱

<!-- site: pair -->
- **`required: false`** 默认值。运行会**不带沙箱**继续,并且每一次都有标记。项目处于*降级*状态;`lingtai doctor` 会这么说。
- **`required: true`** 配方解析时项目就被拒绝,并*停止*,直到主机能使用沙箱。如果主机在一次尝试进行当中失去了沙箱,这次尝试会失败,不给修复轮。

**在这个版本里,Antigravity 在任何主机上都不能带沙箱运行**:它不带沙箱运行,而 `required: true` 会拒绝指定了它的配方。

不带沙箱时,智能体能读你能读的任何文件,包括 `~/.lingtai/config.yml` 和 `~/.ssh`。运行时自己的设置能收窄什么,见[操作指南](operating.md#what-your-own-runtime-configuration-can-narrow)。在每一级,智能体都在它自己的 worktree 里工作,它的环境被过滤成少数几个变量加上你的项目声明的那些,而设定它的关卡的配方在 worktree 之外。

参考:[要求](requirements.md)、[CLI](cli.md)、[操作](operating.md)、[SECURITY.md](../SECURITY.md)。

## 下一章

[设置智能体](agents.md)
