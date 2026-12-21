---
source: doc/install.md
blob: b3e035c9deec11d9785b92c8ff01166517a65f50
---

# 安装

*安装——装好 Lingtai,登录一个智能体,确认能用*

Lingtai 是这台机器上的一个命令行程序。装它要三步,大约五分钟。

## 你需要

- macOS 或 Linux,装好 `git`。Windows 请先看下面的 [Windows](#windows)。
- 至少一个已安装并登录的智能体:

  | 智能体 | 登录方式 | 能做什么 |
  |---|---|---|
  | [Claude Code](https://code.claude.com/docs/en/setup) | `claude` | 实现和评审 |
  | [Codex](https://github.com/openai/codex) | `codex login` | 实现和评审 |
  | [GitHub Copilot CLI](https://docs.github.com/zh/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli) | `copilot login` | 实现和讨论。暂时不能评审:这一版 Lingtai 只在 `implement` 这一步给 Copilot 接上了钩子,所以要再配一个 Claude Code 或 Codex |

  两个更好:一个写代码,一个评审。怎么安装、怎么登录,以及沙箱里运行要的 token,见第 12 章[设置智能体](agents.md)。

<!-- site: callout -->
**Lingtai 免费。** 它不收任何费用:没有账号,没有订阅,也不按票收钱。所有花费都是智能体的,由各家厂商从你的 Claude、ChatGPT 或 Copilot 订阅里扣,或者按你的 API key 计费。Lingtai 只负责把花了多少显示出来,并在达到你设的每日上限时停下。

也不需要数据库:日志是这台机器上的一个 SQLite 文件,也可以改放到你自己的 Postgres 里。这一点和其他一切,见[环境要求](requirements.md)。

## Windows

在 Windows 上,Lingtai 跑在 WSL 里,也就是 Windows 自带的 Linux:

1. 在 PowerShell 里运行 `wsl --install`,然后重启。
2. 从开始菜单打开 **Ubuntu**,运行 `sudo apt install git`。
3. 在这个 Ubuntu 终端里,照 Linux 的做法完成本页剩下的步骤。

仓库放在 Ubuntu 自己的主目录(`~`)里,不要放在 `/mnt/c` 下:那里每条 git 命令都很慢。我们还没在 WSL 上测试过 Lingtai,遇到问题请[开一个 issue](https://github.com/steven-zhc/lingtai/issues)。

## 第 1 步——安装

```sh
curl -fsSL https://lingtai.hczhang.com/install.sh | sh
```

**成功的话,** 会打印一行 ✓,以 `.local/bin/lingtai runs <版本>` 结尾,最后一行是:

```
next: lingtai init — set up the database, agent and project when you're ready
```

中间可能还有一行以 `is not on your PATH …` 结尾,第 2 步会处理。如果这台机器之前设置过 Lingtai,最后一行会是 `setup already exists at ~/.lingtai/config.yml`。

## 第 2 步——让终端找得到 `lingtai`

如果安装时提示 `… .local/bin is not on your PATH`,按你用的 shell 运行下面对应的命令,然后**新开一个终端**:

**zsh**

```sh
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc
```

**bash**

```sh
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
```

**fish**

```fish
fish_add_path ~/.local/bin
```

不知道自己用的是哪个 shell?运行 `echo $SHELL` 就能看到。macOS 默认是 zsh,除非你改过。

## 第 3 步——确认

```sh
lingtai version
```

**成功的话,** 会打印出版本号。

## 出问题时

- **`✗ no Lingtai is built for …`**:只支持 macOS 和 Linux,arm64 或 x64。
- **`✗ … is not on PATH`**,或 **`✗ neither shasum nor sha256sum is on PATH`**:安装程序需要 `curl`、`tar`,以及 `shasum` 或 `sha256sum`。用系统的包管理器把缺的那个装上,再运行一次。
- **已经装过了:** 升级用 `lingtai upgrade`。和安装程序不同,它会等正在运行的 Lingtai 做完手上的事,再切换版本。

## 附录:手册里用到的工具

这些不是 Lingtai 需要的。手册的章节会用到它们:示例项目要用,和 GitHub 打交道也要用。到了用它的那一章之前装好就行。

<!-- site: keytable -->
| 工具 | 哪一章用到 | 安装 |
|---|---|---|
| GitHub CLI(`gh`) | 教程中走 GitHub 的两篇,以及第 4 章 | [cli.github.com](https://cli.github.com/) |
| Node.js 24(带 npm) | 教程,选了 Express 版 LocalLibrary 时 | [nodejs.org](https://nodejs.org/zh-cn/download) |
| Python 3.12 或更高版本 | 教程,选了 Django 版 LocalLibrary 时 | [python.org](https://www.python.org/downloads/) |

## 下一步

去[教程](tutorial/index.md),用 Lingtai 完成第一张票。
