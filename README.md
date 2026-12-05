English · [中文](README.zh-CN.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/logo-dark.png">
  <img src="doc/logo.png" alt="" width="64">
</picture>

# Lingtai

[![Latest release](https://img.shields.io/github/v/release/steven-zhc/lingtai?label=version)](https://github.com/steven-zhc/lingtai/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/steven-zhc/lingtai/check.yml?branch=main&label=CI)](https://github.com/steven-zhc/lingtai/actions/workflows/check.yml?query=branch%3Amain)
[![Integration tests](https://img.shields.io/github/actions/workflow/status/steven-zhc/lingtai/integration.yml?branch=main&label=integration)](https://github.com/steven-zhc/lingtai/actions/workflows/integration.yml?query=branch%3Amain)
[![Build](https://img.shields.io/github/actions/workflow/status/steven-zhc/lingtai/release.yml?branch=main&label=build)](https://github.com/steven-zhc/lingtai/actions/workflows/release.yml?query=branch%3Amain)
[![Deploy](https://img.shields.io/github/actions/workflow/status/steven-zhc/lingtai/deploy-site.yml?branch=main&label=deploy)](https://github.com/steven-zhc/lingtai/actions/workflows/deploy-site.yml?query=branch%3Amain)
[![Website](https://img.shields.io/badge/website-lingtai.hczhang.com-7c3aed)](https://lingtai.hczhang.com/)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

**Agents play. Lingtai conducts.**

Lingtai takes a queue of tickets, hands them to coding agents — several at
once, each in a worktree of its own — and holds each change at checks and a
cold review until it passes. It merges what passes, or stops for you. Every
step is written to a log on your machine as a result you can check: what the
agent was given, what it produced, what passed, who let it through, and what it
cost.

<a href="doc/img/shot-board-full.png"><img src="doc/img/shot-board.png" alt="The board — queued, running, waiting on you, landed" width="880"></a>
*The board — queued, running, waiting on you, landed*

<a href="https://www.youtube.com/watch?v=s27esf-NQlc"><img src="doc/img/film-poster.jpg" alt="Play the film: one ticket, filed to landed (2:11, narrated, with subtitles)" width="880"></a>
*The film, 2:11 — one ticket, filed to landed (YouTube, narrated, with subtitles)*

## Install

You need Git, and Claude Code or Codex signed in. Everything else is on [requirements](https://lingtai.hczhang.com/docs/requirements/).

```sh
curl -fsSL https://lingtai.hczhang.com/install.sh | sh
```

## Start

```sh
lingtai init --github <owner>/<repo>   # or: lingtai init --local <dir>
lingtai start                          # leave it running
lingtai board                          # in a second terminal
```

`init` asks a few questions and writes the project's recipe. Then open a ticket — a GitHub issue with a kind label such as `feature` (and, in a team project, assigned to you), or `lingtai ticket new` for a local project — and watch it on the board.

The [tutorial](https://lingtai.hczhang.com/docs/tutorial/) walks one ticket through, from install to landed, in about ten minutes of your time. It has four ways: GitHub or a local checkout, working alone or with a team.

## Before you run it

- The agent runs on your machine, in a worktree of its own. A new project runs it in a sandbox: it cannot read your keys or logins, and reaches only an allowlist of hosts. See [safety](https://lingtai.hczhang.com/docs/safety/).
- Lingtai is free. What a run costs is your agent's, and a daily ceiling stops it: see [checks and spend](https://lingtai.hczhang.com/docs/checks-and-spend/).
- Report a vulnerability: [SECURITY.md](SECURITY.md).

## Learn more

- [The handbook](https://lingtai.hczhang.com/docs/fit/): who it is for, install, the tutorial, then one chapter per idea
- [Concepts](https://lingtai.hczhang.com/docs/concepts/): what happens to one ticket
- [Why it is built this way](doc/why.md)

## License

[Apache License 2.0](LICENSE). See [`NOTICE`](NOTICE).
