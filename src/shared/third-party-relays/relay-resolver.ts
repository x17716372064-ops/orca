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

function normalizeModelToken(modelId: string): string {
  const trimmed = modelId.trim()
  if (trimmed.startsWith('orca-relay/')) {
    return trimmed.slice('orca-relay/'.length).toLowerCase()
  }
  return trimmed.toLowerCase()
}

function shouldBypassForCoexistMode(
  profile: RelayProfile,
  modelOverride: string | undefined,
  coexistWithOfficial: boolean | undefined,
  selectedModel: string | null | undefined
): boolean {
  if (!coexistWithOfficial) {
    return false
  }
  const picked = selectedModel?.trim()
  if (!picked) {
    return false
  }
  const relayModels = new Set<string>()
  for (const model of profile.cachedModels ?? []) {
    const norm = normalizeModelToken(model)
    if (norm) {
      relayModels.add(norm)
    }
  }
  if (profile.defaultModel?.trim()) {
    relayModels.add(normalizeModelToken(profile.defaultModel))
  }
  if (modelOverride?.trim()) {
    relayModels.add(normalizeModelToken(modelOverride))
  }
  if (relayModels.size === 0) {
    return false
  }
  return !relayModels.has(normalizeModelToken(picked))
}

function buildMatchedResolution(
  source: 'workspace' | 'project' | 'global',
  profile: RelayProfile,
  entry: {
    modelOverride?: string
    coexistWithOfficial?: boolean
    envOverrides?: Record<string, string>
    argsOverride?: string[]
  },
  selectedModel: string | null | undefined,
  reason: string
): ResolvedRelayConfig {
  if (
    shouldBypassForCoexistMode(
      profile,
      entry.modelOverride,
      entry.coexistWithOfficial,
      selectedModel
    )
  ) {
    return {
      source: 'direct',
      shouldInject: false,
      profile: null,
      envOverrides: {},
      argsOverride: [],
      reason: '共存模式：所选为官方模型，直连官方'
    }
  }
  return {
    source,
    shouldInject: true,
    profile,
    modelOverride: entry.modelOverride,
    envOverrides: entry.envOverrides ?? {},
    argsOverride: entry.argsOverride ?? [],
    reason
  }
}

export function resolveRelayConfigForLaunch(
  config: ThirdPartyRelayConfig | undefined,
  target: {
    agentId: string
    workspaceId?: string | null
    projectId?: string | null
    selectedModel?: string | null
  }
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
      return buildMatchedResolution(
        'workspace',
        profile,
        wsOverride,
        target.selectedModel,
        `命中工作区覆盖（${wsOverride.scopeLabel}）`
      )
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
      return buildMatchedResolution(
        'project',
        profile,
        projectOverride,
        target.selectedModel,
        `命中项目覆盖（${projectOverride.scopeLabel}）`
      )
    }
  }

  for (const candidate of candidates) {
    const binding = config.bindings[candidate]
    if (binding?.enabled) {
      const profile = findEnabledProfile(config.profiles, binding.profileId)
      if (profile) {
        return buildMatchedResolution(
          'global',
          profile,
          binding,
          target.selectedModel,
          `命中全局代理配置（${candidate}）`
        )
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
