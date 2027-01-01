English · [中文](README.zh-CN.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/site/public/logo-dark.png">
  <img src="apps/site/public/logo.png" alt="" width="64">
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

Lingtai can put coding agents to work on several queued tickets at once,
each in its own worktree. Before a change lands, Lingtai runs the checks
and reviews your recipe specifies. You can check results and spend in the
SQLite or Postgres event log.

<a href="https://lingtai-img.hczhang.com/img/shot-board-full.png"><img src="https://lingtai-img.hczhang.com/img/shot-board.png" alt="The board — queued, running, waiting on you, landed" width="880"></a>
*The board — queued, running, waiting on you, landed*

<a href="https://www.youtube.com/watch?v=s27esf-NQlc"><img src="apps/site/public/img/film-poster.jpg" alt="Play the film: one ticket, filed to landed (2:11, narrated, with subtitles)" width="880"></a>
*The film, 2:11 — one ticket, filed to landed (YouTube, narrated, with subtitles)*

## Install

You need Git, and Claude Code or Codex signed in. Everything else is on [requirements](https://lingtai.hczhang.com/docs/requirements/).

```sh
curl -fsSL https://lingtai.hczhang.com/install.sh | sh
```

If your shell cannot find `lingtai`, add the directory the installer prints to your `PATH`.

## Before you run it

- New projects default to sandboxing. If unsupported, runs proceed unsandboxed unless the recipe sets `sandbox.required: true`. Check with `lingtai doctor`.
- Sandboxed agents can read their own token or login. Codex can also write its login file.
- Recipe `run:` commands run outside the sandbox. See [safety](https://lingtai.hczhang.com/docs/safety/).
- An optional [daily spend ceiling](https://lingtai.hczhang.com/docs/checks-and-spend/) blocks new work. Active runs continue.
- [Report a vulnerability](SECURITY.md)

## Start

```sh
lingtai init --github <owner>/<repo>   # or: lingtai init --local <dir>
lingtai start                          # leave it running
lingtai board                          # in a second terminal
```

`init` writes the project recipe. For local tickets, use `lingtai ticket new`.
On GitHub, choose an unblocked issue with a kind your recipe takes, such as
`feature`. Remove `lingtai:hold` when ready. Team projects default to issues
assigned to you.

A `brief` ticket can land even if acceptance hasn't passed. In a team project,
changes land on your personal branch first. You submit them in a PR.

The [tutorial](https://lingtai.hczhang.com/docs/tutorial/) walks you from installation to your first landed ticket.

## Learn more

- [The handbook](https://lingtai.hczhang.com/docs/fit/): who it is for, install, the tutorial, then one chapter per idea
- [Concepts](https://lingtai.hczhang.com/docs/concepts/): what happens to one ticket
- [Why it is built this way](doc/why.md)
- [Contributing](CONTRIBUTING.md)

## License

[Apache License 2.0](LICENSE). See [`NOTICE`](NOTICE).
