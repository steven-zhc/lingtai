# Local + Solo

*Tutorial — a checkout on your machine, a ticket made by hand, and it lands on main by itself*

Choose this when the repository is only on this machine and nobody else works
in it: a ticket is made with `lingtai ticket new` rather than as an issue, and
lands on `main` by itself. The example is the LocalLibrary, in the fork you chose
in the [overview](index.md): you clone it and ask for a count on its book list.

<!-- site: callout -->
**What it costs.** About ten minutes of your own time. A ticket like this one
usually costs $1 to $2 and takes the agents a few minutes. On a Claude or
ChatGPT subscription it comes out of your plan's usage limits; only an API key
is billed for it.

## What Solo changes

<!-- site: panel -->
- Every ticket with a kind label and no `lingtai:hold` is taken; nobody is
  assigned.
- Each ticket lands on the recipe's `branch.main`, `main` here, once its review
  passes, with nobody approving it; it is closed when it lands.
- There is no PR and no branch to merge: `lingtai pr submit` is refused in a
  solo project.

To switch to Team later, edit the recipe: nothing switches a project by
itself. [Upgrading to 0.16](../upgrading-to-0.16.md#4-switching-to-team-if-you-want-it)
has the YAML.

## Before you start

**Lingtai needs:** Lingtai [installed](../install.md), and Claude Code or Codex
signed in.

**This way also needs:** Node.js 24 (Express) or Python 3.12 or later (Django),
to see the result ([the install page's appendix](../install.md#appendix-tools-the-chapters-use)).
No GitHub account: the clone below is anonymous.

Another way suits you better? Go back to the [tutorial](index.md).

## Step 1 — Clone and set up

<!-- site: project -->
**Express**

```sh
git clone https://github.com/steven-zhc/express-locallibrary-tutorial.git locallibrary-solo
```

**Django**

```sh
git clone https://github.com/steven-zhc/django-locallibrary-tutorial.git locallibrary-solo
cd locallibrary-solo
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python manage.py migrate
.venv/bin/python manage.py collectstatic --noinput
cd ..
```
<!-- /site: project -->

```sh
lingtai init --local locallibrary-solo
```

A project is named by its directory, so this one is `locallibrary-solo`.
`init` sets up this machine, then adds the project. Answer these questions as
shown, and press Enter at every other one to take its default:

<!-- site: keytable -->
| Question | How to answer |
|---|---|
| `the most one day may spend, in dollars …` | Type `10`. Lingtai stops for the day once that is spent |
| `Does anyone else work on this repository?` | Press Down to *Solo — just me: each ticket lands on main by itself*, then Enter |
| `the branch this project's recipe governs and merges into` | Type `main`. The default, `lingtai-base`, would land every ticket on a branch beside `main` instead |
| `each change lands on main without anyone approving it — add this project anyway?` | Press Enter (yes) |

On Django, when `init` shows the checks, choose Edit and put
`.venv/bin/python manage.py collectstatic --noinput` before the test command.

When `init` offers to set up the Claude Code token, answer yes and finish the
sign-in in the browser. The sandboxed agent uses that token; skip it and the
first ticket fails until you run `lingtai token claude`.

**You got it right when** `init` ends on `✓ ready`. You can change any answer
later, in the project's [recipe](../recipe.md).

## Step 2 — Move the checkout off main

Lingtai lands each ticket by updating `main` in this checkout, and git refuses
to update a branch that is checked out. So leave `main` before the first
landing:

```sh
git -C locallibrary-solo switch --detach
```

The files stay as they are.

## Step 3 — Make a ticket

Make it once; a second one is a second paid ticket.

```sh
lingtai ticket new --project locallibrary-solo --title "The book list's heading says how many books it lists" --label feature \
  --body 'On the catalog'"'"'s book list page (`/catalog/books`), the heading says how many books the catalog holds in all (not only those on one page), in brackets after its text: "Book List (7)" when there are seven books. With no books at all, the page says "Book List (0)", and still says there are no books. Add a test for both. Done when the book list shows its count, and the project'"'"'s tests pass.'
```

**You got it right when** Lingtai prints `created #1`.

## Step 4 — Start

```sh
lingtai start
```

This starts the conductor, which takes tickets and runs the agents. Leave it
running, and open the board in a second terminal:

```sh
lingtai board
```

A question may come first: the card goes to **Waiting on you**. Pick an answer
there, or run `lingtai answer locallibrary-solo --issue 1 --pick 1=a`. More than
one round is normal too; it still lands without you.

The card moves from **Queued** to **Running**, and a few minutes later to
**Landed**, this time on `main`. The terminal running `lingtai start` says so:

```text
#1  The book list's heading says how many books it lists — admit ✓ … review ✓ proposed ✓ merge ✓ end ✓ · … · landed in 1eb91cf
```

Look at what landed, and see that the ticket is closed:

```sh
git -C locallibrary-solo log --oneline -3 main
lingtai ticket list --project locallibrary-solo
```

The log's top line is a merge of `agent/1`, and the list says
`no open tickets for locallibrary-solo`. To see it, run the app in the same
checkout, still detached so `main` stays free:

```sh
cd locallibrary-solo
git switch --detach main
```

<!-- site: project -->
**Express**

```sh
npm ci
npm run demo
```

Open `http://localhost:3000/catalog/books`.

**Django**

```sh
.venv/bin/python manage.py runserver
```

Open `http://127.0.0.1:8000/catalog/books/`. The database is empty, so the
heading reads "Book List (0)": that is the count, not a failure.
<!-- /site: project -->

**Done.** One ticket, implemented and reviewed by agents, landed on `main` by
itself.

## If you get stuck

<!-- site: cards -->
- **The card stops in Waiting on you.** Lingtai needs a decision. Open the
  card: it says why, and what you can choose.
- **The first ticket fails at once for a missing token.** Run
  `lingtai token claude`, then send the ticket round again, as
  [When something fails](../when-it-fails.md) shows.
- **Waiting on you says `base-checked-out`.** `main` is checked out in
  `locallibrary-solo`. Run step 2, then
  `lingtai approve locallibrary-solo --issue 1 --note "moved off main"`; the
  landing goes ahead.
- **Django's build is red with `Missing staticfiles manifest entry`.** Add
  `collectstatic --noinput` before the test in
  `~/.lingtai/locallibrary-solo/recipe.yml`.
- **On Express the agent asks Lingtai to run the build on the host.** Expected.
- **The ticket landed on `lingtai-base`.** You pressed Enter at the branch
  question. Change `branch.main` to `main` in
  `~/.lingtai/locallibrary-solo/recipe.yml`; the next ticket lands there.

Anything else: [When something fails](../when-it-fails.md).

## Next

[Concepts](../concepts.md) is what a ticket does between start and landing.
[Team mode](../team.md) is for working beside other people.
