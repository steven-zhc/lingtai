// `pnpm e2e:reset`: the run's SQLite home back to what `e2e:init` left, an empty log, without restarting the board.
// The rows are deleted in place and the file stays: a board that has the log open keeps reading the same inode,
// whereas an unlinked file would leave it reading the old one while the reset only appeared to work.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const home = process.env.LINGTAI_HOME
if (home === undefined || home === '') {
  console.error('LINGTAI_HOME is not set; e2e:reset never touches ~/.lingtai')
  process.exit(2)
}
// `SQLITE_LOG` in packages/env: this script runs without the workspace's packages, as `e2e:init` does.
const log = join(home, 'lingtai.db')
if (!existsSync(log)) {
  console.log(`${log} does not exist yet: nothing to reset`)
  process.exit(0)
}
const db = new DatabaseSync(log)
try {
  db.exec('PRAGMA busy_timeout = 5000')
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[]
  db.exec('BEGIN IMMEDIATE')
  for (const { name } of tables) db.exec(`DELETE FROM "${name.replaceAll('"', '""')}"`)
  db.exec('COMMIT')
  console.log(`emptied ${tables.length} tables in ${log}`)
} finally {
  db.close()
}
