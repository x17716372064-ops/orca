import { record } from './record'
import type { JsonValue, SecretsApi, StorageApi } from 'orca/host'
import { maskSecret, normalizeBaseUrl } from './env-builder'
import { BUILTIN_AGENT_PRESETS } from './presets'
import type {
  AgentBinding,
  LaunchLogEntry,
  RelayProfile,
  RelayProfileView,
  RelayStoreState,
  ScopeOverride
} from './types'

export const STORE_KEY = 'relay_manager_state'
const SECRET_PREFIX = 'relay_key:'
const MAX_LOGS = 30

export function createDefaultState(): RelayStoreState {
  const bindings: Record<string, AgentBinding> = {}
  for (const preset of BUILTIN_AGENT_PRESETS) {
    bindings[preset.id] = {
      agentId: preset.id,
      enabled: false,
      profileId: null,
      envOverrides: {},
      argsOverride: []
    }
  }
  return {
    version: 1,
    masterEnabled: true,
    profiles: [],
    bindings,
    overrides: [],
    discoveredAgents: [],
    recentLogs: []
  }
}

function sanitizeStringRecord(raw: unknown): Record<string, string> {
  if (!record(raw)) {
    return {}
  }
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof k === 'string' && typeof v === 'string' && k.trim()) {
      out[k.trim()] = v
    }
  }
  return out
}

function sanitizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

function sanitizeProfile(raw: unknown): RelayProfile | null {
  if (!record(raw)) {
    return null
  }
  const obj = raw
  if (typeof obj.id !== 'string' || !obj.id.trim()) {
    return null
  }
  if (typeof obj.name !== 'string' || !obj.name.trim()) {
    return null
  }
  const protocol =
    obj.protocol === 'anthropic' ||
    obj.protocol === 'openai' ||
    obj.protocol === 'gemini' ||
    obj.protocol === 'deepseek' ||
    obj.protocol === 'custom'
      ? obj.protocol
      : 'openai'
  const authMode =
    obj.authMode === 'anthropic-token' ||
    obj.authMode === 'anthropic-api-key' ||
    obj.authMode === 'openai-api-key' ||
    obj.authMode === 'gemini-api-key' ||
    obj.authMode === 'deepseek-api-key' ||
    obj.authMode === 'custom-env'
      ? obj.authMode
      : 'openai-api-key'

  const lastTestObj = record(obj.lastTest) ? obj.lastTest : null

  return {
    id: obj.id.trim(),
    name: obj.name.trim(),
    protocol,
    baseUrl: typeof obj.baseUrl === 'string' ? normalizeBaseUrl(obj.baseUrl) : '',
    authMode,
    apiKeyEnvName: typeof obj.apiKeyEnvName === 'string' ? obj.apiKeyEnvName.trim() : undefined,
    defaultModel: typeof obj.defaultModel === 'string' ? obj.defaultModel.trim() : undefined,
    extraEnv: sanitizeStringRecord(obj.extraEnv),
    extraArgs: sanitizeStringArray(obj.extraArgs),
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    cachedModels: sanitizeStringArray(obj.cachedModels),
    lastTest:
      lastTestObj &&
      typeof lastTestObj.ok === 'boolean' &&
      typeof lastTestObj.latencyMs === 'number'
        ? {
            ok: lastTestObj.ok,
            latencyMs: lastTestObj.latencyMs,
            status: typeof lastTestObj.status === 'number' ? lastTestObj.status : undefined,
            message: typeof lastTestObj.message === 'string' ? lastTestObj.message : '',
            testedAt: typeof lastTestObj.testedAt === 'number' ? lastTestObj.testedAt : Date.now()
          }
        : undefined,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now()
  }
}

function sanitizeOverride(raw: unknown): ScopeOverride | null {
  if (!record(raw)) {
    return null
  }
  const obj = raw
  if (typeof obj.id !== 'string' || !obj.id.trim()) {
    return null
  }
  if (obj.scopeType !== 'workspace' && obj.scopeType !== 'project') {
    return null
  }
  if (typeof obj.scopeId !== 'string' || !obj.scopeId.trim()) {
    return null
  }
  if (typeof obj.agentId !== 'string' || !obj.agentId.trim()) {
    return null
  }
  return {
    id: obj.id.trim(),
    scopeType: obj.scopeType,
    scopeId: obj.scopeId.trim(),
    scopeLabel: typeof obj.scopeLabel === 'string' ? obj.scopeLabel : obj.scopeId.trim(),
    agentId: obj.agentId.trim(),
    mode: obj.mode === 'direct' ? 'direct' : 'relay',
    profileId:
      typeof obj.profileId === 'string' && obj.profileId.trim() ? obj.profileId.trim() : null,
    modelOverride: typeof obj.modelOverride === 'string' ? obj.modelOverride.trim() : undefined,
    envOverrides: sanitizeStringRecord(obj.envOverrides),
    argsOverride: sanitizeStringArray(obj.argsOverride),
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now()
  }
}

