import type {
  LiveTurnMetricSnapshot,
  RelayUsageEvent,
  RelayUsageSourceType,
  SessionLiveMetricsPayload
} from '../../shared/third-party-relays/relay-usage-types'

const latestBySession = new Map<string, LiveTurnMetricSnapshot>()
const turnsBySession = new Map<string, Map<string, LiveTurnMetricSnapshot>>()
const turnsByTurnId = new Map<string, LiveTurnMetricSnapshot>()
const throttleTimers = new Map<string, ReturnType<typeof setTimeout>>()
const gatewayHintsBySession = new Map<
  string,
  {
    ttftMs?: number
    model?: string
    relayId?: string
    relayName?: string
    sourceType?: RelayUsageSourceType
    failoverActive?: boolean
    updatedAt: number
  }
>()

let hydrated = false
let broadcaster: ((snapshot: LiveTurnMetricSnapshot) => void) | null = null

const THROTTLE_MS = 250

export function registerLiveMetricsBroadcaster(
  fn: ((snapshot: LiveTurnMetricSnapshot) => void) | null
): void {
  broadcaster = fn
}

function computeOutputTps(outputTokens: number, durationMs: number): number {
  if (outputTokens <= 0 || durationMs <= 0) {
    return 0
  }
  return Math.round((outputTokens / (durationMs / 1000)) * 10) / 10
}

function parseSessionAndTurnFromKey(
  event: RelayUsageEvent & { turnKey?: string }
): { sessionId: string; turnId?: string } | null {
  if (event.sessionId) {
    return { sessionId: event.sessionId, turnId: event.turnId }
  }
  const key = event.turnKey
  if (!key) {
    return null
  }
  const sep = key.indexOf('::')
  if (sep <= 0) {
    return null
  }
  return {
    sessionId: key.slice(0, sep),
    turnId: key.slice(sep + 2) || undefined
  }
}

export function isLiveMetricsHydrated(): boolean {
  return hydrated
}

export function resetLiveMetricsState(): void {
  hydrated = false
  latestBySession.clear()
  turnsBySession.clear()
  turnsByTurnId.clear()
  gatewayHintsBySession.clear()
  for (const timer of throttleTimers.values()) {
    clearTimeout(timer)
  }
  throttleTimers.clear()
}

export function hydrateLiveMetricsFromEvents(
  events: (RelayUsageEvent & { turnKey?: string })[]
): void {
  hydrated = true
  for (const ev of events) {
    const ids = parseSessionAndTurnFromKey(ev)
    if (!ids) {
      continue
    }
    const snapshot: LiveTurnMetricSnapshot = {
      sessionId: ids.sessionId,
      turnId: ids.turnId,
      sourceType: ev.sourceType,
      failoverActive: ev.failoverActive,
      relayId: ev.relayId,
      relayName: ev.relayName,
      agent: ev.agent,
      model: ev.model,
      inputTokens: ev.inputTokens,
      outputTokens: ev.outputTokens,
      cachedReadTokens: ev.cachedReadTokens,
      cachedWriteTokens: ev.cachedWriteTokens,
      thoughtTokens: ev.thoughtTokens,
      contextUsedTokens: ev.contextUsedTokens,
      contextWindowTokens: ev.contextWindowTokens,
      outputTps: computeOutputTps(ev.outputTokens, ev.durationMs),
      durationMs: ev.durationMs,
      ttftMs: ev.ttftMs,
      estimatedCostUsd: ev.estimatedCostUsd,
      cacheSavedUsd: ev.cacheSavedUsd,
      status: 'completed',
      startedAt: ev.timestamp - Math.max(0, ev.durationMs),
      updatedAt: ev.timestamp
    }
    storeSnapshotInIndex(snapshot)
  }
}

function storeSnapshotInIndex(snapshot: LiveTurnMetricSnapshot): void {
  latestBySession.set(snapshot.sessionId, snapshot)
  if (snapshot.turnId) {
    turnsByTurnId.set(snapshot.turnId, snapshot)
    if (turnsByTurnId.size > 2000) {
      const oldestTurn = turnsByTurnId.keys().next().value
      if (oldestTurn) {
        turnsByTurnId.delete(oldestTurn)
      }
    }
    let sessionTurns = turnsBySession.get(snapshot.sessionId)
    if (!sessionTurns) {
      sessionTurns = new Map<string, LiveTurnMetricSnapshot>()
      turnsBySession.set(snapshot.sessionId, sessionTurns)
    }
    sessionTurns.set(snapshot.turnId, snapshot)
    if (sessionTurns.size > 300) {
      const oldest = sessionTurns.keys().next().value
      if (oldest) {
        sessionTurns.delete(oldest)
      }
    }
  }
  if (latestBySession.size > 300) {
    const oldestSession = latestBySession.keys().next().value
    if (oldestSession) {
      latestBySession.delete(oldestSession)
      turnsBySession.delete(oldestSession)
    }
  }
}

function broadcastSnapshot(snapshot: LiveTurnMetricSnapshot): void {
  try {
    broadcaster?.(snapshot)
  } catch {
    // Broadcaster failures must never interrupt turn accounting.
  }
}

