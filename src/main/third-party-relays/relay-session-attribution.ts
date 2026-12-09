import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

export function setAttributionStoragePathForTest(path: string | null): void {
  customAttrPath = path
  sessionAttribution.clear()
}

function resolveAttributionFilePath(): string {
  return customAttrPath ?? join(homedir(), '.orca', 'session-relay-attribution.json')
}

function readPersistedAttributions(): Record<string, SessionUsageAttribution> {
  const filePath = resolveAttributionFilePath()
  if (!existsSync(filePath)) {
    return {}
  }
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, SessionUsageAttribution>
  } catch {
    return {}
  }
}

export function registerSessionUsageAttribution(
  sessionId: string,
  info: SessionUsageAttribution
): void {
  sessionAttribution.set(sessionId, info)
  try {
    const filePath = resolveAttributionFilePath()
    mkdirSync(dirname(filePath), { recursive: true })
    const all = readPersistedAttributions()
    all[sessionId] = info
    const keys = Object.keys(all)
    if (keys.length > 200) {
      for (const oldKey of keys.slice(0, -200)) {
        delete all[oldKey]
      }
    }
    writeFileSync(filePath, JSON.stringify(all), 'utf8')
  } catch {
    // Non-fatal.
  }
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
  const persisted = readPersistedAttributions()[sessionId]
  if (persisted) {
    sessionAttribution.set(sessionId, persisted)
  }
  return persisted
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