export function migrateState(raw: unknown): RelayStoreState {
  const base = createDefaultState()
  if (!record(raw)) {
    return base
  }
  const obj = raw

  const profiles: RelayProfile[] = []
  if (Array.isArray(obj.profiles)) {
    for (const item of obj.profiles) {
      const sanitized = sanitizeProfile(item)
      if (sanitized) {
        profiles.push(sanitized)
      }
    }
  }

  const bindings: Record<string, AgentBinding> = { ...base.bindings }
  if (obj.bindings && typeof obj.bindings === 'object' && !Array.isArray(obj.bindings)) {
    for (const [agentId, rawBinding] of Object.entries(obj.bindings)) {
      if (!record(rawBinding)) {
        continue
      }
      const b = rawBinding
      bindings[agentId] = {
        agentId,
        enabled: typeof b.enabled === 'boolean' ? b.enabled : false,
        profileId:
          typeof b.profileId === 'string' && b.profileId.trim() ? b.profileId.trim() : null,
        modelOverride: typeof b.modelOverride === 'string' ? b.modelOverride.trim() : undefined,
        envOverrides: sanitizeStringRecord(b.envOverrides),
        argsOverride: sanitizeStringArray(b.argsOverride)
      }
    }
  }

  const overrides: ScopeOverride[] = []
  if (Array.isArray(obj.overrides)) {
    for (const item of obj.overrides) {
      const sanitized = sanitizeOverride(item)
      if (sanitized) {
        overrides.push(sanitized)
      }
    }
  }

  const recentLogs: LaunchLogEntry[] = []
  if (Array.isArray(obj.recentLogs)) {
    for (const item of obj.recentLogs.slice(0, MAX_LOGS)) {
      if (!record(item)) {
        continue
      }
      const l = item
      if (typeof l.id !== 'string' || typeof l.agentId !== 'string') {
        continue
      }
      recentLogs.push({
        id: l.id,
        timestamp: typeof l.timestamp === 'number' ? l.timestamp : Date.now(),
        agentId: l.agentId,
        workspaceId: typeof l.workspaceId === 'string' ? l.workspaceId : null,
        projectId: typeof l.projectId === 'string' ? l.projectId : null,
        source:
          l.source === 'workspace' ||
          l.source === 'project' ||
          l.source === 'global' ||
          l.source === 'direct' ||
          l.source === 'bypass' ||
          l.source === 'paused' ||
          l.source === 'unresolved'
            ? l.source
            : 'bypass',
        profileName: typeof l.profileName === 'string' ? l.profileName : null,
        injectedEnvKeys: sanitizeStringArray(l.injectedEnvKeys),
        note: typeof l.note === 'string' ? l.note : undefined
      })
    }
  }

  return {
    version: 1,
    masterEnabled: typeof obj.masterEnabled === 'boolean' ? obj.masterEnabled : true,
    profiles,
    bindings,
    overrides,
    discoveredAgents: sanitizeStringArray(obj.discoveredAgents),
    recentLogs
  }
}

export async function loadState(storage: StorageApi): Promise<RelayStoreState> {
  const raw = await storage.get(STORE_KEY)
  return migrateState(raw)
}

export async function saveState(storage: StorageApi, state: RelayStoreState): Promise<void> {
  const cleanJson: JsonValue = JSON.parse(JSON.stringify(state))
  await storage.set(STORE_KEY, cleanJson)
}

export function secretKeyForProfile(profileId: string): string {
  return `${SECRET_PREFIX}${profileId}`
}

export async function getProfileSecret(
  secrets: SecretsApi,
  profileId: string
): Promise<string | null> {
  try {
    return await secrets.get(secretKeyForProfile(profileId))
  } catch {
    return null
  }
}

export async function setProfileSecret(
  secrets: SecretsApi,
  profileId: string,
  apiKey: string
): Promise<void> {
  await secrets.set(secretKeyForProfile(profileId), apiKey.trim())
}

export async function deleteProfileSecret(secrets: SecretsApi, profileId: string): Promise<void> {
  try {
    await secrets.delete(secretKeyForProfile(profileId))
  } catch {
    // 忽略不存在或不可用场景
  }
}

export async function buildProfileViews(
  profiles: readonly RelayProfile[],
  secrets: SecretsApi
): Promise<RelayProfileView[]> {
  return Promise.all(
    profiles.map(async (profile) => {
      const secret = await getProfileSecret(secrets, profile.id)
      const hasKey = Boolean(secret && secret.trim().length > 0)
      return {
        ...profile,
        hasKey,
        keyHint: hasKey ? maskSecret(secret) : undefined
      }
    })
  )
}

export function appendLaunchLog(state: RelayStoreState, entry: LaunchLogEntry): RelayStoreState {
  return {
    ...state,
    recentLogs: [entry, ...state.recentLogs].slice(0, MAX_LOGS)
  }
}
