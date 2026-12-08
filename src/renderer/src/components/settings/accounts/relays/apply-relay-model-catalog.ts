import { useAppStore } from '@/store/index'
import type { AgentSessionModelCatalogResult } from '../../../../../../shared/agent-session/agent-session-wire'
import { mergeThirdPartyRelayModelCatalog } from '../../../../../../shared/third-party-relays/relay-model-catalog'

export function withThirdPartyRelayModels(
  catalog: AgentSessionModelCatalogResult | undefined,
  agentId: string,
  workspaceId?: string | null
): AgentSessionModelCatalogResult | undefined {
  const state = useAppStore.getState()
  const relayConfig = state.settings?.thirdPartyRelays
  if (!relayConfig) {
    return catalog
  }
  const sepIndex = workspaceId ? workspaceId.indexOf('::') : -1
  const candidateRepoId = sepIndex > 0 && workspaceId ? workspaceId.slice(0, sepIndex) : null
  const projectId =
    candidateRepoId && state.repos.some((repo) => repo.id === candidateRepoId)
      ? candidateRepoId
      : null

  return mergeThirdPartyRelayModelCatalog(catalog, relayConfig, {
    agentId,
    workspaceId: workspaceId ?? null,
    projectId
  })
}
