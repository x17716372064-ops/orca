import type { OrcaWorkerApi } from 'orca/worker'
import { buildMaskedPreview, normalizeBaseUrl, resolveEffectiveConfig } from './env-builder'
import { probeRelayModels, testRelayConnection } from './relay-client'
import { deleteProfileSecret, getProfileSecret, loadState, setProfileSecret } from './store'
import { checkRules, exportConfig, parseConfig } from './config'
import type { PluginRequestInput, PluginRequestOutput, PluginRequests } from 'orca/host'
import type { RelayProfile, RelayStoreState } from './types'
import {
  newId,
  toJsonSafe,
  buildSnapshot,
  updateStatusBar,
  commitState,
  resolveProbeApiKey,
  isKnownAgent
} from './worker-state'

import { registerLaunch } from './launch'
export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  const initialState = await loadState(orca.storage)
  await updateStatusBar(orca, initialState)

  let pending = Promise.resolve()
  function serial<T>(action: () => Promise<T>) {
    const result = pending.then(action)
    pending = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }
  function write<K extends keyof PluginRequests>(
    name: K,
    action: (input: PluginRequestInput<K>) => Promise<PluginRequestOutput<K>>
  ) {
    orca.panels.handle<K>(name, (input) => serial(() => action(input)))
  }

  const resolveProjectIdForWorkspace = registerLaunch(orca, serial)
  orca.panels.handle('state.get', async () => {
    await pending
    const state = await loadState(orca.storage)
    return buildSnapshot(orca, state)
  })

  write('master.toggle', async ({ enabled }) => {
    const state = await loadState(orca.storage)
    return commitState(orca, { ...state, masterEnabled: Boolean(enabled) })
  })

  write('profile.save', async (input) => {
    const state = await loadState(orca.storage)
    const id = input.id?.trim() || newId('relay')
    const existing = state.profiles.find((p) => p.id === id)
    const url = new URL(input.baseUrl)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error('请使用不含用户信息、查询参数和片段的 HTTP(S) 地址')
    }
    const unchanged =
      existing &&
      existing.baseUrl === normalizeBaseUrl(input.baseUrl) &&
      existing.protocol === input.protocol &&
      existing.authMode === input.authMode &&
      existing.apiKeyEnvName === (input.apiKeyEnvName?.trim() || undefined) &&
      !input.apiKey &&
      !input.clearApiKey
    const nextProfile: RelayProfile = {
      id,
      name: input.name.trim() || '未命名中转站',
      protocol: input.protocol,
      baseUrl: normalizeBaseUrl(input.baseUrl),
      authMode: input.authMode,
      apiKeyEnvName: input.apiKeyEnvName?.trim() || undefined,
      defaultModel: input.defaultModel?.trim() || undefined,
      extraEnv: input.extraEnv ?? {},
      extraArgs: input.extraArgs ?? [],
      enabled: Boolean(input.enabled),
      cachedModels: input.probe ? input.probe.models : unchanged ? existing.cachedModels : [],
      lastTest: input.probe?.test ?? (unchanged ? existing.lastTest : undefined),
      updatedAt: Date.now()
    }

    if (
      existing &&
      (existing.baseUrl !== nextProfile.baseUrl || existing.protocol !== input.protocol) &&
      !input.clearApiKey &&
      !input.apiKey?.trim() &&
      (await getProfileSecret(orca.secrets, id))
    ) {
      throw new Error('站点地址或协议已改变，请重新填写或清空密钥')
    }
    if (input.clearApiKey) {
      await deleteProfileSecret(orca.secrets, id)
    } else if (input.apiKey && input.apiKey.trim()) {
      await setProfileSecret(orca.secrets, id, input.apiKey.trim())
    }

    const profiles = existing
      ? state.profiles.map((p) => (p.id === id ? nextProfile : p))
      : [...state.profiles, nextProfile]

    return commitState(orca, { ...state, profiles })
  })

  write('profile.delete', async ({ id }) => {
    const state = await loadState(orca.storage)
    await deleteProfileSecret(orca.secrets, id)

    const profiles = state.profiles.filter((p) => p.id !== id)
    const bindings: RelayStoreState['bindings'] = {}
    for (const [agentId, binding] of Object.entries(state.bindings)) {
      bindings[agentId] =
        binding.profileId === id ? { ...binding, profileId: null, enabled: false } : binding
    }
    const overrides = state.overrides.filter((o) => o.profileId !== id)

    return commitState(orca, { ...state, profiles, bindings, overrides })
  })

  orca.panels.handle('profile.test', async (input) => {
    const apiKey = await resolveProbeApiKey(orca, input)
    const result = await testRelayConnection({
      protocol: input.protocol,
      baseUrl: input.baseUrl,
      authMode: input.authMode,
      apiKey
    })

    return toJsonSafe(result)
  })

  orca.panels.handle('profile.fetchModels', async (input) => {
    const apiKey = await resolveProbeApiKey(orca, input)
    const result = await probeRelayModels({
      protocol: input.protocol,
      baseUrl: input.baseUrl,
      authMode: input.authMode,
      apiKey
    })

    return toJsonSafe(result)
  })

  write('binding.save', async (binding) => {
    const state = await loadState(orca.storage)
    const previous = state.bindings[binding.agentId]
    const nextBindings = {
      ...state.bindings,
      [binding.agentId]: {
        ...(previous ?? { enabled: false, profileId: null, envOverrides: {}, argsOverride: [] }),
        ...binding,
        modelOverride: (binding.modelOverride ?? previous?.modelOverride)?.trim() || undefined
      }
    }
    return commitState(orca, { ...state, bindings: nextBindings })
  })

  write('binding.delete', async ({ agentId }) => {
    const state = await loadState(orca.storage)
    const nextBindings = { ...state.bindings }
    delete nextBindings[agentId]
    const discoveredAgents = state.discoveredAgents.filter((id) => id !== agentId)
    return commitState(orca, { ...state, bindings: nextBindings, discoveredAgents })
  })

  write('agent.register', async ({ agentId }) => {
    const normalized = agentId.trim()
    if (!normalized) {
      const state = await loadState(orca.storage)
      return buildSnapshot(orca, state)
    }
    const state = await loadState(orca.storage)
    const discoveredAgents = isKnownAgent(state, normalized)
      ? state.discoveredAgents
      : [...state.discoveredAgents, normalized]
    const nextBindings = state.bindings[normalized]
      ? state.bindings
      : {
          ...state.bindings,
          [normalized]: {
            agentId: normalized,
            enabled: false,
            profileId: null,
            envOverrides: {},
            argsOverride: []
          }
        }
    return commitState(orca, { ...state, discoveredAgents, bindings: nextBindings })
  })

  write('override.save', async (input) => {
    const state = await loadState(orca.storage)
    const id = input.id?.trim() || newId('ovr')
    const exists = state.overrides.some((o) => o.id === id)
    const record = {
      id,
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      scopeLabel: input.scopeLabel,
      agentId: input.agentId,
      mode: input.mode,
      profileId: input.mode === 'direct' ? null : input.profileId,
      modelOverride: input.modelOverride?.trim() || undefined,
      envOverrides: input.envOverrides ?? {},
      argsOverride: input.argsOverride ?? [],
      enabled: Boolean(input.enabled),
      updatedAt: Date.now()
    }
    const overrides = exists
      ? state.overrides.map((o) => (o.id === id ? record : o))
      : [...state.overrides, record]

    checkRules(overrides)
    return commitState(orca, { ...state, overrides })
  })

  write('override.delete', async ({ id }) => {
    const state = await loadState(orca.storage)
    return commitState(orca, {
      ...state,
      overrides: state.overrides.filter((o) => o.id !== id)
    })
  })

  orca.panels.handle('preview.resolve', async ({ agentId, workspaceId, projectId }) => {
    const state = await loadState(orca.storage)
    const resolvedProjectId = projectId ?? (await resolveProjectIdForWorkspace(workspaceId ?? null))
    const resolved = resolveEffectiveConfig(state, {
      agentId,
      workspaceId: workspaceId ?? null,
      projectId: resolvedProjectId
    })
    const apiKey = resolved.profile
      ? await getProfileSecret(orca.secrets, resolved.profile.id)
      : null
    return toJsonSafe(buildMaskedPreview(resolved, apiKey, agentId))
  })

  write('logs.clear', async () => {
    const state = await loadState(orca.storage)
    return commitState(orca, { ...state, recentLogs: [] })
  })

  orca.panels.handle('state.export', async () => {
    const state = await loadState(orca.storage)
    return exportConfig(state)
  })

  orca.panels.handle('state.inspect', async ({ json }) => {
    const s = parseConfig(json)
    return { profiles: s.profiles.length, overrides: s.overrides.length, enabled: s.masterEnabled }
  })
  write('state.import', async ({ json, confirmed }) => {
    const migrated = parseConfig(json)
    if (!confirmed) {
      throw new Error('请先确认替换配置')
    }
    const current = await loadState(orca.storage)
    for (const profile of migrated.profiles) {
      const old = current.profiles.find((p) => p.id === profile.id)
      if (
        (!old || old.baseUrl !== profile.baseUrl || old.protocol !== profile.protocol) &&
        (await getProfileSecret(orca.secrets, profile.id))
      ) {
        throw new Error('导入站点与本机已保存密钥的站点不一致，请更换站点 ID')
      }
    }
    const merged: RelayStoreState = {
      ...migrated,
      recentLogs: current.recentLogs
    }
    return commitState(orca, merged)
  })

  orca.commands.register('relay.toggleMaster', () =>
    serial(async () => {
      const state = await loadState(orca.storage)
      const nextState = { ...state, masterEnabled: !state.masterEnabled }
      await commitState(orca, nextState)
      return nextState.masterEnabled ? '第三方中转总开关已开启' : '已暂停，沿用代理原配置'
    })
  )

  orca.commands.register('relay.status', async () => {
    const state = await loadState(orca.storage)
    const activeAgents = Object.values(state.bindings)
      .filter((b) => b.enabled && b.profileId)
      .map((b) => {
        const p = state.profiles.find((item) => item.id === b.profileId)
        return `${b.agentId} -> ${p?.name ?? '未知'}`
      })
    return {
      masterEnabled: state.masterEnabled,
      profileCount: state.profiles.length,
      activeAgents,
      overrideCount: state.overrides.filter((o) => o.enabled).length
    }
  })
}
