import { redirectToViewer, serveViewerFile } from '@/lib/trace-viewer'

/** Playwright's trace viewer, from the installed `playwright-core` (#1650). `/trace` itself goes to `/trace/index.html`. */
export const dynamic = 'force-dynamic'

export async function GET(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await context.params
  return path.length === 0 ? redirectToViewer(request.url) : serveViewerFile(path)
}
