import { ipcRenderer } from 'electron'
import type {
  RelayFetchModelsResult,
  RelayProbeInput,
  RelaySecretMeta,
  RelayTestSummary
} from '../../shared/third-party-relays/relay-types'
import type {
  LiveTurnMetricSnapshot,
  RelayUsageFilter,
  RelayUsageSummary,
  SessionLiveMetricsPayload
} from '../../shared/third-party-relays/relay-usage-types'

export type RelayFailoverStatus = {
  cooldowns: {
    protocol: 'anthropic' | 'openai' | 'gemini' | 'deepseek'
    cooldownUntil: number
    backoffLevel: number
  }[]
  sessionFailovers: {
    sessionId: string
    agentId: string
    profileName: string
    officialResetsAt: number
  }[]
}

export type ThirdPartyRelaysApi = {
  getSecretsMeta: (profileIds: string[]) => Promise<Record<string, RelaySecretMeta>>
  setSecret: (profileId: string, apiKey: string | null) => Promise<{ ok: boolean }>
  testConnection: (input: RelayProbeInput) => Promise<RelayTestSummary>
  fetchModels: (input: RelayProbeInput) => Promise<RelayFetchModelsResult>
  getUsageSummary: (filter?: RelayUsageFilter) => Promise<RelayUsageSummary>
  clearUsageStats: () => Promise<{ ok: boolean }>
  getTurnLiveMetric: (turnId: string) => Promise<LiveTurnMetricSnapshot | null>
  getSessionLiveMetrics: (sessionId: string) => Promise<SessionLiveMetricsPayload>
  onLiveMetricsUpdated: (callback: (snapshot: LiveTurnMetricSnapshot) => void) => () => void
  setSessionRoute: (payload: {
    sessionId: string
    profileId: string | null
    modelId: string
  }) => Promise<{ ok: boolean; gatewayUpdated: boolean }>
  getSessionRoute: (sessionId: string) => Promise<{
    profileId: string | null
    modelId: string | null
    failoverActive?: boolean
  } | null>
  getFailoverStatus: () => Promise<RelayFailoverStatus>
  clearOfficialCooldown: (
    protocol?: 'anthropic' | 'openai' | 'gemini' | 'deepseek'
  ) => Promise<{ ok: boolean }>
  clearScopeSessionOverrides: (payload: {
    workspaceId: string
    agentId?: string
  }) => Promise<{ ok: boolean; cleared: number }>
}

export const thirdPartyRelaysApi: ThirdPartyRelaysApi = {
  getSecretsMeta: (profileIds) => ipcRenderer.invoke('relays:get-secrets-meta', profileIds),
  setSecret: (profileId, apiKey) => ipcRenderer.invoke('relays:set-secret', { profileId, apiKey }),
  testConnection: (input) => ipcRenderer.invoke('relays:test-connection', input),
  fetchModels: (input) => ipcRenderer.invoke('relays:fetch-models', input),
  getUsageSummary: (filter) => ipcRenderer.invoke('relays:get-usage-summary', filter),
  clearUsageStats: () => ipcRenderer.invoke('relays:clear-usage-stats'),
  getTurnLiveMetric: (turnId) => ipcRenderer.invoke('relays:get-turn-live-metric', turnId),
  getSessionLiveMetrics: (sessionId) =>
    ipcRenderer.invoke('relays:get-session-live-metrics', sessionId),
  onLiveMetricsUpdated: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: LiveTurnMetricSnapshot) => {
      callback(snapshot)
    }
    ipcRenderer.on('relays:live-metrics-updated', listener)
    return () => {
      ipcRenderer.removeListener('relays:live-metrics-updated', listener)
    }
  },
  setSessionRoute: (payload) => ipcRenderer.invoke('relays:set-session-route', payload),
  getSessionRoute: (sessionId) => ipcRenderer.invoke('relays:get-session-route', sessionId),
  getFailoverStatus: () => ipcRenderer.invoke('relays:get-failover-status'),
  clearOfficialCooldown: (protocol) =>
    ipcRenderer.invoke('relays:clear-official-cooldown', protocol),
  clearScopeSessionOverrides: (payload) =>
    ipcRenderer.invoke('relays:clear-scope-session-overrides', payload)
}
