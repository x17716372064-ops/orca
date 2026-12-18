import { formatUsageCost } from '@/components/stats/usage-overview-model'
import { formatUsageTokens } from '../../../../../shared/third-party-relays/relay-usage-aggregator'
import {
  parseRelayModelId,
  stripRelayModelPrefix
} from '../../../../../shared/third-party-relays/relay-resolver'
import type { NativeChatContextUsageSummary } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import type { LiveTurnMetricSnapshot } from '../../../../../shared/third-party-relays/relay-usage-types'
import { translate } from '@/i18n/i18n'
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
  fallbackSourceTag?: string | null
  profiles?: readonly { id: string; name: string }[]
  isWorking?: boolean
}): {
  sourceTag: string | null
  modelText: string | null
  speedText: string | null
  contextText: string | null
  cacheText: string | null
  tooltipLines: { label: string; value: string }[]
} | null {
  const { snapshot, contextUsage, fallbackModel, fallbackSourceTag, profiles, isWorking } = args
  const rawSnapshotModel = snapshot?.model && snapshot.model !== 'default' ? snapshot.model : null
  const rawFallbackModel = fallbackModel?.trim() || null
  const parsedFallback = rawFallbackModel ? parseRelayModelId(rawFallbackModel) : null
  const rawModelText = rawSnapshotModel ?? rawFallbackModel ?? snapshot?.model ?? null
  const modelText = rawModelText ? stripRelayModelPrefix(rawModelText) : null

  let sourceTag = snapshot ? formatLiveMetricSourceTag(snapshot) : null
  if (!sourceTag && parsedFallback) {
    const matchedProfile = profiles?.find((p) => p.id === parsedFallback.profileId)
    sourceTag = matchedProfile?.name ?? '中转'
  }
  if (!sourceTag && fallbackSourceTag) {
    sourceTag = fallbackSourceTag
  }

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
    tooltipLines.push({
      label: translate(
        'auto.components.native.chat.usage.use.chat.live.metrics.62def359fc',
        '线路来源'
      ),
      value: sourceTag
    })
  }
  if (modelText) {
    tooltipLines.push({
      label: translate(
        'auto.components.native.chat.usage.use.chat.live.metrics.55181b6fa3',
        '实际模型'
      ),
      value: modelText
    })
  }
  if (snapshot) {
    if (snapshot.outputTps > 0) {
      tooltipLines.push({
        label: translate(
          'auto.components.native.chat.usage.use.chat.live.metrics.707dbe3526',
          '输出速度'
        ),
        value: `${snapshot.outputTps.toFixed(1)} tokens/s`
      })
    }
    if (snapshot.ttftMs !== undefined && snapshot.ttftMs > 0) {
      tooltipLines.push({
        label: translate(
          'auto.components.native.chat.usage.use.chat.live.metrics.0c9886b4d1',
          '首字延迟'
        ),
        value: `${(snapshot.ttftMs / 1000).toFixed(2)}s`
      })
    }
    if (snapshot.durationMs > 0) {
      tooltipLines.push({
        label: translate(
          'auto.components.native.chat.usage.use.chat.live.metrics.df6cc52663',
          '总耗时'
        ),
        value: `${(snapshot.durationMs / 1000).toFixed(2)}s`
      })
    }
    if (snapshot.inputTokens > 0 || snapshot.outputTokens > 0) {
      tooltipLines.push({
        label: translate(
          'auto.components.native.chat.usage.use.chat.live.metrics.5d819f9b85',
          'Token 收支'
        ),
        value: `输入 ${formatUsageTokens(snapshot.inputTokens)} / 输出 ${formatUsageTokens(snapshot.outputTokens)}`
      })
    }
    if (snapshot.cachedReadTokens > 0 || snapshot.cachedWriteTokens > 0) {
      tooltipLines.push({
        label: translate(
          'auto.components.native.chat.usage.use.chat.live.metrics.a4f8698cd5',
          '缓存读写'
        ),
        value: `命中读 ${formatUsageTokens(snapshot.cachedReadTokens)} / 写入 ${formatUsageTokens(snapshot.cachedWriteTokens)}`
      })
    }
    if (snapshot.estimatedCostUsd > 0 || snapshot.cacheSavedUsd > 0) {
      tooltipLines.push({
        label: translate(
          'auto.components.native.chat.usage.use.chat.live.metrics.1395f71aa2',
          '费用估算'
        ),
        value: `${formatUsageCost(snapshot.estimatedCostUsd)}（缓存省 ${formatUsageCost(snapshot.cacheSavedUsd)}）`
      })
    }
  }
  if (contextText) {
    tooltipLines.push({
      label: translate(
        'auto.components.native.chat.usage.use.chat.live.metrics.22a99489b9',
        '上下文占用'
      ),
      value: contextText.replace(/^上下文 /, '')
    })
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
