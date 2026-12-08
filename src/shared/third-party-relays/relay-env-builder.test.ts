import { describe, expect, it } from 'vitest'
import { buildRelayLaunchInjection, resolveRelayConfigForLaunch } from './relay-env-builder'
import { mergeThirdPartyRelayModelCatalog } from './relay-model-catalog'
import { createDefaultThirdPartyRelayConfig } from './relay-presets'
import type { RelayProfile } from './relay-types'

function makeProfile(partial: Partial<RelayProfile> & { id: string; name: string }): RelayProfile {
  return {
    protocol: 'openai',
    baseUrl: 'https://relay.example.com',
    authMode: 'openai-api-key',
    extraEnv: {},
    extraArgs: [],
    enabled: true,
    cachedModels: [],
    updatedAt: 1,
    ...partial
  }
}

describe('third-party relay env builder', () => {
  it('injects independent relay env per agent including deepseek', () => {
    const config = createDefaultThirdPartyRelayConfig()
    config.profiles = [
      makeProfile({
        id: 'p-claude',
        name: 'Claude Relay',
        protocol: 'anthropic',
        baseUrl: 'https://claude.relay.test/',
        authMode: 'anthropic-token',
        defaultModel: 'claude-sonnet-4-6'
      }),
      makeProfile({
        id: 'p-ds',
        name: 'DeepSeek Relay',
        protocol: 'deepseek',
        baseUrl: 'https://ds.relay.test',
        authMode: 'deepseek-api-key',
        defaultModel: 'deepseek-chat'
      })
    ]
    config.bindings.claude = { ...config.bindings.claude, enabled: true, profileId: 'p-claude' }
    config.bindings.deepseek = { ...config.bindings.deepseek, enabled: true, profileId: 'p-ds' }

    const claudeResolved = resolveRelayConfigForLaunch(config, { agentId: 'claude' })
    expect(buildRelayLaunchInjection(claudeResolved, 'sk-claude', 'claude', 'claude').env).toEqual({
      ANTHROPIC_BASE_URL: 'https://claude.relay.test',
      ANTHROPIC_AUTH_TOKEN: 'sk-claude',
      ANTHROPIC_MODEL: 'claude-sonnet-4-6'
    })

    const dsResolved = resolveRelayConfigForLaunch(config, { agentId: 'deepseek' })
    expect(buildRelayLaunchInjection(dsResolved, 'sk-ds', 'deepseek', 'deepseek').env).toEqual({
      DEEPSEEK_BASE_URL: 'https://ds.relay.test',
      OPENAI_BASE_URL: 'https://ds.relay.test',
      DEEPSEEK_API_KEY: 'sk-ds',
      OPENAI_API_KEY: 'sk-ds',
      DEEPSEEK_MODEL: 'deepseek-chat',
      OPENAI_MODEL: 'deepseek-chat'
    })
  })

  it('applies workspace > project > global precedence and direct override', () => {
    const config = createDefaultThirdPartyRelayConfig()
    config.profiles = [
      makeProfile({ id: 'g', name: 'Global', protocol: 'anthropic', authMode: 'anthropic-token' }),
      makeProfile({ id: 'p', name: 'Project', protocol: 'anthropic', authMode: 'anthropic-token' }),
      makeProfile({
        id: 'w',
        name: 'Workspace',
        protocol: 'anthropic',
        authMode: 'anthropic-token'
      })
    ]
    config.bindings.claude = { ...config.bindings.claude, enabled: true, profileId: 'g' }
    config.overrides = [
      {
        id: 'o-proj',
        scopeType: 'project',
        scopeId: 'repo-1',
        scopeLabel: 'Repo1',
        agentId: '*',
        mode: 'relay',
        profileId: 'p',
        envOverrides: {},
        argsOverride: [],
        enabled: true,
        updatedAt: 1
      },
      {
        id: 'o-ws',
        scopeType: 'workspace',
        scopeId: 'wt-1',
        scopeLabel: 'main',
        agentId: 'claude',
        mode: 'relay',
        profileId: 'w',
        envOverrides: {},
        argsOverride: [],
        enabled: true,
        updatedAt: 1
      },
      {
        id: 'o-direct',
        scopeType: 'workspace',
        scopeId: 'wt-direct',
        scopeLabel: 'official',
        agentId: '*',
        mode: 'direct',
        profileId: null,
        envOverrides: {},
        argsOverride: [],
        enabled: true,
        updatedAt: 1
      }
    ]

    expect(
      resolveRelayConfigForLaunch(config, {
        agentId: 'claude',
        workspaceId: 'wt-1',
        projectId: 'repo-1'
      }).profile?.id
    ).toBe('w')
    expect(
      resolveRelayConfigForLaunch(config, {
        agentId: 'claude',
        workspaceId: 'wt-2',
        projectId: 'repo-1'
      }).profile?.id
    ).toBe('p')
    expect(
      resolveRelayConfigForLaunch(config, {
        agentId: 'claude',
        workspaceId: 'wt-direct',
        projectId: 'repo-1'
      }).shouldInject
    ).toBe(false)
  })

  it('supports dsh agent id, legacy deepseek binding fallback, and ensures DEEPSEEK_* env', () => {
    const config = createDefaultThirdPartyRelayConfig()
    config.profiles = [
      makeProfile({
        id: 'p-coco',
        name: 'coco-deepseek',
        protocol: 'anthropic',
        baseUrl: 'https://coco.relay.test',
        authMode: 'anthropic-token',
        defaultModel: 'deepseek-v4.1-flash-1017',
        cachedModels: ['deepseek-v4.1-flash-1017']
      })
    ]
    // 模拟用户旧配置存储在 bindings.deepseek
    config.bindings.deepseek = {
      agentId: 'deepseek',
      enabled: true,
      profileId: 'p-coco',
      envOverrides: {},
      argsOverride: []
    }

    const resolved = resolveRelayConfigForLaunch(config, { agentId: 'dsh' })
    expect(resolved.shouldInject).toBe(true)
    expect(resolved.profile?.id).toBe('p-coco')

    const injection = buildRelayLaunchInjection(resolved, 'sk-coco-123', 'dsh', 'dsh')
    expect(injection.env).toEqual({
      ANTHROPIC_BASE_URL: 'https://coco.relay.test',
      ANTHROPIC_AUTH_TOKEN: 'sk-coco-123',
      ANTHROPIC_MODEL: 'deepseek-v4.1-flash-1017',
      DEEPSEEK_BASE_URL: 'https://coco.relay.test',
      DEEPSEEK_API_KEY: 'sk-coco-123'
    })

    const merged = mergeThirdPartyRelayModelCatalog({ origin: 'unknown' }, config, {
      agentId: 'dsh'
    })
    expect(merged?.origin).toBe('probe')
    if (merged && merged.origin !== 'unknown') {
      expect(merged.models[0]?.id).toBe('deepseek-v4.1-flash-1017')
    }
  })

  it('falls back claude-agent-teams -> claude and opencode2 -> opencode', () => {
    const config = createDefaultThirdPartyRelayConfig()
    config.profiles = [
      makeProfile({
        id: 'p-claude',
        name: 'C',
        protocol: 'anthropic',
        authMode: 'anthropic-token'
      }),
      makeProfile({ id: 'p-oc', name: 'O', protocol: 'openai', authMode: 'openai-api-key' })
    ]
    config.bindings.claude = { ...config.bindings.claude, enabled: true, profileId: 'p-claude' }
    config.bindings.opencode = { ...config.bindings.opencode, enabled: true, profileId: 'p-oc' }

    expect(resolveRelayConfigForLaunch(config, { agentId: 'claude-agent-teams' }).profile?.id).toBe(
      'p-claude'
    )
    expect(resolveRelayConfigForLaunch(config, { agentId: 'opencode2' }).profile?.id).toBe('p-oc')
  })
})
