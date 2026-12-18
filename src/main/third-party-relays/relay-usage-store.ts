import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { AgentSessionContextUsage } from '../../shared/agent-session/conversation-context/agent-session-context-usage'
import { estimateRelayTurnCost } from '../../shared/third-party-relays/relay-pricing'
import { aggregateRelayUsageSummary } from '../../shared/third-party-relays/relay-usage-aggregator'
import type {
  LiveTurnMetricSnapshot,
  RelayUsageFilter,
  RelayUsageSourceType,
  RelayUsageSummary,
  SessionLiveMetricsPayload
} from '../../shared/third-party-relays/relay-usage-types'
import { isStoredTurnEvent, type StoredTurnEvent } from './relay-usage-event-validation'
import {
  buildSessionLiveMetricsPayload,
  consumeGatewayLiveHint,
  findTurnLiveMetric,
  hydrateLiveMetricsFromEvents,
  isLiveMetricsHydrated,
  publishLiveMetricSnapshot,
  resetLiveMetricsState
} from './relay-live-metrics'
import {
  resolveSessionAttribution,
  setAttributionStoragePathForTest
} from './relay-session-attribution'

export {
  finalizePickedRelayCreateOptions,
  getSessionAttributedRawModel,
  registerSessionUsageAttribution,
  registerStructuredSessionRelayAttribution,
  updateSessionUsageRoute,
  type SessionUsageAttribution
} from './relay-session-attribution'

const recordedTurnSignatures = new Map<string, string>()
let customStoragePath: string | null = null
let persistenceQueue = Promise.resolve()

export function setRelayUsageStoragePathForTest(path: string | null): void {
  customStoragePath = path
  recordedTurnSignatures.clear()
  resetLiveMetricsState()
  setAttributionStoragePathForTest(path ? `${path}.attr.json` : null)
}

