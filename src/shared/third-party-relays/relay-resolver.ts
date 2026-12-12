import type {
  RelayEffortLevel,
  RelayFastMode,
  RelayProfile,
  ResolvedRelayConfig,
  ThirdPartyRelayConfig
} from './relay-types'
import {
  encodeRelayModelId,
  findEnabledProfiles,
  findMatchingOverride,
  getBindingProfileIds,
  normalizeModelToken,
  parseRelayModelId,
  profileDeclaresAnyModels,
  profileHasModel,
  RELAY_MODEL_PREFIX,
  stripRelayModelPrefix
} from './relay-resolution'
import { isProtocolCompatibleForAgent, isRelayAutoFallbackSupported } from './relay-foolproof'

export {
  encodeRelayModelId,
  getBindingProfileIds,
  parseRelayModelId,
  RELAY_MODEL_PREFIX,
  stripRelayModelPrefix
}

const AGENT_RELAY_CANDIDATES: Record<string, readonly string[]> = {
  dsh: ['dsh', 'deepseek'],
  'claude-agent-teams': ['claude-agent-teams', 'claude'],
  opencode2: ['opencode2', 'opencode']
}

function getAgentCandidates(agentId: string): readonly string[] {
  return AGENT_RELAY_CANDIDATES[agentId] ?? [agentId]
}

function buildMatchedResolution(
  source: 'workspace' | 'project' | 'global',
  profiles: RelayProfile[],
  entry: {
    modelOverride?: string
    coexistWithOfficial?: boolean
    autoFallbackToRelay?: boolean
    fallbackProfileId?: string | null
    fallbackModel?: string | null
    fallbackEffort?: RelayEffortLevel | null
    fallbackFastMode?: RelayFastMode | null
    envOverrides?: Record<string, string>
    argsOverride?: string[]
  },
  selectedModel: string | null | undefined,
  reason: string,
  agentId: string
): ResolvedRelayConfig {
  const autoFallbackToRelay =
    isRelayAutoFallbackSupported(agentId) && Boolean(entry.autoFallbackToRelay)
  const fallbackProfileId =
    entry.fallbackProfileId && profiles.some((p) => p.id === entry.fallbackProfileId)
      ? entry.fallbackProfileId
      : (profiles[0]?.id ?? null)
  const fallbackModel = entry.fallbackModel?.trim() || null
  const fallbackEffort = entry.fallbackEffort ?? null
  const fallbackFastMode = entry.fallbackFastMode ?? null

  const parsed = selectedModel ? parseRelayModelId(selectedModel) : null
  if (parsed) {
    const exactProfile = profiles.find((p) => p.id === parsed.profileId) ?? profiles[0]
    return {
      source,
      shouldInject: true,
      profile: exactProfile,
      profiles,
      coexistWithOfficial: Boolean(entry.coexistWithOfficial),
      autoFallbackToRelay,
      fallbackProfileId,
      fallbackModel,
      fallbackEffort,
      fallbackFastMode,
      modelOverride: parsed.modelId,
      envOverrides: entry.envOverrides ?? {},
      argsOverride: entry.argsOverride ?? [],
      reason
    }
  }

  if (autoFallbackToRelay) {
    return {
      source,
      shouldInject: false,
      profile: null,
      profiles,
      coexistWithOfficial: Boolean(entry.coexistWithOfficial),
      autoFallbackToRelay: true,
      fallbackProfileId,
      fallbackModel,
      fallbackEffort,
      fallbackFastMode,
      envOverrides: {},
      argsOverride: [],
      reason: '官方优先模式：默认直连官方，额度耗尽后自动切中转'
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
        autoFallbackToRelay,
        fallbackProfileId,
        fallbackModel,
        fallbackEffort,
        fallbackFastMode,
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
        autoFallbackToRelay,
        fallbackProfileId,
        fallbackModel,
        fallbackEffort,
        fallbackFastMode,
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
    autoFallbackToRelay,
    fallbackProfileId,
    fallbackModel,
    fallbackEffort,
    fallbackFastMode,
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
        reason: `工作区（${wsOverride.scopeLabel}）沿用代理原配置`
      }
    }
    const profiles = findEnabledProfiles(config.profiles, wsOverride).filter((profile) =>
      isProtocolCompatibleForAgent(target.agentId, profile.protocol)
    )
    if (profiles.length > 0) {
      return buildMatchedResolution(
        'workspace',
        profiles,
        wsOverride,
        target.selectedModel,
        `命中工作区覆盖（${wsOverride.scopeLabel}）`,
        target.agentId
      )
    }
  }

  if (
    target.workspaceId &&
    !target.projectId &&
    config.overrides.some(
      (r) =>
        r.enabled &&
        r.scopeType === 'project' &&
        (r.agentId === '*' || candidates.includes(r.agentId))
    )
  ) {
    return {
      source: 'bypass',
      shouldInject: false,
      profile: null,
      envOverrides: {},
      argsOverride: [],
      reason: '无法确认工作区所属项目，跳过全局中转'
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
        reason: `项目（${projectOverride.scopeLabel}）沿用代理原配置`
      }
    }
    const profiles = findEnabledProfiles(config.profiles, projectOverride).filter((profile) =>
      isProtocolCompatibleForAgent(target.agentId, profile.protocol)
    )
    if (profiles.length > 0) {
      return buildMatchedResolution(
        'project',
        profiles,
        projectOverride,
        target.selectedModel,
        `命中项目覆盖（${projectOverride.scopeLabel}）`,
        target.agentId
      )
    }
  }

  for (const candidate of candidates) {
    const binding = config.bindings[candidate]
    if (binding?.enabled) {
      const profiles = findEnabledProfiles(config.profiles, binding).filter((profile) =>
        isProtocolCompatibleForAgent(target.agentId, profile.protocol)
      )
      if (profiles.length > 0) {
        return buildMatchedResolution(
          'global',
          profiles,
          binding,
          target.selectedModel,
          `命中全局代理配置（${candidate}）`,
          target.agentId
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
    reason: '未启用中转，沿用代理原配置'
  }
}
