import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  resolveRelayConfigForLaunch,
  stripRelayModelPrefix
} from '../../shared/third-party-relays/relay-resolver'
import type { ThirdPartyRelayConfig } from '../../shared/third-party-relays/relay-types'
import type { RelayUsageSourceType } from '../../shared/third-party-relays/relay-usage-types'
import { getThirdPartyRelayStore } from './relay-secret-store'

export type SessionUsageAttribution = {
  agent: string
  model: string
  rawSelectedModel?: string
  sourceType: RelayUsageSourceType
  relayId: string
  relayName: string
}

const sessionAttribution = new Map<string, SessionUsageAttribution>()
let customAttrPath: string | null = null
let persistenceQueue = Promise.resolve()
let preloadPromise: Promise<void> | null = null

export function setAttributionStoragePathForTest(path: string | null): void {
  customAttrPath = path
  sessionAttribution.clear()
  preloadPromise = null
}

function resolveAttributionFilePath(): string {
  return customAttrPath ?? join(homedir(), '.orca', 'session-relay-attribution.json')
}

function isSessionUsageAttribution(value: unknown): value is SessionUsageAttribution {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'agent' in value &&
    typeof value.agent === 'string' &&
    'model' in value &&
    typeof value.model === 'string'
  )
}

async function readPersistedAttributions(
  filePath = resolveAttributionFilePath()
): Promise<Record<string, SessionUsageAttribution>> {
  try {
    const value: unknown = JSON.parse(await readFile(filePath, 'utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {}
    }
    const result: Record<string, SessionUsageAttribution> = {}
    for (const [key, item] of Object.entries(value)) {
      if (isSessionUsageAttribution(item)) {
        result[key] = item
      }
    }
    return result
  } catch {
    return {}
  }
}

export function preloadSessionUsageAttributions(): Promise<void> {
  return (preloadPromise ??= readPersistedAttributions().then((stored) => {
    for (const [sessionId, attribution] of Object.entries(stored)) {
      if (!sessionAttribution.has(sessionId)) {
        sessionAttribution.set(sessionId, attribution)
      }
    }
  }))
}

function persistAttribution(sessionId: string, info: SessionUsageAttribution): void {
  const filePath = resolveAttributionFilePath()
  persistenceQueue = persistenceQueue
    .then(async () => {
      const all = await readPersistedAttributions(filePath)
      all[sessionId] = info
      const keys = Object.keys(all)
      for (const oldKey of keys.slice(0, Math.max(0, keys.length - 200))) {
        delete all[oldKey]
      }
      await mkdir(dirname(filePath), { recursive: true })
      await writeFile(filePath, JSON.stringify(all), 'utf8')
    })
    .catch(() => undefined)
}

export function registerSessionUsageAttribution(
  sessionId: string,
  info: SessionUsageAttribution
): void {
  sessionAttribution.set(sessionId, info)
  persistAttribution(sessionId, info)
}

function isThirdPartyRelayConfig(value: unknown): value is ThirdPartyRelayConfig {
  return (
    typeof value === 'object' &&
    value !== null &&
    'masterEnabled' in value &&
    'profiles' in value &&
    'bindings' in value
  )
}

export function registerStructuredSessionRelayAttribution(input: {
  sessionId: string
  agent: string
  thirdPartyRelays?: unknown
  workspaceId?: string | null
  selectedModel?: string | null
}): void {
  const relayConfig = isThirdPartyRelayConfig(input.thirdPartyRelays)
    ? input.thirdPartyRelays
    : undefined
  const resolved = resolveRelayConfigForLaunch(relayConfig, {
    agentId: input.agent,
    workspaceId: input.workspaceId ?? null,
    projectId: input.workspaceId?.split('::')[0] ?? null,
    selectedModel: input.selectedModel ?? null
  })
  registerSessionUsageAttribution(input.sessionId, {
    agent: input.agent,
    model: resolved.modelOverride?.trim() || input.selectedModel?.trim() || '',
    ...(input.selectedModel?.trim() ? { rawSelectedModel: input.selectedModel.trim() } : {}),
    sourceType: resolved.shouldInject && resolved.profile ? 'relay' : 'official',
    relayId: resolved.shouldInject && resolved.profile ? resolved.profile.id : 'official',
    relayName: resolved.shouldInject && resolved.profile ? resolved.profile.name : '官方'
  })
}

export function finalizePickedRelayCreateOptions<T extends { model?: string }>(input: {
  sessionId: string
  agent: string
  thirdPartyRelays?: unknown
  workspaceId?: string | null
  pickedModel?: string
  picked: T | undefined
}): T | undefined {
  if (input.pickedModel) {
    registerStructuredSessionRelayAttribution({
      sessionId: input.sessionId,
      agent: input.agent,
      thirdPartyRelays:
        input.thirdPartyRelays ?? getThirdPartyRelayStore()?.getSettings().thirdPartyRelays,
      workspaceId: input.workspaceId,
      selectedModel: input.pickedModel
    })
  }
  if (!input.picked?.model) {
    return input.picked
  }
  return { ...input.picked, model: stripRelayModelPrefix(input.picked.model) }
}

export function resolveSessionAttribution(sessionId: string): SessionUsageAttribution | undefined {
  const cached = sessionAttribution.get(sessionId)
  if (cached) {
    return cached
  }
  return undefined
}

export function getSessionAttributedRawModel(sessionId: string): string | undefined {
  return resolveSessionAttribution(sessionId)?.rawSelectedModel
}

export function updateSessionUsageRoute(
  sessionId: string,
  profileId: string | null,
  modelId: string,
  relayName?: string
): void {
  const existing = resolveSessionAttribution(sessionId)
  if (!existing) {
    return
  }
  registerSessionUsageAttribution(sessionId, {
    ...existing,
    model: modelId.trim() || existing.model,
    rawSelectedModel: profileId ? `orca-relay:${profileId}:${modelId.trim()}` : modelId.trim(),
    sourceType: profileId ? 'relay' : 'official',
    relayId: profileId ?? 'official',
    relayName: profileId ? (relayName ?? existing.relayName) : '官方'
  })
}
