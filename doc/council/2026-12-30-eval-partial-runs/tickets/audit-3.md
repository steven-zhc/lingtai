raw: **Draft 4 against approved v2 at `c3b2f0d2b` is ready to publish on `lingtai:hold`.**

| Scope | Verdict |
|---|---|
| E1, E2a, E2b, E3, E4, E5, E6, E7, E8 | Each ready |
| Edits to #1642, #1938, #1940, #1942 | Each ready |
| Blocking findings | None |

**Both audit 2 blockers are settled, and the revised text fits the design and unchanged drafts.**

- **E2b** — After acceptance, a fault, unresolved label or wrong dry grade stops before payment with exit 1 and an incomplete summary naming the case, reason and zero cost (`apps/cli/src/evals/layout.ts:155–159,222–224`, `run.ts:174–189,286`).
- **E3 compatibility** — Standalone `--dry` reports broken without writing. A later incomplete run remains visible alongside the newest finished result.
- **E8** — Ownership must be proved before every request, including readiness. Uncertainty or listener loss stops capture. Redirects and off-origin requests are blocked. The foreign listener test requires zero requests and four unchanged files. The existing helper probes first (`packages/verify/src/environment.ts:710–743`).
- **E1** — The retry counts support the `seen` and `window` inference. A failed `unstyled` is invisible (`packages/verify/src/run.ts:926–943,974–986,1001–1004,1053–1054`, both saved summaries at line 20).
- **E5** — Exporting unchanged `asAct` through the package root matches `packages/verify/src/run.ts:263`, `src/index.ts:33–49` and `package.json:6–11`.

**Landing order** — The graph is acyclic after applying the edits to the live GitHub blockers. Each ticket can land independently in this order.

1. E1 → E2a → E2b → E3
2. E4 and E8 independently, then the operator’s page commit after E8
3. E5 once both branches and the pages are present, then E6 and E7 in either order

**Notes**

- Keep E5 and E7 held through the page commit. Keep #1938 held for rereading and #1642 parked.
- The plan’s change log is accurate. Replace the stale confirmation section with “The owner chose E8 and the operator will commit the four pages before E5 or E7 starts.” Remove “the owner confirms the point below” from the checklist.

**Limits** — I could not independently check the approval digest, the unavailable workflow checkpoint `c619afa6e` or the first saved run’s revision `e880c735a`. No eval, model call or live isolation test was run.
