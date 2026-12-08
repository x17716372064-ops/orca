import { describe, expect, it } from 'vitest'
import { createDefaultThirdPartyRelayConfig } from '../../shared/third-party-relays/relay-presets'
import { buildDshRelayPatchEntries, ORCA_DSH_RELAY_API_KEY_ENV } from './dsh-relay-patch'

describe('dsh relay patch builder', () => {
  it('builds llm-pi-ai patch entries for dsh with anthropic-messages and custom models', () => {
    const config = createDefaultThirdPartyRelayConfig()
    config.profiles = [
      {
        id: 'p-coco',
        name: 'coco-deepseek',
        protocol: 'anthropic',
        baseUrl: 'https://www.sub-coco.org/',
        authMode: 'anthropic-token',
        defaultModel: 'deepseek-v4.1-flash-1017',
        extraEnv: {},
        extraArgs: [],
        enabled: true,
        cachedModels: ['deepseek-v4.1-flash-1017', 'deepseek-v4-pro'],
        updatedAt: 1
      }
    ]
    config.bindings.dsh = {
      agentId: 'dsh',
      enabled: true,
      profileId: 'p-coco',
      envOverrides: {},
      argsOverride: []
    }

    const built = buildDshRelayPatchEntries(config)
    expect(built).not.toBeNull()
    expect(built?.patchEntries).toEqual([
      {
        id: 'llm-pi-ai',
        config: {
          providers: {
            'orca-relay': {
              displayName: 'coco-deepseek',
              apiKeyEnv: ORCA_DSH_RELAY_API_KEY_ENV,
              api: 'anthropic-messages',
              baseURL: 'https://www.sub-coco.org',
              models: [
                { id: 'deepseek-v4.1-flash-1017', name: 'deepseek-v4.1-flash-1017' },
                { id: 'deepseek-v4-pro', name: 'deepseek-v4-pro' }
              ]
            }
          }
        }
      }
    ])
  })
})
