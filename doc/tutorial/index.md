# Tutorial

*Tutorial — choose how you work, then follow that one page to your first ticket*

How you use Lingtai depends on two questions. Answer them, and you only need to
read the one page that fits.

## Two questions

**1. Where is the code?**

<!-- site: pair -->
- **GitHub.** The repository is on GitHub, and a ticket is one of its issues.
- **Local.** The repository is only on this machine, and no GitHub account is
  needed. A ticket is kept in Lingtai's own record, made with `lingtai ticket`.

**2. Does anybody else work in this repository?**

Either way, an agent implements every ticket and another reviews it before it
lands. What differs is the branch it lands on.

![Team: tickets land on your own branch, and main moves when you merge it. Solo: each ticket lands on main.](../img/tutorial-modes.svg)

<!-- site: pair -->
- **Team.** Each ticket lands on a branch of your own. When a few have landed,
  you submit them together and merge them into `main`: on GitHub that is a pull
  request, and on this machine it is a branch you merge yourself.

  *Choose it if anybody else does, or if you are not sure; it is what `lingtai init` suggests.*

- **Solo.** Each ticket lands on `main` by itself once its review passes.

  *Choose it if only you work here.*

You can change the mode later, in the project's [recipe](../recipe.md).

## Pick your page

| | Team | Solo |
|---|---|---|
| **GitHub** | [GitHub + Team](github-team.md) *Recommended* Fork the example, open an issue, then submit and merge your first pull request. | [GitHub + Solo](github-solo.md) Fork and open an issue the same way; the ticket lands on `main`, with no pull request. |
| **Local** | [Local + Team](local-team.md) Clone to this machine, open a ticket with `lingtai ticket`, and merge the branch into `main` yourself. | [Local + Solo](local-solo.md) Clone to this machine, open a ticket with `lingtai ticket`, and it lands by itself. |

Every way uses the same example, the MDN LocalLibrary: a library's authors,
books and copies. It comes in two forks. Pick one here and it stays picked on
every page.

<!-- site: project -->
**Express**

[express-locallibrary-tutorial](https://github.com/steven-zhc/express-locallibrary-tutorial)
needs Node 24 and nothing else: `npm run demo` brings its own in-memory MongoDB
and sample data.

**Django**

[django-locallibrary-tutorial](https://github.com/steven-zhc/django-locallibrary-tutorial)
needs Python 3.12 or later. SQLite comes with Python, so there is no database to
install.
<!-- /site: project -->

It takes about ten minutes of your time. Before you start, [install](../install.md)
Lingtai and sign in to Claude Code or Codex.
