import { describe, expect, it } from 'vitest'
import {
  buildRelayLaunchInjection,
  encodeRelayModelId,
  resolveRelayConfigForLaunch,
  stripRelayModelPrefix
} from './relay-env-builder'
import { mergeThirdPartyRelayModelCatalog } from './relay-model-catalog'
import { groupModelsByRelaySource } from './relay-model-groups'
import { estimateRelayTurnCost } from './relay-pricing'
import { aggregateRelayUsageSummary } from './relay-usage-aggregator'
import type { ThirdPartyRelayConfig } from './relay-types'
import type { RelayUsageEvent } from './relay-usage-types'

const BASE_CONFIG: ThirdPartyRelayConfig = {
  version: 1,
  masterEnabled: true,
  profiles: [
    {
      id: 'p-claude',
      name: 'Coco Claude',
      protocol: 'anthropic',
      baseUrl: 'https://relay.example.com',
      authMode: 'anthropic-token',
      defaultModel: 'claude-sonnet-4-6-relay',
      extraEnv: {},
      extraArgs: [],
      enabled: true,
      cachedModels: ['claude-sonnet-4-6-relay', 'claude-haiku-4-5-relay'],
      updatedAt: 1
    },
    {
      id: 'p-dsh',
      name: 'Coco DeepSeek',
      protocol: 'deepseek',
      baseUrl: 'https://relay.example.com',
      authMode: 'deepseek-api-key',
      defaultModel: 'deepseek-v4.1-flash-1017',
      extraEnv: {},
      extraArgs: [],
      enabled: true,
      cachedModels: ['deepseek-v4.1-flash-1017'],
      updatedAt: 1
    }
  ],
  bindings: {
    claude: {
      agentId: 'claude',
      enabled: true,
      profileId: 'p-claude',
      coexistWithOfficial: true,
      envOverrides: {},
      argsOverride: []
    },
    dsh: {
      agentId: 'dsh',
      enabled: true,
      profileId: 'p-dsh',
      envOverrides: {},
      argsOverride: []
    }
  },
  overrides: [],
  customAgents: []
}

describe('coexist mode & dsh isolation', () => {
  it('bypasses relay when coexistWithOfficial is enabled and official model is selected', () => {
    const resolved = resolveRelayConfigForLaunch(BASE_CONFIG, {
      agentId: 'claude',
      selectedModel: 'claude-opus-4-6'
    })
    expect(resolved.shouldInject).toBe(false)
    expect(resolved.source).toBe('direct')
  })

  it('injects relay only when encoded relay model is selected on global binding, and keeps official/unselected direct', () => {
    const relayRes = resolveRelayConfigForLaunch(BASE_CONFIG, {
      agentId: 'claude',
      selectedModel: encodeRelayModelId('p-claude', 'claude-sonnet-4-6-relay')
    })
    expect(relayRes.shouldInject).toBe(true)
    expect(relayRes.profile?.id).toBe('p-claude')
    expect(relayRes.modelOverride).toBe('claude-sonnet-4-6-relay')

    const nonCoexistConfig: ThirdPartyRelayConfig = {
      ...BASE_CONFIG,
      bindings: {
        ...BASE_CONFIG.bindings,
        claude: {
          ...BASE_CONFIG.bindings.claude,
          coexistWithOfficial: false
        }
      }
    }
    expect(
      resolveRelayConfigForLaunch(nonCoexistConfig, {
        agentId: 'claude',
        selectedModel: 'claude-sonnet-4-6-relay'
      }).shouldInject
    ).toBe(false)
    expect(resolveRelayConfigForLaunch(nonCoexistConfig, { agentId: 'claude' }).shouldInject).toBe(
      false
    )
  })

  it('does not inject global DEEPSEEK_BASE_URL or DEEPSEEK_API_KEY for dsh', () => {
    const resolved = resolveRelayConfigForLaunch(BASE_CONFIG, { agentId: 'dsh' })
    const built = buildRelayLaunchInjection(resolved, 'sk-test-key', 'dsh', 'dsh')
    expect(built.env.DEEPSEEK_BASE_URL).toBeUndefined()
    expect(built.env.DEEPSEEK_API_KEY).toBeUndefined()
    expect(built.env.OPENAI_BASE_URL).toBeUndefined()
  })

  it('supports multi-select profileIds, catalog aggregation, and encoded model routing', () => {
    const multiConfig: ThirdPartyRelayConfig = {
      ...BASE_CONFIG,
      profiles: [
        ...BASE_CONFIG.profiles,
        {
          id: 'p-claude-2',
          name: 'DeepKey Claude',
          protocol: 'anthropic',
          baseUrl: 'https://deepkey.example.com',
          authMode: 'anthropic-api-key',
          defaultModel: 'claude-opus-4-6',
          extraEnv: {},
          extraArgs: [],
          enabled: true,
          cachedModels: ['claude-sonnet-4-6-relay', 'claude-opus-4-6'],
          updatedAt: 2
        }
      ],
      bindings: {
        ...BASE_CONFIG.bindings,
        claude: {
          agentId: 'claude',
          enabled: true,
          profileId: 'p-claude',
          profileIds: ['p-claude', 'p-claude-2'],
          coexistWithOfficial: true,
          envOverrides: {},
          argsOverride: []
        }
      }
    }

    const catalog = mergeThirdPartyRelayModelCatalog(
      {
        origin: 'probe',
        fetchedAt: 1,
        models: [
          {
            id: 'Sonnet',
            label: 'Sonnet',
            description: 'Official',
            isDefault: true,
            defaultEffort: 'medium',
            efforts: []
          }
        ]
      },
      multiConfig,
      { agentId: 'claude' }
    )
    expect(catalog?.origin).toBe('probe')
    if (catalog && catalog.origin !== 'unknown') {
      expect(catalog.models.some((m) => m.id === 'Sonnet')).toBe(true)
      expect(
        catalog.models.some(
          (m) => m.id === encodeRelayModelId('p-claude', 'claude-sonnet-4-6-relay')
        )
      ).toBe(true)
      expect(
        catalog.models.some((m) => m.id === encodeRelayModelId('p-claude-2', 'claude-opus-4-6'))
      ).toBe(true)
    }

    const routedSecond = resolveRelayConfigForLaunch(multiConfig, {
      agentId: 'claude',
      selectedModel: encodeRelayModelId('p-claude-2', 'claude-sonnet-4-6-relay')
    })
    expect(routedSecond.shouldInject).toBe(true)
    expect(routedSecond.profile?.id).toBe('p-claude-2')
    expect(routedSecond.modelOverride).toBe('claude-sonnet-4-6-relay')
    expect(stripRelayModelPrefix(encodeRelayModelId('p-claude-2', 'claude-opus-4-6'))).toBe(
      'claude-opus-4-6'
    )

    const grouped = groupModelsByRelaySource(
      [
        { id: 'Sonnet', label: 'Sonnet' },
        { id: encodeRelayModelId('p-claude', 'claude-a'), label: 'claude-a · Coco' },
        { id: encodeRelayModelId('p-claude-2', 'claude-b'), label: 'claude-b · DeepKey' }
      ],
      (item) => item.id,
      (item) => item.label
    )
    expect(grouped.map((g) => g.heading)).toEqual(['官方模型', '中转 · Coco', '中转 · DeepKey'])
  })
})

