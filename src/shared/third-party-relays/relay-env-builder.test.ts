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
  it('preserves an explicit CLI model and skips global routing for unknown project ownership', () => {
    const config = createDefaultThirdPartyRelayConfig()
    config.profiles = [makeProfile({ id: 'a', name: 'A', defaultModel: 'fallback' })]
    config.bindings.codex = { ...config.bindings.codex, enabled: true, profileId: 'a' }
    const resolved = resolveRelayConfigForLaunch(config, { agentId: 'codex' })
    for (const command of ['codex --model chosen', 'codex -m chosen', 'codex --model=chosen']) {
      expect(buildRelayLaunchInjection(resolved, null, command, 'codex').command).toBe(command)
    }
    config.overrides = [
      {
        id: 'rule',
        scopeType: 'project',
        scopeId: 'repo',
        scopeLabel: 'repo',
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
      resolveRelayConfigForLaunch(config, { agentId: 'codex', workspaceId: 'unknown' }).shouldInject
    ).toBe(false)
    expect(
      resolveRelayConfigForLaunch(config, {
        agentId: 'codex',
        workspaceId: 'known',
        projectId: 'other'
      }).source
    ).toBe('global')
  })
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

  it('supports dsh agent id, legacy deepseek binding fallback, and keeps global DEEPSEEK_* clean for coexistence', () => {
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
    expect(injection.env).toEqual({})

    const merged = mergeThirdPartyRelayModelCatalog({ origin: 'unknown' }, config, {
      agentId: 'dsh'
    })
    expect(merged?.origin).toBe('probe')
    if (merged && merged.origin !== 'unknown') {
      expect(merged.models[0]?.id).toBe('orca-relay/deepseek-v4.1-flash-1017')
      expect(merged.models[0]?.efforts.map((e) => e.value)).toEqual([
        'low',
        'medium',
        'high',
        'xhigh',
        'max'
      ])
      expect(merged.models[0]?.defaultEffort).toBe('high')
    }
  })

  it('injects grok XAI_* and kimi KIMI_* variables and codex/claude effort levels', () => {
    const config = createDefaultThirdPartyRelayConfig()
    config.profiles = [
      makeProfile({
        id: 'p-grok',
        name: 'GrokRelay',
        protocol: 'openai',
        baseUrl: 'https://grok.relay.test',
        authMode: 'openai-api-key',
        cachedModels: ['grok-4']
      }),
      makeProfile({
        id: 'p-kimi',
        name: 'KimiRelay',
        protocol: 'openai',
        baseUrl: 'https://kimi.relay.test',
        authMode: 'openai-api-key',
        cachedModels: ['kimi-k2']
      }),
      makeProfile({
        id: 'p-codex',
        name: 'CodexRelay',
        protocol: 'openai',
        baseUrl: 'https://codex.relay.test',
        authMode: 'openai-api-key',
        cachedModels: ['gpt-5-codex']
      })
    ]
    config.bindings.grok = { ...config.bindings.grok, enabled: true, profileId: 'p-grok' }
    config.bindings.kimi = { ...config.bindings.kimi, enabled: true, profileId: 'p-kimi' }
    config.bindings.codex = { ...config.bindings.codex, enabled: true, profileId: 'p-codex' }

    const grokEnv = buildRelayLaunchInjection(
      resolveRelayConfigForLaunch(config, { agentId: 'grok' }),
      'sk-grok',
      'grok',
      'grok'
    ).env
    expect(grokEnv.XAI_API_KEY).toBe('sk-grok')
    expect(grokEnv.XAI_BASE_URL).toBe('https://grok.relay.test')

    const kimiEnv = buildRelayLaunchInjection(
      resolveRelayConfigForLaunch(config, { agentId: 'kimi' }),
      'sk-kimi',
      'kimi',
      'kimi'
    ).env
    expect(kimiEnv.KIMI_API_KEY).toBe('sk-kimi')
    expect(kimiEnv.KIMI_CODE_BASE_URL).toBe('https://kimi.relay.test')

    const codexCatalog = mergeThirdPartyRelayModelCatalog({ origin: 'unknown' }, config, {
      agentId: 'codex'
    })
    if (codexCatalog && codexCatalog.origin !== 'unknown') {
      expect(codexCatalog.models[0]?.efforts.map((e) => e.value)).toEqual([
        'low',
        'medium',
        'high',
        'xhigh'
      ])
      expect(codexCatalog.models[0]?.defaultEffort).toBe('medium')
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
