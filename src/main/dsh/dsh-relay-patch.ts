import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizeRelayBaseUrl } from '../../shared/third-party-relays/relay-text'
import { resolveRelayConfigForLaunch } from '../../shared/third-party-relays/relay-resolver'
import type {
  RelayProfile,
  ThirdPartyRelayConfig
} from '../../shared/third-party-relays/relay-types'
import {
  getCachedRelaySecret,
  getThirdPartyRelayStore
} from '../third-party-relays/relay-secret-store'

export const ORCA_DSH_RELAY_API_KEY_ENV = 'ORCA_DSH_RELAY_API_KEY'
const ORCA_DSH_RELAY_PROVIDER_ID = 'orca-relay'

function resolveDshPiAiApi(profile: RelayProfile): string {
  if (
    profile.protocol === 'anthropic' ||
    profile.authMode === 'anthropic-token' ||
    profile.authMode === 'anthropic-api-key'
  ) {
    return 'anthropic-messages'
  }
  if (profile.protocol === 'gemini' || profile.authMode === 'gemini-api-key') {
    return 'google-generative-ai'
  }
  return 'openai-completions'
}

export function buildDshRelayPatchEntries(
  relayConfig: ThirdPartyRelayConfig | undefined,
  extraModelIds: readonly string[] = [],
  target?: { workspaceId?: string | null; projectId?: string | null; selectedModel?: string | null }
): {
  patchEntries: Record<string, unknown>[]
  apiKey: string | null
  env: Record<string, string>
} | null {
  const resolved = resolveRelayConfigForLaunch(relayConfig, {
    agentId: 'dsh',
    workspaceId: target?.workspaceId ?? null,
    projectId: target?.projectId ?? null,
    selectedModel: target?.selectedModel ?? null
  })
  const profiles =
    resolved.profiles && resolved.profiles.length > 0
      ? resolved.profiles
      : resolved.profile
        ? [resolved.profile]
        : []
  if (profiles.length === 0) {
    return null
  }

  const providersConfig: Record<string, unknown> = {}
  const env: Record<string, string> = {}
  let primaryApiKey: string | null = null

  profiles.forEach((profile, index) => {
    const baseUrl = normalizeRelayBaseUrl(profile.baseUrl)
    if (!baseUrl) {
      return
    }
    const providerId =
      index === 0 ? ORCA_DSH_RELAY_PROVIDER_ID : `${ORCA_DSH_RELAY_PROVIDER_ID}-${index + 1}`
    const apiKeyEnv =
      index === 0 ? ORCA_DSH_RELAY_API_KEY_ENV : `${ORCA_DSH_RELAY_API_KEY_ENV}_${index + 1}`

    const seen = new Set<string>()
    const modelIds: string[] = []
    const pushModel = (raw: string | undefined): void => {
      const id = raw?.trim()
      if (!id || seen.has(id)) {
        return
      }
      seen.add(id)
      modelIds.push(id)
    }

    if (index === 0) {
      pushModel(resolved.modelOverride)
    }
    pushModel(profile.defaultModel)
    if (index === 0) {
      for (const extra of extraModelIds) {
        pushModel(extra)
      }
    }
    for (const cached of profile.cachedModels ?? []) {
      pushModel(cached)
    }
    if (modelIds.length === 0) {
      pushModel('deepseek-chat')
      pushModel('deepseek-reasoner')
    }

    const secret = getCachedRelaySecret(profile.id)
    if (index === 0) {
      primaryApiKey = secret
    }
    if (secret) {
      env[apiKeyEnv] = secret
    }

    providersConfig[providerId] = {
      displayName: profile.name,
      apiKeyEnv,
      api: resolveDshPiAiApi(profile),
      baseURL: baseUrl,
      models: modelIds.map((id) => ({ id, name: id }))
    }
  })

  if (Object.keys(providersConfig).length === 0) {
    return null
  }

  return {
    patchEntries: [{ id: 'llm-pi-ai', config: { providers: providersConfig } }],
    apiKey: primaryApiKey,
    env
  }
}

export async function writeDshRelayPatchInFolder(
  dir: string,
  env: Record<string, string | undefined>
): Promise<{ patchPath: string; env: Record<string, string> } | null> {
  const store = getThirdPartyRelayStore()
  const relayConfig = store?.getSettings().thirdPartyRelays
  const envModels = [env.ANTHROPIC_MODEL, env.DEEPSEEK_MODEL, env.OPENAI_MODEL].filter(
    (item): item is string => Boolean(item && item.trim())
  )
  const built = buildDshRelayPatchEntries(relayConfig, envModels, {
    workspaceId: env.ORCA_DSH_RELAY_WORKSPACE_ID ?? null,
    projectId: env.ORCA_DSH_RELAY_PROJECT_ID ?? null,
    selectedModel: env.ORCA_DSH_RELAY_SELECTED_MODEL ?? null
  })
  if (!built) {
    return null
  }

  const patchPath = join(dir, 'orca-dsh-relay.patch.json')
  await writeFile(patchPath, JSON.stringify(built.patchEntries), { mode: 0o600 })

  return { patchPath, env: built.env }
}
