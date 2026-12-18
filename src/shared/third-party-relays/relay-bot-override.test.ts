import { describe, expect, it } from 'vitest'
import { applyCreatedBotRelayOverrideToConfig } from './relay-bot-override'

describe('relay-bot-override', () => {
  it('writes fixed relay override keyed by bot folderWorkspaceId and replaces prior same-scope rule', () => {
    const bot = {
      id: 'bot-astra-6',
      name: 'Astra',
      agent: 'codex' as const,
      folderWorkspaceId: 'ws-123'
    }
    const next = applyCreatedBotRelayOverrideToConfig(undefined, bot, {
      profileId: 'coco-gpt',
      modelId: 'gpt-6.2-sol',
      effort: 'high',
      fastMode: 'fast'
    })
    expect(next.masterEnabled).toBe(true)
    expect(next.overrides).toHaveLength(1)
    expect(next.overrides[0]).toMatchObject({
      id: 'bot-bot-astra-6',
      scopeType: 'workspace',
      scopeId: 'folder:ws-123',
      agentId: 'codex',
      mode: 'relay',
      profileId: 'coco-gpt',
      profileIds: ['coco-gpt'],
      modelOverride: 'gpt-6.2-sol',
      fallbackEffort: 'high',
      fallbackFastMode: 'fast',
      enabled: true
    })

    const updated = applyCreatedBotRelayOverrideToConfig(next, bot, {
      profileId: 'coco-gpt',
      modelId: 'gpt-6.3-astra',
      effort: 'max',
      fastMode: 'standard'
    })
    expect(updated.overrides).toHaveLength(1)
    expect(updated.overrides[0]?.modelOverride).toBe('gpt-6.3-astra')
    expect(updated.overrides[0]?.fallbackEffort).toBe('max')
    expect(updated.overrides[0]?.fallbackFastMode).toBe('standard')
  })
})
