# The board

*What each column, the PR view and every key do*

The board is where you watch an attempt and choose when it waits on you. Its bar answers two questions and no third: *is anything waiting on me?* and *is the system doing what the code says?*

## The columns

![The board for one project: a ticket queued, two running, one waiting on you because the agent asked which tagline to use, and two landed. The bar is at the top and the footer at the bottom.](img/board.png)

A ticket sits in one of four columns, and a ticket is in exactly one at a time.

<!-- site: cards -->
- **Queued**: open, not yet taken.
- **Running**: an attempt is working it now.
- **Waiting on you**: the attempt stopped where the recipe says a person decides. This is the column to open first. Automatic triage may resolve a wait and send the ticket back to work without you; otherwise it stays until you choose, and nothing is lost while it waits.
- **Landed**: the ticket is over. Most landed their change on the branch; one found already done, or one closed, shares the column and its row says which ending it was, so check the row before assuming a change was delivered.

## The PR view

Only a team project has it, because only a team project opens pull requests. Each pull request sits in one of five states, shown as a strip across the page.

![The PR page of a team project: the Next PR in Draft holds two landed tickets and offers Submit PR; In progress, Waiting on you, In review and Merged are empty, and the line above them says lingtai-base → main.](img/board-pr.png)

- **Draft**: local work not yet submitted. No pull request exists on the host; the page offers Submit PR.
- **In progress**: an agent is still working.
- **Waiting on you**: it needs your answer.
- **In review**: with its reviewers.
- **Merged**: done.

## The bar and the footer

The bar carries three things: the filter, health and the headline. Health is green and silent until something is wrong, and then a sentence beside it names the fault and the command that fixes it. It checks that the board has caught up with what happened and that the daemon is alive, not only that the page is connected. A banner under the bar names any lock that stops a project's work: a person's pause, the day's spend ceiling, or a runtime's usage limit.

The footer sits on the home page and on the ticket, PR, recipe, report, landed and backlog pages. It shows today's spend against the day's ceiling, how far behind the board is, and, on the home page, how many tickets landed.

## Keys

<!-- site: keytable -->
| Key | Where | What |
|---|---|---|
| `⌘K` / `Ctrl+K` | outside a field, in search | open or close search |
| `#` | outside a field | search a ticket or PR number |
| `G T` | outside a field | go to Tickets |
| `G P` | outside a field | go to PRs, team project only |
| `G S` | outside a field | switch project |
| `↑` `↓` `Home` `End` | in search | move |
| `Enter` | in search | open; `⌘`/`Ctrl` for a new tab |
| `Esc` | in search | close |

`G` waits one and a half seconds for its second key. No key is bound while focus is in a field or while an input method is composing.

## The task page

![A ticket's task page with two attempts: the attempt and its steps on the left, the ticket and Discussion on the right.](img/board-task.png)

Two columns. On the left, one attempt at a time under `← Attempt N of M →`, a dot per attempt coloured by how it ended; each step is a row with its actions as pills, the last row the record. On the right: the ticket, its figures, where it is now, and Discussion, whose box asks about the attempt shown (`Enter` sends, `Shift+Enter` breaks the line).

Where acceptance ran, the `build` row shows its use cases. A failed one opens with its screenshot, and `allure-results.zip` downloads them all. Kept thirty days, then the link is gone.

## Other pages

- `/report`: what each ticket cost and did, and today's spend.
- `/landed`: what Lingtai changed, newest first, a card per landed ticket.
- `/backlog`: the minor findings passing gates raised.
- `/p/<project>/recipe`: the recipe a project runs.
- `/setup/claude-token`: the token a sandboxed Claude Code run holds.

## Next

[Team mode](team.md): your tickets land on your own branch and reach `main` through a PR. Working solo? Skip to [Writing a ticket](tickets.md).
