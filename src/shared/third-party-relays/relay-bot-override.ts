import type { Bot } from '../bot-types'
import { folderWorkspaceKey } from '../workspace/identity/workspace-scope'
import { createDefaultThirdPartyRelayConfig } from './relay-presets'
import type {
  RelayEffortLevel,
  RelayFastMode,
  ScopeRelayOverride,
  ThirdPartyRelayConfig
} from './relay-types'

export type CreatedBotRelaySelection = {
  profileId: string
  modelId: string
  effort: RelayEffortLevel | null
  fastMode: RelayFastMode | null
}

export function applyCreatedBotRelayOverrideToConfig(
  config: ThirdPartyRelayConfig | undefined,
  bot: Pick<Bot, 'id' | 'name' | 'agent' | 'folderWorkspaceId'>,
  selection: CreatedBotRelaySelection
): ThirdPartyRelayConfig {
  const base = config ?? createDefaultThirdPartyRelayConfig()
  const scopeId = folderWorkspaceKey(bot.folderWorkspaceId)
  const others = base.overrides.filter(
    (o) => !(o.scopeType === 'workspace' && o.scopeId === scopeId && o.agentId === bot.agent)
  )
  const nextOverride: ScopeRelayOverride = {
    id: `bot-${bot.id}`,
    scopeType: 'workspace',
    scopeId,
    scopeLabel: `Bot: ${bot.name}`,
    agentId: bot.agent,
    mode: 'relay',
    profileId: selection.profileId,
    profileIds: [selection.profileId],
    autoFallbackToRelay: false,
    fallbackProfileId: null,
    fallbackModel: null,
    fallbackEffort: selection.effort,
    fallbackFastMode: selection.fastMode,
    modelOverride: selection.modelId,
    envOverrides: {},
    argsOverride: [],
    enabled: true,
    updatedAt: Date.now()
  }
  return {
    ...base,
    masterEnabled: true,
    overrides: [...others, nextOverride]
  }
}
