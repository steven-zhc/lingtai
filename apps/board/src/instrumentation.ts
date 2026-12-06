/**
 * Next calls `register()` once, bare, when the server starts (#775). **No
 * top-level imports**: Next compiles this file for the edge runtime too, and
 * `@lingtai/env` reads `node:fs`. Everything is behind the runtime check.
 */
export async function register(): Promise<void> {
  if (process.env['NEXT_RUNTIME'] !== 'nodejs') return
  // The board's shorter loop for every store read (#1598); the daemon keeps the default.
  const [{ setStoreRetryPolicy }, { BOARD_RETRY_POLICY }] = await Promise.all([
    import('@lingtai/event-store/store-retry'),
    import('@lingtai/env'),
  ])
  setStoreRetryPolicy(BOARD_RETRY_POLICY)
  const { installTracing } = await import('./lib/telemetry.ts')
  await installTracing(process.env)
}
