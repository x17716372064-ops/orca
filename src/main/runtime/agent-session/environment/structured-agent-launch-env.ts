import { buildConfiguredProxyEnv } from '../../../../shared/network/network-proxy'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { resolveTuiAgentLaunchEnv } from '../../../../shared/agent-launch/choices/tui-agent-launch-defaults'
import { overlayEnvironmentVariables } from '../../../../shared/shell/launch/environment-overlay'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import {
  buildRelayLaunchInjection,
  parseRelayModelId,
  resolveRelayConfigForLaunch
} from '../../../../shared/third-party-relays/relay-env-builder'
import {
  getCachedRelaySecret,
  getThirdPartyRelayStore
} from '../../../third-party-relays/relay-secret-store'
import {
  getRelayGatewayPortSync,
  registerGatewayRoute,
  RELAY_GATEWAY_PLACEHOLDER_KEY
} from '../../../third-party-relays/relay-gateway-server'
import { getActiveSessionRelayFailover } from '../../../third-party-relays/relay-session-failover'

export type StructuredAgentLaunchEnvSettings = Pick<
  GlobalSettings,
  'agentDefaultEnv' | 'httpProxyUrl' | 'httpProxyBypassRules' | 'thirdPartyRelays'
>

/** The configured proxy minus every spelling of a variable an override sets; proxy readers prefer
 * the lowercase name, so a leftover alias would mask the user's own value on any platform. */
function configuredProxyEnvUnder(
  settings: Partial<StructuredAgentLaunchEnvSettings>,
  overrides: readonly Readonly<Record<string, string>>[]
): Record<string, string> {
  const overridden = new Set(
    overrides.flatMap((env) => Object.keys(env).map((key) => key.toUpperCase()))
  )
  return Object.fromEntries(
    Object.entries(buildConfiguredProxyEnv(settings)).filter(
      ([key]) => !overridden.has(key.toUpperCase())
    )
  )
}

/** Keep pushed CODEX_HOME only on Codex's own overlay; other chats get it at spawn composition. */
export function scopeHostAccountLaunchEnv(
  agent: string,
  accountEnv: Readonly<Record<string, string>>
): Readonly<Record<string, string>> {
  if (agent === 'codex' || !Object.hasOwn(accountEnv, 'CODEX_HOME')) {
    return accountEnv
  }
  const { CODEX_HOME: _omitted, ...scoped } = accountEnv
  return scoped
}

/** The settings overlay with the host's account overlay for `agent` on top: the configured proxy, as
 * terminals get it, under the agent's own env and account. */
