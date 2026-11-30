# Setting up agents

Each agent has to be ready on this machine before a ticket names it. Every section below has the same four parts: install and sign in, what a sandboxed run needs on top, where it may be named, and how to check it. `agent ✓` on the setup card means signed in here, nothing more; `lingtai doctor` is where a missing sandbox token shows.

Claude Code and Codex are the agents chapters 1–3 use. Copilot and Antigravity are narrower, and their sections say so first.

## Claude Code

**Install and sign in.** Install `claude` and sign in with it. Lingtai probes `claude auth status` before it starts a run.

**Sandboxed.** The login in `~/.claude/.credentials.json` is denied to a sandboxed run, so the run holds a long-lived token instead. `init` asks for it when the recipe needs it; make or replace it with:

```
lingtai token claude
```

That runs `claude setup-token` and saves the result as `claude.oauth_token` in `~/.lingtai/config.yml`. `LINGTAI_CLAUDE_OAUTH_TOKEN`, exported, is read first and wins over the file. Without a token the run is refused with *a sandboxed Claude Code run needs a long-lived token*. Revoking the token is yours to do. What the run's own configuration directory receives is in [the CLI page](cli.md#lingtai-token).

**Where it may be named.** Anywhere: `runtime.agent`, `discuss`, triage, a step's `agent:`, a `judge:`.

**Check it.** `lingtai doctor` reports `runtime: signed in`. `claude: long-lived token` fails when a sandboxed project's attempts run `claude-code` and no token is set. A project that uses Claude only for `discuss` or triage does not fail it.

## Codex

**Install and sign in.** Install `codex` and run `codex login`. Lingtai probes `codex login status`.

**Sandboxed.** No extra token: the login stays readable to a Codex run. That is a limit, and [the safety chapter](safety.md) owns it.

A separately billed OpenAI API key (`codex_text`) is needed only when `discuss` or triage uses Codex without tools. The Codex login does not supply it; [requirements](requirements.md#accounts-you-must-sign-in-to) has the block to put in `~/.lingtai/config.yml`.

**Where it may be named.** Anywhere Claude Code may be.

**Check it.** `runtime: signed in`, and `discuss: <project> codex ready` and `triage: <project> codex ready` for the `codex_text` key.

## GitHub Copilot

Copilot runs only as the `agent:` at `implement`, and it is unpriced: it reports no cost, so `runtime.limits.run.usd` never stops it. It is not an equal of the two above; [the reference](reference.md#where-each-agent-may-be-named) has every place it is refused.

**Install and sign in.** Install the Copilot CLI (1.0.112 was measured) and run `copilot login`.

**Sandboxed.** A sandboxed run needs a token of its own, because `gh`'s login can reach your repositories and this token cannot:

```
lingtai token copilot
```

Make a fine-grained personal access token (`github_pat_…`), owned by your own account, with only the *Copilot Requests* account permission. A classic `ghp_` token is refused by name, because Copilot ignores it without a word. The token is saved as `copilot.github_token`; `LINGTAI_COPILOT_GITHUB_TOKEN` is read first and wins over the file. Only its shape is checked, not its permission or expiry. Without one the run is refused with *a sandboxed Copilot run needs a fine-grained token*. The run also reaches `*.githubcopilot.com` and writes `~/.copilot`.

**Where it may be named.** The `agent:` of an action at `implement`.

**Check it.** `steps: <project> <agent> signed in` reports sign-in. `copilot: token` fails when it is unset and a sandboxed project names `copilot`, and fails for a classic token.

## Antigravity

Antigravity runs only as the `agent:` at `implement`, and it is unpriced for the run's own limit: no cost is reported, so `runtime.limits.run.usd` never stops it. It is never sandboxed in this release, so a recipe with `sandbox.required: true` that names it is refused ([safety](safety.md#when-the-host-cannot-sandbox)). Unrequired, it runs unsandboxed.

**Install and sign in.** Install `agy` and sign in in Terminal in your own GUI session, not over ssh, because the sign-in lives in the keychain:

```
agy acp --login
```

**Sandboxed.** Not available, as above. There is no token to make.

**Where it may be named.** The `agent:` of an action at `implement`, and nowhere else.

**Check it.** `steps: <project> <agent> signed in` reports sign-in. `lingtai doctor` has no check for anything else about it.

That is every agent. The tables of what each needs are in [requirements](requirements.md), and the rules of where each may be named are in [the reference](reference.md#where-each-agent-may-be-named).
