import { useCallback, useEffect, useState } from 'react'
import { Activity, RefreshCw } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'
import { formatUsageCost, formatUsageTokens } from '@/components/stats/usage-overview-model'
import { toast } from 'sonner'
import type { RelayUsageSummary } from '../../../../../shared/third-party-relays/relay-usage-types'
import type { RelayFailoverStatus } from '../../../../../preload/api/third-party-relays-bridge'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from '../composition/status-bar-context-menu-policy'

export function StatusBarRelayUsageChip({
  onOpenStats
}: {
  onOpenStats: () => void
}): React.JSX.Element | null {
  const [summary, setSummary] = useState<RelayUsageSummary | null>(null)
  const [failover, setFailover] = useState<RelayFailoverStatus | null>(null)
  const [open, setOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const refresh = useCallback(async () => {
    const api = window.api?.thirdPartyRelays
    if (!api?.getUsageSummary) {
      return
    }
    setRefreshing(true)
    try {
      const [next, nextFailover] = await Promise.all([
        api.getUsageSummary({ period: 'today', sourceFilter: 'all' }),
        api.getFailoverStatus ? api.getFailoverStatus() : Promise.resolve(null)
      ])
      setSummary(next)
      setFailover(nextFailover)
    } finally {
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => {
      void refresh()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    if (open) {
      void refresh()
    }
  }, [open, refresh])

  if (!window.api?.thirdPartyRelays?.getUsageSummary) {
    return null
  }

  const hasData = (summary?.totalTurns ?? 0) > 0
  const hasFailover =
    (failover?.cooldowns.length ?? 0) > 0 || (failover?.sessionFailovers.length ?? 0) > 0
  const failoverName = failover?.sessionFailovers[0]?.profileName
  const label = hasData
    ? `今日 ${formatUsageCost(summary!.estimatedCostUsd)} · ${formatUsageTokens(summary!.totalTokens)}${
        summary!.avgOutputTps > 0 ? ` · ${summary!.avgOutputTps}t/s` : ''
      }`
    : '今日用量'

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          title="查看今日官方与中转 Token、费用、速度与缓存统计"
        >
          <Activity className={`size-3 shrink-0 ${hasFailover ? 'text-amber-500' : ''}`} />
          <span className="tabular-nums">{label}</span>
          {hasFailover ? (
            <span className="max-w-28 truncate rounded bg-amber-500/15 px-1 text-[10px] text-amber-600 dark:text-amber-400">
              ⚡{failoverName ? `兜底:${failoverName}` : '兜底中'}
            </span>
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
        side="top"
        align="start"
        sideOffset={8}
        className="w-80 p-3"
      >
        <div className="space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-foreground">今日全渠道本地用量</span>
            <button
              type="button"
              onClick={() => void refresh()}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              title="刷新统计"
            >
              <RefreshCw className={`size-3 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {!hasData ? (
            <p className="py-2 text-muted-foreground">今日暂无已结算对话记录。</p>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5 rounded-md bg-muted/40 p-2 text-[11px]">
                <div>
                  <div className="text-muted-foreground">估算费用</div>
                  <div className="font-semibold text-foreground">
                    {formatUsageCost(summary!.estimatedCostUsd)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">缓存命中</div>
                  <div className="font-semibold text-foreground">
                    {(summary!.cacheHitRate * 100).toFixed(0)}%
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">平均速度</div>
                  <div className="font-semibold text-foreground">
                    {summary!.avgOutputTps > 0 ? `${summary!.avgOutputTps} t/s` : '--'}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                {summary!.sources.map((src) => (
                  <div
                    key={`${src.sourceType}::${src.relayId}`}
                    className="flex items-center justify-between rounded border border-border/40 px-2 py-1.5"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Badge
                        variant={src.sourceType === 'relay' ? 'secondary' : 'outline'}
                        className="px-1.5 py-0 text-[10px]"
                      >
                        {src.relayName}
                      </Badge>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {formatUsageTokens(src.totalTokens)}
                      </span>
                    </div>
                    <div className="shrink-0 text-right text-[11px] tabular-nums">
                      <span className="font-medium text-foreground">
                        {formatUsageCost(src.estimatedCostUsd)}
                      </span>
                      {src.avgOutputTps > 0 ? (
                        <span className="ml-1.5 text-muted-foreground">{src.avgOutputTps}t/s</span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {hasFailover ? (
            <div className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11px]">
              <div className="flex items-center justify-between font-medium text-amber-700 dark:text-amber-300">
                <span>官方限额冷却中 · 已自动切中转</span>
                <button
                  type="button"
                  onClick={() => {
                    void window.api?.thirdPartyRelays?.clearOfficialCooldown?.().then(() => {
                      toast.success('已清除官方冷却状态，下一条消息将尝试切回官方')
                      void refresh()
                    })
                  }}
                  className="text-[10px] underline hover:opacity-80"
                >
                  立即尝试切回官方
                </button>
              </div>
              {failover?.cooldowns.map((cd) => (
                <div key={cd.protocol} className="text-muted-foreground">
                  {cd.protocol} 通道预计恢复：
                  {new Date(cd.cooldownUntil).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </div>
              ))}
              {failover?.sessionFailovers.map((sf) => (
                <div key={sf.sessionId} className="text-muted-foreground">
                  {sf.agentId} 已切至 {sf.profileName}（预计{' '}
                  {new Date(sf.officialResetsAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}{' '}
                  恢复）
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex justify-end border-t border-border/40 pt-2">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onOpenStats()
              }}
              className="text-[11px] font-medium text-primary hover:underline"
            >
              打开完整统计面板 →
            </button>
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
