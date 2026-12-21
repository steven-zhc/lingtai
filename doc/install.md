# Install

*Install — put Lingtai on this machine, sign in an agent, check it works*

Lingtai is one command-line program on this machine. Installing it takes three
steps and about five minutes.

## What you need

- macOS or Linux, with `git`. On Windows, see [Windows](#windows) first.
- At least one agent, installed and signed in:

  | Agent | Sign in with | What it can do |
  |---|---|---|
  | [Claude Code](https://code.claude.com/docs/en/setup) | `claude` | implement and review |
  | [Codex](https://github.com/openai/codex) | `codex login` | implement and review |
  | [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli) | `copilot login` | implement and discuss. Not review yet: this release wires Lingtai's hook into Copilot only at `implement`, so pair it with Claude Code or Codex |

  Two is better: one implements, the other reviews. Installing each, signing
  in, and the token a sandboxed run needs are in
  [Setting up agents](agents.md), chapter 13.

<!-- site: callout -->
**Lingtai is free.** It charges nothing: no account, no
subscription, no fee per ticket. Every cost is your agent's, billed by its own
vendor to your Claude, ChatGPT or Copilot subscription, or to your API key.
Lingtai only shows what that costs and stops at the daily ceiling you set.

No database is needed either: the log is a SQLite file on this machine, and
keeping it in your own Postgres instead is possible. That and everything else
are in [Requirements](requirements.md).

## Windows

Lingtai runs on Windows inside WSL, the Linux that Windows ships:

1. In PowerShell, run `wsl --install`, then restart.
2. Open **Ubuntu** from the Start menu and run `sudo apt install git`.
3. Follow the rest of this page in that Ubuntu terminal, as on Linux.

Keep your repositories in Ubuntu's own home directory (`~`), not under
`/mnt/c`: there, every git command is slow. We have not yet tested Lingtai on
WSL; if something fails, [open an issue](https://github.com/steven-zhc/lingtai/issues).

## Step 1 — Install

```sh
curl -fsSL https://lingtai.hczhang.com/install.sh | sh
```

**You got it right when** it prints a ✓ line ending in
`.local/bin/lingtai runs <version>`, and the last line is:

```
next: lingtai init — set up the database, agent and project when you're ready
```

A line ending `is not on your PATH …` may come between them; step 2 fixes
it. If Lingtai was set up here before, the last line is
`setup already exists at ~/.lingtai/config.yml` instead.

## Step 2 — Let your shell find `lingtai`

If the installer printed `… .local/bin is not on your PATH`, run the command
below for your shell, then **open a new terminal**:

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

Not sure which shell you have? `echo $SHELL` prints it. macOS uses zsh unless
you changed it.

## Step 3 — Check

```sh
lingtai version
```

**You got it right when** it prints a version.

## When it goes wrong

- **`✗ no Lingtai is built for …`**: only macOS and Linux, on arm64 or x64.
- **`✗ … is not on PATH`**, or **`✗ neither shasum nor sha256sum is on PATH`**:
  the installer needs `curl`, `tar`, and `shasum` or `sha256sum`. Install the
  missing one with your package manager and run it again.
- **Already installed:** upgrade with `lingtai upgrade`. Unlike the installer,
  it lets a running Lingtai finish its work before it switches versions.

## Appendix: tools the chapters use

Lingtai does not need these. The chapters use them, for the example project and
for working with GitHub, so install them before the chapter that asks.

<!-- site: keytable -->
| Tool | Used in | Install |
|---|---|---|
| GitHub CLI (`gh`) | the tutorial's GitHub ways, and chapter 4 | [cli.github.com](https://cli.github.com/) |
| Node.js 24, with npm | the tutorial, if you chose the Express LocalLibrary | [nodejs.org](https://nodejs.org/en/download) |
| Python 3.12 or later | the tutorial, if you chose the Django LocalLibrary | [python.org](https://www.python.org/downloads/) |

## Next

Go to the [tutorial](tutorial/index.md) and take your first ticket through Lingtai.
