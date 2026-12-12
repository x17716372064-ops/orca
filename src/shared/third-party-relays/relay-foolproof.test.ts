import { describe, expect, it } from 'vitest'
import {
  getRelayFoolproofWarnings,
  isProtocolCompatibleForAgent,
  isRelayAutoFallbackSupported,
  isThirdPartyRelaySupported,
  sortProfilesByCompatibility
} from './relay-foolproof'
import { resolveRelayConfigForLaunch } from './relay-resolver'
import { buildRelayLaunchInjection } from './relay-env-builder'
import type { ThirdPartyRelayConfig } from './relay-types'

describe('relay-foolproof', () => {
  it('supports Gemini relays for Antigravity and keeps auto-fallback disabled', () => {
    expect(isRelayAutoFallbackSupported('claude')).toBe(true)
    expect(isRelayAutoFallbackSupported('codex')).toBe(true)
    expect(isRelayAutoFallbackSupported('gemini')).toBe(true)
    expect(isRelayAutoFallbackSupported('dsh')).toBe(true)
    expect(isRelayAutoFallbackSupported('opencode')).toBe(true)
    expect(isRelayAutoFallbackSupported('qwen-code')).toBe(true)
    expect(isRelayAutoFallbackSupported('kimi')).toBe(true)
    expect(isRelayAutoFallbackSupported('droid')).toBe(true)
    expect(isRelayAutoFallbackSupported('grok')).toBe(true)

    expect(isRelayAutoFallbackSupported('antigravity')).toBe(false)
    expect(isThirdPartyRelaySupported('antigravity')).toBe(true)
    expect(isRelayAutoFallbackSupported('custom-unknown-cli')).toBe(false)

    const config: ThirdPartyRelayConfig = {
      version: 1,
      masterEnabled: true,
      profiles: [
        {
          id: 'p1',
          name: 'Claude Relay',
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
        antigravity: {
          agentId: 'antigravity',
          enabled: true,
          profileId: 'p1',
          autoFallbackToRelay: true,
          envOverrides: {},
          argsOverride: []
        }
      },
      overrides: [],
      customAgents: []
    }
    const geminiProfile = {
      ...config.profiles[0],
      protocol: 'gemini' as const,
      authMode: 'gemini-api-key' as const
    }
    const agyResolved = resolveRelayConfigForLaunch(
      {
        ...config,
        profiles: [geminiProfile],
        bindings: {
          antigravity: {
            ...config.bindings.antigravity,
            profileId: geminiProfile.id
          }
        }
      },
      { agentId: 'antigravity' }
    )
    expect(agyResolved.shouldInject).toBe(true)
    expect(agyResolved.profile?.protocol).toBe('gemini')
    expect(agyResolved.autoFallbackToRelay).toBe(false)
    expect(buildRelayLaunchInjection(agyResolved, 'test-key', 'agy', 'antigravity').env).toEqual({
      GOOGLE_GEMINI_BASE_URL: 'https://relay.example.com',
      GEMINI_API_KEY: 'test-key'
    })

    expect(resolveRelayConfigForLaunch(config, { agentId: 'antigravity' }).shouldInject).toBe(false)
  })

  it('detects agent protocol compatibility and sorts compatible profiles first', () => {
    expect(isProtocolCompatibleForAgent('claude', 'anthropic')).toBe(true)
    expect(isProtocolCompatibleForAgent('claude', 'openai')).toBe(false)
    expect(isProtocolCompatibleForAgent('codex', 'openai')).toBe(true)
    expect(isProtocolCompatibleForAgent('codex', 'anthropic')).toBe(false)
    expect(isProtocolCompatibleForAgent('dsh', 'deepseek')).toBe(true)
    expect(isProtocolCompatibleForAgent('qwen-code', 'openai')).toBe(true)
    expect(isProtocolCompatibleForAgent('antigravity', 'gemini')).toBe(true)
    expect(isProtocolCompatibleForAgent('antigravity', 'anthropic')).toBe(false)
    expect(isProtocolCompatibleForAgent('claude', 'custom')).toBe(true)

    const sorted = sortProfilesByCompatibility('claude', [
      { id: '1', protocol: 'openai' as const },
      { id: '2', protocol: 'anthropic' as const },
      { id: '3', protocol: 'gemini' as const }
    ])
    expect(sorted.map((p) => p.id)).toEqual(['2', '1', '3'])
  })

  it('produces clear warnings for protocol mismatch, missing API key, and direct lock', () => {
    const mismatchAndNoKey = getRelayFoolproofWarnings({
      agentId: 'claude',
      mode: 'official-fallback',
      profile: { name: 'coco-gpt', protocol: 'openai', cachedModels: [] },
      hasKey: false,
      fallbackModel: 'claude-sonnet-4-5'
    })
    expect(mismatchAndNoKey.some((w) => w.level === 'warning' && w.message.includes('协议'))).toBe(
      true
    )
    expect(
      mismatchAndNoKey.some((w) => w.level === 'warning' && w.message.includes('API Key'))
    ).toBe(true)
    expect(
      mismatchAndNoKey.some((w) => w.level === 'info' && w.message.includes('claude-sonnet-4-5'))
    ).toBe(true)

    const directNotice = getRelayFoolproofWarnings({
      agentId: 'claude',
      mode: 'direct',
      profile: null,
      hasKey: undefined
    })
    expect(directNotice).toHaveLength(1)
    expect(directNotice[0]?.message).toContain('直连官方')
  })
})
