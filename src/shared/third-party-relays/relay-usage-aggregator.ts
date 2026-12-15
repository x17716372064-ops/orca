import type {
  RelayUsageBreakdownRow,
  RelayUsageDailyPoint,
  RelayUsageEvent,
  RelayUsageFilter,
  RelayUsagePeriod,
  RelayUsageSourceCard,
  RelayUsageSourceType,
  RelayUsageSummary
} from './relay-usage-types'

function periodCutoff(period: RelayUsagePeriod, now: number): number {
  if (period === 'all') {
    return 0
  }
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  if (period === 'today') {
    return d.getTime()
  }
  const days = period === '7d' ? 6 : 29
  return d.getTime() - days * 86_400_000
}

function computeTps(outputTokens: number, durationMs: number): number {
  if (outputTokens <= 0 || durationMs <= 0) {
    return 0
  }
  return Number((outputTokens / (durationMs / 1000)).toFixed(1))
}

function matchesFilter(ev: RelayUsageEvent, sourceFilter: string, agentFilter: string): boolean {
  if (sourceFilter === 'official' && ev.sourceType !== 'official') {
    return false
  }
  if (sourceFilter === 'relay' && ev.sourceType !== 'relay') {
    return false
  }
  if (
    sourceFilter !== 'all' &&
    sourceFilter !== 'official' &&
    sourceFilter !== 'relay' &&
    ev.relayId !== sourceFilter
  ) {
    return false
  }
  if (agentFilter !== 'all' && ev.agent !== agentFilter) {
    return false
  }
  return true
}

