raw: **P-14 reliability review**

## 1. Verdict — accept with changes

Deciding at `admit` honours the feature decision if mode means what happens to a genuine red. A feature with no runnable claims can be `spec` and still land marked *not accepted*. P-14 has yet to make that distinction safe.

## 2. Strengths

One decision avoids relabelling. Existing labels win, including `spec` when both exist (`labels.ts:110–119`). The rule is inactive without acceptance (`conduct.ts:6813–6828`). The board sentence matches `apps/board/src/lib/history.ts:535–542`. The missing-seed change is already planned (0132:237–241). Quoted claims, one wait and a held-out writing eval before wiring fit 0134:139–150,248–263,294–312,386–389. The prompt correction about Edges is accurate (`agent-action.ts:1706–1715`).

## 3. Blocking defects

**Scope and old labels.** Changing `labels.ts:118` also makes sectionless documentation, tech-debt, custom and unknown kinds binding. An old automatic `brief` still lets a feature land red. Its origin is indistinguishable from a person's (`events.ts:2369–2388`). “At each enabled admit honour existing labels, then bug → brief, feature → spec, otherwise retain the section rule. Show a brief label's landing consequence and how to remove it before retrying. Never migrate it silently. Keep unread mode strict and surface a failed label write.”

**No cases.** “Only brief” overlooks the verification-path skip (`verify-action.ts:236–277`). Changing verify alone misses the brief-only prompt, decline, missing-seed stop and absent coverage call (`acceptance-action.ts:299–330,1035–1045,1573–1612`). Empty cases also fail the current ‘nothing tested’ predicate (`verify-action.ts:666–669`). “At implement and build, allow no generated cases in either mode only after two recorded listing failures, a reasoned empty list or every claim marked untestable or excluded. Record *not accepted* with the specific reason. Run remaining claims. Preserve human cases and the verification-path exception. Missing expected files, unreadable evidence and incomplete writes never grant a skip” (0134:158–165,232–246, `verify-action.ts:392–411`).

**Thinness.** “Show the count and improve alerts” can pass on the count alone. A precise visual reference can trigger a needless question. Step 1 precedes ability selection (0134:151–157). Conversely, “improve checkout” may be too vague even to identify a page. Replace the opening “Only” rule too (0134:249–257). “For each requested effect the model quotes the request and outcome or identifies a missing criterion or competing outcomes. Ask only for those unresolved gaps. Separate clear off-page work and unavailable abilities. Code validates spans and dispositions. Gather both agents' questions before stopping, deduplicate and group within five.” The first asking action otherwise returns immediately (`packages/actions/src/action.ts:1608–1637`, 0108:581–595). Match eval facts by source spans and structured expected values with accepted variants. A quotation alone cannot prove meaning. “Any part” also admits the old failure under Problem. Require affirmative wants and distinguish answer text from the question copied beside it (`triage.ts:195–206`).

**False red.** “Show recent items” can become “show ten” despite an exact quote. The judge sees a clipped body and no dedicated title (`judge-agent.ts:318–349`). Without a judge the fixer can change correct code alongside the cases agent (0132:251–278). “Give the judge and cases agent each failed claim and source. Treat an unsupported expectation as a cases fault. Require a quoted correction keeping claims and cases consistent, or dispute and escalate under existing bounds. Test both routes, including a requeue after correction” (0108:693–711,739–751).

**Replay and answers.** Same text is insufficient (0134:226–230). Continuations revisit admit and can skip design (`run-attempt.ts:1693–1705`, `wait.ts:740–759`). “Reuse only completed listings matching the claimed title, body and ability entries. Never cache a failed call as an empty list. Keep unanswered questions pending. On a changed answer or body, refresh claims and dependent cases before using them, or require a fresh attempt. Pin running work to its source version.” Prompts use the claim snapshot while admit rereads GitHub (`conduct.ts:3742–3749`, `tell.ts:303–309`). A home restart writes recommendations only for applicable *triage* questions. The usual question button opens the page (`wait.ts:1088–1089`, `decide.tsx:1107–1128`). The board preselects answers (`triage-picks.tsx:115–123`) and the server defaults missing picks (`resolve-wait.ts:476–502,530–565`, `triage.ts:190`). “For these waits require explicit choices or own words before writing. A restart alone writes nothing. Keep unanswered waits open and re-ask unresolved answers within the ticket's five `personAsks`, then stop at `AskLimit` (`wait.ts:665–695`).” Amend 0118:668–679 while retaining wait-keyed writes and failure handling (652–665).

**Board only.** 0134:236–239 still publishes every untestable claim. 0132:231,275–276,301–313 and 0108:724–737 require PR details. `pr-description.ts:86–165` prints names, edits, quotes and steps. “For derived material show only status and counts externally. Filter waiting comments too (`tell.ts:873–880`). On the board select the newest attempt with a listing or results and show only its evidence.” Changing chip visibility alone leaves old results selected (0118:394–405, `apps/board/src/lib/tabs.ts:19–45`).

## 4. Non-blocking improvements

The quoted fragments exist across line wraps (`CLAUDE.md:143–150`, write-ticket `SKILL.md:15–26`, 0132:296–303,537–538, 0134:256–259). Replace the full assumption sentence to preserve overruling. Keep the first ticket to `CLAUDE.md` only. Defer both skill changes to step 6 and scope the agent instruction to features. Cut PR counts before early visibility. Define empty headings once. `labels.ts:95–96` sees a section where `use-cases.ts:19–36` finds no entries. Test both red paths and `TICKET.md` mode (`verify-action.ts:340–390`, `failure/respond.ts:922–936`, `run-attempt.ts:2248–2262`, `conduct.ts:4693–4695`), failed label writes and replay with memory ports.

## 5. Open decisions

1. Keep derived text on the board, even if GitHub readers lack access.
2. Preserve other kinds pending explicit scope expansion.
3. Reject unread defaults. They can erase a requirement.

## 6. Scores out of five

- Requirements and use cases **3** — wider scope than agreed.
- Architecture and ADR consistency **3** — sound mode boundary, conflicting publication rules.
- Reliability and correctness **2** — stale claims and unsafe skips.
- Simplicity **4** — one mode decision.
- Extensibility and scalability **3** — browser-specific assumptions.
- Maintainability **3** — scattered readers omitted.
- Feasibility and cost **3** — existing plugins help, retries unpriced.
- Testability **3** — semantic comparison underspecified.
- Security **3** — plain text helps, external disclosure remains.

## 7. Limits

Static review at `c3b2f0d2b`. No event evidence, live label census, trial ticket bodies or measured error rates verified. No eval run. `doc/council/workflow.md` is absent.