export function publishLiveMetricSnapshot(snapshot: LiveTurnMetricSnapshot): void {
  const hint = gatewayHintsBySession.get(snapshot.sessionId)
  const merged: LiveTurnMetricSnapshot =
    hint && snapshot.updatedAt - hint.updatedAt < 120_000
      ? {
          ...snapshot,
          ttftMs: snapshot.ttftMs ?? hint.ttftMs,
          failoverActive: snapshot.failoverActive ?? hint.failoverActive,
          relayId: hint.relayId ?? snapshot.relayId,
          relayName: hint.relayName ?? snapshot.relayName,
          sourceType: hint.sourceType ?? snapshot.sourceType,
          model:
            hint.model && (!snapshot.model || snapshot.model === 'default')
              ? hint.model
              : snapshot.model
        }
      : snapshot

  storeSnapshotInIndex(merged)

  if (merged.status === 'completed') {
    const existingTimer = throttleTimers.get(merged.sessionId)
    if (existingTimer) {
      clearTimeout(existingTimer)
      throttleTimers.delete(merged.sessionId)
    }
    broadcastSnapshot(merged)
    return
  }

  if (throttleTimers.has(merged.sessionId)) {
    return
  }
  const timer = setTimeout(() => {
    throttleTimers.delete(merged.sessionId)
    const latest = latestBySession.get(merged.sessionId)
    if (latest) {
      broadcastSnapshot(latest)
    }
  }, THROTTLE_MS)
  throttleTimers.set(merged.sessionId, timer)
}

export function recordGatewayLiveHint(args: {
  sessionId: string
  ttftMs?: number
  model?: string
  relayId?: string
  relayName?: string
  sourceType?: RelayUsageSourceType
  failoverActive?: boolean
}): void {
  if (!args.sessionId) {
    return
  }
  const now = Date.now()
  const prev = gatewayHintsBySession.get(args.sessionId)
  gatewayHintsBySession.set(args.sessionId, {
    ttftMs: args.ttftMs ?? prev?.ttftMs,
    model: args.model ?? prev?.model,
    relayId: args.relayId ?? prev?.relayId,
    relayName: args.relayName ?? prev?.relayName,
    sourceType: args.sourceType ?? prev?.sourceType,
    failoverActive: args.failoverActive ?? prev?.failoverActive,
    updatedAt: now
  })
  const current = latestBySession.get(args.sessionId)
  if (current && current.status === 'streaming') {
    publishLiveMetricSnapshot({
      ...current,
      updatedAt: now
    })
  }
}

export function consumeGatewayLiveHint(sessionId: string): {
  ttftMs?: number
  failoverActive?: boolean
  sourceType?: RelayUsageSourceType
  relayId?: string
  relayName?: string
  model?: string
} | null {
  const hint = gatewayHintsBySession.get(sessionId)
  if (!hint || Date.now() - hint.updatedAt >= 120_000) {
    return null
  }
  return {
    ttftMs: hint.ttftMs,
    failoverActive: hint.failoverActive,
    sourceType: hint.sourceType,
    relayId: hint.relayId,
    relayName: hint.relayName,
    model: hint.model
  }
}

export function findTurnLiveMetric(turnId: string): LiveTurnMetricSnapshot | null {
  return turnsByTurnId.get(turnId) ?? null
}

export function buildSessionLiveMetricsPayload(sessionId: string): SessionLiveMetricsPayload {
  const sessionTurns = turnsBySession.get(sessionId)
  const turns: Record<string, LiveTurnMetricSnapshot> = {}
  if (sessionTurns) {
    for (const [turnId, snap] of sessionTurns.entries()) {
      turns[turnId] = snap
    }
  }
  return {
    sessionId,
    latest: latestBySession.get(sessionId) ?? null,
    turns
  }
}

export function createOfficialFirstByteRecorders(args: {
  sessionId: string
  requestStartedAt: number
  officialModelName?: string
  preferredProfileId: string | null
  failoverProfileId?: string | null
  failoverModelId?: string | null
  explicitFallbackModel: string | null
  storeProfiles: readonly { id: string; name: string }[]
  routeProfiles: readonly { id: string; name: string }[]
}): { recordOfficialFirstByte: () => void; recordFallbackFirstByte: () => void } {
  return {
    recordOfficialFirstByte: () => {
      recordGatewayLiveHint({
        sessionId: args.sessionId,
        ttftMs: Math.max(0, Date.now() - args.requestStartedAt),
        sourceType: 'official',
        relayId: 'official',
        relayName: '官方',
        model: args.officialModelName,
        failoverActive: false
      })
    },
    recordFallbackFirstByte: () => {
      const activeFallbackId = args.failoverProfileId ?? args.preferredProfileId
      const fallbackProfile = activeFallbackId
        ? (args.storeProfiles.find((p) => p.id === activeFallbackId) ??
          args.routeProfiles.find((p) => p.id === activeFallbackId))
        : undefined
      recordGatewayLiveHint({
        sessionId: args.sessionId,
        ttftMs: Math.max(0, Date.now() - args.requestStartedAt),
        sourceType: 'relay',
        relayId: fallbackProfile?.id ?? activeFallbackId ?? 'relay',
        relayName: fallbackProfile?.name ?? '兜底中转',
        model: args.failoverModelId ?? args.explicitFallbackModel ?? args.officialModelName,
        failoverActive: true
      })
    }
  }
}
