import { createRuntime, ToolsCannotBeDenied } from '@lingtai/agent'
import { RuntimeId } from '@lingtai/domain'
import { DiscussAgent, DiscussionAgent } from '@lingtai/recipe'
/**
 * `@lingtai/recipe`'s two enums against `@lingtai/agent`'s own table — the halves of `#243`'s enum that
 * cannot be one import.
 *
 * `packages/recipe` depends on `@lingtai/domain`, `@lingtai/env`, `picomatch` and `yaml`, and must not gain a
 * dependency on every runtime adapter to name three letters — so both enums are written out by hand there,
 * and this is what keeps them from drifting. `DiscussAgent` is the runtimes `tools: "none"` does not throw
 * on; `DiscussionAgent` (#1614) is the runtimes `tools: "discussion"` does not throw on, with no `codex_text`.
 */
import { describe, expect, it } from 'vitest'

const builds = (id: RuntimeId, options: Parameters<typeof createRuntime>[1]): boolean => {
  try {
    createRuntime(id, options)
    return true
  } catch (err) {
    if (err instanceof ToolsCannotBeDenied) return false
    throw err
  }
}

describe('DiscussAgent', () => {
  it('names exactly the runtimes with a supported tools: none route', () => {
    const toolless = RuntimeId.options.filter((id) =>
      builds(id, {
        tools: 'none',
        codexText: {
          config: {
            apiKey: 'test-only',
            model: 'test-model',
            maxOutputTokens: 32,
            maxUsd: 1,
            inputUsdPerMillion: 1,
            outputUsdPerMillion: 1,
          },
        },
      }),
    )
    expect([...DiscussAgent.options].sort()).toEqual(toolless.sort())
    expect(() => createRuntime('codex', { tools: 'none' })).toThrow(ToolsCannotBeDenied)
  })
})

describe('DiscussionAgent', () => {
  it('names exactly the runtimes with a tools: discussion route, and needs no codex_text', () => {
    const discussing = RuntimeId.options.filter((id) => builds(id, { tools: 'discussion' }))
    expect([...DiscussionAgent.options].sort()).toEqual(discussing.sort())
    expect(builds('antigravity', { tools: 'discussion' })).toBe(false)
  })
})
