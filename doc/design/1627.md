## Design note for #1627: rebuild the home page's mode section, and name Copilot

Most of this is already decided by the ticket and the mock. Below are only the points the ticket leaves open, with what to do about each.

### 1. A sixth mention of the agents that this ticket does not change

`apps/site/src/app/layout.tsx:52` puts the agent names in the page's meta description: *"Lingtai hands your tickets to Claude Code or Codex, runs your checks and an AI review, …"*. `apps/site/unit/page.test.tsx:251-253` checks that exact string. The ticket's `git grep` looks for `Claude Code and Codex`, so it never matches this line's "Claude Code **or** Codex".

The ticket lists five places (`page.tsx:73, 192, 229, 270, 310`), and its *Out of scope* covers everything else. So **leave `layout.tsx:52` and its test as they are.** Don't "fix" it while you're there. The same goes for `apps/site/public/img/docs/machine.svg:36`: it is a docs image, not part of the home page.

At `:229` and `:270` there are two chips each (`Claude Code` at 229/270, `Codex` at 230/271). Add the `Copilot` chip after `Codex` on both cards. On the *With Lingtai* card it goes before `+ your rules` (`page.tsx:272`).

### 2. The subheading's command changes from `lingtai add` to `lingtai init`

Today the line says `<code>lingtai add</code> asks …` (`page.tsx:347`). The mock says `lingtai init`. Both are correct, because both commands ask the mode question:

- the `lingtai add` help, at `apps/cli/src/commands.ts:66-67`: `'  --mode <team|solo>', '      does anyone else work on this repository? team is the default:'`
- the `lingtai init` help, at `commands.ts:583`: `'  --mode <team|solo>        does anyone else work here? team is the default'`

Use the mock's wording. Don't treat the change as a mistake to revert.

### 3. Copy the mock drops on purpose

Leave these out:

- the Solo card's note *`lingtai-base` for a local project* (`page.tsx:361-363`)
- the *Take* item's *"in a local project every ticket is yours"* (`:403-405`)
- the *Red* item's conflict and rebuild sentence (`:415-417`)
- the *Merge* item's squash explanation (`:421-422`)

The ticket's Evidence says the squash explanation now lives in the team chapter, and the other three go the same way. Keep the link at `href="/docs/team/"` (`:425`) and the `aria-labelledby="mode-title"` / `id="mode-title"` pair (`:340`, `:343`).

### 4. Markup

- **Card headings:** each card is an `article` with an `h3` (Solo, Team). The day card is a third block with its own `h3` (*A day in team mode*). The four steps are an `ol`.
- **Graphs:** each graph is one inline `<svg viewBox="0 0 520 150" aria-hidden="true">` containing only rails, dots, the dashed box and the merge curve. The text (`main`, `your branch`, `#1`–`#3`, `one PR · 3 tickets`, *landed, nobody watching*, *you merge*, the caption) is HTML laid over the panel with absolute positions in percent. That way the text wraps and scales with the card instead of shrinking with the SVG.
- **Copying from failure-paths:** take the colours and dot sizes from `failure-paths.tsx` by eye. Don't import its components: it is a different drawing and is out of scope.
- **Old CSS:** delete all of `home.css:557-579`. That is the whole `.mode-*` block: `.mode-flow`, `.mode-use*`, `.mode-note`, `.mode-tag` and the 860px query. Write the new block in the same place and keep the 860px breakpoint, where the cards go to one column. Add a narrower query for the steps (two per row).
- **Classes and text:** no other file uses these classes. Running `grep -n "mode-" apps/site/src/app/*.tsx` matches only `page.tsx`.

### 5. Tests

No current test checks the mode section's copy. Running `grep -n "mode\|Solo\|Team" apps/site/unit/page.test.tsx` finds nothing, so no assertion needs rewriting. Add one assertion in `page.test.tsx`'s existing text style:

- the page text contains `For Claude Code, Codex and Copilot` and `Claude Code · Codex · Copilot alone`
- it does not contain `ACP`

Don't add structural tests for the graph shapes. #789 shows they pass without proving the look. The look is checked by the person comparing the page with the mock at 1440px.

### 6. Copilot must not read as a reviewer

Copilot goes in exactly the places the ticket names. Then read the two sentences closest to the chips. *"Lingtai builds it, tests it, has an AI review it"* (`page.tsx:284`) is Lingtai's review, not Copilot's, and the ticket doesn't ask to change it, so leave it. Write no new sentence that pairs Copilot with "review".
