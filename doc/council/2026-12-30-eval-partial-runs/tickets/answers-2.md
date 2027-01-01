raw: Ticket audit 1 found the plan blocked. The Chair's rulings, 2026-12-31. Revise the same files in place.

The full audit follows the rulings. Check each point against the code before you write it; if one is wrong, say so with the line and leave it
out. Read only outside `council-out/`; change nothing on GitHub; run no eval. Keep each body as short as it can be: put these in as rules in your
own plain words, not by pasting the audit's paragraphs. The approved design does not change.

1. **E8, accepted.** Taking away `LINGTAI_*` is not enough. The processes get a short list of allowed names, a new private home and a store
   named explicitly inside it; inherited `E2E_*` and `LINGTAI_*` and local env files decide nothing. The board listens on loopback only, on a free port,
   and the script makes sure that the listener is its own child, and that the page shows this run's seeded data, before it saves. It
   ends only its own process group. It saves all four pages or none, and none when a page still holds a path or user name of the machine (in text, attributes or
   styles), a script, an outside link, or 300 snapshot lines or fewer. Lines are counted on the cleaned page, opened again. The operator reads
   the diff before committing. Put what can be tested with fakes in *Done when*.
2. **E1, accepted.** A failed `Page.unstyled` counts as a fault of the page too, in the eval only; production is unchanged. Correct the edge that says
   otherwise. Test each of the three calls. Check what the `hidden-element` fixture really does and word its edge and test by that; both it and a hidden
   element that was found and read stay *right*.
3. **E2, split.** E2a, blocked by E1: the 20 cases move to scenario folders, the form and folder checks, paths and tests, with today's commands
   working as before. E2b, blocked by E2a: commands, `--full`, scoring, where results go. Whatever was blocked by E2 is blocked by E2b, and each ADR change
   goes with the ticket that makes it true. Choose E2a's kind label by CLAUDE.md. Add to E2b: a full run whose free dry pass meets a fault ends *incomplete* at no cost, with its reason;
   a part exits 1 on any wrong case; a summary already in the repository under that name is refused before spending, from any `LINGTAI_HOME`; the
   example line for layout reads `part: 14 of 14 right; 6 held out, not run`.
4. **E3, accepted; it corrects my answer 7.** The newest finished run is judged by today's limit, in both directions, as design §3.4 says. Where that
   differs from what the run said then, `--dry` says both. A run that stopped after its ordinary cases can never become a pass. An unreadable newest record is *never
   measured*, with no falling back to an older one. The hash is of the first request as it was sent; nothing is stripped from it. A run ended by Ctrl+C or a crash
   leaves no summary, so `--dry` and `--list` cannot mention it: say so as an edge.
5. **E5, accepted; it makes my answers 2 and 3 exact.** "The right choice" is the action, the element and, where it is used, the value. `Page.act`
   failing after that is a fault; a wrong value stays the model's error, even when `Page.act` fails. Correct the test of the four conditions: each one broken alone makes the case not right.
   Read answers with production's own reader. One click case is the title link on a card. The written integration test holds both large act pages, as cases, to over 300 lines.
   Add the README row if the README is there.
6. **E6, accepted.** Values are compared by their effect: an empty key is Enter; only `up` scrolls up; a scroll to an element ignores the value.
7. **`## Use cases`: not accepted.** These tickets have no page a person uses. CLAUDE.md gives a ticket without that section `brief`, and #1995, #1996, #1997
   and #2003 are `feature` tickets that landed that way. Keep the line in `plan.md`, with this precedent.
   **Order, accepted.** E3, E5 and E7 change the same files: E5 is also blocked by E3, and E7 by E5. Drop the prose about releasing one at a time; keep that E5
   and E7 stay held until the pages are committed.
8. **#1940 and #1642, accepted.** `paramsPrompt` is exported already (`packages/verify/src/index.ts:60`): correct the body's export clauses, after reading the issue as it is
   now. In #1642 use one scenario for its eight cases, and name E3 only where it has landed. It stays parked.
9. **The small notes**: `option.label` in E4, the literal 20 in E7's integration test, and stale line numbers in #1642 and #1940. Take those that are true.

Update `plan.md`: nine tickets, the edges, the trace of requirements, and a short list of what changed since draft 2. Check that the graph has no cycle.
Report with each file's sha256, and any ruling you did not follow with its reason.

--- THE AUDIT ---
**Blocked · approved v2 · `c3b2f0d2b`**

**Ready** E4, edits #1938 and #1942. **Fix first** E1, E2, E3, E5, E6, E7, E8, edits #1642 and #1940.

### Blocking findings and replacement text

