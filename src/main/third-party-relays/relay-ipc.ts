import { BrowserWindow, ipcMain } from 'electron'
import type { RelayProbeInput } from '../../shared/third-party-relays/relay-types'
import type { RelayUsageFilter } from '../../shared/third-party-relays/relay-usage-types'
import { isFullTrustUIRenderer } from '../ipc/ui'
import { probeRelayModels, testRelayConnection } from './relay-probe'
import {
  getRelaySecret,
  getRelaySecretsMeta,
  getThirdPartyRelayStore,
  setRelaySecret
} from './relay-secret-store'
import {
  clearRelayUsageStats,
  getRelayUsageSummary,
  getSessionLiveMetrics,
  getTurnLiveMetric,
  updateSessionUsageRoute
} from './relay-usage-store'
import { registerLiveMetricsBroadcaster } from './relay-live-metrics'
import { getGatewaySessionRoute, updateGatewaySessionRoute } from './relay-gateway-server'
import {
  clearGatewaySessionOverridesForScope,
  deleteGatewaySessionRoute
} from './relay-gateway-route-store'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { stopChat } from '../external-conversations/external-conversation-chat'
import {
  clearOfficialCooldown,
  listOfficialCooldowns,
  type GatewayProtocol
} from './relay-gateway-failover'
import { listActiveSessionRelayFailovers } from './relay-session-failover'

async function resolveProbeApiKey(input: RelayProbeInput): Promise<string | null> {
  if (input.apiKey && input.apiKey.trim()) {
    return input.apiKey.trim()
  }
  if (input.profileId) {
    return getRelaySecret(input.profileId)
  }
  return null
}

