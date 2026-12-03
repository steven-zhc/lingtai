import { serveVerifyFile } from '@/lib/verify-files'
import { realVerifyIo } from '@/lib/verify-io'

/** One file of a run's `verify/<round>/allure-results/`: `.png`, `.zip` or `.json`, and nothing else (#1650). */
export const dynamic = 'force-dynamic'

export async function GET(
  _request: Request,
  context: { params: Promise<{ runId: string; round: string; name: string }> },
) {
  const { runId, round, name } = await context.params
  return serveVerifyFile(realVerifyIo(), runId, round, name)
}
