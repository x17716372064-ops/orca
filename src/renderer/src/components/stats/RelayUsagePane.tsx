import { useCallback, useEffect, useState } from 'react'
import { Coins, Cpu, DatabaseZap, Gauge, RefreshCw, Trash2 } from 'lucide-react'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import type {
  RelayUsagePeriod,
  RelayUsageSummary
} from '../../../../shared/third-party-relays/relay-usage-types'
import { formatUsageCost } from './usage-overview-model'
import { formatUsageTokens } from '../../../../shared/third-party-relays/relay-usage-aggregator'
import { useTranslate } from '@/i18n/use-translate'

const PERIOD_OPTIONS: readonly {
  id: RelayUsagePeriod
  key: string
  fallback: string
}[] = [
  { id: 'today', key: 'auto.components.stats.RelayUsagePane.554a46eb21', fallback: '今日' },
  { id: '7d', key: 'auto.components.stats.RelayUsagePane.5109f16caa', fallback: '7 天' },
  { id: '30d', key: 'auto.components.stats.RelayUsagePane.319e45a225', fallback: '30 天' },
  { id: 'all', key: 'auto.components.stats.RelayUsagePane.33bdd3331f', fallback: '全部' }
]

function MetricCard({
  label,
  value,
  sub,
  icon
}: {
  label: string
  value: string
  sub: string
  icon: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border/50 bg-card/60 px-3.5 py-3">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted/60 text-muted-foreground">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="truncate text-base font-semibold leading-tight text-foreground">{value}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="truncate text-[11px] text-muted-foreground/80">{sub}</p>
      </div>
    </div>
  )
}

