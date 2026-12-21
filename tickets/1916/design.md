Attempt 1 already made the whole change in one commit on `agent/1916`: `7635572de`, which touches only `doc/install.md` and `doc/zh/install.md`. Take that commit as it is (cherry-pick it), then run `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test`. Nothing else should go into the diff.

The commit makes these changes, which already meet the ticket:

- **English page:** the Node row now reads `| Node.js 24, with npm | the tutorial, if you chose the Express LocalLibrary | [nodejs.org](https://nodejs.org/en/download) |`. Below it is a new row: `| Python 3.12 or later | the tutorial, if you chose the Django LocalLibrary | [python.org](https://www.python.org/downloads/) |`.
- **Chinese page:** the same two rows. The Node link stays on the `nodejs.org/zh-cn/download` page it already used (`doc/zh/install.md:100`). Python has no Chinese download page, so both pages link to `python.org/downloads/`.
- **MongoDB and SQLite:** neither row mentions them. The Express fork gets its in-memory MongoDB from npm, and SQLite comes with Python, so neither is something the reader installs.

`apps/site/unit/docs.test.ts` has nothing that pins this table. Its only `Chapter Garden` assertions are about the tutorial pages (`:442`, `:478`), and it checks `install` only for page order (`:851-852`). So the edit can't turn any test red except by breaking the table's markdown under `<!-- site: keytable -->`. Leave that marker and the header row as they are.

To confirm it's done, `grep -rn "Chapter Garden" doc/install.md doc/zh/install.md` should print nothing.
