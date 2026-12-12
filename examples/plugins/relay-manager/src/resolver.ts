import type {
  AgentBinding,
  RelayProfile,
  RelayStoreState,
  ResolvedConfig,
  ScopeOverride
} from './types'

function findMatchingOverride(
  overrides: readonly ScopeOverride[],
  scopeType: 'workspace' | 'project',
  scopeId: string | null | undefined,
  agentId: string
): ScopeOverride | undefined {
  if (!scopeId) {
    return undefined
  }
  const active = overrides.filter(
    (item) => item.enabled && item.scopeType === scopeType && item.scopeId === scopeId
  )
  return (
    active.find((item) => item.agentId === agentId) ?? active.find((item) => item.agentId === '*')
  )
}

function findEnabledProfile(
  profiles: readonly RelayProfile[],
  profileId: string | null
): RelayProfile | null {
  if (!profileId) {
    return null
  }
  const found = profiles.find((item) => item.id === profileId)
  if (!found || !found.enabled) {
    return null
  }
  return found
}

export function resolveEffectiveConfig(
  state: Pick<RelayStoreState, 'masterEnabled' | 'profiles' | 'bindings' | 'overrides'>,
  target: { agentId: string; workspaceId?: string | null; projectId?: string | null }
): ResolvedConfig {
  if (!state.masterEnabled) {
    return {
      source: 'paused',
      shouldInject: false,
      profile: null,
      envOverrides: {},
      argsOverride: [],
      reason: '全局中转总开关已暂停'
    }
  }

  const wsOverride = findMatchingOverride(
    state.overrides,
    'workspace',
    target.workspaceId,
    target.agentId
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
    const profile = findEnabledProfile(state.profiles, wsOverride.profileId)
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

  if (
    target.workspaceId &&
    !target.projectId &&
    state.overrides.some(
      (r) =>
        r.enabled &&
        r.scopeType === 'project' &&
        (r.agentId === '*' || r.agentId === target.agentId)
    )
  ) {
    return {
      source: 'unresolved',
      shouldInject: false,
      profile: null,
      envOverrides: {},
      argsOverride: [],
      reason: '未能确认工作区所属项目，已阻止启动。请刷新工作区后重试。'
    }
  }
  const projectOverride = findMatchingOverride(
    state.overrides,
    'project',
    target.projectId,
    target.agentId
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
    const profile = findEnabledProfile(state.profiles, projectOverride.profileId)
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

  const binding: AgentBinding | undefined = state.bindings[target.agentId]
  if (binding && binding.enabled) {
    const profile = findEnabledProfile(state.profiles, binding.profileId)
    if (profile) {
      return {
        source: 'global',
        shouldInject: true,
        profile,
        modelOverride: binding.modelOverride,
        envOverrides: binding.envOverrides ?? {},
        argsOverride: binding.argsOverride ?? [],
        reason: `命中全局代理配置（${target.agentId}）`
      }
    }
  }

  return {
    source: 'bypass',
    shouldInject: false,
    profile: null,
    envOverrides: {},
    argsOverride: [],
    reason: '未启用或未绑定中转站，沿用代理原配置'
  }
}
