import type { RelayAuthMode, RelayProtocol, ThirdPartyRelayConfig } from './relay-types'

export type RelayAgentPreset = {
  id: string
  label: string
  defaultProtocol: RelayProtocol
  hint: string
}

export const BUILTIN_RELAY_AGENT_PRESETS: readonly RelayAgentPreset[] = [
  {
    id: 'claude',
    label: 'Claude Code',
    defaultProtocol: 'anthropic',
    hint: 'ANTHROPIC_BASE_URL + ANTHROPIC_AUTH_TOKEN'
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    defaultProtocol: 'openai',
    hint: 'OPENAI_BASE_URL + OPENAI_API_KEY'
  },
  {
    id: 'gemini',
    label: 'Gemini CLI',
    defaultProtocol: 'gemini',
    hint: 'GOOGLE_GEMINI_BASE_URL + GEMINI_API_KEY'
  },
  {
    id: 'dsh',
    label: 'DeepSeek Harness',
    defaultProtocol: 'deepseek',
    hint: 'DEEPSEEK_* + OPENAI_* 兼容变量'
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    defaultProtocol: 'gemini',
    hint: 'GOOGLE_GEMINI_BASE_URL + GEMINI_API_KEY'
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    defaultProtocol: 'openai',
    hint: 'OpenAI / Anthropic 兼容变量'
  },
  {
    id: 'qwen-code',
    label: 'Qwen Code',
    defaultProtocol: 'openai',
    hint: 'OPENAI_BASE_URL + OPENAI_API_KEY'
  },
  { id: 'kimi', label: 'Kimi', defaultProtocol: 'openai', hint: 'OpenAI / Anthropic 兼容变量' },
  {
    id: 'droid',
    label: 'Droid',
    defaultProtocol: 'anthropic',
    hint: 'Anthropic / OpenAI 中转变量'
  },
  { id: 'grok', label: 'Grok', defaultProtocol: 'openai', hint: 'OPENAI_BASE_URL + OPENAI_API_KEY' }
]

export type RelayProtocolPreset = {
  protocol: RelayProtocol
  label: string
  defaultAuthMode: RelayAuthMode
  baseUrlPlaceholder: string
  defaultModelPlaceholder: string
  authModes: readonly { value: RelayAuthMode; label: string }[]
}

export const RELAY_PROTOCOL_PRESETS: Record<RelayProtocol, RelayProtocolPreset> = {
  anthropic: {
    protocol: 'anthropic',
    label: 'Anthropic 协议',
    defaultAuthMode: 'anthropic-token',
    baseUrlPlaceholder: 'https://api.example.com',
    defaultModelPlaceholder: 'claude-sonnet-4-6',
    authModes: [
      { value: 'anthropic-token', label: 'ANTHROPIC_AUTH_TOKEN（推荐）' },
      { value: 'anthropic-api-key', label: 'ANTHROPIC_API_KEY' },
      { value: 'custom-env', label: '自定义环境变量名' }
    ]
  },
  openai: {
    protocol: 'openai',
    label: 'OpenAI 协议',
    defaultAuthMode: 'openai-api-key',
    baseUrlPlaceholder: 'https://api.example.com/v1',
    defaultModelPlaceholder: 'gpt-5-codex',
    authModes: [
      { value: 'openai-api-key', label: 'OPENAI_API_KEY' },
      { value: 'custom-env', label: '自定义环境变量名' }
    ]
  },
  gemini: {
    protocol: 'gemini',
    label: 'Gemini 协议',
    defaultAuthMode: 'gemini-api-key',
    baseUrlPlaceholder: 'https://gemini-proxy.example.com',
    defaultModelPlaceholder: 'gemini-2.5-pro',
    authModes: [
      { value: 'gemini-api-key', label: 'GEMINI_API_KEY' },
      { value: 'custom-env', label: '自定义环境变量名' }
    ]
  },
  deepseek: {
    protocol: 'deepseek',
    label: 'DeepSeek 协议',
    defaultAuthMode: 'deepseek-api-key',
    baseUrlPlaceholder: 'https://api.deepseek.com',
    defaultModelPlaceholder: 'deepseek-chat',
    authModes: [
      { value: 'deepseek-api-key', label: 'DEEPSEEK_API_KEY + OPENAI_API_KEY' },
      { value: 'openai-api-key', label: '仅 OPENAI_API_KEY' },
      { value: 'anthropic-token', label: 'ANTHROPIC_AUTH_TOKEN（Anthropic 兼容）' },
      { value: 'custom-env', label: '自定义环境变量名' }
    ]
  },
  custom: {
    protocol: 'custom',
    label: '自定义环境变量',
    defaultAuthMode: 'custom-env',
    baseUrlPlaceholder: 'https://relay.example.com',
    defaultModelPlaceholder: '',
    authModes: [
      { value: 'custom-env', label: '自定义密钥环境变量名' },
      { value: 'openai-api-key', label: 'OPENAI_API_KEY' },
      { value: 'anthropic-token', label: 'ANTHROPIC_AUTH_TOKEN' },
      { value: 'gemini-api-key', label: 'GEMINI_API_KEY' },
      { value: 'deepseek-api-key', label: 'DEEPSEEK_API_KEY' }
    ]
  }
}

export function createDefaultThirdPartyRelayConfig(): ThirdPartyRelayConfig {
  const bindings: ThirdPartyRelayConfig['bindings'] = {}
  for (const preset of BUILTIN_RELAY_AGENT_PRESETS) {
    bindings[preset.id] = {
      agentId: preset.id,
      enabled: false,
      profileId: null,
      envOverrides: {},
      argsOverride: []
    }
  }
  return {
    version: 1,
    masterEnabled: true,
    profiles: [],
    bindings,
    overrides: [],
    customAgents: []
  }
}

export function getRelayAgentLabel(agentId: string): string {
  return BUILTIN_RELAY_AGENT_PRESETS.find((item) => item.id === agentId)?.label ?? agentId
}

export function normalizeThirdPartyRelayConfig(
  raw: ThirdPartyRelayConfig | undefined
): ThirdPartyRelayConfig {
  const base = raw ?? createDefaultThirdPartyRelayConfig()
  const legacyDeepseek = base.bindings?.deepseek
  if (legacyDeepseek && !base.bindings?.dsh?.enabled && !base.bindings?.dsh?.profileId) {
    const { deepseek: _removed, ...restBindings } = base.bindings
    return {
      ...base,
      bindings: { ...restBindings, dsh: { ...legacyDeepseek, agentId: 'dsh' } }
    }
  }
  return base
}
