# Local + Team

*Tutorial — a checkout on your machine, a ticket made by hand, a branch you merge yourself*

Choose this for a repository only on this machine, in Team mode: a ticket is
made with `lingtai ticket new` rather than as an issue, each one lands on a
branch called `lingtai-base`, and nothing reaches `main` until you merge it. You
clone the LocalLibrary fork you chose in the [tutorial](index.md) and ask for a
small change to its book list.

<!-- site: callout -->
**What it costs.** About ten minutes of your own time. A ticket like this one
usually costs a few dollars and takes the agents a few minutes. On a Claude or
ChatGPT subscription it comes out of your plan's usage limits; only an API key
is billed for it.

## Before you start

**Lingtai needs:** Lingtai [installed](../install.md), and Claude Code or Codex
signed in.

**This way also needs:** no GitHub account.

<!-- site: project -->
**Express**

Node 24.

**Django**

Python 3.12 or later.
<!-- /site: project -->

Another way suits you better? Go back to the [tutorial](index.md).

## Step 1 — Clone and set up

<!-- site: project -->
**Express**

```sh
git clone https://github.com/steven-zhc/express-locallibrary-tutorial.git locallibrary-local
lingtai init --local locallibrary-local
```

**Django**

```sh
git clone https://github.com/steven-zhc/django-locallibrary-tutorial.git locallibrary-local
lingtai init --local locallibrary-local \
  --install 'python3 -m venv .venv && .venv/bin/pip install -r requirements.txt && .venv/bin/python manage.py collectstatic --noinput'
```
<!-- /site: project -->

A project is named by its directory, so this one is `locallibrary-local`.
`init` sets up this machine, then adds the project. Answer these questions as
shown, and press Enter at every other one to take its default:

<!-- site: keytable -->
| Question | How to answer |
|---|---|
| `the most one day may spend, in dollars …` | Type `10`. Lingtai stops for the day once that is spent |
| `Does anyone else work on this repository?` | Press Enter. It keeps **Team** |
| `the branch this project's recipe governs and merges into` | Press Enter. It keeps `lingtai-base` |
| `lingtai-base does not exist in … Make it from main?` | Press Enter (yes) |

When `init` offers to set up the Claude Code token, answer yes and finish the
sign-in in the browser. The sandboxed agent uses that token; skip it and the
first ticket fails until you run `lingtai token claude`.

**You got it right when** `init` ends on `✓ ready`. You can change any answer
later, in the project's [recipe](../recipe.md).

## Step 2 — Make a ticket

Make it once; a second one is a second paid ticket.

```sh
lingtai ticket new --project locallibrary-local --label feature \
  --title "The book list's heading says how many books it lists" --body - <<'EOF'
On the catalog's book list page (`/catalog/books`), the heading says how many books the catalog holds in all (not only those on one page), in brackets after its text: "Book List (7)" when there are seven books. With no books at all, the page says "Book List (0)", and still says there are no books. Add a test for both. Done when the book list shows its count, and the project's tests pass.
EOF
```

**You got it right when** Lingtai prints `created #1`.

## Step 3 — Start

```sh
lingtai start
```

This starts the conductor, which takes tickets and runs the agents. Leave it
running, and open the board in a second terminal:

```sh
lingtai board
```

The card moves from **Queued** to **Running**, and a few minutes later to
**Landed** on `lingtai-base`, not yet on `main`. A review may send the work back
once or twice; that is normal. If it goes to **Waiting on you** with a
question, open it, or run `lingtai answer locallibrary-local --issue 1` to take
the recommended answers. In another terminal, from the
directory you cloned into (every `git -C` below runs from there), look at what
landed:

```sh
git -C locallibrary-local log -1 --stat lingtai-base
git -C locallibrary-local diff main...lingtai-base
```

To see it, use a terminal of its own; the checkout is detached so
`lingtai-base` stays free:

<!-- site: project -->
**Express**

```sh
cd locallibrary-local
git switch --detach lingtai-base
npm ci
PORT=3000 npm run demo
```

Open `http://localhost:3000/catalog/books`: **Book List (7)**.

**Django**

```sh
cd locallibrary-local
git switch --detach lingtai-base
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python manage.py migrate
.venv/bin/python manage.py collectstatic --noinput
.venv/bin/python manage.py runserver
```

Open `http://127.0.0.1:8000/catalog/books/`: **Book List (0)**, as the database is empty.
<!-- /site: project -->

## Step 4 — Submit

Submit what has landed as one PR, with `lingtai start` still running:

```sh
lingtai pr submit locallibrary-local
```

It freezes `lingtai-base` at one commit, pushes that commit to a branch of its
own and runs the build. It also buys one more paid agent run, which writes the
PR's title and summary. Run `lingtai pr locallibrary-local` until the PR
leaves `in-progress`.

```text
PR 1: in-review — lingtai-base-pr-38c5b7e
```

The branch name ends that line; copy it from your own output, since a clash
adds a suffix. Your checkout is the remote, so the branch is pushed into it and
no pull request is opened anywhere. You review the PR as a diff:

```sh
git -C locallibrary-local diff main...lingtai-base-pr-<sha7>
```

## Step 5 — Merge it

Merge the PR's branch, not `lingtai-base`, which may already hold landings that
belong to the next PR. Do it on `main`, with a merge commit:

```sh
git -C locallibrary-local switch main
git -C locallibrary-local merge --no-ff lingtai-base-pr-<sha7>
```

There is no `git push`, because your checkout's `main` is the remote's `main`.
Stay on `main` afterwards: Lingtai then merges `main` back into `lingtai-base`,
and a push into a branch you have checked out is refused. Never squash: the
merge commit is how Lingtai recognises the PR as merged. With `lingtai start`
still running, run `lingtai pr locallibrary-local` until it reports the merge:

```text
PR 1: merged by git at 2026-11-24T10:00:00.000Z
```

Then check that the tickets are closed:

```sh
lingtai ticket list --project locallibrary-local
```

They are closed once none of them is listed; if one still is, run it again
after a moment.

**Done.** One ticket, implemented and reviewed by agents, merged by you.

## If you get stuck

<!-- site: cards -->
- **The card stops in Waiting on you.** Lingtai needs a decision. Open the
  card: it says why, and what you can choose.
- **The first ticket fails at once for a missing token.** Run
  `lingtai token claude`, then send the ticket round again, as
  [When something fails](../when-it-fails.md) shows.
- **`ticket` or `pr` is refused for naming no project.** A home with two
  projects needs `--project` (or the project as the argument), as above.

Anything else: [When something fails](../when-it-fails.md).

## Next

[Concepts](../concepts.md) is what a ticket does between start and landing.
[Team mode](../team.md), chapter 4, covers the rest of this workflow. It is
written for GitHub; here `lingtai-base` stands for your branch.
