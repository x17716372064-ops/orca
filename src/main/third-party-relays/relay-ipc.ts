import { ipcMain } from 'electron'
import type { RelayProbeInput } from '../../shared/third-party-relays/relay-types'
import type { RelayUsageFilter } from '../../shared/third-party-relays/relay-usage-types'
import { isTrustedUIRenderer } from '../ipc/ui'
import { probeRelayModels, testRelayConnection } from './relay-probe'
import { getRelaySecret, getRelaySecretsMeta, setRelaySecret } from './relay-secret-store'
import {
  clearRelayUsageStats,
  getRelayUsageSummary,
  updateSessionUsageRoute
} from './relay-usage-store'
import { getGatewaySessionRoute, updateGatewaySessionRoute } from './relay-gateway-server'
import { getThirdPartyRelayStore } from './relay-secret-store'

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
  ipcMain.handle('relays:get-secrets-meta', async (event, profileIds: string[]) => {
    if (!isTrustedUIRenderer(event.sender)) {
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
      if (!isTrustedUIRenderer(event.sender)) {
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
    if (!isTrustedUIRenderer(event.sender)) {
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
    if (!isTrustedUIRenderer(event.sender)) {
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
    if (!isTrustedUIRenderer(event.sender)) {
      return getRelayUsageSummary({ period: 'today' })
    }
    return getRelayUsageSummary(filter)
  })

  ipcMain.handle('relays:clear-usage-stats', async (event) => {
    if (!isTrustedUIRenderer(event.sender)) {
      return { ok: false }
    }
    clearRelayUsageStats()
    return { ok: true }
  })

  ipcMain.handle(
    'relays:set-session-route',
    async (event, payload: { sessionId: string; profileId: string | null; modelId: string }) => {
      if (!isTrustedUIRenderer(event.sender) || !payload?.sessionId) {
        return { ok: false, gatewayUpdated: false }
      }
      const profiles = getThirdPartyRelayStore()?.getSettings().thirdPartyRelays?.profiles ?? []
      const profile = payload.profileId
        ? profiles.find((p) => p.id === payload.profileId)
        : undefined
      const gatewayUpdated = updateGatewaySessionRoute(
        payload.sessionId,
        payload.profileId,
        payload.modelId
      )
      updateSessionUsageRoute(payload.sessionId, payload.profileId, payload.modelId, profile?.name)
      return { ok: true, gatewayUpdated }
    }
  )

  ipcMain.handle('relays:get-session-route', async (event, sessionId: string) => {
    if (!isTrustedUIRenderer(event.sender) || !sessionId) {
      return null
    }
    const route = getGatewaySessionRoute(sessionId)
    return route ? { profileId: route.activeProfileId, modelId: route.activeModelId ?? null } : null
  })
}
