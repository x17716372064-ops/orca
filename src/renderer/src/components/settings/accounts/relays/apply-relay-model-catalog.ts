import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { AgentSessionModelCatalogResult } from '../../../../../../shared/agent-session/agent-session-wire'
import type {
  SessionOptionDescriptor,
  SessionOptionSelectChoice,
  SessionOptionValue
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  buildRelayModelChoicesForAgent,
  mergeThirdPartyRelayModelCatalog
} from '../../../../../../shared/third-party-relays/relay-model-catalog'
import {
  encodeRelayModelId,
  getBindingProfileIds,
  parseRelayModelId,
  resolveRelayConfigForLaunch
} from '../../../../../../shared/third-party-relays/relay-resolver'
import type { ThirdPartyRelayConfig } from '../../../../../../shared/third-party-relays/relay-types'
import { translate } from '@/i18n/i18n'

export function pruneStaleRelayLaunchChoices(
  launchChoices: Record<string, { model?: string; effort?: string }> | undefined,
  nextConfig: ThirdPartyRelayConfig
): Record<string, { model?: string; effort?: string }> | undefined {
  if (!launchChoices) {
    return undefined
  }
  let changed = false
  const next: Record<string, { model?: string; effort?: string }> = { ...launchChoices }
  for (const [agentId, entry] of Object.entries(launchChoices)) {
    const parsed = entry?.model ? parseRelayModelId(entry.model) : null
    if (!parsed) {
      continue
    }
    const binding = nextConfig.bindings[agentId]
    const boundIds = binding ? getBindingProfileIds(binding) : []
    const stillValid =
      nextConfig.masterEnabled &&
      Boolean(binding?.enabled) &&
      boundIds.includes(parsed.profileId) &&
      nextConfig.profiles.some((p) => p.id === parsed.profileId && p.enabled)
    if (!stillValid) {
      changed = true
      const { model: _removed, ...rest } = entry
      next[agentId] = rest
    }
  }
  return changed ? next : undefined
}

export function removeRelayProfileFromConfig(
  config: ThirdPartyRelayConfig,
  profileId: string
): ThirdPartyRelayConfig {
  const profiles = config.profiles.filter((p) => p.id !== profileId)
  const bindings: ThirdPartyRelayConfig['bindings'] = {}
  for (const [aid, binding] of Object.entries(config.bindings)) {
    const nextIds = getBindingProfileIds(binding).filter((id) => id !== profileId)
    bindings[aid] = {
      ...binding,
      profileIds: nextIds,
      profileId: nextIds[0] ?? null,
      enabled: nextIds.length > 0
    }
  }
  const overrides = config.overrides.filter((o) => o.profileId !== profileId)
  return { ...config, profiles, bindings, overrides }
}

function resolveProjectId(workspaceId?: string | null): string | null {
  const state = useAppStore.getState()
  const sepIndex = workspaceId ? workspaceId.indexOf('::') : -1
  const candidateRepoId = sepIndex > 0 && workspaceId ? workspaceId.slice(0, sepIndex) : null
  return candidateRepoId && state.repos.some((repo) => repo.id === candidateRepoId)
    ? candidateRepoId
    : null
}

export function withThirdPartyRelayModels(
  catalog: AgentSessionModelCatalogResult | undefined,
  agentId: string,
  workspaceId?: string | null
): AgentSessionModelCatalogResult | undefined {
  const relayConfig = useAppStore.getState().settings?.thirdPartyRelays
  if (!relayConfig) {
    return catalog
  }
  return mergeThirdPartyRelayModelCatalog(catalog, relayConfig, {
    agentId,
    workspaceId: workspaceId ?? null,
    projectId: resolveProjectId(workspaceId)
  })
}

export function withThirdPartyRelaySessionChoices(
  choices: readonly SessionOptionSelectChoice[],
  agentId: string | undefined,
  workspaceId: string | null | undefined,
  relayConfig: ThirdPartyRelayConfig | undefined
): SessionOptionSelectChoice[] {
  if (!agentId || !relayConfig) {
    return [...choices]
  }
  const target = {
    agentId,
    workspaceId: workspaceId ?? null,
    projectId: resolveProjectId(workspaceId)
  }
  const resolved = resolveRelayConfigForLaunch(relayConfig, target)
  const relayItems = buildRelayModelChoicesForAgent(relayConfig, target)
  if (relayItems.length === 0) {
    return [...choices]
  }

  const existingIds = new Set(choices.map((c) => c.value))
  const sanitizedChoices = choices.map((c) => {
    const parsed = parseRelayModelId(c.value) ?? parseRelayModelId(c.label)
    if (!parsed) {
      return c
    }
    const profileName = relayConfig.profiles.find((p) => p.id === parsed.profileId)?.name
    return { ...c, label: profileName ? `${parsed.modelId} · ${profileName}` : parsed.modelId }
  })
  const relayChoices: SessionOptionSelectChoice[] = relayItems
    .filter((entry) => !existingIds.has(entry.encodedId))
    .map((entry) => ({
      value: entry.encodedId,
      label: entry.label,
      description: translate(
        'auto.components.settings.accounts.relays.apply.relay.model.catalog.b10a7e2c85',
        '中转站: {{value0}}',
        { value0: entry.profileName }
      )
    }))

  return resolved.coexistWithOfficial
    ? [...sanitizedChoices, ...relayChoices]
    : [...relayChoices, ...sanitizedChoices]
}

