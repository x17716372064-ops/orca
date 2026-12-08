import { describe, expect, it } from 'vitest'
import { buildRelayLaunchInjection, resolveRelayConfigForLaunch } from './relay-env-builder'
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
})
