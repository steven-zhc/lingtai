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
  | [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli) | `copilot login` | implement only, so it needs Claude Code or Codex beside it |

  Two is better: one implements, the other reviews.

**Lingtai is free.** It charges nothing: no account, no
subscription, no fee per ticket. Every cost is your agent's, billed by its own
vendor to your Claude, ChatGPT or Copilot subscription, or to your API key.
Lingtai only shows what that costs and stops at the daily ceiling you set.

No database is needed either. Everything else is in
[Requirements](requirements.md).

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

**You got it right when** the last lines are a ✓ ending in
`.local/bin/lingtai runs <version>`, then `next: lingtai init`.

## Step 2 — Let your shell find `lingtai`

If the installer printed `… .local/bin is not on your PATH`, run the line for
your shell, then **open a new terminal**:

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
- **`✗ … is not on PATH`**: the installer needs `curl`, `tar`, and `shasum`
  or `sha256sum`. Install the missing one with your package manager and run it
  again.
- **Already installed:** upgrade with `lingtai upgrade`, not the installer.

## Appendix: tools the chapters use

Lingtai does not need these. The chapters use them, for the example project and
for working with GitHub, so install them before the chapter that asks.

| Tool | Used in | Install |
|---|---|---|
| GitHub CLI (`gh`) | chapters 1 and 2 | [cli.github.com](https://cli.github.com/) |
| Node.js, with npm | chapter 1, to build Chapter Garden | [nodejs.org](https://nodejs.org/en/download) |

## Next

Go to the [tutorial](tutorial.md) and take your first ticket through Lingtai.
