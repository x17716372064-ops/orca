import { resolveFallbackModelForProfile } from '../../shared/third-party-relays/relay-failover'
import { resolveRelayConfigForLaunch } from '../../shared/third-party-relays/relay-resolver'
import type { ThirdPartyRelayConfig } from '../../shared/third-party-relays/relay-types'
import type {
  AutomaticAccountSwitchCut,
  AutomaticAccountSwitchResult,
  AutomaticSwitchProvider
} from '../providers/accounts/automatic-switch-adapter'

export type SessionRelayFailoverEntry = {
  sessionId: string
  agentId: string
  fallbackProfileId: string
  fallbackModel: string | null
  officialResetsAt: number
  activatedAt: number
}

const sessionFailovers = new Map<string, SessionRelayFailoverEntry>()

export function activateSessionRelayFailover(entry: SessionRelayFailoverEntry): void {
  sessionFailovers.set(entry.sessionId, entry)
}

export function getActiveSessionRelayFailover(
  sessionId: string | null | undefined,
  now = Date.now()
): SessionRelayFailoverEntry | null {
  if (!sessionId) {
    return null
  }
  const entry = sessionFailovers.get(sessionId)
  if (!entry) {
    return null
  }
  if (now >= entry.officialResetsAt) {
    sessionFailovers.delete(sessionId)
    return null
  }
  return entry
}

export function clearSessionRelayFailover(sessionId: string): void {
  sessionFailovers.delete(sessionId)
}

export function listActiveSessionRelayFailovers(now = Date.now()): SessionRelayFailoverEntry[] {
  const result: SessionRelayFailoverEntry[] = []
  for (const [id, entry] of sessionFailovers.entries()) {
    if (now >= entry.officialResetsAt) {
      sessionFailovers.delete(id)
    } else {
      result.push(entry)
    }
  }
  return result
}

export function tryActivateRelayFailoverForCuts(args: {
  provider: AutomaticSwitchProvider
  cuts: readonly AutomaticAccountSwitchCut[]
  relayConfig: ThirdPartyRelayConfig | undefined
  now?: number
}): AutomaticAccountSwitchResult | undefined {
  const firstCut = args.cuts[0]
  if (!firstCut || !args.relayConfig?.masterEnabled) {
    return undefined
  }
  const resolved = resolveRelayConfigForLaunch(args.relayConfig, {
    agentId: args.provider,
    workspaceId: firstCut.record?.location.workspaceId ?? null,
    selectedModel: firstCut.record?.options?.model ?? null
  })
  const fallbackProfile = resolved.fallbackProfileId
    ? resolved.profiles?.find((p) => p.id === resolved.fallbackProfileId && p.enabled)
    : resolved.profiles?.[0]
  if (!resolved.autoFallbackToRelay || !fallbackProfile) {
    return undefined
  }

  const now = args.now ?? Date.now()
  const activatedCuts: AutomaticAccountSwitchCut[] = []
  for (const item of args.cuts) {
    const resetAt =
      item.cut.resetsAt && item.cut.resetsAt > now ? item.cut.resetsAt : now + 5 * 60_000
    activateSessionRelayFailover({
      sessionId: item.id,
      agentId: args.provider,
      fallbackProfileId: fallbackProfile.id,
      fallbackModel:
        resolved.fallbackModel?.trim() ||
        resolveFallbackModelForProfile(item.record?.options?.model, fallbackProfile),
      officialResetsAt: resetAt,
      activatedAt: now
    })
    activatedCuts.push(item)
  }
  if (activatedCuts.length === 0) {
    return undefined
  }
  return {
    ...activatedCuts[0],
    movedTo: `relay:${fallbackProfile.id}`,
    handled: activatedCuts
  }
}

export async function runManagedSwitchWithRelayFallback(args: {
  provider: AutomaticSwitchProvider
  cuts: readonly AutomaticAccountSwitchCut[]
  automaticAccountSwitching: boolean
  relayConfig: ThirdPartyRelayConfig | undefined
  runOfficialSwitch: () => Promise<AutomaticAccountSwitchResult | undefined>
}): Promise<AutomaticAccountSwitchResult | undefined> {
  const officialSwitch = args.automaticAccountSwitching ? await args.runOfficialSwitch() : undefined
  if (officialSwitch && 'movedTo' in officialSwitch && officialSwitch.movedTo) {
    return officialSwitch
  }
  return (
    tryActivateRelayFailoverForCuts({
      provider: args.provider,
      cuts: args.cuts,
      relayConfig: args.relayConfig
    }) ?? officialSwitch
  )
}

export function resolveAutomaticSwitchAfterMs(
  relayConfig: ThirdPartyRelayConfig | undefined,
  provider: AutomaticSwitchProvider,
  configuredAfterMs: number
): number {
  const hasRelayFallback =
    relayConfig?.masterEnabled &&
    (relayConfig.bindings?.[provider]?.autoFallbackToRelay ||
      relayConfig.overrides?.some((o) => o.enabled && o.autoFallbackToRelay))
  return hasRelayFallback ? Math.min(configuredAfterMs, 0) : configuredAfterMs
}
