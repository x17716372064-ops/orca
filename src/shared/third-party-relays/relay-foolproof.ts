import type { RelayProfile, RelayProtocol } from './relay-types'

const RELAY_AUTO_FALLBACK_SUPPORTED_AGENTS = new Set([
  'claude',
  'claude-agent-teams',
  'codex',
  'gemini',
  'dsh',
  'opencode',
  'opencode2',
  'qwen-code',
  'kimi',
  'droid',
  'grok'
])

const EXPECTED_PROTOCOLS_BY_AGENT: Record<string, readonly RelayProtocol[]> = {
  claude: ['anthropic', 'custom'],
  'claude-agent-teams': ['anthropic', 'custom'],
  codex: ['openai', 'custom'],
  gemini: ['gemini', 'custom'],
  dsh: ['deepseek', 'openai', 'anthropic', 'custom'],
  opencode: ['openai', 'anthropic', 'custom'],
  opencode2: ['openai', 'anthropic', 'custom'],
  'qwen-code': ['openai', 'custom'],
  kimi: ['openai', 'anthropic', 'custom'],
  droid: ['anthropic', 'openai', 'custom'],
  grok: ['openai', 'custom'],
  antigravity: ['gemini']
}

export function isThirdPartyRelaySupported(agentId: string): boolean {
  return agentId !== 'antigravity' || EXPECTED_PROTOCOLS_BY_AGENT.antigravity.includes('gemini')
}

export function isRelayAutoFallbackSupported(agentId: string): boolean {
  return RELAY_AUTO_FALLBACK_SUPPORTED_AGENTS.has(agentId)
}

export function isProtocolCompatibleForAgent(agentId: string, protocol: RelayProtocol): boolean {
  const allowed = EXPECTED_PROTOCOLS_BY_AGENT[agentId]
  if (!allowed) {
    return true
  }
  return allowed.includes(protocol)
}

export function sortProfilesByCompatibility<T extends Pick<RelayProfile, 'protocol'>>(
  agentId: string,
  profiles: readonly T[]
): T[] {
  const compatible: T[] = []
  const incompatible: T[] = []
  for (const profile of profiles) {
    if (isProtocolCompatibleForAgent(agentId, profile.protocol)) {
      compatible.push(profile)
    } else {
      incompatible.push(profile)
    }
  }
  return [...compatible, ...incompatible]
}

export type RelayFoolproofWarning = {
  level: 'warning' | 'info'
  message: string
}

export function getRelayFoolproofWarnings(args: {
  agentId: string
  mode: 'global' | 'direct' | 'official-fallback' | 'relay'
  profile: Pick<RelayProfile, 'name' | 'protocol' | 'cachedModels'> | null
  hasKey: boolean | undefined
  fallbackModel?: string | null
}): RelayFoolproofWarning[] {
  const warnings: RelayFoolproofWarning[] = []
  if (args.mode === 'direct') {
    warnings.push({
      level: 'info',
      message: '已跳过内置中转，是否直连官方取决于代理原配置和其他插件。'
    })
    return warnings
  }
  if (args.mode !== 'official-fallback' && args.mode !== 'relay') {
    return warnings
  }
  if (!args.profile) {
    return warnings
  }
  if (!isProtocolCompatibleForAgent(args.agentId, args.profile.protocol)) {
    warnings.push({
      level: 'warning',
      message: `所选中转站「${args.profile.name}」协议（${args.profile.protocol}）与当前代理（${args.agentId}）不匹配，切过去可能报 400/404 错误（除非该站点支持多协议兼容）。`
    })
  }
  if (args.hasKey === false) {
    warnings.push({
      level: 'warning',
      message: `所选中转站「${args.profile.name}」尚未配置 API Key，触发切中转时将鉴权失败（401）。`
    })
  }
  if (args.mode === 'official-fallback' && args.fallbackModel?.trim()) {
    warnings.push({
      level: 'info',
      message: `已指定兜底模型「${args.fallbackModel.trim()}」：官方额度耗尽后将使用该模型替代官方模型续跑。`
    })
  }
  return warnings
}
