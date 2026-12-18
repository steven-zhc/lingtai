// `pnpm e2e:start`: what a verify run's `start:` runs — the board, and beside it a daemon that takes no work.
// The board reads the projections and never writes them; their one writer is whoever holds the conductor lock
// (0100 §13). `daemon --no-conduct` is that writer and nothing else: it reduces every event a seed or a click on the
// page appends, under this run's own home (E2E_HOME, handed on as LINGTAI_HOME), and claims no ticket and spends nothing. Without it a seeded ticket
// is on its own page and on no list (1A.3, 2026-12-15).
import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'

import { childEnv } from './child-env.ts'

const env = childEnv(process.env)
if ('refused' in env) {
  console.error(env.refused)
  process.exit(2)
}

const root = join(import.meta.dirname, '..', '..')
const children: ChildProcess[] = [
  spawn(process.execPath, [join(root, 'apps', 'cli', 'src', 'entry.ts'), 'daemon', '--no-conduct'], {
    cwd: root,
    env,
    stdio: 'inherit',
  }),
  spawn('pnpm', ['--filter', '@lingtai/board', 'dev'], { cwd: root, env, stdio: 'inherit' }),
]

let stopping = false
const stop = (code: number) => {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM')
  // `pnpm … dev` does not pass a signal on to the `next dev` under it, so the group is ended, not only the children:
  // a verify run starts `start:` in a process group of its own and ends that group (`verify/src/environment.ts`).
  try {
    process.kill(0, 'SIGTERM')
  } catch {}
}
// Either one ending ends the run: a board with no writer shows a stale page, a writer with no board serves nothing.
for (const c of children) c.on('exit', (code) => stop(code ?? 1))
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop(0))
