import { describe, expect, it } from 'vitest'
import {
  applyRelayRequestOptions,
  isQuotaExhaustedResponse,
  isThinkingSignatureError,
  isUnsupportedRelayOptionError,
  parseQuotaResetTimestamp,
  resolveFallbackModelForProfile,
  sanitizeRelayHeadersFromOfficial,
  stripThinkingBlocksForOfficialRetry
} from './relay-failover'
import { resolveRelayConfigForLaunch } from './relay-resolver'
import type { ThirdPartyRelayConfig } from './relay-types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

describe('relay-failover', () => {
  it('detects quota exhaustion without false positives on regular 400/404 errors', () => {
    expect(isQuotaExhaustedResponse(429, '{}')).toBe(true)
    expect(isQuotaExhaustedResponse(529, '{}')).toBe(true)
    expect(
      isQuotaExhaustedResponse(
        200,
        'event: error\ndata: {"type":"error","error":{"type":"rate_limit_error"}}\n\n'
      )
    ).toBe(true)
    expect(isQuotaExhaustedResponse(400, '{"error":{"message":"invalid parameter"}}')).toBe(false)
    expect(isQuotaExhaustedResponse(404, 'Not Found')).toBe(false)
  })

  it('parses retry-after, unified reset header, and backoff fallback', () => {
    const now = 1_700_000_000_000
    expect(parseQuotaResetTimestamp({ 'retry-after': '120' }, '', now, 0)).toBe(now + 120_000)
    expect(
      parseQuotaResetTimestamp({ 'anthropic-ratelimit-unified-reset': '1700000600' }, '', now, 0)
    ).toBe(1_700_000_600_000)
    expect(parseQuotaResetTimestamp(undefined, '', now, 0)).toBe(now + 5 * 60_000)
    expect(parseQuotaResetTimestamp(undefined, '', now, 1)).toBe(now + 15 * 60_000)
    expect(parseQuotaResetTimestamp(undefined, '', now, 2)).toBe(now + 30 * 60_000)
  })

  it('matches fallback model in order: exact -> normalized/fuzzy -> defaultModel', () => {
    const profile = {
      cachedModels: ['claude-sonnet-4-5-20250929', 'claude-opus-4-6'],
      defaultModel: 'claude-haiku-4-5'
    }
    expect(resolveFallbackModelForProfile('claude-opus-4-6', profile)).toBe('claude-opus-4-6')
    expect(resolveFallbackModelForProfile('claude-sonnet-4-5', profile)).toBe(
      'claude-sonnet-4-5-20250929'
    )
    expect(resolveFallbackModelForProfile('unknown-model', profile)).toBe('claude-haiku-4-5')
  })

  it('sanitizes official OAuth headers and strips only oauth-* beta flags', () => {
    const headers: Record<string, string> = {
      authorization: 'Bearer sk-ant-oat-secret',
      'x-api-key': 'old-key',
      'anthropic-beta': 'claude-code-20250219,oauth-2025-04-20,interleaved-thinking-2025-05-14'
    }
    sanitizeRelayHeadersFromOfficial(headers)
    expect(headers.authorization).toBeUndefined()
    expect(headers['x-api-key']).toBeUndefined()
    expect(headers['anthropic-beta']).toBe('claude-code-20250219,interleaved-thinking-2025-05-14')
  })

  it('strips thinking blocks and disables thinking flag for official signature retry', () => {
    expect(isThinkingSignatureError(400, 'Invalid `signature` in `thinking` block')).toBe(true)
    const cleaned = stripThinkingBlocksForOfficialRetry({
      model: 'claude-opus-4-6',
      thinking: { type: 'enabled', budget_tokens: 4000 },
      messages: [
        { role: 'user', content: 'hi' },
        {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'abc', signature: 'bad' },
            { type: 'tool_use', id: 't1', name: 'bash', input: {} }
          ]
        }
      ]
    })
    expect(cleaned.thinking).toBeUndefined()
    if (!Array.isArray(cleaned.messages)) {
      throw new Error('Retry payload messages were not retained')
    }
    const assistantMsg: unknown = cleaned.messages[1]
    if (!isRecord(assistantMsg) || !Array.isArray(assistantMsg.content)) {
      throw new Error('Assistant message content was not retained')
    }
    expect(assistantMsg.content).toEqual([{ type: 'tool_use', id: 't1', name: 'bash', input: {} }])
  })

  it('forces official-first launch when autoFallbackToRelay is true even if relay caches same model', () => {
    const config: ThirdPartyRelayConfig = {
      version: 1,
      masterEnabled: true,
      profiles: [
        {
          id: 'p1',
          name: 'Relay 1',
          protocol: 'anthropic',
          baseUrl: 'https://relay.example.com',
          authMode: 'anthropic-token',
          extraEnv: {},
          extraArgs: [],
          enabled: true,
          cachedModels: ['claude-sonnet-4-6'],
          updatedAt: 1
        }
      ],
      bindings: {
        claude: {
          agentId: 'claude',
          enabled: true,
          profileId: 'p1',
          profileIds: ['p1'],
          autoFallbackToRelay: true,
          fallbackProfileId: 'p1',
          envOverrides: {},
          argsOverride: []
        }
      },
      overrides: [],
      customAgents: []
    }
    const direct = resolveRelayConfigForLaunch(config, {
      agentId: 'claude',
      selectedModel: 'claude-sonnet-4-6'
    })
    expect(direct.shouldInject).toBe(false)
    expect(direct.autoFallbackToRelay).toBe(true)
    expect(direct.fallbackProfileId).toBe('p1')

    const explicit = resolveRelayConfigForLaunch(config, {
      agentId: 'claude',
      selectedModel: 'orca-relay:p1:claude-sonnet-4-6'
    })
    expect(explicit.shouldInject).toBe(true)
    expect(explicit.profile?.id).toBe('p1')
  })

  it('supports per-bot workspace overrides without affecting global or other bots', () => {
    const config: ThirdPartyRelayConfig = {
      version: 1,
      masterEnabled: true,
      profiles: [
        {
          id: 'p1',
          name: 'Relay 1',
          protocol: 'anthropic',
          baseUrl: 'https://relay.example.com',
          authMode: 'anthropic-token',
          extraEnv: {},
          extraArgs: [],
          enabled: true,
          cachedModels: ['claude-sonnet-4-6'],
          updatedAt: 1
        }
      ],
      bindings: {
        claude: {
          agentId: 'claude',
          enabled: false,
          profileId: null,
          autoFallbackToRelay: false,
          envOverrides: {},
          argsOverride: []
        }
      },
      overrides: [
        {
          id: 'bot-a',
          scopeType: 'workspace',
          scopeId: 'folder-bot-a',
          scopeLabel: 'Bot A',
          agentId: 'claude',
          mode: 'relay',
          profileId: 'p1',
          profileIds: ['p1'],
          autoFallbackToRelay: true,
          fallbackProfileId: 'p1',
          fallbackModel: 'custom-explicit-fallback',
          envOverrides: {},
          argsOverride: [],
          enabled: true,
          updatedAt: 1
        }
      ],
      customAgents: []
    }

    const botA = resolveRelayConfigForLaunch(config, {
      agentId: 'claude',
      workspaceId: 'folder-bot-a',
      selectedModel: 'claude-sonnet-4-6'
    })
    expect(botA.source).toBe('workspace')
    expect(botA.shouldInject).toBe(false)
    expect(botA.autoFallbackToRelay).toBe(true)
    expect(botA.fallbackProfileId).toBe('p1')
    expect(botA.fallbackModel).toBe('custom-explicit-fallback')

    const botB = resolveRelayConfigForLaunch(config, {
      agentId: 'claude',
      workspaceId: 'folder-bot-b',
      selectedModel: 'claude-sonnet-4-6'
    })
    expect(botB.source).toBe('bypass')
    expect(botB.autoFallbackToRelay).toBeUndefined()
  })

  it('applies effort and fastMode per protocol while skipping count_tokens', () => {
    const anthropic = applyRelayRequestOptions(
      { model: 'claude-sonnet-4-6', messages: [] },
      { protocol: 'anthropic', upstreamPath: '/v1/messages', effort: 'high', fastMode: 'fast' }
    )
    expect(anthropic.modified).toBe(true)
    expect(anthropic.body.output_config).toEqual({ effort: 'high' })
    expect(anthropic.body.speed).toBe('fast')

    const countTokens = applyRelayRequestOptions(
      { model: 'claude-sonnet-4-6', messages: [] },
      {
        protocol: 'anthropic',
        upstreamPath: '/v1/messages/count_tokens',
        effort: 'high',
        fastMode: 'fast'
      }
    )
    expect(countTokens.modified).toBe(false)
    expect(countTokens.body.speed).toBeUndefined()

    const responses = applyRelayRequestOptions(
      { model: 'gpt-5.4', input: 'hi' },
      { protocol: 'openai', upstreamPath: '/v1/responses', effort: 'max', fastMode: 'fast' }
    )
    expect(responses.body.reasoning).toEqual({ effort: 'xhigh' })
    expect(responses.body.service_tier).toBe('priority')

    expect(isUnsupportedRelayOptionError(400, 'Extra inputs are not permitted: speed')).toBe(true)
    expect(isUnsupportedRelayOptionError(400, 'Bad prompt format')).toBe(false)
  })

  it('strips speed and service_tier when fastMode is standard even with preserveExisting', () => {
    const anthropic = applyRelayRequestOptions(
      { model: 'claude-sonnet-4-6', messages: [], speed: 'fast' },
      {
        protocol: 'anthropic',
        upstreamPath: '/v1/messages',
        fastMode: 'standard',
        preserveExisting: true
      }
    )
    expect(anthropic.modified).toBe(true)
    expect(anthropic.body.speed).toBeUndefined()

    const responses = applyRelayRequestOptions(
      { model: 'gpt-6.2-sol', input: 'hi', service_tier: 'priority' },
      {
        protocol: 'openai',
        upstreamPath: '/v1/responses',
        fastMode: 'standard',
        preserveExisting: true
      }
    )
    expect(responses.modified).toBe(true)
    expect(responses.body.service_tier).toBeUndefined()
  })
})
