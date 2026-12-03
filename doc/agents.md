# Setting up agents

Each agent has to be ready on this machine before a ticket names it. Every section below has the same four parts: install and sign in, what a sandboxed run needs on top, where it may be named, and how to check it. `agent ✓` on the setup card means signed in here, nothing more; `lingtai doctor` is where a missing sandbox token shows.

Copilot and Antigravity are narrower than the first two, and say so first.

## Claude Code

**Install and sign in.** Install `claude` ([setup guide](https://code.claude.com/docs/en/setup)), then run `claude` and sign in. Lingtai probes `claude auth status` before it starts a run.

**Sandboxed.** The login in `~/.claude/.credentials.json` is denied to a sandboxed run, so the run holds a long-lived token instead. `init` asks for it when the recipe needs it; make or replace it with:

```
lingtai token claude
```

That runs `claude setup-token` and saves the result as `claude.oauth_token` in `~/.lingtai/config.yml`. `LINGTAI_CLAUDE_OAUTH_TOKEN`, exported, is read first and wins over the file. Without a token the run is refused with *a sandboxed Claude Code run needs a long-lived token*. Revoking the token is yours to do. The run gets a configuration directory of its own: [the CLI page](cli.md#lingtai-token) says what it receives and leaves out.

**Where it may be named.** Anywhere: `runtime.agent`, `discuss`, triage, a step's `agent:`, a `judge:`.

**Check it.** `runtime: <project> signed in` names the runtime that project dispatches; `runtime: signed in` passes when any agent is signed in, so it cannot show Claude is. `claude: long-lived token` fails when a sandboxed project's attempts run `claude-code` and no token is set. A project that uses Claude only for `discuss` or triage does not fail it. Discussions are sandboxed and one on Claude needs `lingtai token claude`. With `discuss.agent` left out, a missing token passes Claude over for the next usable runtime (`discuss: <project> signed in`); with `discuss.agent: claude-code` written, nothing falls back and the discussion refuses.

## Codex

**Install and sign in.** Install `codex` ([instructions](https://github.com/openai/codex)), then run `codex login`. Lingtai probes `codex login status`.

**Sandboxed.** No extra token: the login stays readable to a Codex run. That is a limit, and [the safety chapter](safety.md) owns it.

A separately billed OpenAI API key (`codex_text`) is needed only when triage uses Codex without tools. A Codex discussion needs no key. The login does not supply it; [requirements](requirements.md#accounts-you-must-sign-in-to) has the block to put in `~/.lingtai/config.yml`.

**Where it may be named.** Anywhere Claude Code may be.

**Check it.** `runtime: <project> signed in` for Codex; `runtime: signed in` passes when any agent is signed in, so it proves nothing about Codex. For the key, `triage: <project> codex ready` for the `codex_text` key.

## GitHub Copilot

Copilot runs as the `agent:` at `implement` and, sandboxed with `copilot.github_token`, as a discussion; it is unpriced: it reports no cost, so `runtime.limits.run.usd` never stops it. It is not an equal of the two above; [the reference](reference.md#where-each-agent-may-be-named) has every place it is refused.

**Install and sign in.** Install the Copilot CLI ([GitHub's guide](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli); 1.0.112 was measured) and run `copilot login`.

**Sandboxed.** A sandboxed run needs a token of its own, because `gh`'s login can reach your repositories and this token cannot:

```
lingtai token copilot
```

Make it on GitHub: Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token (`github.com/settings/personal-access-tokens/new`). Set the resource owner to your own account, and under Account permissions choose *Copilot Requests* only. Copy the `github_pat_…` token, run the command and paste it at the prompt. A classic `ghp_` token is refused by name, because Copilot ignores it without a word. The token is saved as `copilot.github_token`; `LINGTAI_COPILOT_GITHUB_TOKEN` is read first and wins over the file. Only its shape is checked, not its permission or expiry. Without one the run is refused with *a sandboxed Copilot run needs a fine-grained token*. The run also reaches `*.githubcopilot.com` and writes `~/.copilot`.

**Where it may be named.** The `agent:` of an action at `implement`, and `discuss.agent`.

**Check it.** `steps: <project> <agent> signed in` reports sign-in. `copilot: token` fails when it is unset and a sandboxed project names `copilot`, and fails for a classic token.

## Antigravity

Antigravity runs only as the `agent:` at `implement`, and it is unpriced for the run's own limit: no cost is reported, so `runtime.limits.run.usd` never stops it. It is never sandboxed in this release, so a recipe with `sandbox.required: true` that names it is refused ([safety](safety.md#when-the-host-cannot-sandbox)). Unrequired, it runs unsandboxed.

**Install and sign in.** Install `agy` ([Antigravity's CLI docs](https://antigravity.google/docs/cli/acp/)), then sign in in Terminal in your own GUI session, not over ssh, because the sign-in lives in the keychain:

```
agy acp --login
```

**Sandboxed.** Not available, as above.

**Where it may be named.** The `agent:` of an action at `implement`, and nowhere else.

**Check it.** `steps: <project> <agent> signed in` reports sign-in. `lingtai doctor` has no check for anything else about it.

That is every agent. The tables of what each needs are in [requirements](requirements.md), and the rules of where each may be named are in [the reference](reference.md#where-each-agent-may-be-named).
