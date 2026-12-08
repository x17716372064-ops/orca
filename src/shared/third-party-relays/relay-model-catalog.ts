import type { AgentSessionModelCatalogResult } from '../agent-session/agent-session-wire'
import type { AgentSessionModelOption } from '../agent-session/options/model-catalog/agent-session-model-option'
import { resolveRelayConfigForLaunch } from './relay-env-builder'
import type { ThirdPartyRelayConfig } from './relay-types'

export function mergeThirdPartyRelayModelCatalog(
  catalog: AgentSessionModelCatalogResult | undefined,
  relayConfig: ThirdPartyRelayConfig | undefined,
  target: { agentId: string; workspaceId?: string | null; projectId?: string | null }
): AgentSessionModelCatalogResult | undefined {
  const resolved = resolveRelayConfigForLaunch(relayConfig, target)
  if (!resolved.shouldInject || !resolved.profile) {
    return catalog
  }

  const profile = resolved.profile
  const preferredDefault =
    (resolved.modelOverride || profile.defaultModel || '').trim() || undefined

  const relayModelIds: string[] = []
  const seenRelay = new Set<string>()
  const pushId = (raw: string | undefined): void => {
    const id = raw?.trim()
    if (!id || seenRelay.has(id)) {
      return
    }
    seenRelay.add(id)
    relayModelIds.push(id)
  }

  pushId(resolved.modelOverride)
  pushId(profile.defaultModel)
  for (const m of profile.cachedModels ?? []) {
    pushId(m)
  }

  if (relayModelIds.length === 0) {
    return catalog
  }

  const existingModels: AgentSessionModelOption[] =
    catalog && catalog.origin !== 'unknown' ? catalog.models : []

  const relayOptions: AgentSessionModelOption[] = relayModelIds.map((id) => {
    const matched = existingModels.find((item) => item.id === id)
    return {
      id,
      label: `${id} · ${profile.name}`,
      description: matched?.description ?? `中转站: ${profile.name}`,
      isDefault: preferredDefault ? id === preferredDefault : false,
      efforts: matched?.efforts ?? [],
      ...(matched?.chatEfforts ? { chatEfforts: matched.chatEfforts } : {})
    }
  })

  const remainingExisting = existingModels
    .filter((item) => !seenRelay.has(item.id))
    .map((item) => (preferredDefault ? { ...item, isDefault: false } : item))

  const mergedModels = [...relayOptions, ...remainingExisting]
  if (preferredDefault && !mergedModels.some((item) => item.isDefault) && mergedModels.length > 0) {
    mergedModels[0] = { ...mergedModels[0], isDefault: true }
  }

  if (!catalog || catalog.origin === 'unknown') {
    return {
      origin: 'probe',
      models: mergedModels,
      fetchedAt: profile.updatedAt || Date.now(),
      ...(preferredDefault ? { listingNamesConfiguredModel: true } : {})
    }
  }

  return {
    ...catalog,
    models: mergedModels,
    ...(preferredDefault ? { listingNamesConfiguredModel: true } : {})
  }
}
