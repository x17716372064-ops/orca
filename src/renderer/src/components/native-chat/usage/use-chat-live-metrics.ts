import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store/index'
import { formatUsageCost, formatUsageTokens } from '@/components/stats/usage-overview-model'
import type { AgentSessionTokenUsage } from '../../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import type { NativeChatContextUsageSummary } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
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

export function formatLiveMetricSourceTag(snapshot: LiveTurnMetricSnapshot): string {
  if (snapshot.failoverActive) {
    return `⚡兜底:${snapshot.relayName || '中转'}`
  }
  if (snapshot.sourceType === 'relay') {
    return snapshot.relayName || '中转'
  }
  return '官方'
}

export function computeCacheHitPercent(snapshot: {
  inputTokens: number
  cachedReadTokens: number
}): number | null {
  const denom = snapshot.inputTokens + snapshot.cachedReadTokens
  if (denom <= 0 || snapshot.cachedReadTokens <= 0) {
    return null
  }
  return Math.round((snapshot.cachedReadTokens / denom) * 100)
}

export function formatLiveMetricSegments(args: {
  snapshot: LiveTurnMetricSnapshot | null
  contextUsage?: NativeChatContextUsageSummary | null
  fallbackModel?: string | null
  isWorking?: boolean
}): {
  sourceTag: string | null
  modelText: string | null
  speedText: string | null
  contextText: string | null
  cacheText: string | null
  tooltipLines: { label: string; value: string }[]
} | null {
  const { snapshot, contextUsage, fallbackModel, isWorking } = args
  const modelText =
    snapshot?.model && snapshot.model !== 'default'
      ? snapshot.model
      : fallbackModel?.trim() || snapshot?.model || null

  const sourceTag = snapshot ? formatLiveMetricSourceTag(snapshot) : null

  const speedText =
    snapshot && snapshot.outputTps > 0
      ? `${snapshot.outputTps.toFixed(1)} t/s`
      : isWorking
        ? '生成中...'
        : null

  let contextText: string | null = null
  if (contextUsage && contextUsage.usedTokens !== null) {
    const pct = Math.round(contextUsage.percentage)
    contextText = `上下文 ${formatUsageTokens(contextUsage.usedTokens)} (${pct}%)`
  } else if (snapshot && snapshot.contextUsedTokens > 0) {
    if (snapshot.contextWindowTokens > 0) {
      const pct = Math.round((snapshot.contextUsedTokens / snapshot.contextWindowTokens) * 100)
      contextText = `上下文 ${formatUsageTokens(snapshot.contextUsedTokens)} (${pct}%)`
    } else {
      contextText = `上下文 ${formatUsageTokens(snapshot.contextUsedTokens)}`
    }
  }

  const cacheHit = snapshot ? computeCacheHitPercent(snapshot) : null
  const cacheText = cacheHit !== null ? `缓存 ${cacheHit}%` : null

  if (!modelText && !speedText && !contextText && !cacheText) {
    return null
  }

  const tooltipLines: { label: string; value: string }[] = []
  if (sourceTag) {
    tooltipLines.push({ label: '线路来源', value: sourceTag })
  }
  if (modelText) {
    tooltipLines.push({ label: '实际模型', value: modelText })
  }
  if (snapshot) {
    if (snapshot.outputTps > 0) {
      tooltipLines.push({ label: '输出速度', value: `${snapshot.outputTps.toFixed(1)} tokens/s` })
    }
    if (snapshot.ttftMs !== undefined && snapshot.ttftMs > 0) {
      tooltipLines.push({ label: '首字延迟', value: `${(snapshot.ttftMs / 1000).toFixed(2)}s` })
    }
    if (snapshot.durationMs > 0) {
      tooltipLines.push({ label: '总耗时', value: `${(snapshot.durationMs / 1000).toFixed(2)}s` })
    }
    if (snapshot.inputTokens > 0 || snapshot.outputTokens > 0) {
      tooltipLines.push({
        label: 'Token 收支',
        value: `输入 ${formatUsageTokens(snapshot.inputTokens)} / 输出 ${formatUsageTokens(snapshot.outputTokens)}`
      })
    }
    if (snapshot.cachedReadTokens > 0 || snapshot.cachedWriteTokens > 0) {
      tooltipLines.push({
        label: '缓存读写',
        value: `命中读 ${formatUsageTokens(snapshot.cachedReadTokens)} / 写入 ${formatUsageTokens(snapshot.cachedWriteTokens)}`
      })
    }
    if (snapshot.estimatedCostUsd > 0 || snapshot.cacheSavedUsd > 0) {
      tooltipLines.push({
        label: '费用估算',
        value: `${formatUsageCost(snapshot.estimatedCostUsd)}（缓存省 ${formatUsageCost(snapshot.cacheSavedUsd)}）`
      })
    }
  }
  if (contextText) {
    tooltipLines.push({ label: '上下文占用', value: contextText.replace(/^上下文 /, '') })
  }

  return {
    sourceTag,
    modelText,
    speedText,
    contextText,
    cacheText,
    tooltipLines
  }
}
