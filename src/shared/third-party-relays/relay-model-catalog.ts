import type {
  AgentSessionModelCatalogResult,
  AgentSessionOptionChoice
} from '../agent-session/agent-session-wire'
import type { AgentSessionModelOption } from '../agent-session/options/model-catalog/agent-session-model-option'
import { encodeRelayModelId, resolveRelayConfigForLaunch } from './relay-resolver'
import type { RelayProfile, ThirdPartyRelayConfig } from './relay-types'

const EFFORT_CHOICES_EXTENDED: readonly AgentSessionOptionChoice[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'Extra high' },
  { value: 'max', label: 'Max' }
]

const EFFORT_CHOICES_CODEX: readonly AgentSessionOptionChoice[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'Extra high' }
]

const EFFORT_CHOICES_STANDARD: readonly AgentSessionOptionChoice[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' }
]

function fallbackEffortsForAgent(agentId: string): {
  efforts: AgentSessionOptionChoice[]
  defaultEffort: string
} {
  if (agentId === 'claude' || agentId === 'claude-agent-teams' || agentId === 'dsh') {
    return { efforts: [...EFFORT_CHOICES_EXTENDED], defaultEffort: 'high' }
  }
  if (agentId === 'codex') {
    return { efforts: [...EFFORT_CHOICES_CODEX], defaultEffort: 'medium' }
  }
  return { efforts: [...EFFORT_CHOICES_STANDARD], defaultEffort: 'medium' }
}

function collectProfileModelIds(profile: RelayProfile, modelOverride?: string): string[] {
  const seen = new Set<string>()
  const ids: string[] = []
  const pushId = (raw: string | undefined): void => {
    const id = raw?.trim()
    if (!id || seen.has(id)) {
      return
    }
    seen.add(id)
    ids.push(id)
  }
  pushId(modelOverride)
  pushId(profile.defaultModel)
  for (const m of profile.cachedModels ?? []) {
    pushId(m)
  }
  return ids
}

export type RelayModelCatalogChoice = {
  encodedId: string
  rawModelId: string
  profileId: string
  profileName: string
  label: string
  isDefaultCandidate: boolean
}

export function buildRelayModelChoicesForAgent(
  relayConfig: ThirdPartyRelayConfig | undefined,
  target: { agentId: string; workspaceId?: string | null; projectId?: string | null }
): RelayModelCatalogChoice[] {
  const resolved = resolveRelayConfigForLaunch(relayConfig, target)
  const profiles =
    resolved.profiles && resolved.profiles.length > 0
      ? resolved.profiles
      : resolved.profile
        ? [resolved.profile]
        : []
  if (profiles.length === 0) {
    return []
  }

  const out: RelayModelCatalogChoice[] = []

  profiles.forEach((profile, index) => {
    const override = index === 0 ? resolved.modelOverride : undefined
    const preferred = (override || profile.defaultModel || '').trim()
    const modelIds = collectProfileModelIds(profile, override)
    for (const rawId of modelIds) {
      const encodedId =
        target.agentId === 'dsh'
          ? index === 0
            ? `orca-relay/${rawId}`
            : `orca-relay-${index + 1}/${rawId}`
          : encodeRelayModelId(profile.id, rawId)
      out.push({
        encodedId,
        rawModelId: rawId,
        profileId: profile.id,
        profileName: profile.name,
        label: `${rawId} · ${profile.name}`,
        isDefaultCandidate: index === 0 && Boolean(preferred && rawId === preferred)
      })
    }
  })

  return out
}

export function mergeThirdPartyRelayModelCatalog(
  catalog: AgentSessionModelCatalogResult | undefined,
  relayConfig: ThirdPartyRelayConfig | undefined,
  target: { agentId: string; workspaceId?: string | null; projectId?: string | null }
): AgentSessionModelCatalogResult | undefined {
  const resolved = resolveRelayConfigForLaunch(relayConfig, target)
  const relayItems = buildRelayModelChoicesForAgent(relayConfig, target)
  if (relayItems.length === 0) {
    return catalog
  }

  const existingModels: AgentSessionModelOption[] =
    catalog && catalog.origin !== 'unknown' ? catalog.models : []
  const templateModel = existingModels.find((item) => item.efforts.length > 0)
  const serviceTiersModel = existingModels.find((item) => Boolean(item.serviceTiers?.length))
  const supportsFastModeAny = existingModels.some((item) => item.supportsFastMode === true)
  const fallbackEffort = fallbackEffortsForAgent(target.agentId)
  const coexist =
    resolved.source === 'global' ||
    resolved.source === 'direct' ||
    Boolean(resolved.coexistWithOfficial)

  const relayOptions: AgentSessionModelOption[] = relayItems.map((entry) => {
    const matched = existingModels.find((item) => item.id === entry.rawModelId)
    const efforts =
      matched && matched.efforts.length > 0
        ? matched.efforts
        : templateModel
          ? templateModel.efforts
          : fallbackEffort.efforts
    const defaultEffort =
      matched?.defaultEffort ?? templateModel?.defaultEffort ?? fallbackEffort.defaultEffort
    const serviceTiers = matched
      ? matched.serviceTiers
      : (serviceTiersModel?.serviceTiers ??
        (target.agentId === 'codex' ? [{ value: 'fast', label: 'Fast' }] : undefined))
    const supportsFastMode = matched
      ? matched.supportsFastMode
      : supportsFastModeAny
        ? true
        : undefined

    return {
      id: entry.encodedId,
      label: entry.label,
      description: matched?.description ?? `中转站: ${entry.profileName}`,
      isDefault: !coexist && entry.isDefaultCandidate,
      defaultEffort,
      efforts,
      ...(matched?.chatEfforts ? { chatEfforts: matched.chatEfforts } : {}),
      ...(matched?.effortsKnown !== undefined ? { effortsKnown: matched.effortsKnown } : {}),
      ...(serviceTiers?.length ? { serviceTiers } : {}),
      ...(supportsFastMode !== undefined ? { supportsFastMode } : {}),
      ...(matched?.defaultFastMode !== undefined
        ? { defaultFastMode: matched.defaultFastMode }
        : {}),
      ...(matched?.supportsAutoMode !== undefined
        ? { supportsAutoMode: matched.supportsAutoMode }
        : {})
    }
  })

  const remainingExisting = coexist
    ? existingModels
    : existingModels.map((item) =>
        relayOptions.some((r) => r.isDefault) ? { ...item, isDefault: false } : item
      )

  const mergedModels = coexist
    ? [...remainingExisting, ...relayOptions]
    : [...relayOptions, ...remainingExisting]

  if (!coexist && !mergedModels.some((item) => item.isDefault) && mergedModels.length > 0) {
    mergedModels[0] = { ...mergedModels[0], isDefault: true }
  }

  if (!catalog || catalog.origin === 'unknown') {
    return {
      origin: 'probe',
      models: mergedModels,
      fetchedAt: resolved.profile?.updatedAt || Date.now(),
      listingNamesConfiguredModel: true
    }
  }

  return {
    ...catalog,
    models: mergedModels
  }
}
