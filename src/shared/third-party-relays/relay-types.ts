export type RelayProtocol = 'anthropic' | 'openai' | 'gemini' | 'deepseek' | 'custom'

export type RelayEffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export type RelayFastMode = 'fast' | 'standard'

export type RelayAuthMode =
  | 'anthropic-token'
  | 'anthropic-api-key'
  | 'openai-api-key'
  | 'gemini-api-key'
  | 'deepseek-api-key'
  | 'custom-env'

export type RelayTestSummary = {
  ok: boolean
  latencyMs: number
  status?: number
  message: string
  testedAt: number
}

export type RelayProfile = {
  id: string
  name: string
  protocol: RelayProtocol
  baseUrl: string
  authMode: RelayAuthMode
  apiKeyEnvName?: string
  defaultModel?: string
  extraEnv: Record<string, string>
  extraArgs: string[]
  enabled: boolean
  cachedModels: string[]
  lastTest?: RelayTestSummary
  updatedAt: number
}

export type AgentRelayBinding = {
  agentId: string
  enabled: boolean
  profileId: string | null
  profileIds?: string[]
  modelOverride?: string
  coexistWithOfficial?: boolean
  autoFallbackToRelay?: boolean
  fallbackProfileId?: string | null
  fallbackModel?: string | null
  fallbackEffort?: RelayEffortLevel | null
  fallbackFastMode?: RelayFastMode | null
  envOverrides: Record<string, string>
  argsOverride: string[]
}

export type RelayScopeType = 'workspace' | 'project'
export type RelayOverrideMode = 'relay' | 'direct'

export type ScopeRelayOverride = {
  id: string
  scopeType: RelayScopeType
  scopeId: string
  scopeLabel: string
  agentId: string
  mode: RelayOverrideMode
  profileId: string | null
  profileIds?: string[]
  modelOverride?: string
  coexistWithOfficial?: boolean
  autoFallbackToRelay?: boolean
  fallbackProfileId?: string | null
  fallbackModel?: string | null
  fallbackEffort?: RelayEffortLevel | null
  fallbackFastMode?: RelayFastMode | null
  envOverrides: Record<string, string>
  argsOverride: string[]
  enabled: boolean
  updatedAt: number
}

export type ThirdPartyRelayConfig = {
  version: 1
  masterEnabled: boolean
  showChatLiveMetrics?: boolean
  profiles: RelayProfile[]
  bindings: Record<string, AgentRelayBinding>
  overrides: ScopeRelayOverride[]
  customAgents: string[]
}

export type ThirdPartyRelaysGlobalSettings = {
  thirdPartyRelays?: ThirdPartyRelayConfig
}

export type RelaySecretMeta = {
  hasKey: boolean
  keyHint?: string
}

export type RelayProbeInput = {
  profileId?: string
  protocol: RelayProtocol
  baseUrl: string
  authMode: RelayAuthMode
  apiKey?: string
}

export type RelayFetchModelsResult = {
  ok: boolean
  latencyMs: number
  status?: number
  models: string[]
  message: string
}

export type ResolvedRelayConfig = {
  source: 'workspace' | 'project' | 'global' | 'direct' | 'bypass' | 'paused'
  shouldInject: boolean
  profile: RelayProfile | null
  profiles?: RelayProfile[]
  coexistWithOfficial?: boolean
  autoFallbackToRelay?: boolean
  fallbackProfileId?: string | null
  fallbackModel?: string | null
  fallbackEffort?: RelayEffortLevel | null
  fallbackFastMode?: RelayFastMode | null
  modelOverride?: string
  envOverrides: Record<string, string>
  argsOverride: string[]
  reason: string
}
