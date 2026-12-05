[English](README.md) · 中文

> 这是 [README.md](README.md) 的中文本。**英文本是正本**；两者不一致时以英文本为准。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/logo-dark.png">
  <img src="doc/logo.png" alt="" width="64">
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

Lingtai（灵台）接收一个由票组成的队列，把它们交给编码 agent——可以同时交给多个，每个都在各自的工作树里——并让每一处改动停在检查和冷审查处，直到通过为止。通过的改动它会合并，否则就停下来等你。每一步都作为一个可以核对的结果写进你本机上的日志：给了 agent 什么、它产出了什么、什么通过了、是谁放行的、花了多少钱。

<a href="doc/img/shot-board-full.png"><img src="doc/img/shot-board.png" alt="看板：排队、运行、等你处理、已落地" width="880"></a>
*看板：排队、运行、等你处理、已落地*

<a href="https://www.youtube.com/watch?v=s27esf-NQlc"><img src="doc/img/film-poster.jpg" alt="播放视频：一张票从提交到落地（2:11，带旁白和字幕）" width="880"></a>
*视频，2:11：一张票从提交到落地（YouTube，带旁白和字幕）*

## Install

你需要 Git，以及已登录的 Claude Code 或 Codex。其余要求见[环境要求](https://lingtai.hczhang.com/zh/docs/requirements/)。

```sh
curl -fsSL https://lingtai.hczhang.com/install.sh | sh
```

## Start

```sh
lingtai init --github <owner>/<repo>   # 或:lingtai init --local <dir>
lingtai start                          # 让它一直运行
lingtai board                          # 在第二个终端里
```

`init` 会问几个问题，写好项目的配方。然后开一张票——GitHub 上带类型标签(如 `feature`)的 issue(team 项目里还要指派给你自己)，本地项目则用 `lingtai ticket new`——在看板上看它走完。

[教程](https://lingtai.hczhang.com/zh/docs/tutorial/)带你把一张票从安装走到落地，你自己动手大约十分钟。它有四种走法：GitHub 或本地检出，一个人或和团队一起。

## Before you run it

- 智能体在你的机器上运行，在它自己的工作树里。新项目会把它放进沙箱：读不到你的密钥和登录信息，只能访问允许清单里的主机。见[安全](https://lingtai.hczhang.com/zh/docs/safety/)。
- Lingtai 本身免费。运行的花费是你的智能体的，每天的花费上限会让它停下：见[检查与花费](https://lingtai.hczhang.com/zh/docs/checks-and-spend/)。
- 报告漏洞：见 [SECURITY.md](SECURITY.md)。

## Learn more

- [手册](https://lingtai.hczhang.com/zh/docs/fit/)：适合谁、安装、教程，然后一章讲一件事
- [概念](https://lingtai.hczhang.com/zh/docs/concepts/)：一张票经历了什么
- [为什么这样设计](doc/why.md)

## License

[Apache License 2.0](LICENSE)。见 [`NOTICE`](NOTICE)。
