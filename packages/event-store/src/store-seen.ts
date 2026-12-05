/**
 * What the store's drivers said, as the `PortSeen` the store rows read (0108 §24,
 * #1598). Pure, and loads nothing: both stores and both `isBusy` copies use it.
 *
 * Fields only, never message text. The chain is walked through `cause`, since
 * Prisma wraps the driver's error (`isVersionConflict`, `event-store.ts`).
 */
import { portKind, type PortSeen } from '@lingtai/domain'

const SQLITE_CODES: Readonly<Record<number, string>> = {
  5: 'SQLITE_BUSY',
  6: 'SQLITE_LOCKED',
  14: 'SQLITE_CANTOPEN',
}

type Level = { errcode?: unknown; sqlState?: unknown; code?: unknown; errno?: unknown; cause?: unknown }

/** `err` seen by the store rows: from its SQLite `errcode`, its SQLSTATE and its socket errno, at any depth. */
export function storeSeenOf(err: unknown): PortSeen {
  let sqliteCode: string | undefined
  let explicitState: string | undefined
  let codeState: string | undefined
  let errno: string | undefined
  const seen = new Set<unknown>()
  for (let cur: unknown = err, depth = 0; cur != null && typeof cur === 'object' && depth < 8; depth++) {
    if (seen.has(cur)) break
    seen.add(cur)
    const e = cur as Level
    if (sqliteCode === undefined && typeof e.errcode === 'number') sqliteCode = SQLITE_CODES[e.errcode & 0xff]
    if (explicitState === undefined && typeof e.sqlState === 'string') explicitState = e.sqlState
    if (typeof e.code === 'string') {
      if (codeState === undefined && /^[0-9A-Z]{5}$/.test(e.code)) codeState = e.code
      else if (errno === undefined && e.code.startsWith('E') && !e.code.startsWith('ERR_')) errno = e.code
    }
    cur = e.cause
  }
  const sqlState = explicitState ?? codeState
  return {
    port: 'store',
    ...(sqliteCode === undefined ? {} : { sqliteCode }),
    ...(sqlState === undefined ? {} : { sqlState }),
    ...(errno === undefined ? {} : { errno }),
  }
}

/** Whether `err` is somebody else holding the file, which waiting cures. */
export function isSqliteBusy(err: unknown): boolean {
  return portKind(storeSeenOf(err)).row === 'sqlite-busy'
}
