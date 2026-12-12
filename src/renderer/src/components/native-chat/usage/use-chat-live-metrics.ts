import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store/index'
import type { AgentSessionTokenUsage } from '../../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import type { LiveTurnMetricSnapshot } from '../../../../../shared/third-party-relays/relay-usage-types'

const sessionLatestCache = new Map<string, LiveTurnMetricSnapshot | null>()
const turnMetricCache = new Map<string, LiveTurnMetricSnapshot | null>()
const sessionListeners = new Map<string, Set<() => void>>()
const turnListeners = new Map<string, Set<() => void>>()
let globalIpcSubscribed = false

function ensureGlobalSubscription(): void {
  if (globalIpcSubscribed) {
    return
  }
  const onUpdate = window.api?.thirdPartyRelays?.onLiveMetricsUpdated
  if (!onUpdate) {
    return
  }
  globalIpcSubscribed = true
  onUpdate((snapshot) => {
    sessionLatestCache.set(snapshot.sessionId, snapshot)
    const sListeners = sessionListeners.get(snapshot.sessionId)
    if (sListeners) {
      for (const cb of sListeners) {
        cb()
      }
    }
    if (snapshot.turnId) {
      turnMetricCache.set(snapshot.turnId, snapshot)
      const tListeners = turnListeners.get(snapshot.turnId)
      if (tListeners) {
        for (const cb of tListeners) {
          cb()
        }
      }
    }
  })
}

export function useChatLiveMetricsEnabled(): boolean {
  return useAppStore((s) => s.settings?.thirdPartyRelays?.showChatLiveMetrics !== false)
}

export function useSessionLiveMetrics(sessionId?: string): LiveTurnMetricSnapshot | null {
  const enabled = useChatLiveMetricsEnabled()
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!enabled || !sessionId) {
      return
    }
    ensureGlobalSubscription()
    let set = sessionListeners.get(sessionId)
    if (!set) {
      set = new Set()
      sessionListeners.set(sessionId, set)
    }
    const notify = (): void => setTick((t) => t + 1)
    set.add(notify)

    if (!sessionLatestCache.has(sessionId)) {
      void window.api?.thirdPartyRelays
        ?.getSessionLiveMetrics?.(sessionId)
        .then((payload) => {
          if (!payload) {
            return
          }
          sessionLatestCache.set(sessionId, payload.latest)
          for (const [tId, snap] of Object.entries(payload.turns)) {
            turnMetricCache.set(tId, snap)
          }
          notify()
        })
        .catch(() => {})
    }

    return () => {
      set?.delete(notify)
      if (set && set.size === 0) {
        sessionListeners.delete(sessionId)
      }
    }
  }, [enabled, sessionId])

  if (!enabled || !sessionId) {
    return null
  }
  return sessionLatestCache.get(sessionId) ?? null
}

export function buildFallbackTurnSnapshot(args: {
  turnId?: string
  model?: string
  usage?: AgentSessionTokenUsage
  durationMs?: number
}): LiveTurnMetricSnapshot | null {
  const model = args.model?.trim()
  const usage = args.usage
  if (!model && !usage) {
    return null
  }
  const inputTokens = Math.max(0, usage?.inputTokens ?? 0)
  const outputTokens = Math.max(0, usage?.outputTokens ?? 0)
  const cachedReadTokens = Math.max(0, usage?.cacheReadInputTokens ?? 0)
  const cachedWriteTokens = Math.max(0, usage?.cacheCreationInputTokens ?? 0)
  const durationMs = Math.max(0, args.durationMs ?? 0)
  const outputTps =
    outputTokens > 0 && durationMs > 0
      ? Math.round((outputTokens / (durationMs / 1000)) * 10) / 10
      : 0
  return {
    sessionId: '',
    turnId: args.turnId,
    sourceType: 'official',
    relayId: 'official',
    relayName: '官方',
    agent: '',
    model: model || 'default',
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cachedWriteTokens,
    thoughtTokens: 0,
    contextUsedTokens: inputTokens + cachedReadTokens + cachedWriteTokens,
    contextWindowTokens: 0,
    outputTps,
    durationMs,
    estimatedCostUsd: 0,
    cacheSavedUsd: 0,
    status: 'completed',
    startedAt: 0,
    updatedAt: 0
  }
}

export function useTurnLiveMetric(args: {
  turnId?: string
  model?: string
  usage?: AgentSessionTokenUsage
  durationMs?: number
}): LiveTurnMetricSnapshot | null {
  const { turnId, model, usage, durationMs } = args
  const enabled = useChatLiveMetricsEnabled()
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!enabled || !turnId) {
      return
    }
    ensureGlobalSubscription()
    let set = turnListeners.get(turnId)
    if (!set) {
      set = new Set()
      turnListeners.set(turnId, set)
    }
    const notify = (): void => setTick((t) => t + 1)
    set.add(notify)

    if (!turnMetricCache.has(turnId)) {
      void window.api?.thirdPartyRelays
        ?.getTurnLiveMetric?.(turnId)
        .then((snap) => {
          turnMetricCache.set(turnId, snap ?? null)
          notify()
        })
        .catch(() => {})
    }

    return () => {
      set?.delete(notify)
      if (set && set.size === 0) {
        turnListeners.delete(turnId)
      }
    }
  }, [enabled, turnId])

  return useMemo(() => {
    if (!enabled) {
      return null
    }
    const cached = turnId ? turnMetricCache.get(turnId) : undefined
    if (cached) {
      return cached
    }
    return buildFallbackTurnSnapshot({ turnId, model, usage, durationMs })
  }, [enabled, turnId, model, usage, durationMs])
}

export {
  computeCacheHitPercent,
  formatLiveMetricSegments,
  formatLiveMetricSourceTag
} from './format-chat-live-metrics'