export function deriveRelayAgentIds(config: ThirdPartyRelayConfig): string[] {
  const seen = new Set<string>([
    'claude',
    'codex',
    'gemini',
    'dsh',
    'antigravity',
    'opencode',
    'qwen-code',
    'kimi',
    'droid',
    'grok'
  ])
  const result = Array.from(seen)
  for (const id of config.customAgents ?? []) {
    if (!seen.has(id)) {
      seen.add(id)
      result.push(id)
    }
  }
  for (const id of Object.keys(config.bindings ?? {})) {
    if (id !== 'deepseek' && !seen.has(id)) {
      seen.add(id)
      result.push(id)
    }
  }
  return result
}

export function withMergedRelayDescriptor(
  model: SessionOptionDescriptor,
  relayContext: { agent: string; worktree?: string | null } | undefined,
  thirdPartyRelays: ThirdPartyRelayConfig | undefined
): SessionOptionDescriptor {
  if (model.kind.type !== 'select') {
    return model
  }
  return {
    ...model,
    kind: {
      ...model.kind,
      choices: withThirdPartyRelaySessionChoices(
        model.kind.choices,
        relayContext?.agent,
        relayContext?.worktree,
        thirdPartyRelays
      )
    }
  }
}

export function useRelaySessionModelChoices(
  model: SessionOptionDescriptor,
  relayContext: { sessionId?: string; agent: string; worktree?: string | null } | undefined,
  onSetOption: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
) {
  const thirdPartyRelays = useAppStoreKey('settings', (s) => s?.thirdPartyRelays)
  const [pickedRelayModel, setPickedRelayModel] = useState<string | null>(null)
  useEffect(() => {
    const sessionId = relayContext?.sessionId
    const getRoute = window.api?.thirdPartyRelays?.getSessionRoute
    if (!sessionId || !getRoute) {
      return
    }
    let cancelled = false
    void getRoute(sessionId).then((route) => {
      if (!cancelled && route?.profileId && route.modelId) {
        setPickedRelayModel(encodeRelayModelId(route.profileId, route.modelId))
      }
    })
    return () => {
      cancelled = true
    }
  }, [relayContext?.sessionId])

  const choices = useMemo(
    () =>
      model.kind.type === 'select'
        ? withThirdPartyRelaySessionChoices(
            model.kind.choices,
            relayContext?.agent,
            relayContext?.worktree,
            thirdPartyRelays
          )
        : [],
    [model.kind, relayContext?.agent, relayContext?.worktree, thirdPartyRelays]
  )
  const currentValue = useMemo(() => {
    const raw =
      model.fallbackModel ?? (model.kind.type === 'select' ? model.kind.currentValue : undefined)
    if (pickedRelayModel && choices.some((c) => c.value === pickedRelayModel)) {
      return pickedRelayModel
    }
    return raw
  }, [model.fallbackModel, model.kind, pickedRelayModel, choices])

  const selectModel = (value: string) => {
    const parsed = parseRelayModelId(value)
    setPickedRelayModel(parsed ? value : null)
    if (relayContext?.sessionId && window.api?.thirdPartyRelays?.setSessionRoute) {
      void window.api.thirdPartyRelays.setSessionRoute({
        sessionId: relayContext.sessionId,
        profileId: parsed ? parsed.profileId : null,
        modelId: parsed ? parsed.modelId : value
      })
    }
    onSetOption(model, parsed ? parsed.modelId : value)
  }

  return { choices, currentValue, selectModel }
}

async function saveCurrentModels(
  change: (current: ThirdPartyRelayConfig) => ThirdPartyRelayConfig | null
) {
  const store = useAppStore.getState()
  const latest = store.settings?.thirdPartyRelays
  const next = latest && change(latest)
  if (next) {
    await store.updateSettingsOrThrow({ thirdPartyRelays: next })
  }
}

export async function autoFetchRelayProfileModels(
  profileId: string,
  saveConfig = saveCurrentModels
): Promise<string | null> {
  const config = useAppStore.getState().settings?.thirdPartyRelays
  const target = config?.profiles.find((p) => p.id === profileId)
  if (!config || !target) {
    return null
  }
  const res = await window.api.thirdPartyRelays.fetchModels({
    profileId: target.id,
    protocol: target.protocol,
    baseUrl: target.baseUrl,
    authMode: target.authMode
  })
  if (!res.ok || res.models.length === 0) {
    return null
  }
  let applied = false
  await saveConfig((latest) => {
    const current = latest.profiles.find((p) => p.id === profileId)
    if (
      !current ||
      current.updatedAt !== target.updatedAt ||
      current.baseUrl !== target.baseUrl ||
      current.protocol !== target.protocol ||
      current.authMode !== target.authMode
    ) {
      return null
    }
    const profiles = latest.profiles.map((p) =>
      p.id === profileId
        ? {
            ...p,
            cachedModels: res.models,
            updatedAt: Date.now(),
            lastTest: {
              ok: true,
              status: res.status,
              message: res.message,
              latencyMs: res.latencyMs,
              testedAt: Date.now()
            }
          }
        : p
    )
    applied = true
    return { ...latest, profiles }
  })
  if (!applied) {
    return null
  }
  return `已自动同步「${target.name}」的 ${res.models.length} 个模型`
}
