## Design: #1659, the `## Use cases` section in CLAUDE.md and the write-ticket skill

### Three facts about this worktree that change the work

**1. `.claude/skills/write-ticket/SKILL.md` does not exist yet, in this tree or in any branch.** `git ls-files | grep -i skill` returns nothing, and so does `git log --all -- .claude/skills/write-ticket/SKILL.md`. Nothing under `.claude/` is tracked in this repository. Create the file; don't go looking for one to edit. Give it skill frontmatter (`name: write-ticket`, plus a `description` that says when to use it: "writing or editing a GitHub issue for this repository"). Keep the body short:
- the body order in one list: table, `## Use cases`, rule, evidence, `## Edges`, `## Out of scope`, `## Done when`, `## Related`;
- the Use cases section in full, with its example;
- for everything else, "see CLAUDE.md's *Opening an issue*". Don't copy the rest of that section, or there will be two copies that drift apart.

**2. Git ignores that path on this machine.** `git check-ignore -v` answers `/Users/steven/.gitignore_global:3:.claude`. A plain `git add` or `git add -A` skips the new file without saying so, and the commit then has only CLAUDE.md, so the first Done-when box can't be checked. Add it with `git add -f .claude/skills/write-ticket/SKILL.md` and confirm `git show --stat HEAD` lists it. One cost to later work: from now on, every agent dispatched in a worktree of this repo will list a `write-ticket` skill.

**3. 0132 is not in this branch.** `doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md` is on local `main` (`48c75d7c9`), not on `steven-zhc/studio`. `git merge-base --is-ancestor main HEAD` is false. Cite it as text ("0132 §8"), the way CLAUDE.md already cites `0118 §2`, and don't add a relative link that is dead on this branch. The example comes from main as well: `git show main:doc/experiments/022/1547.md`.

### What the section says (from 0132 §8, which you can read with `git show main:…`)

0132 §8: *"At `admit`, Lingtai adds one of the two labels by a fixed rule: kind `bug`, or no `## Use cases` section, is `brief`; anything else is `spec`. A person's label wins and is read again at every `admit`; Lingtai adds a label and never removes one."*

Write the rule as 0132 states it, not just the ticket's "a `feature` without it is `brief`". The narrower wording suggests a `tech-debt` or `documentation` ticket without the section is something other than `brief`, and the rule says it is `brief` too. Make `feature` the case the text addresses: it is the kind that should carry the section. Also say what `brief` costs, from §8: *"Red after the fix rounds lands anyway, and the PR's body says *acceptance not passed*"*. That is why it matters, and it's one clause.

Cover four things, in a few sentences in each file:
- **What it holds:** one `###` heading per use case. Each is a sentence for something a person does on a page and what they see, written for the person and the acceptance agent.
- **Where it goes:** after the four-row table and before the rule.
- **The `brief` rule** above.
- **The trap, from Watch out:** no `given:`/`do:`/`check:`/`look:` lines. The acceptance agent writes those into the script file at `design` (0132 §1, §7). A ticket that carries them has written the script instead of the agent, and the expected values then come from the person who wrote the ticket rather than being derived from it.

### Where it goes in CLAUDE.md

CLAUDE.md has no `## Evidence` heading. The ticket's "before `## Evidence`" means before *"Then, under a rule, the evidence — house style as in #52, #55, #58:"* (`CLAUDE.md:137`). Put the new paragraph between the `Watch out` paragraph (`CLAUDE.md:132-135`) and that line, so the prose follows the body's order. The skill's order list puts it in the same place. Leave the sentence at `CLAUDE.md:159-160` alone. Use cases is a section, so it doesn't change what the task page reads from the table (0118 §2).

### The example

Take it from the two use cases in `doc/experiments/022/1547.md` on main, written as prose. Turn its `## UC1: …` headings into the ticket's `###` headings:

    ## Use cases

    ### A closed PR sits in the last column beside the merged one, newest first
    On a project with one merged PR and one closed without merging, the PR page's
    last column is *Merged* and holds both, the closed one first. Its pill says
    *closed*, is muted rather than red, and its card says its tickets are back in
    the draft.

    ### A closed PR's card opens its page
    Clicking the closed card opens that PR's page, which says it was closed
    without merging.

Use the same example in both files. Label it as #1547's.

### Checks

Both files are markdown, and no script in `package.json` reads either one. `lint` is `oxlint --type-aware --deny-warnings` and `fmt:check` covers `.ts`/`.tsx` and `doc/events.json` only (`package.json:16-18`). So `pnpm lint` stays green unless something else is already red, and nothing at unit or integration level checks the content. A reviewer reading the diff is the only check.

Commit message: don't write *closes* or *fixes* next to `#1659` or `#1547`.