export function structuredAgentLaunchEnv(
  agent: string,
  settings: Partial<StructuredAgentLaunchEnvSettings>,
  accountEnv: Readonly<Record<string, string>>,
  platform: NodeJS.Platform = process.platform,
  workspaceId?: string | null,
  selectedModel?: string | null,
  sessionId?: string | null
): Record<string, string> {
  const agentEnv = isTuiAgent(agent) ? resolveTuiAgentLaunchEnv(agent, settings) : {}
  const scopedAccountEnv = scopeHostAccountLaunchEnv(agent, accountEnv)
  const normalizedWorkspaceId = workspaceId?.startsWith('id:')
    ? workspaceId.slice(3)
    : (workspaceId ?? null)
  let projectId: string | null = null
  if (normalizedWorkspaceId) {
    const sepIndex = normalizedWorkspaceId.indexOf('::')
    const candidateRepoId = sepIndex > 0 ? normalizedWorkspaceId.slice(0, sepIndex) : null
    const store = getThirdPartyRelayStore()
    if (candidateRepoId && store?.getRepos().some((repo) => repo.id === candidateRepoId)) {
      projectId = candidateRepoId
    }
  }
  const rawResolvedRelay = resolveRelayConfigForLaunch(settings.thirdPartyRelays, {
    agentId: agent,
    workspaceId: normalizedWorkspaceId,
    projectId,
    selectedModel: selectedModel ?? null
  })
  const resolvedRelay =
    rawResolvedRelay.coexistWithOfficial &&
    selectedModel?.trim() &&
    !parseRelayModelId(selectedModel.trim())
      ? {
          ...rawResolvedRelay,
          source: 'direct' as const,
          shouldInject: false,
          profile: null,
          modelOverride: undefined
        }
      : rawResolvedRelay
  const sessionFailover =
    resolvedRelay.autoFallbackToRelay && !resolvedRelay.shouldInject
      ? getActiveSessionRelayFailover(sessionId)
      : null
  const failoverProfile = sessionFailover
    ? (resolvedRelay.profiles?.find((p) => p.id === sessionFailover.fallbackProfileId) ?? null)
    : null
  const effectiveRelay =
    failoverProfile && sessionFailover
      ? {
          ...resolvedRelay,
          shouldInject: true,
          profile: failoverProfile,
          modelOverride: sessionFailover.fallbackModel ?? resolvedRelay.modelOverride
        }
      : resolvedRelay

  let relayEnv =
    effectiveRelay.shouldInject && effectiveRelay.profile
      ? buildRelayLaunchInjection(
          effectiveRelay,
          getCachedRelaySecret(effectiveRelay.profile.id),
          agent,
          agent
        ).env
      : {}

  const gatewayPort = getRelayGatewayPortSync()
  const profiles =
    effectiveRelay.profiles ?? (effectiveRelay.profile ? [effectiveRelay.profile] : [])
  const gatewayProtocol =
    agent === 'claude' || agent === 'claude-agent-teams' || agent === 'droid'
      ? 'anthropic'
      : agent === 'codex' ||
          agent === 'opencode' ||
          agent === 'opencode2' ||
          agent === 'qwen-code' ||
          agent === 'kimi' ||
          agent === 'grok'
        ? 'openai'
        : agent === 'gemini'
          ? 'gemini'
          : agent === 'dsh'
            ? 'deepseek'
            : null
  const activeProfileId =
    effectiveRelay.shouldInject && effectiveRelay.profile ? effectiveRelay.profile.id : null
  const supportsOfficialGateway =
    agent === 'codex'
      ? Boolean(accountEnv.OPENAI_API_KEY?.trim())
      : agent === 'gemini'
        ? Boolean(accountEnv.GEMINI_API_KEY?.trim())
        : gatewayProtocol !== null
  const useGateway = Boolean(
    sessionId &&
    gatewayPort &&
    gatewayProtocol &&
    profiles.length > 0 &&
    gatewayProtocol !== 'deepseek' &&
    (activeProfileId !== null ||
      (Boolean(settings.thirdPartyRelays?.masterEnabled) && supportsOfficialGateway))
  )

  if (useGateway && sessionId && gatewayPort && gatewayProtocol) {
    const activeModelId =
      activeProfileId && effectiveRelay.profile
        ? effectiveRelay.modelOverride || effectiveRelay.profile.defaultModel || null
        : null
    registerGatewayRoute(
      sessionId,
      {
        agentId: agent,
        protocol: gatewayProtocol,
        workspaceId: normalizedWorkspaceId,
        projectId,
        activeProfileId,
        activeModelId,
        autoFallbackToRelay: Boolean(effectiveRelay.autoFallbackToRelay),
        fallbackProfileId: effectiveRelay.fallbackProfileId ?? null,
        fallbackModel: effectiveRelay.fallbackModel ?? null,
        fallbackEffort: effectiveRelay.fallbackEffort ?? null,
        fallbackFastMode: effectiveRelay.fallbackFastMode ?? null,
        failoverActive: Boolean(sessionFailover),
        failoverProfileId: sessionFailover?.fallbackProfileId ?? null,
        failoverModelId: sessionFailover?.fallbackModel ?? null,
        profiles
      },
      sessionId
    )
    const gatewayUrl = `http://127.0.0.1:${gatewayPort}/r/${encodeURIComponent(sessionId)}`
    if (gatewayProtocol === 'anthropic') {
      relayEnv = { ...relayEnv, ANTHROPIC_BASE_URL: gatewayUrl }
      if (activeProfileId) {
        relayEnv.ANTHROPIC_AUTH_TOKEN = RELAY_GATEWAY_PLACEHOLDER_KEY
      } else {
        delete relayEnv.ANTHROPIC_AUTH_TOKEN
        delete relayEnv.ANTHROPIC_API_KEY
      }
    } else if (gatewayProtocol === 'openai') {
      relayEnv = { ...relayEnv, OPENAI_BASE_URL: gatewayUrl }
      if (activeProfileId) {
        relayEnv.OPENAI_API_KEY = RELAY_GATEWAY_PLACEHOLDER_KEY
      }
    } else if (gatewayProtocol === 'gemini') {
      relayEnv = { ...relayEnv, GOOGLE_GEMINI_BASE_URL: gatewayUrl }
      if (activeProfileId) {
        relayEnv.GEMINI_API_KEY = RELAY_GATEWAY_PLACEHOLDER_KEY
      }
    } else if (gatewayProtocol === 'deepseek') {
      relayEnv = { ...relayEnv, DEEPSEEK_BASE_URL: gatewayUrl }
    }
  }
  if (agent === 'dsh') {
    relayEnv = {
      ...relayEnv,
      ...(normalizedWorkspaceId ? { ORCA_DSH_RELAY_WORKSPACE_ID: normalizedWorkspaceId } : {}),
      ...(projectId ? { ORCA_DSH_RELAY_PROJECT_ID: projectId } : {}),
      ...(selectedModel ? { ORCA_DSH_RELAY_SELECTED_MODEL: selectedModel } : {})
    }
  }
  const baseEnv = overlayEnvironmentVariables(
    overlayEnvironmentVariables(
      configuredProxyEnvUnder(settings, [agentEnv, scopedAccountEnv, relayEnv]),
      agentEnv,
      platform
    ),
    scopedAccountEnv,
    platform
  )
  return Object.keys(relayEnv).length > 0
    ? overlayEnvironmentVariables(baseEnv, relayEnv, platform)
    : baseEnv
}

/** The same overlay for a launch that has no account binding yet. */
export function structuredAgentSettingsEnv(
  agent: string,
  settings: Partial<StructuredAgentLaunchEnvSettings>,
  platform: NodeJS.Platform = process.platform
): Record<string, string> {
  return structuredAgentLaunchEnv(agent, settings, {}, platform)
}
