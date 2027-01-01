import { describe, expect, it, vi } from 'vitest'

// `samples` is computed when `entry.ts` loads, so the stub is in place before it is imported. vitest hoists this
// `vi.mock` only at the top level of the file.
vi.mock('@lingtai/verify', async (orig) => ({
  ...(await orig<typeof import('@lingtai/verify')>()),
  placePrompt: (input: { a: string; b: string | null; snapshot: string }) => `STUBBED PROMPT ${JSON.stringify(input)}`,
}))

const { default: entry } = await import('../entry.ts')

describe('the samples of layout', () => {
  it('are what placePrompt builds, never text typed in: a changed prompt changes them', () => {
    const [two, window] = entry.prompt.samples
    expect(two!.text).toMatch(/^STUBBED PROMPT /)
    expect(two!.text).toContain('the heading \\"Totals\\"')
    expect(two!.text).toContain('the button \\"Close\\"')
    expect(window!.text).toMatch(/^STUBBED PROMPT /)
    expect(window!.text).toContain('"b":null')
  })
})
