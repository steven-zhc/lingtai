# Who it's for

*When to use Lingtai, and when to use Claude Code or Codex on its own*

Lingtai does not write code; Claude Code or Codex does. What Lingtai does is look after a ticket from start to finish, and write every step to a log:

<!-- site: chips -->
1. takes the ticket
2. gives it a worktree of its own
3. has an agent make the change
4. runs your checks
5. has a second agent review it cold
6. sends it back when something does not pass
7. lands it, and closes the ticket once it is on main

<!-- site: callout -->
So the question is not whether Lingtai is better than Claude Code. It is: **does the work in front of you need somebody looking after each ticket from start to finish?**

## When you do not need it

In these cases an agent on its own is the better tool.

<!-- site: cards tag="Use an agent" -->
- **A whole project from one prompt.** You give an agent one sentence and it builds a new project from nothing.

  *Why not:* there are no checks to run yet, no `main` to protect, and no separate tickets to split it into. Every ticket in Lingtai pays for a review and takes a few minutes of process, and on an empty repository that buys nothing.

- **Work you go back and forth on.** Tuning a page, say: change a little, look, change a little more.

  *Why not:* you want an answer in seconds, and a ticket goes through [nine steps and a router](concepts.md). Do that in Claude Code, in the conversation.

- **A quick proof of concept.** You want to know whether a model or an idea works.

  *Why not:* the code will most likely be thrown away. If nobody will maintain it, the review and the landing protect nothing.

## When you do

<!-- site: panel -->
You want AI to work on a **real project** with you the way a colleague would: a few tickets land today, a few more tomorrow, and `main` stays good the whole time. That is when Lingtai earns its place, because it looks after the whole life of each ticket and not only the part where code gets written:

- Each ticket is worked on its own branch, in its own worktree, and never touches your checkout.
- If your tests fail, it does not land; the failure goes back to the agent to fix.
- A second agent reviews the change cold, instead of the one that wrote it saying it is fine.
- Why a ticket did not land, where it is stuck and what is waiting on you are all on the [board](board.md) and in the log.
- It keeps taking the next ticket while you are away from the machine.

## Using the two together

The best way is both:

<!-- site: steps who="Claude Code|You and an agent|Lingtai" -->
1. **Talk it through first.** What the requirement is and how to do it are fastest worked out in a conversation with Claude Code.
2. **Cut it into tickets.** Once it is clear, split the work that has to land into small tickets, each saying what done looks like ([writing a ticket](tickets.md)).
3. **Hand them to Lingtai.** It does the rest: the change, the checks, the review and the landing.

<!-- site: band -->
Talking it through belongs to the agent; landing it belongs to Lingtai.

## Next

If that is your kind of work, [install Lingtai](install.md).
