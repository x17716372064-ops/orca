import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { AgentSessionContextUsage } from '../../shared/agent-session/conversation-context/agent-session-context-usage'
import type { ThirdPartyRelayConfig } from '../../shared/third-party-relays/relay-types'
import { resolveRelayConfigForLaunch } from '../../shared/third-party-relays/relay-resolver'
import { estimateRelayTurnCost } from '../../shared/third-party-relays/relay-pricing'
import { aggregateRelayUsageSummary } from '../../shared/third-party-relays/relay-usage-aggregator'
import type {
  RelayUsageEvent,
  RelayUsageFilter,
  RelayUsageSourceType,
  RelayUsageSummary
} from '../../shared/third-party-relays/relay-usage-types'

export type SessionUsageAttribution = {
  agent: string
  model: string
  rawSelectedModel?: string
  sourceType: RelayUsageSourceType
  relayId: string
  relayName: string
}

type StoredTurnEvent = RelayUsageEvent & { turnKey: string }

const sessionAttribution = new Map<string, SessionUsageAttribution>()
const recordedTurnSignatures = new Map<string, string>()
let customStoragePath: string | null = null

export function setRelayUsageStoragePathForTest(path: string | null): void {
  customStoragePath = path
  recordedTurnSignatures.clear()
  sessionAttribution.clear()
}

function resolveUsageFilePath(): string {
  if (customStoragePath) {
    return customStoragePath
  }
  return join(homedir(), '.orca', 'third-party-relay-usage.jsonl')
}

function resolveAttributionFilePath(): string {
  if (customStoragePath) {
    return `${customStoragePath}.attr.json`
  }
  return join(homedir(), '.orca', 'session-relay-attribution.json')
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

export function getSessionAttributedRawModel(sessionId: string): string | undefined {
  return resolveAttribution(sessionId)?.rawSelectedModel
}

export function updateSessionUsageRoute(
  sessionId: string,
  profileId: string | null,
  modelId: string,
  relayName?: string
): void {
  const existing = resolveAttribution(sessionId)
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

function resolveAttribution(sessionId: string): SessionUsageAttribution | undefined {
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

function formatLocalDate(ts: number): string {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function resolveModelFromUsage(
  contextUsage: AgentSessionContextUsage | undefined,
  fallback: string
): string {
  if (contextUsage?.used?.kind === 'report' && contextUsage.used.model?.trim()) {
    return contextUsage.used.model.trim()
  }
  return fallback.trim() || 'default'
}

export function recordJournalTurnUsage(input: {
  sessionId: string
  turnId: string
  agent: string
  state: string
  startedAt?: number
  completedAt?: number
  durationMs?: number
  contextUsage?: AgentSessionContextUsage
}): void {
  if (input.state === 'running') {
    return
  }
  const usedPart = input.contextUsage?.used
  if (!usedPart || !('usage' in usedPart)) {
    return
  }
  const usage = usedPart.usage
  const inputTokens = Math.max(0, usage.inputTokens || 0)
  const outputTokens = Math.max(0, usage.outputTokens || 0)
  const cachedReadTokens = Math.max(0, usage.cacheReadInputTokens || 0)
  const cachedWriteTokens = Math.max(0, usage.cacheCreationInputTokens || 0)
  if (inputTokens + outputTokens + cachedReadTokens + cachedWriteTokens === 0) {
    return
  }

  const turnKey = `${input.sessionId}::${input.turnId}`
  const sig = `${inputTokens}:${outputTokens}:${cachedReadTokens}:${cachedWriteTokens}`
  if (recordedTurnSignatures.get(turnKey) === sig) {
    return
  }
  recordedTurnSignatures.set(turnKey, sig)
  if (recordedTurnSignatures.size > 4000) {
    const firstKey = recordedTurnSignatures.keys().next().value
    if (firstKey) {
      recordedTurnSignatures.delete(firstKey)
    }
  }

  const attr = resolveAttribution(input.sessionId)
  const model = resolveModelFromUsage(input.contextUsage, attr?.model ?? '')
  let sourceType: RelayUsageSourceType = attr?.sourceType ?? 'official'
  let relayId = attr?.relayId ?? 'official'
  let relayName = attr?.relayName ?? '官方'

  if (input.agent === 'dsh') {
    if (model.startsWith('orca-relay/')) {
      sourceType = 'relay'
      if (relayId === 'official') {
        relayId = 'orca-relay'
        relayName = 'DeepSeek 中转'
      }
    } else {
      sourceType = 'official'
      relayId = 'official'
      relayName = '官方'
    }
  }

  const timestamp = input.completedAt ?? Date.now()
  const rawDuration =
    input.durationMs ??
    (input.completedAt && input.startedAt ? Math.max(0, input.completedAt - input.startedAt) : 0)
  const durationMs = Math.max(0, rawDuration)
  const contextUsedTokens = inputTokens + cachedReadTokens + cachedWriteTokens
  const contextWindowTokens = Math.max(0, input.contextUsage?.window?.tokens ?? 0)
  const { estimatedCostUsd, cacheSavedUsd } = estimateRelayTurnCost({
    model,
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cachedWriteTokens
  })

  const entry: StoredTurnEvent = {
    turnKey,
    timestamp,
    date: formatLocalDate(timestamp),
    sourceType,
    relayId,
    relayName,
    agent: attr?.agent || input.agent,
    model,
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cachedWriteTokens,
    thoughtTokens: 0,
    contextUsedTokens,
    contextWindowTokens,
    durationMs,
    estimatedCostUsd,
    cacheSavedUsd
  }

  try {
    const filePath = resolveUsageFilePath()
    mkdirSync(dirname(filePath), { recursive: true })
    appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8')
  } catch {
    // Non-fatal: usage logging must never block chat execution.
  }
}

function readStoredEvents(): StoredTurnEvent[] {
  const filePath = resolveUsageFilePath()
  if (!existsSync(filePath)) {
    return []
  }
  const byTurn = new Map<string, StoredTurnEvent>()
  try {
    const raw = readFileSync(filePath, 'utf8')
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed) {
        continue
      }
      try {
        const parsed = JSON.parse(trimmed) as StoredTurnEvent
        if (parsed && typeof parsed.timestamp === 'number' && parsed.turnKey) {
          byTurn.set(parsed.turnKey, parsed)
        }
      } catch {
        // Skip malformed line.
      }
    }
  } catch {
    return []
  }
  return Array.from(byTurn.values()).sort((a, b) => a.timestamp - b.timestamp)
}

export function getRelayUsageSummary(filter?: RelayUsageFilter): RelayUsageSummary {
  return aggregateRelayUsageSummary(readStoredEvents(), filter)
}

export function clearRelayUsageStats(): void {
  recordedTurnSignatures.clear()
  const filePath = resolveUsageFilePath()
  if (existsSync(filePath)) {
    writeFileSync(filePath, '', 'utf8')
  }
}
