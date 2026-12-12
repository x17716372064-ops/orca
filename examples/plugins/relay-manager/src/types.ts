export type RelayProtocol = 'anthropic' | 'openai' | 'gemini' | 'deepseek' | 'custom'

export type AuthMode =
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
  authMode: AuthMode
  apiKeyEnvName?: string
  defaultModel?: string
  extraEnv: Record<string, string>
  extraArgs: string[]
  enabled: boolean
  cachedModels: string[]
  lastTest?: RelayTestSummary
  updatedAt: number
}

export type RelayProfileView = RelayProfile & {
  hasKey: boolean
  keyHint?: string
}

export type AgentBinding = {
  agentId: string
  enabled: boolean
  profileId: string | null
  modelOverride?: string
  envOverrides: Record<string, string>
  argsOverride: string[]
}

export type ScopeType = 'workspace' | 'project'
export type OverrideMode = 'relay' | 'direct'

export type ScopeOverride = {
  id: string
  scopeType: ScopeType
  scopeId: string
  scopeLabel: string
  agentId: string
  mode: OverrideMode
  profileId: string | null
  modelOverride?: string
  envOverrides: Record<string, string>
  argsOverride: string[]
  enabled: boolean
  updatedAt: number
}

export type LaunchLogEntry = {
  id: string
  timestamp: number
  agentId: string
  workspaceId: string | null
  projectId: string | null
  source: ResolvedSource
  profileName: string | null
  injectedEnvKeys: string[]
  note?: string
}

export type RelayStoreState = {
  version: 1
  masterEnabled: boolean
  profiles: RelayProfile[]
  bindings: Record<string, AgentBinding>
  overrides: ScopeOverride[]
  discoveredAgents: string[]
  recentLogs: LaunchLogEntry[]
}

export type OrcaProjectInfo = {
  id: string
  name: string
  kind: 'git' | 'folder'
  hostId: string | null
  path: string
}

export type OrcaWorkspaceInfo = {
  id: string
  kind: 'worktree' | 'folder'
  name: string
  projectId: string | null
  projectName: string | null
  branch: string | null
  path: string
  hostId: string | null
}

export type FocusedWorkspaceInfo = {
  workspaceId: string | null
  displayName: string | null
  branch: string | null
  projectId: string | null
  projectName: string | null
}

export type RelayStateSnapshot = {
  masterEnabled: boolean
  profiles: RelayProfileView[]
  bindings: Record<string, AgentBinding>
  overrides: ScopeOverride[]
  discoveredAgents: string[]
  recentLogs: LaunchLogEntry[]
  projects: OrcaProjectInfo[]
  workspaces: OrcaWorkspaceInfo[]
  focused: FocusedWorkspaceInfo
}

export type ResolvedSource =
  | 'workspace'
  | 'project'
  | 'global'
  | 'direct'
  | 'bypass'
  | 'paused'
  | 'unresolved'

export type ResolvedConfig = {
  source: ResolvedSource
  shouldInject: boolean
  profile: RelayProfile | null
  modelOverride?: string
  envOverrides: Record<string, string>
  argsOverride: string[]
  reason: string
}

export type EnvPreviewItem = {
  key: string
  value: string
  masked: boolean
}

export type LaunchPreviewResult = {
  agentId: string
  source: ResolvedSource
  profileName: string | null
  reason: string
  env: EnvPreviewItem[]
  appendedArgs: string[]
}

export type ProfileSaveInput = {
  probe?: { models: string[]; test: ProfileTestResult }
  id?: string
  name: string
  protocol: RelayProtocol
  baseUrl: string
  authMode: AuthMode
  apiKeyEnvName?: string
  apiKey?: string
  clearApiKey?: boolean
  defaultModel?: string
  extraEnv: Record<string, string>
  extraArgs: string[]
  enabled: boolean
}

export type ProfileProbeInput = {
  clearApiKey?: boolean
  profileId?: string
  protocol: RelayProtocol
  baseUrl: string
  authMode: AuthMode
  apiKey?: string
}

export type ProfileTestResult = {
  ok: boolean
  latencyMs: number
  status?: number
  message: string
  testedAt: number
}

export type FetchModelsResult = {
  ok: boolean
  latencyMs: number
  status?: number
  models: string[]
  message: string
}
