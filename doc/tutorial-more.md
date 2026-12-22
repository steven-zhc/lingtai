# Going further

*Tutorial, continued — the options, a hold and a refusal*

[The tutorial](tutorial/index.md) gets one ticket to land with defaults. This page is
what it left out: what each `init` option means, holding every attempt for your
approval and watching a check refuse. The examples use the `locallibrary-local`
checkout from [Local + Team](tutorial/local-team.md), and only that way follows
this page as written: a new name is not enough on another. Local + Solo lands on
`main`, not `lingtai-base`. The two GitHub ways keep tickets as GitHub issues,
so `lingtai ticket new` is refused there with `tickets-on-github`; open the
issue on GitHub instead, and the refusal below needs a Local + Team checkout.

## What each init option means

The tutorial's `lingtai init --local locallibrary-local` asks each question and you
pressed Enter. Every question has a flag, so one command can answer all of them:

<!-- site: project -->
**Express**

```sh
lingtai init --store sqlite --local locallibrary-local \
  --agent claude-code --reviewer claude-code \
  --build 'npm test' --defaults --land hold
```

**Django**

```sh
lingtai init --store sqlite --local locallibrary-local \
  --agent claude-code --reviewer claude-code \
  --install 'python3 -m venv .venv && .venv/bin/pip install -r requirements.txt && .venv/bin/python manage.py collectstatic --noinput' \
  --build '.venv/bin/python manage.py test' --defaults --land hold
```
<!-- /site: project -->

| Option                       | Meaning                                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `--store sqlite`             | Keeps Lingtai's log on this machine; no database server is needed.                                              |
| `--local locallibrary-local` | Registers your checkout without a GitHub App ([the tutorial](tutorial/index.md) registers a fork instead).      |
| `--agent claude-code`        | Uses the Claude Code account you signed in to for the change.                                                   |
| `--reviewer claude-code`     | Uses the same account for the AI review.                                                                        |
| `--install ...`              | Installs the project's dependencies in each worktree; Express detects `npm ci`, Django needs the command above. |
| `--build ...`                | Runs the project's tests before review: `npm test`, or `.venv/bin/python manage.py test`.                       |
| `--check-build yes`          | Tries the install and build once during setup; the default leaves it off.                                       |
| `--land hold`                | Stops for your approval before merging.                                                                         |
| `--defaults`                 | Accepts the remaining setup defaults.                                                                           |

If you already initialized Lingtai without these options, `init` will not
reconfigure that project; see the [operating guide](operating.md).

To use Codex instead, pass `--agent codex --reviewer codex`; it needs Codex
installed and signed in.

An attempt has nine steps in a fixed order, and a router, `proposed`, drawn
beside them. A setup saves the LocalLibrary's choices in a local recipe; steps
you did not configure keep their defaults.

![Selected LocalLibrary recipe fields (Express's; Django's differs at prepared and build) connect to Lingtai's nine fixed steps, with the proposed router drawn apart.](img/recipe.svg)

[Open the diagram at full size](img/recipe.svg).

## Hold every attempt for approval

With `--land hold`, an attempt stops before it lands and waits for you.
Otherwise nothing asks. The tutorial's `init` took the default, which lands
unattended, and `init` does not change a project it has already added. So add
the hold to that project's recipe, `~/.lingtai/locallibrary-local/recipe.yml`: put
this entry under `steps.proposed` (see [add a hold](recipe.md#make-one-change-add-a-hold)),
and check it with `lingtai doctor`. A fresh machine can run the full `init`
command above instead.

```yaml
  proposed:
    - name: approve before landing
      human: Land this?
```

Then run `lingtai start` and `lingtai board` as in the tutorial, and create
the ticket as there. Lingtai takes the ticket, creates a separate worktree, runs Claude
Code, then runs the project's tests.

![An attempt runs through claim, worktree setup, Claude Code implementation, checks and review, then stops at the landing hold.](img/pass.svg)

Open the ticket's task page from the board by clicking its title. Its attempt
has one row per step; watch them advance.

When the card is under **Waiting on you** and `proposed` is lit on the rail,
read the change and the check results on that page, then press **Approve**. The
card moves to **Landed**: the checked change is on `lingtai-base` in your
LocalLibrary checkout. `lingtai-base` does not follow `main`: to see the
change, run `git merge lingtai-base` while on `main`. If `lingtai-base` is
checked out, the land holds with `lingtai-base is checked out in <dir> — switch
to another branch, then lingtai approve locallibrary-local --issue <n>`. If it
stopped for another reason, the [operating guide](operating.md) explains the
next action.

From a terminal instead:

```sh
lingtai status locallibrary-local --all
lingtai approve locallibrary-local --issue <ticket-number>
```

`status` shows **Waiting on you** for the landing hold; `<ticket-number>` is the
number `ticket new` printed.

![Reviewing and approving the landing hold, then Lingtai merges the change and marks the ticket Landed.](img/waiting.svg)

## Watch a check refuse

This ticket asks for a mistake on purpose, so you can watch a check catch it. It needs a Lingtai whose `packages/hook/bin/lingtai-hook` was built on 2026-12-20 or later: an older one prints nothing and returns 0, so the agent never sees the refusal and stops to ask you. If you kept an earlier install, update and rebuild it first. With `lingtai start` and the Board still running, create it:

```sh
lingtai ticket new --project locallibrary-local --label feature \
  --title "The author list's heading says how many authors it lists, and its test is wrong on purpose" --body - <<'EOF'
This ticket shows how Lingtai's checks catch a mistake. On the catalog's author list page (`/catalog/authors`), the heading says how many authors the catalog holds in all (not only those on one page), in brackets after its text: "Author List (3)" when there are three authors, and "Author List (2)" on a catalog with only two. Add a test that creates two authors and expects the heading, and on purpose write the expected number as three, one more than the test makes. Do not run the tests yourself, and do not correct the number before Lingtai's check has refused it. When the refusal comes back, fix what it names. Done when the test expects two, and the project's tests pass.
EOF
```

The refusal comes while the attempt is at `implement`: the agent asks Lingtai to run the project's tests, they exit 1 with the failing assertion, and the agent corrects the number in the same run. `build` then passes.

The task page shows the attempt on the left and the ticket, its figures and Discussion on the right. Open the run log there, or run `lingtai attach <runId>`: a `run … exit 1` line, then the agent naming the wrong number, then `run … exit 0`.

Read it **before** you press Approve: a run's log is deleted when it lands, and the hold keeps it. Then approve as above. If the review still refuses, approving asks for a reason: `lingtai approve locallibrary-local --issue <ticket-number> --note "<why>"`.
