# Ticket audit 2 (of draft 3) — verdict: blocked on E2b and E8

Auditor: dispatch ctx_837cadf1799f.

**Draft 3 against approved v2 at `c3b2f0d2b` — blocked**

**Ready** E1, E2a, E3, E4, E5, E6, E7 and edits #1642, #1938, #1940, #1942. **Fix first** E2b and E8.

### Blocking findings

1. **E8 still permits reading real data.** “Before it saves” allows an HTTP readiness probe or capture before verifying listener ownership. The existing readiness helper explicitly allows another process to answer during a port race (`packages/verify/src/environment.ts:710–730`). Requesting `/` starts project, control-stream and spend reads (`apps/board/src/app/page.tsx:783–796,1259–1263`). The script could discard the page and pass every proposed test after reading real data. Replace the listener rule and strengthen its fake test.

   > Before any HTTP request, including readiness, verify that the loopback listener belongs to this run’s process group. Refuse uncertain ownership, stop on loss of the listener and block redirects and requests outside that origin. Verify this run’s seeded data before saving. A fake foreign listener must receive zero requests and leave all four files unchanged.

2. **E2b contradicts its own full-run rule and design §§3.3–3.5, 4.** A wrong label discovered during an accepted full run leaves it unfinished. The label can also be correct while the measuring code broke. Today both a label refusal and a wrong dry grade can exit before `realRun` (`apps/cli/src/evals/layout.ts:155–159,222–224`, `run.ts:174–189`). Preserving that behavior silently leaves an old pass last. Replace the wrong-label edge.

   > Once `--full` is accepted, an unresolved label or wrong dry grade stops it before any paid call. Exit 1 and save an incomplete summary naming the case, reason and zero cost. Test both paths with fakes. Standalone `--dry` reports broken and writes nothing.

### Other checks

- Findings 2–6 and 8 are settled. The split preserves existing commands through E2a. The revised graph, including GitHub edits, is acyclic.
- E3’s two-way rejudging, ordinary-only exclusion and unreadable-record rule fit v2. The other Chair rulings fit with the E8 timing correction above.
- E5 should say “Export `asAct` unchanged from `run.ts` and re-export it beside `asPlace` in `index.ts`.” The package exposes no `./run` subpath (`packages/verify/package.json:6–11`, `src/index.ts:33–49`).
- GitHub confirms #1995–1997 and #2003 landed as features without use cases. Finding 7’s ordering concern is settled.
- E1’s retry evidence cannot exclude `unstyled` failures (`run.ts:1053–1054`). E2b’s summary path is line 286.
- Owner confirmation of E8 remains pending. No eval ran and no repository or GitHub content changed.