describe('relay pricing and usage aggregation', () => {
  it('estimates cost and cache savings', () => {
    const res = estimateRelayTurnCost({
      model: 'claude-sonnet-4-6',
      inputTokens: 1_000_000,
      outputTokens: 100_000,
      cachedReadTokens: 1_000_000,
      cachedWriteTokens: 0
    })
    expect(res.estimatedCostUsd).toBeCloseTo(3 + 1.5 + 0.3, 4)
    expect(res.cacheSavedUsd).toBeCloseTo(2.7, 4)
  })

  it('aggregates official and relay turns with speed, cache rate, and context metrics', () => {
    const now = new Date('2026-12-09T12:00:00Z').getTime()
    const events: RelayUsageEvent[] = [
      {
        timestamp: now - 10_000,
        date: '2026-12-09',
        sourceType: 'official',
        relayId: 'official',
        relayName: '官方',
        agent: 'claude',
        model: 'claude-opus-4-6',
        inputTokens: 2000,
        outputTokens: 500,
        cachedReadTokens: 8000,
        cachedWriteTokens: 0,
        thoughtTokens: 0,
        contextUsedTokens: 10_000,
        contextWindowTokens: 200_000,
        durationMs: 10_000,
        estimatedCostUsd: 0.08,
        cacheSavedUsd: 0.1
      },
      {
        timestamp: now - 5_000,
        date: '2026-12-09',
        sourceType: 'relay',
        relayId: 'p-dsh',
        relayName: 'Coco DeepSeek',
        agent: 'dsh',
        model: 'orca-relay/deepseek-v4.1-flash-1017',
        inputTokens: 1000,
        outputTokens: 1000,
        cachedReadTokens: 9000,
        cachedWriteTokens: 0,
        thoughtTokens: 0,
        contextUsedTokens: 10_000,
        contextWindowTokens: 128_000,
        durationMs: 10_000,
        estimatedCostUsd: 0.002,
        cacheSavedUsd: 0.001
      }
    ]

    const all = aggregateRelayUsageSummary(events, { period: 'all' }, now)
    expect(all.totalTurns).toBe(2)
    expect(all.totalTokens).toBe(21_500)
    expect(all.cacheHitRate).toBeCloseTo(17_000 / 20_000, 4)
    expect(all.avgOutputTps).toBeCloseTo(75, 1)
    expect(all.peakOutputTps).toBeCloseTo(100, 1)
    expect(all.sources).toHaveLength(2)

    const onlyRelay = aggregateRelayUsageSummary(
      events,
      { period: 'all', sourceFilter: 'relay' },
      now
    )
    expect(onlyRelay.totalTurns).toBe(1)
    expect(onlyRelay.breakdown[0]?.relayName).toBe('Coco DeepSeek')
  })
})
