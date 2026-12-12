import { atom, on, plugin, set, type PanelContext } from 'orca'
import { formatArgsText, formatEnvText } from './env-builder'
import { BUILTIN_AGENT_PRESETS, PROTOCOL_PRESETS } from './presets'
import type {
  AuthMode,
  LaunchPreviewResult,
  OverrideMode,
  ProfileTestResult,
  RelayProfileView,
  RelayProtocol,
  RelayStateSnapshot,
  ScopeOverride,
  ScopeType
} from './types'

export const NONE_VALUE = '__none__'
export const ALL_AGENTS_VALUE = '*'

export const snapshotAtom = atom<RelayStateSnapshot | null>(null)
export const activeTabAtom = atom('activeTab', 'agents', { persist: 'plugin' })
export const errorBannerAtom = atom<string | null>(null)
export const infoBannerAtom = atom<string | null>(null)
export const busyAtom = atom(false)

// --- Agents Tab 状态 ---
export const customAgentInputAtom = atom('')
export const agentPreviewMapAtom = atom<Record<string, LaunchPreviewResult>>({})
export const agentExtraEnvDraftAtom = atom<Record<string, string>>({})
export const agentExtraArgsDraftAtom = atom<Record<string, string>>({})

// --- Scopes Tab 表单状态 ---
export const scopeEditingIdAtom = atom<string | null>(null)
export const scopeFormOpenAtom = atom(false)
export const scopeTypeAtom = atom<ScopeType>('workspace')
export const scopeTargetIdAtom = atom(NONE_VALUE)
export const scopeAgentIdAtom = atom(ALL_AGENTS_VALUE)
export const scopeModeAtom = atom<OverrideMode>('relay')
export const scopeProfileIdAtom = atom(NONE_VALUE)
export const scopeModelOverrideAtom = atom('')
export const scopeExtraEnvAtom = atom('')
export const scopeEnabledAtom = atom(true)

// --- Relays Tab 表单状态 ---
export const relayFormOpenAtom = atom(false)
export const relayEditIdAtom = atom<string | null>(null)
export const relayNameAtom = atom('')
export const relayProtocolAtom = atom<RelayProtocol>('anthropic')
export const relayBaseUrlAtom = atom('')
export const relayApiKeyAtom = atom('')
export const relayClearKeyAtom = atom(false)
export const relayAuthModeAtom = atom<AuthMode>('anthropic-token')
export const relayCustomKeyEnvAtom = atom('')
export const relayDefaultModelAtom = atom('')
export const relayExtraEnvAtom = atom('')
export const relayExtraArgsAtom = atom('')
export const relayEnabledAtom = atom(true)
export const relayProbeBusyAtom = atom(false)
export const relayProbeMessageAtom = atom<{ ok: boolean; text: string } | null>(null)
export const relayFetchedModelsAtom = atom<string[]>([])

// --- Logs / Import 状态 ---
export const importJsonAtom = atom('')
export const reviewAtom = atom<{ json: string; summary: string } | null>(null)
export const testAtom = atom<ProfileTestResult | null>(null)
export let probeRevision = 0
export function startProbe() {
  return ++probeRevision
}
export function resetProbe() {
  probeRevision++
  set(relayProbeBusyAtom, false)
  set(relayProbeMessageAtom, null)
  set(testAtom, null)
  set(relayFetchedModelsAtom, [])
}

export async function runAction<T>(fn: () => Promise<T>): Promise<T | null> {
  set(errorBannerAtom, null)
  set(busyAtom, true)
  try {
    return await fn()
  } catch (err) {
    set(errorBannerAtom, err instanceof Error ? err.message : String(err))
    return null
  } finally {
    set(busyAtom, false)
  }
}

export function cleanInput<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

