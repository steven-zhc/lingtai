import { serveVerifyZip } from '@/lib/verify-files'
import { realVerifyIo } from '@/lib/verify-io'

/** A round's `allure-results/` as one zip, for `npx allure open` (#1650). A static sibling of `[name]`, so it wins. */
export const dynamic = 'force-dynamic'

export async function GET(_request: Request, context: { params: Promise<{ runId: string; round: string }> }) {
  const { runId, round } = await context.params
  return serveVerifyZip(realVerifyIo(), runId, round)
}
