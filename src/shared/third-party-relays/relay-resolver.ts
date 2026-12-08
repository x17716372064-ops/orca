import type {
  RelayProfile,
  ResolvedRelayConfig,
  ScopeRelayOverride,
  ThirdPartyRelayConfig
} from './relay-types'

const AGENT_RELAY_CANDIDATES: Record<string, readonly string[]> = {
  dsh: ['dsh', 'deepseek'],
  'claude-agent-teams': ['claude-agent-teams', 'claude'],
  opencode2: ['opencode2', 'opencode']
}

function getAgentCandidates(agentId: string): readonly string[] {
  return AGENT_RELAY_CANDIDATES[agentId] ?? [agentId]
}

function findMatchingOverride(
  overrides: readonly ScopeRelayOverride[],
  scopeType: 'workspace' | 'project',
  scopeId: string | null | undefined,
  candidates: readonly string[]
): ScopeRelayOverride | undefined {
  if (!scopeId) {
    return undefined
  }
  const active = overrides.filter(
    (o) => o.enabled && o.scopeType === scopeType && o.scopeId === scopeId
  )
  for (const candidate of candidates) {
    const matched = active.find((o) => o.agentId === candidate)
    if (matched) {
      return matched
    }
  }
  return active.find((o) => o.agentId === '*')
}

function findEnabledProfile(
  profiles: readonly RelayProfile[],
  profileId: string | null
): RelayProfile | null {
  if (!profileId) {
    return null
  }
  const found = profiles.find((p) => p.id === profileId)
  return found && found.enabled ? found : null
}

export function resolveRelayConfigForLaunch(
  config: ThirdPartyRelayConfig | undefined,
  target: { agentId: string; workspaceId?: string | null; projectId?: string | null }
): ResolvedRelayConfig {
  if (!config) {
    return {
      source: 'bypass',
      shouldInject: false,
      profile: null,
      envOverrides: {},
      argsOverride: [],
      reason: '未配置第三方中转'
    }
  }
  if (!config.masterEnabled) {
    return {
      source: 'paused',
      shouldInject: false,
      profile: null,
      envOverrides: {},
      argsOverride: [],
      reason: '全局中转总开关已暂停'
    }
  }

  const candidates = getAgentCandidates(target.agentId)
  const wsOverride = findMatchingOverride(
    config.overrides,
    'workspace',
    target.workspaceId,
    candidates
  )
  if (wsOverride) {
    if (wsOverride.mode === 'direct') {
      return {
        source: 'direct',
        shouldInject: false,
        profile: null,
        envOverrides: {},
        argsOverride: [],
        reason: `命中工作区覆盖（${wsOverride.scopeLabel}）：强制直连官方`
      }
    }
    const profile = findEnabledProfile(config.profiles, wsOverride.profileId)
    if (profile) {
      return {
        source: 'workspace',
        shouldInject: true,
        profile,
        modelOverride: wsOverride.modelOverride,
        envOverrides: wsOverride.envOverrides ?? {},
        argsOverride: wsOverride.argsOverride ?? [],
        reason: `命中工作区覆盖（${wsOverride.scopeLabel}）`
      }
    }
  }

  const projectOverride = findMatchingOverride(
    config.overrides,
    'project',
    target.projectId,
    candidates
  )
  if (projectOverride) {
    if (projectOverride.mode === 'direct') {
      return {
        source: 'direct',
        shouldInject: false,
        profile: null,
        envOverrides: {},
        argsOverride: [],
        reason: `命中项目覆盖（${projectOverride.scopeLabel}）：强制直连官方`
      }
    }
    const profile = findEnabledProfile(config.profiles, projectOverride.profileId)
    if (profile) {
      return {
        source: 'project',
        shouldInject: true,
        profile,
        modelOverride: projectOverride.modelOverride,
        envOverrides: projectOverride.envOverrides ?? {},
        argsOverride: projectOverride.argsOverride ?? [],
        reason: `命中项目覆盖（${projectOverride.scopeLabel}）`
      }
    }
  }

  for (const candidate of candidates) {
    const binding = config.bindings[candidate]
    if (binding?.enabled) {
      const profile = findEnabledProfile(config.profiles, binding.profileId)
      if (profile) {
        return {
          source: 'global',
          shouldInject: true,
          profile,
          modelOverride: binding.modelOverride,
          envOverrides: binding.envOverrides ?? {},
          argsOverride: binding.argsOverride ?? [],
          reason: `命中全局代理配置（${candidate}）`
        }
      }
    }
  }

  return {
    source: 'bypass',
    shouldInject: false,
    profile: null,
    envOverrides: {},
    argsOverride: [],
    reason: '未启用中转，按默认直连启动'
  }
}
