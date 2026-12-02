// `pnpm e2e:init`: a throwaway SQLite home for one verify run. Refuses a home that is not the run's own.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const home = process.env.LINGTAI_HOME
if (home === undefined || home === '') {
  console.error('LINGTAI_HOME is not set; e2e:init never writes ~/.lingtai')
  process.exit(2)
}
const config = join(home, 'config.yml')
if (existsSync(config)) {
  console.error(`${config} already exists; e2e:init only makes a new home`)
  process.exit(2)
}
mkdirSync(home, { recursive: true })
writeFileSync(config, 'database:\n  store: sqlite\n')