1. **E8 cannot guarantee isolation.** Filtering inherited `LINGTAI_*` alone leaves `E2E_HOME`, host and port overrides (`e2e/env/child-env.ts:6–18`, `e2e/seeds/lib/main.ts:85–93`). The default board listens on all interfaces at 17820 (`packages/env/src/index.ts:896,1017,1108–1109`). A readiness probe could reach the operator’s board. The footer exposes the path even in an attribute (`apps/board/src/app/footer.tsx:128–130`). Add to Watch out and Done when

   > Before loading store code, give all processes a clean allowlisted environment, one fresh private home and one explicit SQLite store there (`e2e/env/init.ts:5–16`). Ignore inherited E2E and Lingtai settings. Prevent local environment files from supplying database settings. Start only the isolated board and no-conduct daemon in their own process group. Verify the child owns a fresh loopback listener before connecting. Verify this run’s seeded marker and home before sanitizing. Refuse redirects and requests outside that origin. Save only sanitized synthetic content. Test with fakes that inherited settings cannot change the store or listener and that a foreign listener, wrong marker, machine paths or identities in text, attributes or styles, active content, external references or any page under 301 snapshot lines leave all four outputs untouched. Print counts from reopened sanitized pages using AI snapshots (`playwright.ts:474`). The operator alone runs the script and inspects the diff before committing.

   Group isolation matters because `e2e/env/start.ts:33–36` signals group zero. Owner confirmation remains necessary. Handwritten pages change §3.6.

2. **E1 excludes a page fault.** `packages/verify/src/playwright.ts:461–471` fails on navigation, which `run.ts:1053–1054` swallows. #1997’s hidden fixture has a null label and retries before measurement (`run.ts:940–942,979–981`). Replace both edges and the hidden test

   > Record failed unstyled, seen and window calls in the eval, even after recovery. Test each stop. Separately test a successful hidden read and hidden-element’s absent ref. Both remain right. Production stays unchanged.

3. **E2 mixes migration and paid semantics** (`apps/cli/src/evals/layout.ts:251–290`, `run.ts:138–189,211–294`). Split the independently testable migration per `CLAUDE.md:76–79`

   > E2a after E1 moves 20 unchanged fixtures, validates scenarios and updates paths and tests under existing commands. Include the reach in Watch out. E2b after E2a owns the new commands, scoring and persistence. Redirect E2 dependents to E2b. Test that a full-run preflight page fault writes incomplete with zero cost and reason, a part exits 1 on any wrong case, and duplicate leaf names have distinct session IDs and artifacts. Refuse an existing repository result before spending, even across different homes.

4. **E3 and Chair answer 7 conflict with §3.4 if failure is immutable.** A looser limit could clear the only failure. Return this wording to the Chair

   > Report the historical verdict separately. Rejudge all-case counts under today’s limit in either direction. An ordinary-only failure can never become a pass. A corrupt newest finished record means never measured, without fallback. Hash the actual first request before retries. Keep transient data out of prompt construction, never strip it from the hash input.

5. **E5 misclassifies a wrong option on the right control** (`packages/verify/src/run.ts:685–688`, Chair 2–3). Replace fault rule and inverted “each condition” test

   > A failed act after a fully correct choice, including every used value, is a fault. A wrong value remains wrong. Test each omitted condition separately, including an unreadable first answer followed by null on an absent target. Include a PR title-link case. Use production asAct (`run.ts:263–274`, ADR 0133 §4). Require both final large snapshots over 300 lines in the written integration test. Add act’s README row if present (#1942 may land first).

6. **E6** (`playwright.ts:512–527`, `run.ts:58`). Replace value rule with “Compare effective values. An empty key reaching Page.act means Enter, only up scrolls up, and element scrolling ignores value. Test these and the corrected page-key click (`run.ts:666–669`) with fakes.”

7. **House form and ordering.** `CLAUDE.md:143–151` and `.claude/skills/write-ticket/SKILL.md:15–23` require feature use cases. Replace the blanket exemption with “Add ## Use cases before each feature’s rule, with ### headings for observable developer outcomes. If no page behavior exists, document an approved exception before omitting the section.” Replace prose serialization per `doc/skills/write-ticket/SKILL.md:28–30` with “Where files overlap, order E3 → E5 → E7 through GitHub. Keep E5/E7 held through the pages commit and release individually.”

8. **Open edits.** #1940 still requires three new exports. Replace the export clauses in Fix and Done when with “Reuse paramsPrompt. Export only paramsSchema and asParams from seed-loop.ts and through the index. No other seed-loop changes. Map seed-params to given” (`seed-loop.ts:125,142,185`, `index.ts:60`, `abilities.ts:271–284`). For #1642 replace “(E2, E3)” with “(E2, plus freshness if E3 has landed)”. Three held out cannot cover four scenarios. Propose “One property scenario covers all four examples.” Keep parked.

### Checks and notes

- GitHub confirms proposed removals, #1941 behind #1938, closed blockers and holds. Proposed graph acyclic. Preserve E4 → E5 → E6 and E8 → E5/E7.
- Chair 6’s Ctrl+C exception matches #1996. Clarify that §3.3’s unfinished summaries cover controlled stops. Crash warnings need a durable marker or an explicit exception to answer 7.
- E2’s example should read “14 of 14 right, 6 held out”. #1996 already required combining limits manually.
- E4 use option.label (`playwright.ts:39,99`). E7 update the literal 20 in `apps/cli/integration/evals-layout.test.ts:34` to 22.
- #1642’s skip and placeValue are now `run.ts:620–621,1051`. #1940’s rules and retry are `seed-loop.ts:195–197,307–345`.
- #1995’s sandbox boundary holds. Integration tests are write-only during attempts. No eval run or repository writes. Private trials unverified. Council workflow absent locally and checkpoint unavailable.
