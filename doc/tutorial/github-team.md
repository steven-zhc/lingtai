# GitHub + Team

*Tutorial — fork a site, land a ticket, and offer it upstream*

Choose this for a repository on GitHub, in Team mode, the one `init` suggests:
each ticket lands on a branch of your own, and `main` moves only when you merge
a pull request. We use the LocalLibrary fork you picked on the
[overview](index.md), and ask for a small change to its book list.

![Fork, open a ticket, Lingtai takes it, it lands, PR, merged upstream.](../img/tutorial-flow.svg)

<!-- site: callout -->
**What it costs.** About ten minutes of your own time. A ticket like this one
usually costs $1 to $2 and takes the agents a few minutes. On a Claude or
ChatGPT subscription it comes out of your plan's usage limits; only an API key
is billed for it.

## Before you start

**Lingtai needs:** Lingtai [installed](../install.md), and Claude Code or Codex
signed in.

**This way also needs:** the GitHub CLI (`gh`), signed in with the line below,
and the runtime of your fork, below. Both are in
[the install page's appendix](../install.md#appendix-tools-the-chapters-use).
You need `gh` even if you do the GitHub steps on the website: Lingtai reaches
GitHub through its sign-in.

<!-- site: project -->
**Express**

Node 24.

**Django**

Python 3.12 or later.
<!-- /site: project -->

```sh
gh auth login --hostname github.com --scopes repo,workflow
```

Another way suits you better? Go back to the [tutorial](index.md).

## Step 1 — Fork the LocalLibrary

Keep this terminal: the next two steps use `$repo`.

<!-- site: project -->
**Express**

```sh
repo=express-locallibrary-tutorial
```

**Django**

```sh
repo=django-locallibrary-tutorial
```
<!-- /site: project -->

**Terminal**

```sh
# Fork it to your GitHub account; nothing is cloned
gh repo fork "steven-zhc/$repo" --clone=false

# A fork starts with Issues off; turn them on. Lingtai takes its tickets from there
gh repo edit "$(gh api user -q .login)/$repo" --enable-issues
```

**You got it right when** `gh repo view "$(gh api user -q .login)/$repo"` shows the
repository under your own account.

**GitHub website**

1. Open [steven-zhc/express-locallibrary-tutorial](https://github.com/steven-zhc/express-locallibrary-tutorial)
   or [steven-zhc/django-locallibrary-tutorial](https://github.com/steven-zhc/django-locallibrary-tutorial),
   click **Fork**, then **Create fork**.

   ![The Fork button on the repository.](../img/tutorial-web-fork.png "screenshot")

   ![Create a new fork, owned by your account; then Create fork.](../img/tutorial-web-create-fork.png "screenshot")

2. In your fork, open **Settings** and tick **Issues** under **Features**.

   ![Issues ticked under Features in the fork's settings.](../img/tutorial-web-enable-issues.png "screenshot")

**You got it right when** your fork's page says *forked from steven-zhc/…* and
has an **Issues** tab.

![The fork's page: forked from steven-zhc, with an Issues tab.](../img/tutorial-web-forked.png "screenshot")

## Step 2 — Set up this machine

```sh
lingtai init --github "$(gh api user -q .login)/$repo"
```

`init` sets up this machine, then adds your fork as a project with the labels
Lingtai reads. Answer these questions as shown, and press Enter at every other
one to take its default:

<!-- site: keytable -->
| Question | How to answer |
|---|---|
| `the most one day may spend, in dollars …` | Type `10`. Lingtai stops for the day once that is spent |
| `use this setup?` | Press Enter. It uses the agents signed in here; with two, one implements and the other reviews |
| `<login>/<machine> does not exist. Make it from origin/main and push it?` | Press Enter (yes). That is your own branch, where tickets land |

<!-- site: project -->
**Express**

The trial build that follows passes.

**Django**

The trial goes red, `Missing staticfiles manifest entry`. Choose **Edit**, answer
`no` to *keep this list?*, then enter this first, the test command again, and
an empty line:

```text
.venv/bin/python manage.py collectstatic --noinput
```
<!-- /site: project -->

When `init` offers to set up the Claude Code token, answer yes and finish the
sign-in in the browser. The sandboxed agent uses that token; skip it and the
first ticket fails until you run `lingtai token claude`.

![The browser page where Claude asks you to authorize the sign-in.](../img/tutorial-init-claude-login.png "screenshot")

**You got it right when** `init` ends on `✓ ready`. You can change any answer
later, in the project's [recipe](../recipe.md).

![The terminal after init: the project added, the agents it found, then ready.](../img/tutorial-init-done.png "screenshot")

## Step 3 — Open one issue

The issue asks for a small change to the book list, with the `feature` label
`init` made on your fork. Open it once; a second one is a second paid ticket.

**Terminal**

```sh
gh issue create -R "$(gh api user -q .login)/$repo" \
  --label feature --assignee @me \
  --title "The book list's heading says how many books it lists" \
  --body-file - <<'EOF'
On the catalog's book list page (`/catalog/books`), the heading says how many books the catalog holds in all (not only those on one page), in brackets after its text: "Book List (7)" when there are seven books. With no books at all, the page says "Book List (0)", and still says there are no books. Add a test for both. Done when the book list shows its count, and the project's tests pass.
EOF
```

**You got it right when** `gh` prints an issue link on **your** fork.

**GitHub website**

1. In your fork, open **Issues → New issue**.

   ![New issue on the fork's Issues page.](../img/tutorial-web-new-issue.png "screenshot")

2. Fill in the title and the description:

   Title:

   ```text
   The book list's heading says how many books it lists
   ```

   Description:

   ```text
   On the catalog's book list page (`/catalog/books`), the heading says how
   many books the catalog holds in all (not only those on one page), in
   brackets after its text: "Book List (7)" when there are seven books. With
   no books at all, the page says "Book List (0)", and still says there are
   no books. Add a test for both. Done when the book list shows its count,
   and the project's tests pass.
   ```

3. In the right column, set **Assignees** to yourself and **Labels** to
   `feature`, then click **Create**.

   ![The form filled in, assigned to you, labelled feature.](../img/tutorial-web-issue-form.png "screenshot")

**You got it right when** the issue is open on **your** fork, with the
`feature` label and you as assignee.

![The issue open on the fork, assigned to you, labelled feature.](../img/tutorial-web-issue-created.png "screenshot")

## Step 4 — Start

```sh
lingtai start
```

This starts the conductor, which takes tickets and runs the agents. Leave it
running, and open the board in a second terminal:

```sh
lingtai board
```

The card moves from **Queued** to **Running**: one agent makes the change and
another reviews it. An attempt can go round more than once, for a review fix or a
rewritten test case; that is normal. Then it is **Landed**:

![The card in Landed, on your branch, numbered 1 to 3.](../img/tutorial-board.png)

1. **Landed**: merged into your branch.
2. **on your branch**: not on `main` yet.
3. **1 not in a PR yet**: waiting for your PR.

A card in **Waiting on you** has a question on it. Answer it, with the project
name `init` printed:

```sh
lingtai answer <project> --issue 1 --pick 1=a
```

## Step 5 — Submit and merge your PR

See what the next PR holds:

```sh
lingtai pr
```

```text
Next PR: 1 ticket(s) landed on <your login>/<machine>
  #1 The book list's heading says how many books it lists
```

Submit it, with `lingtai start` still running:

```sh
lingtai pr submit
```

This buys one more paid agent run, which writes the PR's title and summary. The
PR opens on your fork. Read it on GitHub and merge it there; the issue closes
with it.

See it, from a clone of your fork:

<!-- site: project -->
**Express**

```sh
git clone "https://github.com/$(gh api user -q .login)/express-locallibrary-tutorial"
cd express-locallibrary-tutorial
npm ci && npm run demo
```

Open `/catalog/books`: *Book List (7)*.

**Django**

```sh
git clone "https://github.com/$(gh api user -q .login)/django-locallibrary-tutorial"
cd django-locallibrary-tutorial
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python manage.py migrate && .venv/bin/python manage.py runserver
```

Open `/catalog/books`: *Book List (0)*, and no books.
<!-- /site: project -->

## Step 6 (optional) — Offer it upstream

The change is on your fork's `main`. Its upstream is MDN's; a tutorial ticket
is not one to send there. A change of your own is an ordinary GitHub PR:

<!-- site: project -->
**Express**

```sh
gh pr create --repo mdn/express-locallibrary-tutorial --head "$(gh api user -q .login):main"
```

**Django**

```sh
gh pr create --repo mdn/django-locallibrary-tutorial --head "$(gh api user -q .login):main"
```
<!-- /site: project -->

**Done.** One ticket, implemented and reviewed by agents, merged by you.

## If you get stuck

<!-- site: cards -->
- **The first ticket fails at once for a missing token.** Run
  `lingtai token claude`, then send the ticket round again, as
  [When something fails](../when-it-fails.md) shows.
- **`gh` says you are not signed in, or lack a scope.** Run the
  `gh auth login` line from *Before you start* again.
- **The card stays in Queued.** Check that the issue is on your fork, has the
  `feature` label, and is assigned to you.

Anything else: [When something fails](../when-it-fails.md).

## Next

[Concepts](../concepts.md) is what a ticket does between start and landing.
[Team mode](../team.md), chapter 4, covers the rest of this workflow: more
tickets, CI, and a review that asks for a change.
