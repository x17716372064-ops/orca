import { describe, expect, it } from 'vitest'
import {
  applyCreatedBotRelayOverrideToConfig,
  resolveFixedRelaySeedOptions
} from './relay-bot-override'
import { createDefaultThirdPartyRelayConfig } from './relay-presets'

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

  it('overrides stale global seed model with fixed bot relay model and options', () => {
    const config = applyCreatedBotRelayOverrideToConfig(
      {
        ...createDefaultThirdPartyRelayConfig(),
        masterEnabled: true,
        profiles: [
          {
            id: 'coco-gpt',
            name: 'coco-gpt',
            protocol: 'openai',
            baseUrl: 'https://relay.example.com/v1',
            authMode: 'openai-api-key',
            defaultModel: 'gpt-6-luna',
            cachedModels: ['gpt-6.2-sol', 'gpt-6-luna'],
            extraEnv: {},
            extraArgs: [],
            enabled: true,
            updatedAt: 0
          }
        ]
      },
      {
        id: 'bot-astra-6',
        name: 'Astra',
        agent: 'codex',
        folderWorkspaceId: 'ws-123'
      },
      {
        profileId: 'coco-gpt',
        modelId: 'gpt-6.2-sol',
        effort: 'high',
        fastMode: 'fast'
      }
    )

    const resolved = resolveFixedRelaySeedOptions(config, {
      agentId: 'codex',
      worktree: 'id:folder:ws-123',
      seedOptions: { model: 'gpt-6-luna', effort: 'low' }
    })

    expect(resolved.options).toEqual({
      model: 'gpt-6.2-sol',
      effort: 'high',
      fastMode: 'true',
      serviceTier: 'fast'
    })
    expect(resolved.rawSelectedModel).toBe('orca-relay:coco-gpt:gpt-6.2-sol')
  })

  it('keeps official seed model on global binding regardless of coexistWithOfficial flag', () => {
    const config = {
      ...createDefaultThirdPartyRelayConfig(),
      masterEnabled: true,
      profiles: [
        {
          id: 'coco-gpt',
          name: 'coco-gpt',
          protocol: 'openai' as const,
          baseUrl: 'https://relay.example.com/v1',
          authMode: 'openai-api-key' as const,
          defaultModel: 'gpt-6.2-sol',
          cachedModels: ['gpt-6.2-sol', 'gpt-6-luna'],
          extraEnv: {},
          extraArgs: [],
          enabled: true,
          updatedAt: 0
        }
      ],
      bindings: {
        codex: {
          agentId: 'codex',
          enabled: true,
          profileId: 'coco-gpt',
          profileIds: ['coco-gpt'],
          coexistWithOfficial: false,
          envOverrides: {},
          argsOverride: []
        }
      }
    }

    const resolved = resolveFixedRelaySeedOptions(config, {
      agentId: 'codex',
      worktree: 'id:folder:ws-official-luna',
      seedOptions: { model: 'gpt-6-luna', effort: 'max' }
    })

    expect(resolved.options).toEqual({ model: 'gpt-6-luna', effort: 'max' })
    expect(resolved.rawSelectedModel).toBe('gpt-6-luna')
  })
})
