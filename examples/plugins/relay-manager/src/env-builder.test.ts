import { assert, test } from 'orca/testing'
import {
  buildLaunchInjection,
  buildMaskedPreview,
  maskSecret,
  resolveEffectiveConfig
} from './env-builder'
import { createDefaultState } from './store'
import type { RelayProfile, RelayStoreState } from './types'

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

test('resolves different relays independently for claude, codex, gemini, and deepseek', () => {
  const state: RelayStoreState = createDefaultState()
  const pAnthropic = makeProfile({
    id: 'p1',
    name: 'Claude Relay',
    protocol: 'anthropic',
    baseUrl: 'https://claude-relay.example.com/',
    authMode: 'anthropic-token',
    defaultModel: 'claude-sonnet-4-6'
  })
  const pOpenAI = makeProfile({
    id: 'p2',
    name: 'Codex Relay',
    protocol: 'openai',
    baseUrl: 'https://openai-relay.example.com/v1',
    authMode: 'openai-api-key',
    defaultModel: 'gpt-5-codex'
  })
  const pDeepSeek = makeProfile({
    id: 'p3',
    name: 'DeepSeek Relay',
    protocol: 'deepseek',
    baseUrl: 'https://ds-relay.example.com',
    authMode: 'deepseek-api-key',
    defaultModel: 'deepseek-chat'
  })

  state.profiles = [pAnthropic, pOpenAI, pDeepSeek]
  state.bindings.claude = { ...state.bindings.claude, enabled: true, profileId: 'p1' }
  state.bindings.codex = { ...state.bindings.codex, enabled: true, profileId: 'p2' }
  state.bindings.deepseek = { ...state.bindings.deepseek, enabled: true, profileId: 'p3' }

  const rClaude = resolveEffectiveConfig(state, { agentId: 'claude' })
  const injClaude = buildLaunchInjection(rClaude, 'sk-ant-1234567890', 'claude', 'claude')
  assert.deepEqual(injClaude.env, {
    ANTHROPIC_BASE_URL: 'https://claude-relay.example.com',
    ANTHROPIC_AUTH_TOKEN: 'sk-ant-1234567890',
    ANTHROPIC_MODEL: 'claude-sonnet-4-6'
  })

  const rCodex = resolveEffectiveConfig(state, { agentId: 'codex' })
  const injCodex = buildLaunchInjection(rCodex, 'sk-openai-9999', 'codex', 'codex')
  assert.deepEqual(injCodex.env, {
    OPENAI_BASE_URL: 'https://openai-relay.example.com/v1',
    OPENAI_API_KEY: 'sk-openai-9999',
    OPENAI_MODEL: 'gpt-5-codex'
  })
  assert.equal(injCodex.command, 'codex --model gpt-5-codex')

  const rDeepSeek = resolveEffectiveConfig(state, { agentId: 'deepseek' })
  const injDeepSeek = buildLaunchInjection(rDeepSeek, 'sk-ds-8888', 'deepseek', 'deepseek')
  assert.deepEqual(injDeepSeek.env, {
    DEEPSEEK_BASE_URL: 'https://ds-relay.example.com',
    OPENAI_BASE_URL: 'https://ds-relay.example.com',
    DEEPSEEK_API_KEY: 'sk-ds-8888',
    OPENAI_API_KEY: 'sk-ds-8888',
    DEEPSEEK_MODEL: 'deepseek-chat',
    OPENAI_MODEL: 'deepseek-chat'
  })

  // 未启用的 gemini 保持直连
  const rGemini = resolveEffectiveConfig(state, { agentId: 'gemini' })
  assert.equal(rGemini.shouldInject, false)
  assert.equal(rGemini.source, 'bypass')
})

test('scope precedence: workspace > project > global, and direct mode overrides global', () => {
  const state = createDefaultState()
  const pGlobal = makeProfile({
    id: 'g1',
    name: 'Global',
    protocol: 'anthropic',
    authMode: 'anthropic-token'
  })
  const pProject = makeProfile({
    id: 'p1',
    name: 'ProjectRelay',
    protocol: 'anthropic',
    authMode: 'anthropic-token'
  })
  const pWorkspace = makeProfile({
    id: 'w1',
    name: 'WsRelay',
    protocol: 'anthropic',
    authMode: 'anthropic-token'
  })

  state.profiles = [pGlobal, pProject, pWorkspace]
  state.bindings.claude = { ...state.bindings.claude, enabled: true, profileId: 'g1' }
  state.overrides = [
    {
      id: 'ovr-proj',
      scopeType: 'project',
      scopeId: 'proj-1',
      scopeLabel: 'MyRepo',
      agentId: '*',
      mode: 'relay',
      profileId: 'p1',
      envOverrides: {},
      argsOverride: [],
      enabled: true,
      updatedAt: 1
    },
    {
      id: 'ovr-ws',
      scopeType: 'workspace',
      scopeId: 'ws-1',
      scopeLabel: 'feat-a',
      agentId: 'claude',
      mode: 'relay',
      profileId: 'w1',
      envOverrides: {},
      argsOverride: [],
      enabled: true,
      updatedAt: 1
    },
    {
      id: 'ovr-ws-direct',
      scopeType: 'workspace',
      scopeId: 'ws-2',
      scopeLabel: 'official-only',
      agentId: '*',
      mode: 'direct',
      profileId: null,
      envOverrides: {},
      argsOverride: [],
      enabled: true,
      updatedAt: 1
    }
  ]

  assert.equal(
    resolveEffectiveConfig(state, { agentId: 'claude', workspaceId: 'ws-1', projectId: 'proj-1' })
      .profile?.id,
    'w1'
  )
  assert.equal(
    resolveEffectiveConfig(state, {
      agentId: 'claude',
      workspaceId: 'ws-other',
      projectId: 'proj-1'
    }).profile?.id,
    'p1'
  )
  assert.equal(
    resolveEffectiveConfig(state, {
      agentId: 'claude',
      workspaceId: 'ws-other',
      projectId: 'proj-other'
    }).profile?.id,
    'g1'
  )
  const direct = resolveEffectiveConfig(state, {
    agentId: 'claude',
    workspaceId: 'ws-2',
    projectId: 'proj-1'
  })
  assert.equal(direct.shouldInject, false)
  assert.equal(direct.source, 'direct')
})

test('masks API keys in preview output', () => {
  const state = createDefaultState()
  state.profiles = [
    makeProfile({
      id: 'p1',
      name: 'Claude Relay',
      protocol: 'anthropic',
      authMode: 'anthropic-token',
      baseUrl: 'https://relay.example.com'
    })
  ]
  state.bindings.claude = { ...state.bindings.claude, enabled: true, profileId: 'p1' }

  const resolved = resolveEffectiveConfig(state, { agentId: 'claude' })
  const preview = buildMaskedPreview(resolved, 'sk-secret-value-9876', 'claude')
  const tokenEntry = preview.env.find((item) => item.key === 'ANTHROPIC_AUTH_TOKEN')
  assert.ok(tokenEntry)
  assert.equal(tokenEntry.masked, true)
  assert.equal(tokenEntry.value, maskSecret('sk-secret-value-9876'))
  assert.ok(!tokenEntry.value.includes('secret-value'))
})
