No design note: the ticket already describes the whole change. I checked its references against the worktree and they match:
- **The line to reword:** `seed-loop.ts:213` still says *"Choose a value for every param."*
- **Left-out params become empty:** `seed-loop.ts:204` fills any declared param the answer left out with `''`.
- **The check stays safe:** `seed-loop.ts:328-330` quotes every param when it expands the check.
- **The parser ignores empty flags:** `e2e/seeds/lib/args.ts:55` treats an empty flag as not given.
- **There's a test to build on:** `seed-loop.test.ts:725` already covers a left-out param being empty.
