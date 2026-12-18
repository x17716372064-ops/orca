import type { Bot } from '../bot-types'
import { folderWorkspaceKey } from '../workspace/identity/workspace-scope'
import { createDefaultThirdPartyRelayConfig } from './relay-presets'
import {
  encodeRelayModelId,
  resolveRelayConfigForLaunch,
  stripRelayModelPrefix
} from './relay-resolver'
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

function isRelayConfig(value: unknown): value is ThirdPartyRelayConfig {
  return (
    typeof value === 'object' &&
    value !== null &&
    'profiles' in value &&
    Array.isArray(value.profiles)
  )
}

export function resolveFixedRelaySeedOptions(
  config: unknown,
  args: {
    agentId: string
    worktree: string
    repos?: readonly { id: string }[]
    seedOptions: Record<string, string> | undefined
    explicitModel?: string
  }
): {
  options: Record<string, string> | undefined
  rawSelectedModel: string | null
} {
  const relayConfig = isRelayConfig(config) ? config : undefined
  const seed = args.seedOptions
  const initialRawModel = seed?.model ?? null
  const normalizedWorkspaceId = args.worktree.startsWith('id:')
    ? args.worktree.slice(3)
    : args.worktree
  const sepIndex = normalizedWorkspaceId.indexOf('::')
  const candidateRepoId = sepIndex > 0 ? normalizedWorkspaceId.slice(0, sepIndex) : null
  const projectId =
    candidateRepoId && args.repos?.some((repo) => repo.id === candidateRepoId)
      ? candidateRepoId
      : null
  const explicitResolved = args.explicitModel
    ? resolveRelayConfigForLaunch(relayConfig, {
        agentId: args.agentId,
        workspaceId: normalizedWorkspaceId || null,
        projectId,
        selectedModel: args.explicitModel
      })
    : null
  if (explicitResolved?.coexistWithOfficial && !explicitResolved.shouldInject) {
    return {
      options: seed?.model ? { ...seed, model: stripRelayModelPrefix(seed.model) } : seed,
      rawSelectedModel: initialRawModel
    }
  }
  const resolved = resolveRelayConfigForLaunch(relayConfig, {
    agentId: args.agentId,
    workspaceId: normalizedWorkspaceId || null,
    projectId,
    selectedModel: null
  })
  if (resolved.shouldInject && resolved.profile && !resolved.autoFallbackToRelay) {
    const targetModel = stripRelayModelPrefix(
      resolved.modelOverride || resolved.profile.defaultModel || ''
    ).trim()
    if (targetModel) {
      const nextOptions: Record<string, string> = {
        ...seed,
        model: targetModel
      }
      if (resolved.fallbackEffort) {
        nextOptions.effort = resolved.fallbackEffort
      }
      if (resolved.fallbackFastMode === 'fast') {
        nextOptions.fastMode = 'true'
        if (args.agentId === 'codex') {
          nextOptions.serviceTier = 'fast'
        }
      } else if (resolved.fallbackFastMode === 'standard') {
        nextOptions.fastMode = 'false'
        if (args.agentId === 'codex') {
          nextOptions.serviceTier = 'default'
        }
      }
      const rawSelectedModel =
        args.agentId === 'dsh'
          ? `orca-relay/${targetModel}`
          : encodeRelayModelId(resolved.profile.id, targetModel)
      return { options: nextOptions, rawSelectedModel }
    }
  }
  return {
    options: seed?.model ? { ...seed, model: stripRelayModelPrefix(seed.model) } : seed,
    rawSelectedModel: initialRawModel
  }
}