export function RelayUsagePane(): React.JSX.Element {
  const t = useTranslate()
  const periodOptions = PERIOD_OPTIONS.map(({ id, key, fallback }) => ({
    id,
    label: t(key, fallback)
  }))
  const [period, setPeriod] = useState<RelayUsagePeriod>('today')
  const [sourceFilter, setSourceFilter] = useState<string>('all')
  const [agentFilter, setAgentFilter] = useState<string>('all')
  const [summary, setSummary] = useState<RelayUsageSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)

  const loadSummary = useCallback(async () => {
    const api = window.api?.thirdPartyRelays
    if (!api?.getUsageSummary) {
      return
    }
    setLoading(true)
    void api
      .getUsageSummary({ period, sourceFilter, agentFilter })
      .then((next) => setSummary(next))
      .catch(() => undefined)
      .then(() => setLoading(false))
  }, [period, sourceFilter, agentFilter])

  useEffect(() => {
    void loadSummary()
  }, [loadSummary])

  const handleClear = async () => {
    if (!confirmClear) {
      setConfirmClear(true)
      window.setTimeout(() => setConfirmClear(false), 3000)
      return
    }
    setConfirmClear(false)
    const api = window.api?.thirdPartyRelays
    if (!api?.clearUsageStats) {
      return
    }
    await api.clearUsageStats()
    await loadSummary()
  }

  const totalTokens = summary?.totalTokens ?? 0
  const cachePct = summary ? `${(summary.cacheHitRate * 100).toFixed(1)}%` : '0%'
  const cacheReadRatio =
    totalTokens > 0 && summary ? (summary.cachedReadTokens / totalTokens) * 100 : 0
  const inputRatio = totalTokens > 0 && summary ? (summary.inputTokens / totalTokens) * 100 : 0
  const outputRatio = totalTokens > 0 && summary ? (summary.outputTokens / totalTokens) * 100 : 0
  const maxDayTokens = summary?.daily.reduce((m, d) => Math.max(m, d.totalTokens), 0) ?? 0
  const contextRatioText =
    summary && summary.peakContextWindowTokens > 0
      ? `（峰值 ${formatUsageTokens(summary.peakContextWindowTokens)}）`
      : ''

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={sourceFilter} onValueChange={setSourceFilter}>
            <SelectTrigger className="h-8 w-40">
              <SelectValue
                placeholder={t('auto.components.stats.RelayUsagePane.c95eaa61cf', '全部来源')}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {t('auto.components.stats.RelayUsagePane.407673b510', '全部来源（官方+中转）')}
              </SelectItem>
              <SelectItem value="official">
                {t('auto.components.stats.RelayUsagePane.1f5fd5d4d9', '仅官方直连')}
              </SelectItem>
              <SelectItem value="relay">
                {t('auto.components.stats.RelayUsagePane.9ec9172fec', '仅第三方中转')}
              </SelectItem>
              {(summary?.availableRelays ?? [])
                .filter((r) => r.sourceType === 'relay')
                .map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>

          <Select value={agentFilter} onValueChange={setAgentFilter}>
            <SelectTrigger className="h-8 w-32">
              <SelectValue
                placeholder={t('auto.components.stats.RelayUsagePane.b662273a58', '全部代理')}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {t('auto.components.stats.RelayUsagePane.b662273a58', '全部代理')}
              </SelectItem>
              {(summary?.availableAgents ?? []).map((agent) => (
                <SelectItem key={agent} value={agent}>
                  {agent}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-md border border-border/60 bg-muted/30 p-0.5">
            {periodOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`rounded px-2.5 py-1 text-xs transition-colors ${
                  period === opt.id
                    ? 'bg-background font-medium text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8"
            onClick={() => void loadSummary()}
            disabled={loading}
          >
            <RefreshCw className={`mr-1 size-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('auto.components.stats.RelayUsagePane.e7984c6944', '刷新')}
          </Button>
          <Button
            type="button"
            variant={confirmClear ? 'destructive' : 'ghost'}
            size="sm"
            className="h-8"
            onClick={() => void handleClear()}
          >
            <Trash2 className="mr-1 size-3.5" />
            {confirmClear
              ? t('auto.components.stats.RelayUsagePane.c8d7ce50bc', '确认清空?')
              : t('auto.components.stats.RelayUsagePane.5cc43a8dcc', '清空')}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label={t('auto.components.stats.RelayUsagePane.08068453d1', '估算费用')}
          value={formatUsageCost(summary?.estimatedCostUsd ?? 0)}
          sub={`缓存已省 ${formatUsageCost(summary?.cacheSavedUsd ?? 0)}`}
          icon={<Coins className="size-4" />}
        />
        <MetricCard
          label={t('auto.components.stats.RelayUsagePane.dbf95b3dea', 'Token 总量')}
          value={formatUsageTokens(totalTokens)}
          sub={`入 ${formatUsageTokens(summary?.inputTokens ?? 0)} · 出 ${formatUsageTokens(summary?.outputTokens ?? 0)}`}
          icon={<Cpu className="size-4" />}
        />
        <MetricCard
          label={t('auto.components.stats.RelayUsagePane.0b8525a6b4', '缓存命中率')}
          value={cachePct}
          sub={`读 ${formatUsageTokens(summary?.cachedReadTokens ?? 0)} · 写 ${formatUsageTokens(summary?.cachedWriteTokens ?? 0)}`}
          icon={<DatabaseZap className="size-4" />}
        />
        <MetricCard
          label={t('auto.components.stats.RelayUsagePane.62166a56d5', '平均输出速度')}
          value={summary?.avgOutputTps ? `${summary.avgOutputTps} tok/s` : '--'}
          sub={`峰值 ${summary?.peakOutputTps || 0} tok/s · ${summary?.totalTurns ?? 0} Turns`}
          icon={<Gauge className="size-4" />}
        />
      </div>

      <div className="space-y-3 rounded-lg border border-border/50 bg-card/50 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-foreground">
            {t('auto.components.stats.RelayUsagePane.781a9d1238', 'Token 构成与上下文占用')}
          </span>
          <span className="text-muted-foreground">
            {t('auto.components.stats.RelayUsagePane.9613e5af46', '平均上下文')}
            {formatUsageTokens(summary?.avgContextTokens ?? 0)}{' '}
            {t('auto.components.stats.RelayUsagePane.b450ac2dfa', '· 峰值')}{' '}
            {formatUsageTokens(summary?.peakContextTokens ?? 0)}
            {contextRatioText}
          </span>
        </div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted/60">
          <div
            className="bg-status-success/80 transition-all"
            style={{ width: `${cacheReadRatio}%` }}
            title={t('auto.components.stats.RelayUsagePane.95ced47023', 'Cache Read {{value0}}%', {
              value0: cacheReadRatio.toFixed(1)
            })}
          />
          <div
            className="bg-activity-bell-dot/80 transition-all"
            style={{ width: `${inputRatio}%` }}
            title={t('auto.components.stats.RelayUsagePane.304044d9aa', 'Input {{value0}}%', {
              value0: inputRatio.toFixed(1)
            })}
          />
          <div
            className="bg-status-warning/80 transition-all"
            style={{ width: `${outputRatio}%` }}
            title={t('auto.components.stats.RelayUsagePane.a49ba3aa3a', 'Output {{value0}}%', {
              value0: outputRatio.toFixed(1)
            })}
          />
        </div>
        <div className="flex flex-wrap gap-4 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-status-success/80" />
            {t('auto.components.stats.RelayUsagePane.26a27e127b', '缓存读取')}
            {formatUsageTokens(summary?.cachedReadTokens ?? 0)}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-activity-bell-dot/80" />
            {t('auto.components.stats.RelayUsagePane.ce916473c2', '新增输入')}
            {formatUsageTokens(summary?.inputTokens ?? 0)}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-status-warning/80" />
            {t('auto.components.stats.RelayUsagePane.894dde6158', '模型输出')}
            {formatUsageTokens(summary?.outputTokens ?? 0)}
          </span>
        </div>

        {(summary?.daily.length ?? 0) > 0 ? (
          <div className="border-t border-border/40 pt-3">
            <p className="mb-2 text-[11px] text-muted-foreground">
              {t('auto.components.stats.RelayUsagePane.7478231b05', '每日 Token 趋势')}
            </p>
            <div className="flex h-16 items-end gap-1">
              {summary!.daily.map((day) => {
                const heightPct =
                  maxDayTokens > 0 ? Math.max(8, (day.totalTokens / maxDayTokens) * 100) : 8
                return (
                  <div
                    key={day.date}
                    className="group relative flex flex-1 flex-col items-center justify-end"
                    title={t(
                      'auto.components.stats.RelayUsagePane.d7a8f4787a',
                      '{{value0}} | {{value1}} | {{value2}} | {{value3}} tok/s',
                      {
                        value0: day.date,
                        value1: formatUsageTokens(day.totalTokens),
                        value2: formatUsageCost(day.estimatedCostUsd),
                        value3: day.avgOutputTps
                      }
                    )}
                  >
                    <div
                      className="w-full max-w-6 rounded-t bg-primary/70 transition-colors group-hover:bg-primary"
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div className="rounded-lg border border-border/50 bg-card/50">
        <div className="border-b border-border/40 px-3.5 py-2.5 text-xs font-medium text-foreground">
          {t('auto.components.stats.RelayUsagePane.97ce823e6b', '模型与来源明细（本地实时记录）')}
        </div>
        {!summary || summary.breakdown.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            {t(
              'auto.components.stats.RelayUsagePane.0dc372c03d',
              '当前筛选条件下暂无对话记录。发起任意官方或中转会话后，此处将自动累计 Token、速度、缓存与上下文数据。'
            )}
          </div>
        ) : (
          <div className="scrollbar-sleek overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border/40 text-[11px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">
                    {t('auto.components.stats.RelayUsagePane.e761a75d23', '来源 / 代理 / 模型')}
                  </th>
                  <th className="px-2 py-2 text-right font-medium">
                    {t('auto.components.stats.RelayUsagePane.6e7c58e66d', 'Turns')}
                  </th>
                  <th className="px-2 py-2 text-right font-medium">
                    {t('auto.components.stats.RelayUsagePane.2809ee5266', '入 / 出 / 缓')}
                  </th>
                  <th className="px-2 py-2 text-right font-medium">
                    {t('auto.components.stats.RelayUsagePane.8214e8ac30', '缓存率')}
                  </th>
                  <th className="px-2 py-2 text-right font-medium">
                    {t('auto.components.stats.RelayUsagePane.7669bd28b1', '速度')}
                  </th>
                  <th className="px-2 py-2 text-right font-medium">
                    {t('auto.components.stats.RelayUsagePane.cd591a8d0e', '峰值上下文')}
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t('auto.components.stats.RelayUsagePane.08068453d1', '估算费用')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {summary.breakdown.map((row) => (
                  <tr key={row.key} className="hover:bg-muted/20">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <Badge variant={row.sourceType === 'relay' ? 'secondary' : 'outline'}>
                          {row.relayName}
                        </Badge>
                        <span className="text-muted-foreground">{row.agent}</span>
                        <span className="font-mono text-foreground">{row.model}</span>
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{row.turns}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                      {formatUsageTokens(row.inputTokens)} / {formatUsageTokens(row.outputTokens)} /{' '}
                      {formatUsageTokens(row.cachedReadTokens)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {(row.cacheHitRate * 100).toFixed(0)}%
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {row.avgOutputTps > 0
                        ? t('auto.components.stats.RelayUsagePane.bda3239cc4', '{{value0}} t/s', {
                            value0: row.avgOutputTps
                          })
                        : '--'}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                      {formatUsageTokens(row.peakContextTokens)}
                    </td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">
                      {formatUsageCost(row.estimatedCostUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
