import type {
  AgentBinding,
  FetchModelsResult,
  LaunchPreviewResult,
  ProfileProbeInput,
  ProfileSaveInput,
  ProfileTestResult,
  RelayStateSnapshot,
  ScopeOverride
} from './types'

declare module 'orca' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- Orca SDK declaration merging requires an interface
  interface PluginRequests {
    'state.get': {
      output: RelayStateSnapshot
    }
    'master.toggle': {
      input: { enabled: boolean }
      output: RelayStateSnapshot
    }
    'profile.save': {
      input: ProfileSaveInput
      output: RelayStateSnapshot
    }
    'profile.delete': {
      input: { id: string }
      output: RelayStateSnapshot
    }
    'profile.test': {
      input: ProfileProbeInput
      output: ProfileTestResult
    }
    'profile.fetchModels': {
      input: ProfileProbeInput
      output: FetchModelsResult
    }
    'binding.save': {
      input: Partial<AgentBinding> & { agentId: string }
      output: RelayStateSnapshot
    }
    'binding.delete': {
      input: { agentId: string }
      output: RelayStateSnapshot
    }
    'agent.register': {
      input: { agentId: string }
      output: RelayStateSnapshot
    }
    'override.save': {
      input: Omit<ScopeOverride, 'id' | 'updatedAt'> & { id?: string }
      output: RelayStateSnapshot
    }
    'override.delete': {
      input: { id: string }
      output: RelayStateSnapshot
    }
    'preview.resolve': {
      input: { agentId: string; workspaceId?: string | null; projectId?: string | null }
      output: LaunchPreviewResult
    }
    'logs.clear': {
      output: RelayStateSnapshot
    }
    'state.export': {
      output: { json: string }
    }
    'state.inspect': {
      input: { json: string }
      output: { profiles: number; overrides: number; enabled: boolean }
    }
    'state.import': {
      input: { json: string; confirmed: boolean }
      output: RelayStateSnapshot
    }
  }

  // oxlint-disable-next-line typescript/consistent-type-definitions -- Orca SDK declaration merging requires an interface
  interface PluginPanelEvents {
    'state.changed': RelayStateSnapshot
  }
}
