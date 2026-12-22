# Concepts

*How one attempt goes*

Lingtai works a ticket in an **attempt**: nine steps and a router. This chapter follows one attempt in your LocalLibrary fork, from claim to the end.

## One ticket, start to finish

You open a story ticket in the LocalLibrary. Lingtai takes it from the queue and
runs an **attempt**. An agent writes the
change, the recipe's checks run, the AI review reads it, and then the attempt
stops where the recipe says a person decides.

![An attempt runs nine numbered steps from claim to end. A step that does not simply pass arrives at the router, proposed, drawn apart and unnumbered. It decides where next: first a rule, then a judge the recipe names, then you.](img/concepts.svg)

[Open the diagram at full size](img/concepts.svg).

<!-- site: keytable -->
| Step | What happens, and why it is its own step |
|---|---|
| `claim` | Takes the next ticket by a rule in the recipe, so you can read why this one was picked. |
| `admit` | Cuts a new branch and its own worktree, so the agent never works in your checkout. |
| `prepared` | Gets the worktree ready, such as installing dependencies, before any agent is paid for. |
| `design` | Room for a plan before any code. Nothing runs unless the recipe names something. |
| `implement` | An agent writes the change in the worktree. If your recipe [turns acceptance on](acceptance.md#turning-it-on), a cases agent starts beside it, reads only the ticket and writes the cases. |
| `build` | Runs your checks, such as tests. Red goes back to the agent before anyone reads the code. If your recipe turns acceptance on, `verify:` then runs those cases in a real browser. |
| `review` | A second agent reads the change cold and lists findings. It reports; it does not decide. |
| `merge` | Lands the branch on your branch (`main` in solo), checks again, pushes. |
| `end` | Runs on every outcome: closes or labels the ticket. |

The router, `proposed`, sits under them with no number: it decides where a ticket goes next. What runs at each step is yours to name in the recipe.

A card stops at `proposed`, the router. It stops there when the recipe names a person at it, or when a limit or a question needs one. When the agent asked questions with choices, the board offers *Answer and continue the step*; a question in prose has no answer button, only editing the ticket, starting a new attempt or closing. A question a person raised themselves is answered with **Answer the question**. [When it fails](when-it-fails.md) has what a refusal looks like and what to do at a wait.

## Two ways to go back

A ticket can go round again two ways, and the difference is what matters: **does the next try continue the saved branch, or cut a new one from the base branch?**

|                | Continues the saved branch                                                                                                                                      | Starts over from the base branch                                                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Lingtai**    | A **fix round**: when `build` goes red or `review` refuses, the agent works again in the same worktree, shown what refused it. The recipe's `runtime.limits.attempt.refusalFixes` caps it. | A **new attempt**: the ticket is released and claimed again from the base branch. The recipe's `runtime.limits.ticket.newAttempts` caps it.                                          |
| **You**        | At the wait you choose **Approve and continue** or **Fix the refusal on the saved work**. The saved branch carries on.                                               | At the wait you choose **Start a new attempt from base** or **Add to the ticket and start a new attempt**.                                                                    |

- A fix round is **not** a new attempt. It stays inside the attempt you are in.
- Choosing a new attempt yourself spends none of the ticket's automatic new attempts. The board says it plainly: _This neither spends nor refunds one of the ticket’s automatic new attempts._

The home page counts the problems Lingtai solved today without you, and `/report` lists them under **Handled for you**; [when it fails](when-it-fails.md) says how. What an attempt can cost is in [checks and spend](checks-and-spend.md).

## How a ticket ends

- **Landed.** The change merged into the branch the project lands on. In a **solo** project that is `main` and the ticket is closed; in a **team** project it is your own branch, and the ticket stays open until its PR merges ([team](team.md)).
- **Closed.** A person chose **Close the ticket** at a wait, and no further attempt runs.
- **Still waiting.** Nothing is lost while it waits. It can stay as long as you like, and the daemon takes other work meanwhile.

## Next

[The board](board.md) is where you watch an attempt and choose at a wait.
