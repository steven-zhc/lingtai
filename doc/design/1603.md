## Design note for #1603: renaming writer and reviewer in the public docs

### Scope: follow **Want**, not only the Evidence list

The ticket's **Fix** says to sweep "the pages listed under Evidence". **Want** and the operator's K14 decision both say every public doc that uses *writer* / *reviewer* for these two agents. The Evidence grep at cab3f7627 missed some pages. Treat **Want** as the scope and apply the same sense test to these extra hits:

| Hit | Sense | Action |
|---|---|---|
| `doc/design.md:50` `### The cold reviewer`, plus `:66`, `:72`, `:99`, `:208–209` | review agent | Rename. `:43` *"a second reviewer"* is a second review agent, so rename it too. No link in `doc/`, `README.md` or `apps/` targets `#the-cold-reviewer`, so changing the heading breaks nothing. Run the same search again after the edit. |
| `doc/from-symphony.md:63` *"has a cold reviewer read the diff"* | review agent | Rename |
| `doc/writing-a-plugin.md:368` *"like the cold reviewer"* | review agent | Rename |
| `doc/plugins/backlog.md:5` *"a reviewer's finding"* | review agent | Rename |
| `doc/examples/lingtai-recipe.yml:84`, `:117–118`, `:125–126` (comments) | the two agents | Rename. People copy this example, the same reason the ticket gives for `doc/plugins/agent.md:71`. Change comments only; keys and values stay. |
| `doc/board.md:23` *"In review: with its reviewers"* | people reviewing a PR | Leave |
| `doc/writing-a-plugin.html:320` *"I want a second reviewer…"* | a quoted person's wish, in a speech bubble | Leave. It is someone's words, not the role's name. |
| `doc/backlog.py` | script source, not a doc page | Leave |
| `doc/architecture.html:463`, `:499`, `:565`, `:637`, `:1042–1043`; `doc/why.md:125`; `doc/README.md:170–178` | a projection's or the log's single writer | Leave |
| `doc/README.md:124`, `:134` | experiment titles | Leave (history) |
| `README.md:53`, `:58`; `doc/tutorial-more.md:17`, `:37`; `doc/tutorial.md:44`, `:47` | the `--reviewer` flag | Leave |

The ticket's "Nothing else in the docs changes" still holds. Rename the word and change nothing else in the sentence.

### `scripts/the-attempt.py`: the hits are wider than the ticket says

The HTML lines the ticket cites come from six string literals in the script:

- **EN:** `:170` (*"a reviewer crashed"*, the *did not finish* row), `:243` (*"unless the reviewer says"*), `:255` (*"in front of the reviewer"*).
- **ZH:** `:392`, `:446`, `:455`.

All six mean the review agent. The ZH pages already keep agent nouns in English inside Chinese prose: `doc/the-attempt.zh.html:400` has *"reviewer 崩了"*. So in ZH, write **`review agent`** in English, not a Chinese translation. That keeps it matching the terminal output, the same way `finding` and `agent` already appear on those pages.

After editing, run `python3 scripts/the-attempt.py` and commit the script together with both HTML files it writes. The script's docstring says: *"neither HTML file is edited by hand. Changing the drawing means changing this file and running it."*

### Glossary: add two rows and keep **AI review**

`doc/glossary.md:70` defines **AI review** as *"The `review:` step: an agent that reads the diff cold…"*. That row names the step, not the agent, so keep it.

- Add **Implement agent** and **Review agent** rows directly above it. Each says which recipe key configures it (`implement:` / `review:`) and which flag sets it at `init` (`--agent` / `--reviewer`).
- The third column lists the words not to use. Put *writer* there for the implement agent, and *reviewer* and *cold reviewer* for the review agent.
- Move the sentence *"Older text, ADRs and archived docs call it the cold reviewer"* from the AI review row to the Review agent row. Add the matching note about *writer* to the Implement agent row.
- Change *"what a reviewer's findings come to"* at `:56` to *the review agent's*. It names the findings the judge reads, the same sense as `reference.md:1224` and `:1558`, so the ticket's "leave alone" listing for `:56` does not hold up when read in context. Leave `:151` (*"One reviewer finding"*), which describes the backlog entry.

### `reference.md:811` and `:1437`, decided in context

- **`:811`** — *"that rule is a reviewer's, not a test's"* means whoever reviews the change, a person or the agent. Leave it.
- **`:1437`** — *"disagreeing with the reviewer (`#471`)"* is the review agent. Rename it.

### `tutorial.md:82`

Rewrite the findings sentence in the card's terms, in the same number of lines: *When review finds problems, they go back to the implement agent, up to six times, and a judge — or you — decides each time.* Keep the figure *six* from the current text. Lines 70–72 only change the agent names, as the ticket says.

### Checks

- This change touches only documentation and one generator script, so `pnpm test` and `pnpm typecheck` cannot fail because of it.
- `pnpm lint` and `pnpm fmt:check` must pass. Run `fmt:check` after regenerating the HTML, since the generator's output is what gets checked.
- Before finishing, run this and read every remaining hit, to show each one is a different sense:

  ```
  grep -rnE '\b[Ww]riter\b|\b[Rr]eviewer\b|cold reviewer' doc README.md scripts/the-attempt.py
  ```

  Skip the archived, history and generated paths listed in the ticket.
