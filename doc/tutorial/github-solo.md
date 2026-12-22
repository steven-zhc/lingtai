# GitHub + Solo

*Tutorial — fork a LocalLibrary, open an issue, and it lands on main by itself*

Choose this when the repository is on GitHub and nobody else works in it: each
ticket lands on `main` by itself. You fork the Express or the Django
LocalLibrary and ask for one small change to its book list.

<!-- site: callout -->
**What it costs.** About ten minutes of your own time. A ticket like this one
usually costs $1 to $2 and takes the agents a few minutes. On a Claude or
ChatGPT subscription it comes out of your plan's usage limits; only an API key
is billed for it.

## What Solo changes

<!-- site: panel -->
- Every issue with a kind label and no `lingtai:hold` is taken; nobody is
  assigned.
- Each ticket lands on the recipe's `branch.main`, your fork's default branch,
  once its review passes, with nobody approving it; its issue is closed when it
  lands.
- There is no PR step: `lingtai pr submit` is refused in a solo project.

To switch to Team later, edit the recipe: nothing switches a project by
itself. [Upgrading to 0.16](../upgrading-to-0.16.md#4-switching-to-team-if-you-want-it)
has the YAML, and [the recipe](../recipe.md) the keys. Team refuses
`take: all` and `take: unassigned`; solo refuses `branch.personal`.

## Before you start

**Lingtai needs:** Lingtai [installed](../install.md), and Claude Code or Codex
signed in.

**This way also needs:** the GitHub CLI (`gh`), signed in with the line below.
It is in [the install page's appendix](../install.md#appendix-tools-the-chapters-use),
and so is what your project needs:

<!-- site: project -->

**Express**

Node.js 24, with npm.

**Django**

Python 3.12 or later.

<!-- /site: project -->

You need `gh` even if you do the GitHub steps on the website: Lingtai reaches
GitHub through its sign-in.

```sh
gh auth login --hostname github.com --scopes repo,workflow
```

Another way suits you better? Go back to the [tutorial](index.md).

## Step 1 — Fork the LocalLibrary

<!-- site: project -->

**Express**

[steven-zhc/express-locallibrary-tutorial](https://github.com/steven-zhc/express-locallibrary-tutorial).

```sh
repo=express-locallibrary-tutorial
```

In fish:

```fish
set repo express-locallibrary-tutorial
```

**Django**

[steven-zhc/django-locallibrary-tutorial](https://github.com/steven-zhc/django-locallibrary-tutorial).

```sh
repo=django-locallibrary-tutorial
```

In fish:

```fish
set repo django-locallibrary-tutorial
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

1. Open the repository you chose above, click **Fork**, then **Create fork**.

   ![The Fork button on the repository.](../img/tutorial-web-fork.png "screenshot")

   ![Create a new fork, owned by your account; then Create fork.](../img/tutorial-web-create-fork.png "screenshot")

2. In your fork, open **Settings** and tick **Issues** under **Features**.

   ![Issues ticked under Features in the fork's settings.](../img/tutorial-web-enable-issues.png "screenshot")

**You got it right when** your fork's page says *forked from steven-zhc/…* and
has an **Issues** tab.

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
| `Does anyone else work on this repository?` | Press Down to *Solo — just me: each ticket lands on main by itself*, then Enter |
| `each change lands on main without anyone approving it — add this project anyway?` | Press Enter (yes) |

When `init` offers to set up the Claude Code token, answer yes and finish the
sign-in in the browser. The sandboxed agent uses that token; skip it and the
first ticket fails until you run `lingtai token claude`.

`init` then tries the build once on your fork:

<!-- site: project -->

**Express**

Press Enter at every question.

**Django**

It goes red on `manage.py test`; add `collectstatic`:

| Question | How to answer |
|---|---|
| the trial's red, then *edit* | Press Enter |
| `keep this list?` | Press the down arrow to *no*, then Enter |
| `a command that must pass before review` | Type `.venv/bin/python manage.py collectstatic --noinput`, then `.venv/bin/python manage.py test`, then an empty line |
| try them once now | Press Enter; it passes |

<!-- /site: project -->

**You got it right when** `init` ends on `✓ ready`. You can change any answer
later, in the project's [recipe](../recipe.md).

## Step 3 — Open one issue

It carries the `feature` label `init` made on your fork. Open it once; a second
one is a second paid ticket.

**Terminal**

```sh
gh issue create -R "$(gh api user -q .login)/$repo" --label feature \
  --title "The book list's heading says how many books it lists" --body-file - <<'EOF'
On the catalog's book list page (`/catalog/books`), the heading says how many books the catalog holds in all (not only those on one page), in brackets after its text: "Book List (7)" when there are seven books. With no books at all, the page says "Book List (0)", and still says there are no books. Add a test for both. Done when the book list shows its count, and the project's tests pass.
EOF
```

In fish, which has no heredoc:

```fish
printf '%s\n' 'On the catalog\'s book list page (`/catalog/books`), the heading says how many books the catalog holds in all (not only those on one page), in brackets after its text: "Book List (7)" when there are seven books. With no books at all, the page says "Book List (0)", and still says there are no books. Add a test for both. Done when the book list shows its count, and the project\'s tests pass.' | gh issue create -R "$(gh api user -q .login)/$repo" --label feature \
  --title "The book list's heading says how many books it lists" --body-file -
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
   brackets after its text: "Book List (7)" when there are seven books.
   With no books at all, the page says "Book List (0)", and still says
   there are no books. Add a test for both. Done when the book list shows
   its count, and the project's tests pass.
   ```

3. In the right column, set **Labels** to `feature`, then click **Create**.

**You got it right when** the issue is open on **your** fork, with the
`feature` label.

## Step 4 — Start

```sh
lingtai start
```

This starts the conductor, which takes tickets and runs the agents. Leave it
running, and open the board in a second terminal:

```sh
lingtai board
```

The card moves from **Queued** to **Running**: agents write the change and
review it. A review can send it back; more than one round is normal. A few minutes later it is
**Landed**: Lingtai has merged the change into your fork's `main` and pushed it.

A question stops the card in **Waiting on you**: choose *Answer the question*, or
run `lingtai answer <project> --issue 1 --pick <q>=<a>`.

**You got it right when** your fork's latest commit on `main` is a merge of
`agent/1`, and the issue is closed.

## Step 5 (optional) — Offer it upstream

To offer the change to the original, open a pull request to its upstream:

<!-- site: project -->

**Express**

```sh
gh pr create --repo mdn/express-locallibrary-tutorial --head "$(gh api user -q .login):main" \
  --title "The book list's heading says its count" --body "Written with Lingtai."
```

**Django**

```sh
gh pr create --repo mdn/django-locallibrary-tutorial --head "$(gh api user -q .login):main" \
  --title "The book list's heading says its count" --body "Written with Lingtai."
```

<!-- /site: project -->

This is an ordinary GitHub pull request, and Lingtai takes no part in it.

**Done.** One ticket, implemented and reviewed by agents, landed on `main` by
itself.

## If you get stuck

<!-- site: cards -->
- **The card stops in Waiting on you.** Lingtai needs a decision. Open the
  card: it says why, and what you can choose.
- **The first ticket fails at once for a missing token.** Run
  `lingtai token claude`, then send the ticket round again, as
  [When something fails](../when-it-fails.md) shows.
- **`gh` says you are not signed in, or lack a scope.** Run the
  `gh auth login` line from *Before you start* again.
- **The card stays in Queued.** Check that the issue is on your fork and has
  the `feature` label.

Anything else: [When something fails](../when-it-fails.md).

## Next

[Concepts](../concepts.md) is what a ticket does between start and landing.
[Team mode](../team.md) is for working beside other people.
