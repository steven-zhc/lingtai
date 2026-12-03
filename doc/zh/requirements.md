---
source: doc/requirements.md
blob: 25f2d80b0de7f1f205cf1d1b072259d064393ac2
---

# 需求

*Lingtai 需要什么——最低要求很短;其余都是你自己的选择*

安装 Lingtai 见[安装](install.md)。在读[教程](tutorial/index.md)之前先读这一页;或者当 `lingtai doctor` 抱怨某样你不知道自己需要的东西时,也读这一页。从 Symphony 转来,担心 Linear?见[从 Symphony 转来](from-symphony.md)。

本页不讲:**你的项目需要什么**(你的 recipe 里的 `run:` 命令及其调用的一切,是项目自己的要求,不是 Lingtai 的;见 `packages/actions/src/command.ts:403`、`packages/conductor/src/conduct.ts:490`),以及**构建一个发布版需要什么**(`bun`、`next build` 和 `node --build-sea`;安装和运行发布版一个都不需要)。

## 最低要求

一个本地仓库和一个 agent,这正是教程里两篇本地教程(比如[本地 + Team](tutorial/local-team.md))所用的(`--local`)。

- macOS 或 Linux,带有 `git` 和 `ps`。
- Claude Code 或 Codex **二选一**,已安装并已登录(GitHub Copilot CLI 和 Antigravity 是可选的附加项,只用于 `implement`;见[各个 agent 可以在哪里被指定](reference.md#where-each-agent-may-be-named)),并且 recipe 里的每个角色都设为它:`discuss.agent` 默认是 `claude-code`,所以只用 Codex 的环境必须在那里写明,否则最终还是需要 `claude`。
- 安装器自身的需求:`curl`、`sh`、`tar`,以及 `shasum` 或 `sha256sum`。
- 不需要 GitHub,不需要数据库服务器,不需要 Lingtai 的账号。日志是一个 SQLite 文件,位于 `~/.lingtai/lingtai.db`。

## 只在以下情况再添加……

- **……你把票放在 GitHub issue 里。** 一个人:已登录的 `gh`,带 `repo` 和 `workflow` 权限范围(`--github-auth gh`,默认值)。一个团队:你创建并安装的 GitHub App([github.md](github.md))。Lingtai 的各项操作随后会以该账号的身份出现。
- **……用 Codex 做不带工具的讨论或分流。** 一个单独计费的 OpenAI API 密钥(`codex_text`);Codex 登录不提供它。
- **……希望关掉终端后它继续运行。** `lingtai service`,使用 `launchctl` 或 `systemctl --user`,操作系统本身就有。它只能从源码检出运行;安装版目前还不支持。
- **……把日志放在 Postgres 里。** 一个你自己运行的数据库,通过直连主机访问,绝不用连接池。
- **……想要通知。** 桌面通知(`terminal-notifier`,或 macOS 自带的 `osascript`)或 Telegram 机器人。
- **……从源码检出运行。** Node.js 26 或更高版本、`pnpm`,以及用来构建 hook 的 `bun`。
- **……升级已安装的副本。** `lsof`,以及能访问 GitHub 发布版下载。

## 完整参考

每一个外部程序、服务和账号,以及接触它的代码。表中写“任意较新版本”的地方,代码并不检查版本。

## 你机器上的程序

| 项目 | 何时需要 | 最低版本 | 用途 | `lingtai doctor` 检查 | 位置 |
| --- | --- | --- | --- | --- | --- |
| `git` | 始终 | 任意较新版本;冲突分流需要 2.38 | 工作树、分支、Lingtai 为每个仓库保留的克隆、合并通道 | 无。`lingtai init` 运行 `git --version`,失败则停止 | `packages/repo/src/git.ts:44`, `apps/cli/src/init.ts:1007`; 2.38 的检查在 `packages/repo/src/mirror.ts:158` |
| `gh` | 项目是 GitHub 项目,且 `init` 选择了 `--github-auth gh`(默认值)。`--local` 项目不使用它 | 任意较新版本 | Lingtai 以你的登录身份在 GitHub 上操作 | `github: gh login` | `apps/cli/src/github-auth.ts:3`, `apps/cli/src/doctor.ts:957` |
| `claude` | recipe 中任何角色运行 `claude-code`。`discuss.agent` 默认是它,所以即使 `runtime.agent` 是 `codex`,省略 `discuss:` 也需要它 | 任意较新版本 | 干活的 agent | `runtime: signed in` 和 `runtime: <project> signed in` 报告它是否已登录;两者都不单独检查这个可执行文件 | `packages/agent/src/claude-code.ts:402`, `:431` |
| `codex` | recipe 中任何角色运行 `codex`:`runtime.agent`、`discuss.agent`、`triage`、某个步骤的 `agent:` 或某个 `judge:` | 任意较新版本 | 干活的 agent | `runtime: signed in` 和 `runtime: <project> signed in` 报告它是否已登录;两者都不单独检查这个可执行文件 | `packages/agent/src/codex.ts:1107`, `:1181` |
| `copilot` | 仅当 `implement` 处某个步骤的 `agent:` 指定 `copilot` | 1.0.112(2026-11-19 实测) | 做该步骤工作的 agent | `steps: <project> <agent> signed in` | `packages/agent/src/acp-session.ts`, `apps/cli/src/doctor.ts:3494` |
| `agy` | 仅当 `implement` 处某个步骤的 `agent:` 指定 `antigravity` | 1.5.9(2026-11-19 实测) | 做该步骤工作的 agent | `steps: <project> <agent> signed in` | `packages/agent/src/acp-session.ts`, `apps/cli/src/doctor.ts:3494` |
| Node.js | 仅源码检出。安装版自带构建时所用的 Node | 26 或更高 | 从源码运行 CLI、conductor 和看板 | `node: at or above the floor` | `package.json:8`, `.node-version`, `apps/cli/src/doctor.ts:2489` |
| `bun` | 仅源码检出,用来构建 hook 二进制,没有它运行会拒绝启动(`pnpm --filter @lingtai/hook build`) | 1.3.6。旧版 Bun 编译的 hook 会从其工作目录向上查找 `.env`,而当沙箱拒绝列出其中某个目录时(工作树位于禁止读取的 `~/.lingtai` 之下),它会以空的 `process.env` 启动,于是每个沙箱运行都在 `UserPromptSubmit` 处被拦下;`--no-compile-autoload-dotenv` 修不好 1.2.22(`f2f91dbe8`) | 编译 `packages/hook/bin/lingtai-hook`,它没有提交到仓库 | `bun: at or above 1.3.6` 读取的是 `bun --version`,不是那个二进制;升级之前构建的 hook,会在每次派发之前被冒烟测试发现 | `apps/cli/src/run.ts:354`, `packages/hook/package.json:10`, `apps/cli/src/doctor.ts` (`bunRow`) |
| `pnpm` | 仅源码检出 | `packageManager` 固定的版本 `11.9.0`;没有任何东西检查它 | 安装并运行工作区 | 无 | `package.json:7` |
| `ps` | 始终 | 任意较新版本 | 找出先前运行遗留的仍在运行的 agent,并检查某个已记录的进程是否仍是 Lingtai 启动的那个 | 无 | `packages/agent/src/codex.ts:72`, `:118`, `packages/daemon/src/reconcile.ts:565` |
| `launchctl`(macOS)或 `systemctl --user`(Linux) | 你运行 `lingtai service`,它从你自己拥有的源码检出运行;安装版目前不支持。在终端里启动的 daemon 不需要 | 任意较新版本 | 让 conductor 和看板持续运行,并在它们退出后重启 | `daemon: liveness` 报告 daemon 是否在运行,不报告监管程序是否存在 | `apps/cli/src/service.ts:430`, `:457`, `:467`, `:717` |
| `tar` | 安装,以及已安装副本上的 `lingtai upgrade` | 任意较新版本 | 解开发布包 | 无 | `apps/site/public/install.sh:66`, `apps/cli/src/install.ts:404` |
| `shasum` 或 `sha256sum` | 安装 | 任意较新版本 | 校验下载;两者都没有时安装器拒绝继续 | 无 | `apps/site/public/install.sh:67-73` |
| `lsof` | 已安装副本上的 `lingtai upgrade` | 任意较新版本 | 找出仍在使用旧版本目录的进程 | 无 | `apps/cli/src/install.ts:802` |
| `curl` 和 `sh` | 安装,仅一次;安装器在做任何事之前也会先检查 `curl` | 任意较新版本 | 教程里的一行安装命令 | 无 | [tutorial.md](tutorial/index.md) |
| `open`(macOS)或 `xdg-open`(Linux) | 可选 | 任意较新版本 | 在浏览器里打开看板或 GitHub App 页面;没有它时 Lingtai 会打印地址 | 无 | `apps/cli/src/board-world.ts:56`, `apps/cli/src/init.ts:1054` |
| `terminal-notifier` 或 `osascript`(macOS) | 可选,用于桌面通知 | 任意较新版本 | 有问题在等你时显示通知;`osascript` 随 macOS 提供,是后备方案 | 无 | `apps/cli/src/notify.ts:68`, `:124` |
| `$EDITOR` | 可选,用于 `lingtai ticket` | 任意 | 打开票的表单 | 无 | `apps/cli/src/ticket.ts:87` |
| `srt` 沙箱,在能运行它的主机上 | 项目的 recipe 有 `sandbox.enabled`([safety](safety.md#turning-it-on)) | 由 Lingtai 固定 | 包裹每一次 agent 运行 | `sandbox: host` 和 `sandbox: <project>`;并带一个实时金丝雀检查,通过该运行自己的包装器执行四条命令(在被拒绝的路径下放置的文件和不在允许名单上的主机必须失败;两个对照必须成功),只在主机能做沙箱且有项目要求时运行 | `apps/cli/src/doctor.ts`, `apps/cli/src/sandbox-canary.ts` |

## Lingtai 访问的服务

| 项目 | 何时需要 | 用途 | `lingtai doctor` 检查 | 位置 |
| --- | --- | --- | --- | --- |
| GitHub API,用于你的仓库 | 项目是 GitHub 项目,以你的 `gh` 登录或以 App 的身份认证。`--local` 项目不使用它 | issue、标签和分支 | `gh` 认证下是 `github: gh login`。App 认证下,`github: installation and labels` 被 `doctor` 列为延后,什么也不检查;`lingtai add` 在记录仓库之前会检查 App 的权限 | `apps/cli/src/doctor.ts:957`, `:1063` |
| GitHub Releases API 和发布版下载 | `lingtai upgrade`,以及 `doctor` 问的版本问题 | 哪个发布版最新,以及你所要版本的制品。只列出 API 的允许名单不够 | `release: newest`,仅限已安装的副本 | `apps/cli/src/install.ts:59`, `:326`, `:735` |
| 你的 agent 的提供方 | 始终,经由 `claude` 或 `codex` | 工作本身 | 无 | README 中关于[发送了什么](../README.md)的那一行 |
| `api.openai.com`,直接访问 | 运行时是 `codex`,且讨论或分流仅用模型(没有 `tools: full`) | `codex` CLI 不用的那个 Responses 调用;与 Codex 登录分开计费 | 无 | `packages/agent/src/codex-text.ts:65`, `packages/agent/src/runtimes.ts:116`, `config.example.yml` |
| Postgres | 设置了 `database.url`。默认是 `~/.lingtai/lingtai.db` 处的 SQLite 文件,不需要任何东西 | 日志,如果你选择把它放在那里 | `postgres: pooled connection`、`postgres: direct connection is session mode`,以及 `schema:` 各项检查。使用直连主机,绝不用连接池 | `apps/cli/src/doctor.ts:317`, `:322`, `config.example.yml` |
| Telegram | 你的 recipe 里有 `telegram` 订阅者 | 发出你要求的通知 | 无 | README 中关于[发送了什么](../README.md)的那一行 |

README 里的 [*Nothing is sent anywhere*](../README.md) 那一行,是离开这台机器的全部内容的完整清单,并给出了原因。本页不再重复。

## 你必须登录的账号

| 项目 | 何时需要 | 用途 | `lingtai doctor` 检查 |
| --- | --- | --- | --- |
| Claude Code | 任何角色运行 `claude-code`,包括 `discuss` 的默认值 | agent 以你的身份运行。Lingtai 在启动之前会探测 `claude auth status` | `runtime: signed in` 和 `runtime: <project> signed in` |
| Codex | 任何角色运行 `codex` | 同上,用 `codex login status` | `runtime: signed in` 和 `runtime: <project> signed in` |
| 已登录的 `gh`,带 `repo` 和 `workflow` 权限范围(`gh auth login --scopes repo,workflow`) | 项目是 GitHub 项目,且 `init` 选择了 `--github-auth gh`(默认值):一个人把自己的登录借给 Lingtai。`--local` 项目不需要 | Lingtai 以你的身份在 GitHub 上操作 | `github: gh login` 报告 `ok` 并给出账号名 |
| 你创建并安装到该仓库上的 GitHub App | 项目是由团队运行的 GitHub 项目([0114](https://github.com/steven-zhc/lingtai/blob/main/doc/decisions/0114-a-github-app-not-a-token.md))。`--local` 项目不需要 | Lingtai 以 App 的身份而非你的身份在 GitHub 上操作 | `github: app credentials`(在 `gh` 下为 `skip`)。`lingtai add` 在记录仓库之前会检查 App 的权限 |
| 用于 `git` 的 GitHub 访问权限 | 你自己对该仓库运行 `git`,以及用于 App 不负责的远程 | 运行自己的 push 和 fetch,在 App 模式下用 App 的安装令牌,在 `gh` 模式下用 `gh auth token` 打印的令牌(`packages/repo/src/git.ts:47`、`packages/github/src/client.ts:382`),所以不需要个人密钥;你自己的克隆和你做的任何 push 使用你的 SSH 密钥或凭据,Lingtai 不保存它们 | 无 |
| 一个单独计费的 OpenAI API 密钥(`codex_text`) | 运行时是 `codex`,且讨论或分流仅用模型 | 直接调用 Responses API,而 Codex 登录不提供该密钥。把 `config.example.yml` 里的 `codex_text` 块放进 `~/.lingtai/config.yml`(示例文件本身从不被读取),或者把它导出为 `LINGTAI_CODEX_TEXT_*` 变量(`packages/env/src/index.ts:187`) | `discuss: <project> codex ready` 和 `triage: <project> codex ready` |
| 一个 Claude 令牌,用于沙箱运行 | 项目被沙箱化,且某个角色运行 `claude-code`:`~/.claude/.credentials.json` 中的登录对该运行是被拒绝的 | 该运行改用一个长期有效的令牌([见下](#沙箱运行的令牌)) | `claude: long-lived token` |
| 一个 Copilot 令牌,用于沙箱运行 | 项目被沙箱化,且某个步骤指定 `copilot` | 该运行拿到的是一个细粒度令牌,而不是 `gh` 的登录([见下](#沙箱运行的令牌)) | `copilot: token` |
| Copilot 自己的登录,用于非沙箱运行 | 某个步骤指定 `copilot`,且项目未被沙箱化 | agent 以你的身份运行 | `copilot login`,或 `gh` 自己的登录 |
| 一个 Antigravity 登录 | 某个步骤指定 `antigravity` | 登录信息存在钥匙串里,所以要在你的图形登录会话里运行 `agy acp --login`,不要通过 ssh | 无 |
| Postgres 凭据 | 设置了 `database.url` | URL 的一部分 | `postgres: pooled connection` |
| 一个 Telegram 机器人 | 你的 recipe 里有 `telegram` 订阅者 | 用来发消息的身份 | 无 |

### 沙箱运行的令牌

制作每种令牌的步骤,以及每个 agent 需要什么,见[设置 agent](agents.md)。

`lingtai doctor` 通过 `runtime: signed in`(任意运行时)和 `runtime: <project> signed in`(该项目派发的运行时)报告登录情况,两者都来自 `packages/agent/src/auth.ts:31` 和 `:95` 中的探测(`apps/cli/src/doctor.ts:788`、`:2080`)。`codex_text` 块由 `discuss: <project> codex ready` 和 `triage: <project> codex ready` 按角色检查(`apps/cli/src/doctor.ts:2102`),它们会报告缺少该块,或者 `model` 与 `codex_text.model` 不一致。