export function registerThirdPartyRelayHandlers(): void {
  registerLiveMetricsBroadcaster((snapshot) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('relays:live-metrics-updated', snapshot)
      }
    }
  })

  ipcMain.handle('relays:get-secrets-meta', async (event, profileIds: string[]) => {
    if (!isFullTrustUIRenderer(event.sender)) {
      return {}
    }
    if (!Array.isArray(profileIds)) {
      return {}
    }
    return getRelaySecretsMeta(profileIds.filter((id) => typeof id === 'string'))
  })

  ipcMain.handle(
    'relays:set-secret',
    async (event, payload: { profileId: string; apiKey: string | null }) => {
      if (!isFullTrustUIRenderer(event.sender)) {
        return { ok: false }
      }
      if (!payload || typeof payload.profileId !== 'string' || !payload.profileId.trim()) {
        return { ok: false }
      }
      await setRelaySecret(payload.profileId.trim(), payload.apiKey)
      return { ok: true }
    }
  )

  ipcMain.handle('relays:test-connection', async (event, input: RelayProbeInput) => {
    if (!isFullTrustUIRenderer(event.sender)) {
      return { ok: false, latencyMs: 0, message: 'Untrusted caller', testedAt: Date.now() }
    }
    const apiKey = await resolveProbeApiKey(input)
    return testRelayConnection({
      protocol: input.protocol,
      baseUrl: input.baseUrl,
      authMode: input.authMode,
      apiKey
    })
  })

  ipcMain.handle('relays:fetch-models', async (event, input: RelayProbeInput) => {
    if (!isFullTrustUIRenderer(event.sender)) {
      return { ok: false, latencyMs: 0, models: [], message: 'Untrusted caller' }
    }
    const apiKey = await resolveProbeApiKey(input)
    return probeRelayModels({
      protocol: input.protocol,
      baseUrl: input.baseUrl,
      authMode: input.authMode,
      apiKey
    })
  })

  ipcMain.handle('relays:get-usage-summary', async (event, filter?: RelayUsageFilter) => {
    if (!isFullTrustUIRenderer(event.sender)) {
      return getRelayUsageSummary({ period: 'today' })
    }
    return getRelayUsageSummary(filter)
  })

  ipcMain.handle('relays:get-turn-live-metric', async (event, turnId: string) => {
    if (!isFullTrustUIRenderer(event.sender) || !turnId) {
      return null
    }
    return getTurnLiveMetric(turnId)
  })

  ipcMain.handle('relays:get-session-live-metrics', async (event, sessionId: string) => {
    if (!isFullTrustUIRenderer(event.sender) || !sessionId) {
      return { sessionId: sessionId || '', latest: null, turns: {} }
    }
    return getSessionLiveMetrics(sessionId)
  })

  ipcMain.handle('relays:clear-usage-stats', async (event) => {
    if (!isFullTrustUIRenderer(event.sender)) {
      return { ok: false }
    }
    await clearRelayUsageStats()
    return { ok: true }
  })

  ipcMain.handle(
    'relays:set-session-route',
    async (event, payload: { sessionId: string; profileId: string | null; modelId: string }) => {
      if (!isFullTrustUIRenderer(event.sender) || !payload?.sessionId) {
        return { ok: false, gatewayUpdated: false }
      }
      const profiles = getThirdPartyRelayStore()?.getSettings().thirdPartyRelays?.profiles ?? []
      const profile = payload.profileId
        ? profiles.find((p) => p.id === payload.profileId)
        : undefined
      const existingRoute = getGatewaySessionRoute(payload.sessionId)
      const gatewayUpdated = updateGatewaySessionRoute(
        payload.sessionId,
        payload.profileId,
        payload.modelId
      )
      updateSessionUsageRoute(payload.sessionId, payload.profileId, payload.modelId, profile?.name)
      const crossedToRelay = !existingRoute && payload.profileId !== null
      const crossedToOfficial = Boolean(
        existingRoute?.activeProfileId && payload.profileId === null
      )
      const requiresRestart = crossedToRelay || crossedToOfficial
      if (requiresRestart) {
        if (crossedToOfficial) {
          deleteGatewaySessionRoute(payload.sessionId)
        }
        const host = getStructuredAgentSessionHost()
        if (host?.deps.store.getRecord(payload.sessionId)) {
          await stopChat(host, { sessionId: payload.sessionId }).catch(() => false)
        }
      }
      return { ok: true, gatewayUpdated, requiresRestart }
    }
  )

  ipcMain.handle('relays:get-session-route', async (event, sessionId: string) => {
    if (!isFullTrustUIRenderer(event.sender) || !sessionId) {
      return null
    }
    const route = getGatewaySessionRoute(sessionId)
    return route
      ? {
          profileId: route.failoverActive
            ? (route.failoverProfileId ?? null)
            : route.activeProfileId,
          modelId: route.failoverActive
            ? (route.failoverModelId ?? null)
            : (route.activeModelId ?? null),
          failoverActive: Boolean(route.failoverActive)
        }
      : null
  })

  ipcMain.handle('relays:get-failover-status', async (event) => {
    if (!isFullTrustUIRenderer(event.sender)) {
      return { cooldowns: [], sessionFailovers: [] }
    }
    const profiles = getThirdPartyRelayStore()?.getSettings().thirdPartyRelays?.profiles ?? []
    const profileNames = new Map(profiles.map((p) => [p.id, p.name]))
    return {
      cooldowns: listOfficialCooldowns(),
      sessionFailovers: listActiveSessionRelayFailovers().map((entry) => ({
        sessionId: entry.sessionId,
        agentId: entry.agentId,
        profileName: profileNames.get(entry.fallbackProfileId) ?? entry.fallbackProfileId,
        officialResetsAt: entry.officialResetsAt
      }))
    }
  })

  ipcMain.handle('relays:clear-official-cooldown', async (event, protocol?: GatewayProtocol) => {
    if (!isFullTrustUIRenderer(event.sender)) {
      return { ok: false }
    }
    if (protocol) {
      clearOfficialCooldown(protocol)
    } else {
      clearOfficialCooldown('anthropic')
      clearOfficialCooldown('openai')
      clearOfficialCooldown('gemini')
      clearOfficialCooldown('deepseek')
    }
    return { ok: true }
  })

  ipcMain.handle(
    'relays:clear-scope-session-overrides',
    async (event, payload: { workspaceId: string; agentId?: string }) => {
      if (!isFullTrustUIRenderer(event.sender) || !payload?.workspaceId) {
        return { ok: false, cleared: 0 }
      }
      const cleared = clearGatewaySessionOverridesForScope(payload.workspaceId, payload.agentId)
      return { ok: true, cleared }
    }
  )
}
