# Safety

*What an agent can read, write and reach*

An agent Lingtai launches can run inside one sandbox boundary: [`srt`](https://github.com/anthropic-experimental/sandbox-runtime) with a policy Lingtai writes ([ADR 0127](decisions/0127-what-an-agent-can-reach.md)). A new project is sandboxed by default; a recipe with no `sandbox:` block runs unsandboxed.

![Every agent run sits inside one srt sandbox: it reads and writes its worktree and temp directories, reaches only allowlisted hosts, and is refused your keys, logins and Lingtai's own state. Refused connections are recorded and shown on the board's Sandbox tab, except telemetry hosts; a refused file read is not reported.](img/sandbox.svg)

[Open the diagram at full size](img/sandbox.svg).

## What the sandbox refuses and allows

<!-- site: cards -->
- **Reads.** Everything except `~/.ssh`, `~/.aws`, `~/.config/gh`, `~/.gnupg`, `~/.netrc`, `~/.docker/config.json`, `~/.kube`, `~/.npmrc`, `~/.claude/.credentials.json`, the whole of `~/.lingtai`, and the project's own `deny`. macOS `~/Library/Keychains` and Linux `/var/run/docker.sock` are refused too. The run's worktree, the repository mirror (`~/.lingtai/repos/<project>.git`) and cache are allowed back inside `~/.lingtai`; the mirror holds every commit and ref, not only the checkout.

- **Writes.** An allowlist: the worktree, the mirror, the temp directories, the project's cache and its `write`. Each runtime adds one directory: Claude Code its own configuration directory, and Codex all of `~/.codex` except `config.toml`, `AGENTS.md` and `rules`, so a Codex run can change `~/.codex/auth.json` without any `write` in the recipe. The mirror's `config`, `hooks/` and `info/` are not writable, so a run cannot make git run its code.

- **Network.** The built-in hosts (Anthropic, OpenAI, `claude.ai`, npm, GitHub) plus the project's `network.allow`, and nothing else. A Copilot run, and no other, also reaches `*.githubcopilot.com` and writes `~/.copilot`. A refused connection shows on the task page's Sandbox tab, and if the run then fails the step stops for you with no fix round (a run that succeeds anyway goes on); telemetry hosts such as `sentry.io` are refused and not shown.

- **Wrapped.** Only agents: Claude Code, Codex and every model run with tools, a seed's shell included. That shell reaches only this run's declared ports through the proxy; a `/tcp` port opens every port on the machine, and `seeds.log` says so. Not wrapped: every `run:`, the base check, the verify environment's `setup`, `start` and `reset`, a subscriber, and the merge lane's own `git`. Each gets `PATH`, `HOME`, `TMPDIR`, `LANG`, `USER`, `LOGNAME` and the names the recipe declares, never a `LINGTAI_*` name; one declared is refused when the recipe resolves.

## Turning it on

Setup asks and writes the answer for a new project; it never writes `required` or touches an existing recipe. By hand, add the block to `~/.lingtai/<project>/recipe.yml`:

```yaml
sandbox:
  enabled: true # default true inside a present block; false is the explicit off
  required: true # default false; true refuses the project on a host that cannot sandbox
  network:
    allow: [pypi.org, files.pythonhosted.org] # added to the built-in hosts, never removing one
  write: [~/work/fixtures] # added to the writable paths
  deny: [~/secrets] # added to the unreadable paths
```

Entries only add, paths are `~/…` or absolute, and a protected path is refused; [the reference](reference.md#what-a-run-may-reach--sandbox-the-recipes) has every rule. A sandboxed Claude Code or Copilot run cannot use your login; the token it holds instead is made once: [requirements](requirements.md#tokens-for-a-sandboxed-run). `lingtai doctor` checks the host (also there).

## What the sandbox does not cover

- **A run's own credential is readable inside it**: a Claude Code run's long-lived token, a Copilot run's token, and Codex's login (`~/.codex/auth.json`). Each run reaches only the allowlisted hosts, and revoking a token is yours to do.
- **A refused file read is not reported.** `srt` reports a refused connection and does not report a refused file access, so the run sees an error and you see nothing.
- **`srt` is a research preview**, pinned to one version and recorded on every run.
- **On macOS a run can read other processes' command lines**, and so for a moment another run's network id, which gives that project's allowlist and nothing more.
- **On Linux every Unix socket is reachable**, except the ones read-denied by name, such as `/var/run/docker.sock`. On macOS only the hook-socket directory is.

`gh` is closed to a sandboxed agent: `~/.config/gh` is denied, so it cannot act as you on GitHub. Lingtai pushes and merges itself, outside the sandbox.

## When the host cannot sandbox

<!-- site: pair -->
- **`required: false`** The default. Runs go ahead **unsandboxed**, and each is marked. The project is *degraded*; `lingtai doctor` says so.
- **`required: true`** The project is refused when its recipe resolves, and *stopped* until the host can sandbox. If a host loses the sandbox in the middle of an attempt, the attempt fails with no fix round.

**Antigravity cannot run sandboxed on any host** in this release: it runs unsandboxed, and `required: true` refuses a recipe that names it.

Unsandboxed, the agent reads any file you can, including `~/.lingtai/config.yml` and `~/.ssh`. What a runtime's own settings can narrow is in [the operating guide](operating.md#what-your-own-runtime-configuration-can-narrow). At every tier the agent works in its own worktree, its environment is filtered to a few variables and those your project declares, and the recipe that sets its gates lives outside the worktree.

Reference: [requirements](requirements.md), [CLI](cli.md), [operating](operating.md), [SECURITY.md](../SECURITY.md).

## Next

[Setting up the agents](agents.md)
