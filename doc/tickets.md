# Writing a ticket

*How to turn a task into tickets an agent can land*

Apart from a kind label, Lingtai requires none of this. A ticket's body is the agent's prompt and the reviewer's yardstick; writing it this way is how the AI builds what you had in mind.

<!-- site: callout -->
Ask one thing: **could somebody who missed the discussion do the work from this ticket alone, and tell when it is done?**

## The principle: one ticket, one thing

Split a large task into small ones, and make every ticket:

<!-- site: cards -->
- **Single.** One feature, one fix, one change, and nothing beside it.

  *Ask:* can I say what the diff that closes it looks like?

- **Landable.** One attempt can finish it and land it, and you can check the result in one sitting.

  *Ask:* is the honest answer "it depends on what the agent finds"? Then it is research, not a ticket.

- **Checkable.** A person or a test can check every line of what done means.

  *Ask:* what will the reviewer hold the change against?

A large task can be an epic with its tickets attached as sub-issues: Lingtai works the tickets, never the epic. A ticket still too big for one run can be split once, into at most 8 parts: by triage if your recipe declares `triage:`, otherwise by you. It is checked against its own *Done when* once they close.

## What the body says

<!-- site: keytable -->
| | | How |
|---|---|---|
| **Problem** | **Required** | The failure you saw, not the area it is in |
| **Done when** | **Required** | Checkboxes a person or a test can check |
| **Watch out** | Recommended | What costs money, fails silently or went wrong before; put it first |
| **Evidence** | Recommended | The exact output; a claim about code says which file and line |
| **Edges** | Recommended | One line per case with its rule: a read that fails, a restart, an empty value |
| **Out of scope** | Recommended | What the reviewer must not hold this ticket to |

The smaller the ticket, the less it needs: a typo is a title and one line of *Done when*. A `feature` ticket can add a `## Use cases` section, a sentence or two each, for Lingtai's acceptance step to check ([chapter 9](acceptance.md)).

A use case is what a person does on a page and what they see: quote the page's words, one thing to a sentence. Write no `given:`, `do:`, `check:` or `look:` lines; the cases agent writes them. When your recipe turns acceptance on, a `feature` ticket with use cases is `spec` and does not land red; without them, or as a `bug`, it is `brief` and lands with *acceptance not passed*. Without acceptance they are only prose.

```text
### An overdue copy is first, red, and says Overdue
With two copies of one book on loan, one due next week and one due last month, the copy list shows the one due last month first. Its line is red and says Overdue; the other is below it, not red, with no Overdue.
```

## An example

<!-- site: compare -->
- **One sentence**

  ```text
  Title: Fix pagination
  Body:  The orders list is broken.
  ```

  *What happens:* the agent guesses which list and what is broken; the reviewer has nothing to measure against.

- **Something to work from**

  ```text
  Title: /api/orders repeats an order on page 2
  Body:
  Problem: when two orders share a created_at,
  the last order of page 1 is also first on page 2.

  Watch out: the mobile app caches pages by number;
  keep the page size and the URL as they are.

  Evidence: src/orders/list.ts:42 sorts by
  created_at only, so ties come back in any order.

  Done when:
  - [ ] the list sorts by created_at, then by id
  - [ ] a test with two orders in the same second
        sees each exactly once across two pages
  - [ ] the existing tests pass

  Out of scope: cursor-based paging.
  ```

  *What happens:* nothing is left to guess, the trap is read before the code, and the reviewer checks line by line.

## Before you open it

<!-- site: todo -->
- It does one thing, and I can say what its diff looks like
- Every line of *Done when* can be checked
- The trap is at the top, not in the third paragraph
- Every claim about the code says where
- It says what is out of scope
- Documentation is a ticket of its own
- Tickets that change the same files are ordered with *blocked by*
- It has a kind label, and `lingtai:hold` if it is not ready

Set *blocked by* in GitHub or with `lingtai ticket new --blocked-by`. `lingtai:hold` keeps the agent off a ticket on every project, whatever the recipe says; `source.exclude` adds your own labels on top of it.

## Best practice

<!-- site: cards -->
- **Size is the biggest lever.** On the same setup a 27-turn ticket cost $0.92 and a 239-turn one $17.24. Switching from Opus to Sonnet cuts the cost of a turn only about 2.19 times.

- **Split along the seams.** A ticket that makes four decisions is four tickets. A fact you are not sure of is a ticket too: open one to find out.

- **Decide first with `lingtai ask`.** It holds the ticket; `lingtai answer` hands it back with the answer on record.

## Let Claude Code write it with you

Put the [write-ticket skill](skills/write-ticket/SKILL.md) in your project's `.claude/skills/write-ticket/`. Ask Claude Code to write something up as tickets: it splits the task by this chapter's principle, asks what is still open, checks each draft against the list above, and hands them to you to open.

## Next

[When something fails](when-it-fails.md)
