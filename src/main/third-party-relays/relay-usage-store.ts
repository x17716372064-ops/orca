import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { AgentSessionContextUsage } from '../../shared/agent-session/conversation-context/agent-session-context-usage'
import { estimateRelayTurnCost } from '../../shared/third-party-relays/relay-pricing'
import { aggregateRelayUsageSummary } from '../../shared/third-party-relays/relay-usage-aggregator'
import type {
  RelayUsageEvent,
  RelayUsageFilter,
  RelayUsageSourceType,
  RelayUsageSummary
} from '../../shared/third-party-relays/relay-usage-types'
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

type StoredTurnEvent = RelayUsageEvent & { turnKey: string }

const recordedTurnSignatures = new Map<string, string>()
let customStoragePath: string | null = null

export function setRelayUsageStoragePathForTest(path: string | null): void {
  customStoragePath = path
  recordedTurnSignatures.clear()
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

  const attr = resolveSessionAttribution(input.sessionId)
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
