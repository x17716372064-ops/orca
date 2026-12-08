export type RelayUsageSourceType = 'official' | 'relay'

export type RelayUsagePeriod = 'today' | '7d' | '30d' | 'all'

export type RelayUsageEvent = {
  timestamp: number
  date: string
  sourceType: RelayUsageSourceType
  relayId: string
  relayName: string
  agent: string
  model: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  cachedWriteTokens: number
  thoughtTokens: number
  contextUsedTokens: number
  contextWindowTokens: number
  durationMs: number
  estimatedCostUsd: number
  cacheSavedUsd: number
}

export type RelayUsageDailyPoint = {
  date: string
  totalTokens: number
  estimatedCostUsd: number
  turns: number
  avgOutputTps: number
}

export type RelayUsageSourceCard = {
  sourceType: RelayUsageSourceType
  relayId: string
  relayName: string
  turns: number
  totalTokens: number
  estimatedCostUsd: number
  cacheSavedUsd: number
  cacheHitRate: number
  avgOutputTps: number
  lastContextUsedTokens: number
  lastContextWindowTokens: number
}

export type RelayUsageBreakdownRow = {
  key: string
  sourceType: RelayUsageSourceType
  relayId: string
  relayName: string
  agent: string
  model: string
  turns: number
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  cachedWriteTokens: number
  thoughtTokens: number
  totalTokens: number
  cacheHitRate: number
  avgOutputTps: number
  peakContextTokens: number
  peakContextWindowTokens: number
  estimatedCostUsd: number
  cacheSavedUsd: number
}

export type RelayUsageFilter = {
  period?: RelayUsagePeriod
  sourceFilter?: string
  agentFilter?: string
}

export type RelayUsageSummary = {
  period: RelayUsagePeriod
  totalTurns: number
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  cachedWriteTokens: number
  thoughtTokens: number
  totalTokens: number
  estimatedCostUsd: number
  cacheSavedUsd: number
  cacheHitRate: number
  avgOutputTps: number
  peakOutputTps: number
  avgContextTokens: number
  peakContextTokens: number
  peakContextWindowTokens: number
  sources: RelayUsageSourceCard[]
  breakdown: RelayUsageBreakdownRow[]
  daily: RelayUsageDailyPoint[]
  availableRelays: { id: string; name: string; sourceType: RelayUsageSourceType }[]
  availableAgents: string[]
}