export function aggregateRelayUsageSummary(
  allEvents: readonly RelayUsageEvent[],
  filter?: RelayUsageFilter,
  now: number = Date.now()
): RelayUsageSummary {
  const period: RelayUsagePeriod = filter?.period ?? 'today'
  const sourceFilter = filter?.sourceFilter ?? 'all'
  const agentFilter = filter?.agentFilter ?? 'all'
  const cutoff = periodCutoff(period, now)
  const periodEvents = allEvents.filter((ev) => ev.timestamp >= cutoff)

  const relayMap = new Map<string, { id: string; name: string; sourceType: RelayUsageSourceType }>()
  const agentSet = new Set<string>()
  for (const ev of allEvents) {
    relayMap.set(ev.relayId, { id: ev.relayId, name: ev.relayName, sourceType: ev.sourceType })
    agentSet.add(ev.agent)
  }

  const filtered = periodEvents.filter((ev) => matchesFilter(ev, sourceFilter, agentFilter))

  let inputTokens = 0
  let outputTokens = 0
  let cachedReadTokens = 0
  let cachedWriteTokens = 0
  let thoughtTokens = 0
  let estimatedCostUsd = 0
  let cacheSavedUsd = 0
  let totalDurationMs = 0
  let tpsOutputTokens = 0
  let peakOutputTps = 0
  let totalContextTokens = 0
  let peakContextTokens = 0
  let peakContextWindowTokens = 0

  const sourceBuckets = new Map<
    string,
    RelayUsageSourceCard & {
      durationMs: number
      tpsOutputTokens: number
      inBase: number
      cachedRead: number
    }
  >()
  const rowBuckets = new Map<
    string,
    RelayUsageBreakdownRow & { durationMs: number; tpsOutputTokens: number }
  >()
  const dayBuckets = new Map<
    string,
    RelayUsageDailyPoint & { durationMs: number; tpsOutputTokens: number }
  >()

  for (const ev of filtered) {
    const turnTokens = ev.inputTokens + ev.outputTokens + ev.cachedReadTokens + ev.cachedWriteTokens
    inputTokens += ev.inputTokens
    outputTokens += ev.outputTokens
    cachedReadTokens += ev.cachedReadTokens
    cachedWriteTokens += ev.cachedWriteTokens
    thoughtTokens += ev.thoughtTokens
    estimatedCostUsd += ev.estimatedCostUsd
    cacheSavedUsd += ev.cacheSavedUsd
    totalContextTokens += ev.contextUsedTokens
    if (ev.contextUsedTokens > peakContextTokens) {
      peakContextTokens = ev.contextUsedTokens
    }
    if (ev.contextWindowTokens > peakContextWindowTokens) {
      peakContextWindowTokens = ev.contextWindowTokens
    }
    if (ev.durationMs > 0 && ev.outputTokens > 0) {
      totalDurationMs += ev.durationMs
      tpsOutputTokens += ev.outputTokens
      const turnTps = computeTps(ev.outputTokens, ev.durationMs)
      if (turnTps > peakOutputTps) {
        peakOutputTps = turnTps
      }
    }

    const sKey = `${ev.sourceType}::${ev.relayId}`
    const sCur = sourceBuckets.get(sKey) ?? {
      sourceType: ev.sourceType,
      relayId: ev.relayId,
      relayName: ev.relayName,
      turns: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      cacheSavedUsd: 0,
      cacheHitRate: 0,
      avgOutputTps: 0,
      lastContextUsedTokens: 0,
      lastContextWindowTokens: 0,
      durationMs: 0,
      tpsOutputTokens: 0,
      inBase: 0,
      cachedRead: 0
    }
    sCur.turns += 1
    sCur.totalTokens += turnTokens
    sCur.estimatedCostUsd += ev.estimatedCostUsd
    sCur.cacheSavedUsd += ev.cacheSavedUsd
    sCur.lastContextUsedTokens = ev.contextUsedTokens
    sCur.lastContextWindowTokens = ev.contextWindowTokens
    sCur.inBase += ev.inputTokens + ev.cachedReadTokens + ev.cachedWriteTokens
    sCur.cachedRead += ev.cachedReadTokens
    if (ev.durationMs > 0 && ev.outputTokens > 0) {
      sCur.durationMs += ev.durationMs
      sCur.tpsOutputTokens += ev.outputTokens
    }
    sourceBuckets.set(sKey, sCur)

    const rKey = `${ev.relayId}::${ev.agent}::${ev.model}`
    const rCur = rowBuckets.get(rKey) ?? {
      key: rKey,
      sourceType: ev.sourceType,
      relayId: ev.relayId,
      relayName: ev.relayName,
      agent: ev.agent,
      model: ev.model,
      turns: 0,
      inputTokens: 0,
      outputTokens: 0,
      cachedReadTokens: 0,
      cachedWriteTokens: 0,
      thoughtTokens: 0,
      totalTokens: 0,
      cacheHitRate: 0,
      avgOutputTps: 0,
      peakContextTokens: 0,
      peakContextWindowTokens: 0,
      estimatedCostUsd: 0,
      cacheSavedUsd: 0,
      durationMs: 0,
      tpsOutputTokens: 0
    }
    rCur.turns += 1
    rCur.inputTokens += ev.inputTokens
    rCur.outputTokens += ev.outputTokens
    rCur.cachedReadTokens += ev.cachedReadTokens
    rCur.cachedWriteTokens += ev.cachedWriteTokens
    rCur.thoughtTokens += ev.thoughtTokens
    rCur.totalTokens += turnTokens
    rCur.estimatedCostUsd += ev.estimatedCostUsd
    rCur.cacheSavedUsd += ev.cacheSavedUsd
    if (ev.contextUsedTokens > rCur.peakContextTokens) {
      rCur.peakContextTokens = ev.contextUsedTokens
    }
    if (ev.contextWindowTokens > rCur.peakContextWindowTokens) {
      rCur.peakContextWindowTokens = ev.contextWindowTokens
    }
    if (ev.durationMs > 0 && ev.outputTokens > 0) {
      rCur.durationMs += ev.durationMs
      rCur.tpsOutputTokens += ev.outputTokens
    }
    rowBuckets.set(rKey, rCur)

    const dCur = dayBuckets.get(ev.date) ?? {
      date: ev.date,
      totalTokens: 0,
      estimatedCostUsd: 0,
      turns: 0,
      avgOutputTps: 0,
      durationMs: 0,
      tpsOutputTokens: 0
    }
    dCur.turns += 1
    dCur.totalTokens += turnTokens
    dCur.estimatedCostUsd += ev.estimatedCostUsd
    if (ev.durationMs > 0 && ev.outputTokens > 0) {
      dCur.durationMs += ev.durationMs
      dCur.tpsOutputTokens += ev.outputTokens
    }
    dayBuckets.set(ev.date, dCur)
  }

  const totalInputBase = inputTokens + cachedReadTokens + cachedWriteTokens
  const cacheHitRate = totalInputBase > 0 ? cachedReadTokens / totalInputBase : 0

  const sources: RelayUsageSourceCard[] = Array.from(sourceBuckets.values())
    .map(({ durationMs, tpsOutputTokens: out, inBase, cachedRead, ...rest }) => ({
      ...rest,
      cacheHitRate: inBase > 0 ? cachedRead / inBase : 0,
      avgOutputTps: computeTps(out, durationMs)
    }))
    .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd)

  const breakdown: RelayUsageBreakdownRow[] = Array.from(rowBuckets.values())
    .map(({ durationMs, tpsOutputTokens: out, ...rest }) => {
      const rowIn = rest.inputTokens + rest.cachedReadTokens + rest.cachedWriteTokens
      return {
        ...rest,
        cacheHitRate: rowIn > 0 ? rest.cachedReadTokens / rowIn : 0,
        avgOutputTps: computeTps(out, durationMs)
      }
    })
    .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd)

  const daily: RelayUsageDailyPoint[] = Array.from(dayBuckets.values())
    .map(({ durationMs, tpsOutputTokens: out, ...rest }) => ({
      ...rest,
      avgOutputTps: computeTps(out, durationMs)
    }))
    .sort((a, b) => a.date.localeCompare(b.date))

  return {
    period,
    totalTurns: filtered.length,
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cachedWriteTokens,
    thoughtTokens,
    totalTokens: inputTokens + outputTokens + cachedReadTokens + cachedWriteTokens,
    estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
    cacheSavedUsd: Number(cacheSavedUsd.toFixed(6)),
    cacheHitRate,
    avgOutputTps: computeTps(tpsOutputTokens, totalDurationMs),
    peakOutputTps,
    avgContextTokens: filtered.length > 0 ? Math.round(totalContextTokens / filtered.length) : 0,
    peakContextTokens,
    peakContextWindowTokens,
    sources,
    breakdown,
    daily,
    availableRelays: Array.from(relayMap.values()),
    availableAgents: Array.from(agentSet).sort()
  }
}

export function formatUsageTokens(tokens: number): string {
  const safe = Math.max(0, tokens)
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(1)}M`
  }
  if (safe >= 1_000) {
    return `${(safe / 1_000).toFixed(1)}k`
  }
  return String(Math.round(safe))
}
