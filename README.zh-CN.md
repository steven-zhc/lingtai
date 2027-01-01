[English](README.md) · 中文

> 这是 [README.md](README.md) 的中文本。**英文本是正本**；两者不一致时以英文本为准。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/site/public/logo-dark.png">
  <img src="apps/site/public/logo.png" alt="" width="64">
</picture>

# Lingtai

[![最新版本](https://img.shields.io/github/v/release/steven-zhc/lingtai?label=version)](https://github.com/steven-zhc/lingtai/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/steven-zhc/lingtai/check.yml?branch=main&label=CI)](https://github.com/steven-zhc/lingtai/actions/workflows/check.yml?query=branch%3Amain)
[![集成测试](https://img.shields.io/github/actions/workflow/status/steven-zhc/lingtai/integration.yml?branch=main&label=integration)](https://github.com/steven-zhc/lingtai/actions/workflows/integration.yml?query=branch%3Amain)
[![构建](https://img.shields.io/github/actions/workflow/status/steven-zhc/lingtai/release.yml?branch=main&label=build)](https://github.com/steven-zhc/lingtai/actions/workflows/release.yml?query=branch%3Amain)
[![部署](https://img.shields.io/github/actions/workflow/status/steven-zhc/lingtai/deploy-site.yml?branch=main&label=deploy)](https://github.com/steven-zhc/lingtai/actions/workflows/deploy-site.yml?query=branch%3Amain)
[![官网](https://img.shields.io/badge/website-lingtai.hczhang.com-7c3aed)](https://lingtai.hczhang.com/)
[![许可证：Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

**活儿给 agent 干，账由灵台记。**

Lingtai（灵台）把队列里的票分给编码 agent，每个 agent 在独立的 worktree 里工作。
recipe 决定运行哪些检查和评审。即使验收未通过，`brief` 票也可能落地。
在 team 项目中，改动先落到个人分支，再通过 PR 提交。
你可以在配置的 SQLite 或 Postgres 事件日志中核对结果和花费。

<a href="https://lingtai-img.hczhang.com/img/shot-board-full.png"><img src="https://lingtai-img.hczhang.com/img/shot-board.png" alt="看板：排队、运行、等你处理、已落地" width="880"></a>
*看板：排队、运行、等你处理、已落地*

<a href="https://www.youtube.com/watch?v=s27esf-NQlc"><img src="apps/site/public/img/film-poster.jpg" alt="播放视频：一张票从提交到落地（2:11，带旁白和字幕）" width="880"></a>
*视频，2:11：一张票从提交到落地（YouTube，带旁白和字幕）*

## 安装

你需要 Git，以及已登录的 Claude Code 或 Codex。其余要求见[环境要求](https://lingtai.hczhang.com/zh/docs/requirements/)。

```sh
curl -fsSL https://lingtai.hczhang.com/install.sh | sh
```

如果找不到 `lingtai`，请把安装程序提示的目录加到 `PATH`。

## 运行前

- 新项目默认启用沙箱。若机器不支持，运行会继续，但没有沙箱保护。要在这种情况下拒绝运行，请在 recipe 中设 `sandbox.required: true`。用 `lingtai doctor` 检查机器。
- 沙箱内的 agent 能读取自己的令牌或登录凭据，Codex 还能改写自己的登录文件。recipe 的 `run:` 命令在沙箱外执行。见[安全指南](https://lingtai.hczhang.com/zh/docs/safety/)。
- 你可以设置[每日花费上限](https://lingtai.hczhang.com/zh/docs/checks-and-spend/)。达到上限后不再启动新工作，正在运行的任务会继续。
- [报告漏洞](SECURITY.md)

## 启动

```sh
lingtai init --github <owner>/<repo>   # 或 lingtai init --local <dir>
lingtai start                          # 让它一直运行
lingtai board                          # 在第二个终端里
```

`init` 会写好项目的 recipe。本地项目用 `lingtai ticket new` 开票。
在 GitHub 上，选一张没有阻塞项的 issue，加上 recipe 接受的类型标签（如 `feature`），准备好后移除 `lingtai:hold`。team 项目默认还要把 issue 指派给自己。

[教程](https://lingtai.hczhang.com/zh/docs/tutorial/)带你从安装走到第一张票落地。

## 了解更多

- [手册](https://lingtai.hczhang.com/zh/docs/fit/)：适合谁、安装、教程，然后一章讲一件事
- [概念](https://lingtai.hczhang.com/zh/docs/concepts/)：一张票经历了什么
- [为什么这样设计](doc/why.md)
- [参与贡献](CONTRIBUTING.md)

## 许可证

[Apache License 2.0](LICENSE)。见 [`NOTICE`](NOTICE)。
