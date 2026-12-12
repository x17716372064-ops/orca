import type { RelayProfile, ScopeRelayOverride } from './relay-types'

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

export function findMatchingOverride(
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

export function findEnabledProfiles(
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

export function normalizeModelToken(modelId: string): string {
  const trimmed = stripRelayModelPrefix(modelId).trim()
  if (trimmed.startsWith('orca-relay/')) {
    return trimmed.slice('orca-relay/'.length).toLowerCase()
  }
  return trimmed.toLowerCase()
}

export function profileHasModel(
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

export function buildIntendedOptionsWithoutRelayPrefix(options?: {
  model?: string
  effort?: string
}):
  | { intendedOptions: { model: string | undefined; effort: string | undefined } }
  | Record<string, never> {
  if (!options?.model && !options?.effort) {
    return {}
  }
  return {
    intendedOptions: {
      model: options.model ? stripRelayModelPrefix(options.model) : undefined,
      effort: options.effort
    }
  }
}

export function profileDeclaresAnyModels(
  profile: RelayProfile,
  modelOverride: string | undefined
): boolean {
  return Boolean(
    (profile.cachedModels && profile.cachedModels.length > 0) ||
    profile.defaultModel?.trim() ||
    modelOverride?.trim()
  )
}
