/**
 * Whether the log answers (#1573): asked by the error boundary after a page threw, and by nothing else — never the proxy,
 * never a layout. One registry read, the one every page under `/p/<project>` already makes. Always 200: the boundary reads
 * a failed request as *cannot tell*, and only an explicit `readable: false` as *unreadable*.
 */
import { readRegistered } from '@/lib/locks.ts'

export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  const readable = await readRegistered().then(
    () => true,
    () => false,
  )
  return Response.json({ readable })
}
