import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useEffect, useState } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { resolveRelayConfigForLaunch } from '../../../../../shared/third-party-relays/relay-resolver'
import type { AgentSessionTokenUsage } from '../../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import type { SessionOptionDescriptor } from '../../../../../shared/native-chat/input/native-chat-session-options'
import type { NativeChatContextUsageSummary } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import {
  formatLiveMetricSegments,
  useSessionLiveMetrics,
  useTurnLiveMetric
} from './use-chat-live-metrics'

function LiveMetricTooltipContent({
  lines
}: {
  lines: { label: string; value: string }[]
}): React.JSX.Element {
  return (
    <div className="min-w-44 space-y-1 py-0.5 text-2xs">
      {lines.map((row) => (
        <div key={row.label} className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">{row.label}</span>
          <span className="font-mono font-medium">{row.value}</span>
        </div>
      ))}
    </div>
  )
}

function LiveMetricInlineLine({
  segments,
  isStreaming,
  className
}: {
  segments: NonNullable<ReturnType<typeof formatLiveMetricSegments>>
  isStreaming?: boolean
  className?: string
}): React.JSX.Element {
  const parts: string[] = []
  if (segments.modelText) {
    parts.push(segments.modelText)
  }
  if (segments.speedText) {
    parts.push(segments.speedText)
  }
  if (segments.contextText) {
    parts.push(segments.contextText)
  }
  if (segments.cacheText) {
    parts.push(segments.cacheText)
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild aria-describedby={undefined}>
        <div
          className={cn(
            'inline-flex max-w-full min-w-0 cursor-default items-center gap-1.5 text-2xs leading-none text-chat-foreground-faint select-none',
            className
          )}
        >
          {isStreaming ? (
            <span className="inline-block size-1.5 shrink-0 animate-pulse rounded-full bg-status-success" />
          ) : null}
          {segments.sourceTag ? (
            <span
              className={cn(
                'shrink-0 rounded px-1 py-0.5 text-3xs font-medium leading-none',
                segments.sourceTag.startsWith('⚡')
                  ? 'bg-status-warning-background text-status-warning-text '
                  : segments.sourceTag === '官方'
                    ? 'bg-status-success-background text-status-success '
                    : 'bg-activity-bell-dot/10 text-activity-bell-dot '
              )}
            >
              {segments.sourceTag}
            </span>
          ) : null}
          <span className="min-w-0 truncate font-mono">{parts.join(' · ')}</span>
        </div>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        <LiveMetricTooltipContent lines={segments.tooltipLines} />
      </TooltipContent>
    </Tooltip>
  )
}

export function NativeChatComposerLiveMetricsBar({
  room,
  editSession,
  launchPrompt,
  sessionOptionsSnapshot,
  sessionId,
  agent,
  worktreeId,
  isWorking,
  contextUsage
}: {
  room?: unknown
  editSession?: unknown
  launchPrompt?: unknown
  sessionOptionsSnapshot?: readonly SessionOptionDescriptor[]
  sessionId?: string
  agent?: string
  worktreeId?: string | null
  isWorking?: boolean
  contextUsage?: NativeChatContextUsageSummary | null
}): React.JSX.Element | null {
  const relays = useAppStoreKey('settings', (s) => s?.thirdPartyRelays)
  const profiles = relays?.profiles
  const [routeModel, setRouteModel] = useState<string | null>(null)
  useEffect(() => {
    const getRoute = window.api?.thirdPartyRelays?.getSessionRoute
    if (!sessionId || !getRoute || room || editSession || launchPrompt) {
      setRouteModel(null)
      return
    }
    let cancelled = false
    void getRoute(sessionId).then((route) => {
      if (!cancelled) {
        setRouteModel(route?.modelId ?? null)
      }
    })
    return () => {
      cancelled = true
    }
  }, [sessionId, relays, room, editSession, launchPrompt])
  const resolvedRelay =
    !routeModel && agent && relays
      ? resolveRelayConfigForLaunch(relays, {
          agentId: agent,
          workspaceId: worktreeId ?? null
        })
      : null
  const configuredRelayModel =
    resolvedRelay?.shouldInject && resolvedRelay.profile && !resolvedRelay.autoFallbackToRelay
      ? (resolvedRelay.modelOverride || resolvedRelay.profile.defaultModel || '').trim() || null
      : null
  const modelOpt = sessionOptionsSnapshot?.find((o) => o.id === 'model')
  const fallbackModel =
    routeModel ??
    configuredRelayModel ??
    (modelOpt?.kind.type === 'select'
      ? (modelOpt.kind.reportedValue ?? modelOpt.kind.currentValue)
      : null)
  const snapshot = useSessionLiveMetrics(
    room || editSession || launchPrompt ? undefined : sessionId
  )
  if (room || editSession || launchPrompt) {
    return null
  }
  const segments = formatLiveMetricSegments({
    snapshot,
    contextUsage,
    fallbackModel,
    profiles,
    isWorking
  })
  if (!segments) {
    return null
  }
  return (
    <div className="mb-1 flex items-center justify-between px-1">
      <LiveMetricInlineLine
        segments={segments}
        isStreaming={Boolean(isWorking || snapshot?.status === 'streaming')}
      />
    </div>
  )
}

export function NativeChatMessageLiveMetricsChip({
  turnId,
  model,
  usage,
  durationMs
}: {
  turnId?: string
  model?: string
  usage?: AgentSessionTokenUsage
  durationMs?: number
}): React.JSX.Element | null {
  const snapshot = useTurnLiveMetric({ turnId, model, usage, durationMs })
  const segments = formatLiveMetricSegments({ snapshot })
  if (!segments) {
    return null
  }
  return (
    <LiveMetricInlineLine
      segments={segments}
      className="ml-1.5 min-w-0 shrink opacity-85 transition-opacity hover:opacity-100"
    />
  )
}
