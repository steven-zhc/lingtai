The ticket's wording holds. #1448 is in this worktree (`859712c5f`, merged from `agent/1448`), and it built what its *Want* says, so use the ticket's text as written.

**What #1448 built, so the "different rule" edge does not apply:**
- The judge is the writer's own runtime, declared at `findings`. `packages/recipe/src/answers.ts:93` writes `{ name: 'send findings back to the writer', judge: writer, when: 'findings' }`, and `setup-answers.ts:252` says *"The hold first, then the writer's judge for `findings` (#1448), as one `steps.proposed` value on every path."*
- The rounds are still six: `DEFAULT_LIMITS … refusalFixes: 6` (`packages/setup/src/propose-setup.ts:92`). So *"up to six times"* is correct.
- There is one case where no judge is written. The doc comment above `answers.ts:83` says it is *"Empty where nobody is signed in, where the writer runs only at `implement`"*, and line 88 checks `isImplementOnlyAgent(writer)`. Chapter 1 only offers Claude Code or Codex as the writer (`doc/tutorial.md:33-37`), and both get a judge. So the sentence *"a judge sends them back"* is true for every path this chapter describes. Do not add a qualifier for other writers; that belongs in `doc/recipe.md`, which is out of scope.

**The ticket's line numbers are about ten lines off in this worktree.** Find each passage by its text, not its line number:
- The cost sentence (*"Starting pays for … more if a check buys a fix round."*) is at `doc/tutorial.md:70-71`, not 59-60.
- The waiting passage, from *"If review raises findings, the card stops in **Waiting on you**:"* through legend item 4 (*"**Landed** is empty until review passes or you approve."*), is at `:81-88`, not 71-78. Replace all of it, including the blank line after the image.
- *"When the card is **Landed**:"* is at `:90`, not 80.

**Deleting the image:** run `git rm doc/img/tutorial-board-waiting.png`. A search of `doc`, `apps`, `packages` and `scripts` finds only two other mentions: `doc/tutorial.md:83`, which this edit removes, and the two lines in `tickets/1426/design.md:21,27`. Leave `1426.md` alone, as the ticket says; it records an old design and is not a live reference.

**Checks:** nothing here touches code, so `pnpm typecheck` and the effect ratchet cannot move. In `pnpm test`, the check that matters is the tutorial block at `apps/site/unit/docs.test.ts:238`, which caps the chapter's word count and pins its headings. The edit makes the chapter shorter and leaves all five `##` headings alone. Nothing about this change depends on the integration tests.