function resolveUsageFilePath(): string {
  return customStoragePath ?? join(homedir(), '.orca', 'third-party-relay-usage.jsonl')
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
  const usedPart = input.contextUsage?.used
  const usage = usedPart && 'usage' in usedPart ? usedPart.usage : undefined
  const inputTokens = Math.max(0, usage?.inputTokens || 0)
  const outputTokens = Math.max(0, usage?.outputTokens || 0)
  const cachedReadTokens = Math.max(0, usage?.cacheReadInputTokens || 0)
  const cachedWriteTokens = Math.max(0, usage?.cacheCreationInputTokens || 0)
  const isRunning = input.state === 'running'
  if (!isRunning && inputTokens + outputTokens + cachedReadTokens + cachedWriteTokens === 0) {
    return
  }

  const attr = resolveSessionAttribution(input.sessionId)
  const model = resolveModelFromUsage(input.contextUsage, attr?.model ?? '')
  let sourceType: RelayUsageSourceType = attr?.sourceType ?? 'official'
  let relayId = attr?.relayId ?? 'official'
  let relayName = attr?.relayName ?? '官方'

  if (input.agent === 'dsh' && model.startsWith('orca-relay/')) {
    sourceType = 'relay'
    if (relayId === 'official') {
      relayId = 'orca-relay'
      relayName = 'DeepSeek 中转'
    }
  }

  const now = Date.now()
  const startedAt = input.startedAt ?? now
  const contextUsedTokens = inputTokens + cachedReadTokens + cachedWriteTokens
  const contextWindowTokens = Math.max(0, input.contextUsage?.window?.tokens ?? 0)
  const { estimatedCostUsd, cacheSavedUsd } = estimateRelayTurnCost({
    model,
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cachedWriteTokens
  })

  if (isRunning) {
    const elapsedMs = Math.max(0, now - startedAt)
    const outputTps =
      outputTokens > 0 && elapsedMs > 0
        ? Math.round((outputTokens / (elapsedMs / 1000)) * 10) / 10
        : 0
    const liveSnap: LiveTurnMetricSnapshot = {
      sessionId: input.sessionId,
      turnId: input.turnId,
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
      outputTps,
      durationMs: elapsedMs,
      estimatedCostUsd,
      cacheSavedUsd,
      status: 'streaming',
      startedAt,
      updatedAt: now
    }
    publishLiveMetricSnapshot(liveSnap)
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

  const timestamp = input.completedAt ?? now
  const rawDuration =
    input.durationMs ??
    (input.completedAt && input.startedAt ? Math.max(0, input.completedAt - input.startedAt) : 0)
  const durationMs = Math.max(0, rawDuration)
  const gatewayHint = consumeGatewayLiveHint(input.sessionId)
  const effectiveSourceType = gatewayHint?.sourceType ?? sourceType
  const effectiveRelayId = gatewayHint?.relayId ?? relayId
  const effectiveRelayName = gatewayHint?.relayName ?? relayName
  const effectiveModel =
    gatewayHint?.model && (!model || model === 'default') ? gatewayHint.model : model
  const outputTps =
    outputTokens > 0 && durationMs > 0
      ? Math.round((outputTokens / (durationMs / 1000)) * 10) / 10
      : 0

  const entry: StoredTurnEvent = {
    turnKey,
    sessionId: input.sessionId,
    turnId: input.turnId,
    timestamp,
    date: formatLocalDate(timestamp),
    sourceType: effectiveSourceType,
    ...(gatewayHint?.failoverActive ? { failoverActive: true } : {}),
    relayId: effectiveRelayId,
    relayName: effectiveRelayName,
    agent: attr?.agent || input.agent,
    model: effectiveModel,
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cachedWriteTokens,
    thoughtTokens: 0,
    contextUsedTokens,
    contextWindowTokens,
    durationMs,
    ...(gatewayHint?.ttftMs !== undefined ? { ttftMs: gatewayHint.ttftMs } : {}),
    estimatedCostUsd,
    cacheSavedUsd
  }

  publishLiveMetricSnapshot({
    sessionId: input.sessionId,
    turnId: input.turnId,
    sourceType: effectiveSourceType,
    failoverActive: gatewayHint?.failoverActive,
    relayId: effectiveRelayId,
    relayName: effectiveRelayName,
    agent: entry.agent,
    model: effectiveModel,
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cachedWriteTokens,
    thoughtTokens: 0,
    contextUsedTokens,
    contextWindowTokens,
    outputTps,
    durationMs,
    ttftMs: gatewayHint?.ttftMs,
    estimatedCostUsd,
    cacheSavedUsd,
    status: 'completed',
    startedAt: timestamp - durationMs,
    updatedAt: timestamp
  })

  const filePath = resolveUsageFilePath()
  persistenceQueue = persistenceQueue
    .then(async () => {
      await mkdir(dirname(filePath), { recursive: true })
      await appendFile(filePath, `${JSON.stringify(entry)}\n`, 'utf8')
    })
    .catch(() => undefined)
}

async function readStoredEvents(): Promise<StoredTurnEvent[]> {
  const filePath = resolveUsageFilePath()
  const byTurn = new Map<string, StoredTurnEvent>()
  try {
    await persistenceQueue
    const raw = await readFile(filePath, 'utf8')
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed) {
        continue
      }
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (isStoredTurnEvent(parsed)) {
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

export async function getTurnLiveMetric(turnId: string): Promise<LiveTurnMetricSnapshot | null> {
  if (!isLiveMetricsHydrated()) {
    hydrateLiveMetricsFromEvents(await readStoredEvents())
  }
  return findTurnLiveMetric(turnId)
}

export async function getSessionLiveMetrics(sessionId: string): Promise<SessionLiveMetricsPayload> {
  if (!isLiveMetricsHydrated()) {
    hydrateLiveMetricsFromEvents(await readStoredEvents())
  }
  return buildSessionLiveMetricsPayload(sessionId)
}

export async function getRelayUsageSummary(filter?: RelayUsageFilter): Promise<RelayUsageSummary> {
  return aggregateRelayUsageSummary(await readStoredEvents(), filter)
}

export async function clearRelayUsageStats(): Promise<void> {
  recordedTurnSignatures.clear()
  resetLiveMetricsState()
  const filePath = resolveUsageFilePath()
  persistenceQueue = persistenceQueue
    .then(async () => {
      await mkdir(dirname(filePath), { recursive: true })
      await writeFile(filePath, '', 'utf8')
    })
    .catch(() => undefined)
  await persistenceQueue
}
