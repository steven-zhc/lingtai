---
source: doc/agents.md
blob: eddaea8cfca2cf8dbe293f13a124cc31b941dd97
---

# 设置智能体

每个智能体在被票指名之前,都必须在这台机器上准备好。下面每一节都有相同的四个部分:安装并登录、沙箱中的运行另外需要什么、可以在哪里指定它,以及如何检查它。setup 卡片上的 `agent ✓` 只表示已在这里登录,别无其他;缺少沙箱令牌会在 `lingtai doctor` 里显示。

Copilot 和 Antigravity 比前两个受到更多限制,并且先说明这一点。

## Claude Code

**安装并登录。**安装 `claude`([安装指南](https://code.claude.com/docs/en/setup)),然后运行 `claude` 并登录。Lingtai 在开始运行之前会探测 `claude auth status`。

**沙箱中。**`~/.claude/.credentials.json` 里的登录对沙箱中的运行是被拒绝的,所以运行改为持有一个长期令牌。配方需要它时,`init` 会询问;用下面的命令创建或替换它:

```
lingtai token claude
```

它会运行 `claude setup-token`,并把结果保存为 `~/.lingtai/config.yml` 里的 `claude.oauth_token`。导出的 `LINGTAI_CLAUDE_OAUTH_TOKEN` 会被优先读取,并胜过文件。没有令牌时,运行会被拒绝,并提示 *a sandboxed Claude Code run needs a long-lived token*。吊销令牌要由你来做。运行会得到一个它自己的配置目录:它接收什么、省略什么,见 [CLI 页面](cli.md#lingtai-token)。

**可以在哪里指定。**任何地方:`runtime.agent`、`discuss`、分诊、步骤的 `agent:`、`judge:`。

**检查它。**`runtime: <project> signed in` 指出该项目派发的运行时;`runtime: signed in` 在任何一个智能体登录时都会通过,所以它无法表明 Claude 已登录。当沙箱项目的尝试运行 `claude-code` 而没有设置令牌时,`claude: long-lived token` 会失败。只把 Claude 用于 `discuss` 或分诊的项目不会因此失败。

## Codex

**安装并登录。**安装 `codex`([说明](https://github.com/openai/codex)),然后运行 `codex login`。Lingtai 会探测 `codex login status`。

**沙箱中。**不需要额外的令牌:登录对 Codex 运行保持可读。这是一个限制,由[安全一章](safety.md)负责说明。

只有当 `discuss` 或分诊在不带工具的情况下使用 Codex 时,才需要一个单独计费的 OpenAI API 密钥(`codex_text`)。Codex 登录不提供它;要放进 `~/.lingtai/config.yml` 的块见[要求](requirements.md#accounts-you-must-sign-in-to)。

**可以在哪里指定。**Claude Code 可以指定的任何地方。

**检查它。**Codex 用 `runtime: <project> signed in`;`runtime: signed in` 在任何一个智能体登录时都会通过,所以它无法证明 Codex 的任何情况。对于密钥,`codex_text` 密钥用 `discuss: <project> codex ready` 和 `triage: <project> codex ready`。

## GitHub Copilot

Copilot 只能作为 `implement` 处的 `agent:` 运行,而且它没有定价:它不报告费用,所以 `runtime.limits.run.usd` 永远不会让它停下。它与上面两个并不对等;它在哪些地方被拒绝,[参考](reference.md#where-each-agent-may-be-named)里都有。

**安装并登录。**安装 Copilot CLI([GitHub 的指南](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli);测量用的是 1.0.112),并运行 `copilot login`。

**沙箱中。**沙箱中的运行需要它自己的令牌,因为 `gh` 的登录能访问你的仓库,而这个令牌不能:

```
lingtai token copilot
```

在 GitHub 上创建它:Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token(`github.com/settings/personal-access-tokens/new`)。把资源所有者设为你自己的账户,并在 Account permissions 下只选 *Copilot Requests*。复制 `github_pat_…` 令牌,运行该命令,并在提示处粘贴。经典的 `ghp_` 令牌会按名字被拒绝,因为 Copilot 会不声不响地忽略它。令牌保存为 `copilot.github_token`;`LINGTAI_COPILOT_GITHUB_TOKEN` 会被优先读取,并胜过文件。只检查它的形状,不检查它的权限或过期时间。没有令牌时,运行会被拒绝,并提示 *a sandboxed Copilot run needs a fine-grained token*。这次运行还会访问 `*.githubcopilot.com` 并写入 `~/.copilot`。

**可以在哪里指定。**`implement` 处某个动作的 `agent:`。

**检查它。**`steps: <project> <agent> signed in` 报告登录情况。当令牌未设置而沙箱项目指定了 `copilot` 时,`copilot: token` 会失败,遇到经典令牌时也会失败。

## Antigravity

Antigravity 只能作为 `implement` 处的 `agent:` 运行,而且对这次运行自己的限制来说它没有定价:不报告费用,所以 `runtime.limits.run.usd` 永远不会让它停下。在这个版本里它从不带沙箱运行,所以指定了它、并带有 `sandbox.required: true` 的配方会被拒绝([安全](safety.md#when-the-host-cannot-sandbox))。在不要求沙箱时,它不带沙箱运行。

**安装并登录。**安装 `agy`([Antigravity 的 CLI 文档](https://antigravity.google/docs/cli/acp/)),然后在你自己的图形界面会话里的终端中登录,不要通过 ssh,因为登录信息保存在钥匙串里:

```
agy acp --login
```

**沙箱中。**不可用,如上所述。

**可以在哪里指定。**`implement` 处某个动作的 `agent:`,别处都不行。

**检查它。**`steps: <project> <agent> signed in` 报告登录情况。关于它的其他任何事,`lingtai doctor` 都没有检查。

这就是所有的智能体。每个智能体需要什么的表格在[要求](requirements.md)里,每个智能体可以在哪里指定的规则在[参考](reference.md#where-each-agent-may-be-named)里。