export async function refreshState(): Promise<void> {
  const next = await runAction(() => plugin.request('state.get'))
  if (next) {
    set(snapshotAtom, next)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('state.changed', (next) => {
      set(agentPreviewMapAtom, {})
      set(snapshotAtom, next)
    })
  )
  if (orcaHasEventSupport()) {
    ctx.subscriptions.push(
      on('workspace.changed', () => {
        set(agentPreviewMapAtom, {})
        void refreshState()
      })
    )
  }
  void refreshState()
}

export function orcaHasEventSupport(): boolean {
  try {
    return typeof on === 'function'
  } catch {
    return false
  }
}

export function allAgentIds(snap: RelayStateSnapshot): string[] {
  const seen = new Set<string>()
  const list: string[] = []
  for (const preset of BUILTIN_AGENT_PRESETS) {
    if (!seen.has(preset.id)) {
      seen.add(preset.id)
      list.push(preset.id)
    }
  }
  for (const id of snap.discoveredAgents) {
    if (!seen.has(id)) {
      seen.add(id)
      list.push(id)
    }
  }
  for (const id of Object.keys(snap.bindings)) {
    if (!seen.has(id)) {
      seen.add(id)
      list.push(id)
    }
  }
  return list
}

export function openRelayEditor(profile?: RelayProfileView): void {
  resetProbe()
  set(relayApiKeyAtom, '')
  set(relayClearKeyAtom, false)
  if (profile) {
    set(relayEditIdAtom, profile.id)
    set(relayNameAtom, profile.name)
    set(relayProtocolAtom, profile.protocol)
    set(relayBaseUrlAtom, profile.baseUrl)
    set(relayAuthModeAtom, profile.authMode)
    set(relayCustomKeyEnvAtom, profile.apiKeyEnvName ?? '')
    set(relayDefaultModelAtom, profile.defaultModel ?? '')
    set(relayExtraEnvAtom, formatEnvText(profile.extraEnv))
    set(relayExtraArgsAtom, formatArgsText(profile.extraArgs))
    set(relayEnabledAtom, profile.enabled)
    set(relayFetchedModelsAtom, profile.cachedModels ?? [])
  } else {
    set(relayEditIdAtom, null)
    set(relayNameAtom, '')
    set(relayProtocolAtom, 'anthropic')
    set(relayBaseUrlAtom, '')
    set(relayAuthModeAtom, PROTOCOL_PRESETS.anthropic.defaultAuthMode)
    set(relayCustomKeyEnvAtom, '')
    set(relayDefaultModelAtom, '')
    set(relayExtraEnvAtom, '')
    set(relayExtraArgsAtom, '')
    set(relayEnabledAtom, true)
    set(relayFetchedModelsAtom, [])
  }
  set(relayFormOpenAtom, true)
}

export function openScopeEditor(options: {
  override?: ScopeOverride
  scopeType?: ScopeType
  scopeId?: string
}): void {
  if (options.override) {
    const ov = options.override
    set(scopeEditingIdAtom, ov.id)
    set(scopeTypeAtom, ov.scopeType)
    set(scopeTargetIdAtom, ov.scopeId)
    set(scopeAgentIdAtom, ov.agentId)
    set(scopeModeAtom, ov.mode)
    set(scopeProfileIdAtom, ov.profileId ?? NONE_VALUE)
    set(scopeModelOverrideAtom, ov.modelOverride ?? '')
    set(scopeExtraEnvAtom, formatEnvText(ov.envOverrides))
    set(scopeEnabledAtom, ov.enabled)
  } else {
    set(scopeEditingIdAtom, null)
    set(scopeTypeAtom, options.scopeType ?? 'workspace')
    set(scopeTargetIdAtom, options.scopeId ?? NONE_VALUE)
    set(scopeAgentIdAtom, ALL_AGENTS_VALUE)
    set(scopeModeAtom, 'relay')
    set(scopeProfileIdAtom, NONE_VALUE)
    set(scopeModelOverrideAtom, '')
    set(scopeExtraEnvAtom, '')
    set(scopeEnabledAtom, true)
  }
  set(scopeFormOpenAtom, true)
}
