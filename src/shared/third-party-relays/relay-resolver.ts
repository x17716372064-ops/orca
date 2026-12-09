import type {
  RelayProfile,
  ResolvedRelayConfig,
  ScopeRelayOverride,
  ThirdPartyRelayConfig
} from './relay-types'

export const RELAY_MODEL_PREFIX = 'orca-relay:'

export function encodeRelayModelId(profileId: string, modelId: string): string {
  return `${RELAY_MODEL_PREFIX}${profileId}:${modelId.trim()}`
}

export function parseRelayModelId(value: string): { profileId: string; modelId: string } | null {
  const trimmed = value.trim()
  if (!trimmed.startsWith(RELAY_MODEL_PREFIX)) {
    return null
  }
  const rest = trimmed.slice(RELAY_MODEL_PREFIX.length)
  const sep = rest.indexOf(':')
  if (sep <= 0) {
    return null
  }
  const profileId = rest.slice(0, sep).trim()
  const modelId = rest.slice(sep + 1).trim()
  return profileId && modelId ? { profileId, modelId } : null
}

export function stripRelayModelPrefix(value: string): string {
  return parseRelayModelId(value)?.modelId ?? value
}

export function getBindingProfileIds(entry: {
  profileId?: string | null
  profileIds?: readonly string[]
}): string[] {
  if (Array.isArray(entry.profileIds)) {
    return Array.from(new Set(entry.profileIds.filter((id) => typeof id === 'string' && id.trim())))
  }
  if (entry.profileId && entry.profileId.trim()) {
    return [entry.profileId.trim()]
  }
  return []
}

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

function findEnabledProfiles(
  allProfiles: readonly RelayProfile[],
  entry: { profileId?: string | null; profileIds?: readonly string[] }
): RelayProfile[] {
  const ids = getBindingProfileIds(entry)
  const result: RelayProfile[] = []
  for (const id of ids) {
    const found = allProfiles.find((p) => p.id === id && p.enabled)
    if (found) {
      result.push(found)
    }
  }
  return result
}

function normalizeModelToken(modelId: string): string {
  const trimmed = stripRelayModelPrefix(modelId).trim()
  if (trimmed.startsWith('orca-relay/')) {
    return trimmed.slice('orca-relay/'.length).toLowerCase()
  }
  return trimmed.toLowerCase()
}

function profileHasModel(
  profile: RelayProfile,
  modelOverride: string | undefined,
  normTarget: string
): boolean {
  for (const model of profile.cachedModels ?? []) {
    if (normalizeModelToken(model) === normTarget) {
      return true
    }
  }
  if (profile.defaultModel?.trim() && normalizeModelToken(profile.defaultModel) === normTarget) {
    return true
  }
  if (modelOverride?.trim() && normalizeModelToken(modelOverride) === normTarget) {
    return true
  }
  return false
}

function profileDeclaresAnyModels(
  profile: RelayProfile,
  modelOverride: string | undefined
): boolean {
  return Boolean(
    (profile.cachedModels && profile.cachedModels.length > 0) ||
    profile.defaultModel?.trim() ||
    modelOverride?.trim()
  )
}

function buildMatchedResolution(
  source: 'workspace' | 'project' | 'global',
  profiles: RelayProfile[],
  entry: {
    modelOverride?: string
    coexistWithOfficial?: boolean
    envOverrides?: Record<string, string>
    argsOverride?: string[]
  },
  selectedModel: string | null | undefined,
  reason: string
): ResolvedRelayConfig {
  const parsed = selectedModel ? parseRelayModelId(selectedModel) : null
  if (parsed) {
    const exactProfile = profiles.find((p) => p.id === parsed.profileId) ?? profiles[0]
    return {
      source,
      shouldInject: true,
      profile: exactProfile,
      profiles,
      coexistWithOfficial: Boolean(entry.coexistWithOfficial),
      modelOverride: parsed.modelId,
      envOverrides: entry.envOverrides ?? {},
      argsOverride: entry.argsOverride ?? [],
      reason
    }
  }

  const picked = selectedModel?.trim()
  if (picked) {
    const normPicked = normalizeModelToken(picked)
    const matchingProfile = profiles.find((p) =>
      profileHasModel(p, entry.modelOverride, normPicked)
    )
    if (matchingProfile) {
      return {
        source,
        shouldInject: true,
        profile: matchingProfile,
        profiles,
        coexistWithOfficial: Boolean(entry.coexistWithOfficial),
        modelOverride: picked,
        envOverrides: entry.envOverrides ?? {},
        argsOverride: entry.argsOverride ?? [],
        reason
      }
    }
    if (
      entry.coexistWithOfficial &&
      profiles.some((p) => profileDeclaresAnyModels(p, entry.modelOverride))
    ) {
      return {
        source: 'direct',
        shouldInject: false,
        profile: null,
        profiles,
        coexistWithOfficial: true,
        envOverrides: {},
        argsOverride: [],
        reason: '共存模式：所选为官方模型，直连官方'
      }
    }
  }

  return {
    source,
    shouldInject: true,
    profile: profiles[0],
    profiles,
    coexistWithOfficial: Boolean(entry.coexistWithOfficial),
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
    const profiles = findEnabledProfiles(config.profiles, wsOverride)
    if (profiles.length > 0) {
      return buildMatchedResolution(
        'workspace',
        profiles,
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
    const profiles = findEnabledProfiles(config.profiles, projectOverride)
    if (profiles.length > 0) {
      return buildMatchedResolution(
        'project',
        profiles,
        projectOverride,
        target.selectedModel,
        `命中项目覆盖（${projectOverride.scopeLabel}）`
      )
    }
  }

  for (const candidate of candidates) {
    const binding = config.bindings[candidate]
    if (binding?.enabled) {
      const profiles = findEnabledProfiles(config.profiles, binding)
      if (profiles.length > 0) {
        return buildMatchedResolution(
          'global',
          profiles,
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
