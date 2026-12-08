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
  extraModelIds: readonly string[] = []
): {
  patchEntries: Record<string, unknown>[]
  apiKey: string | null
} | null {
  const resolved = resolveRelayConfigForLaunch(relayConfig, { agentId: 'dsh' })
  if (!resolved.shouldInject || !resolved.profile) {
    return null
  }
  const profile = resolved.profile
  const baseUrl = normalizeRelayBaseUrl(profile.baseUrl)
  if (!baseUrl) {
    return null
  }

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

  pushModel(resolved.modelOverride)
  pushModel(profile.defaultModel)
  for (const extra of extraModelIds) {
    pushModel(extra)
  }
  for (const cached of profile.cachedModels ?? []) {
    pushModel(cached)
  }
  if (modelIds.length === 0) {
    pushModel('deepseek-chat')
    pushModel('deepseek-reasoner')
  }

  const apiKey = getCachedRelaySecret(profile.id)
  const patchEntries: Record<string, unknown>[] = [
    {
      id: 'llm-pi-ai',
      config: {
        providers: {
          [ORCA_DSH_RELAY_PROVIDER_ID]: {
            displayName: profile.name,
            apiKeyEnv: ORCA_DSH_RELAY_API_KEY_ENV,
            api: resolveDshPiAiApi(profile),
            baseURL: baseUrl,
            models: modelIds.map((id) => ({ id, name: id }))
          }
        }
      }
    }
  ]

  return { patchEntries, apiKey }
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
  const built = buildDshRelayPatchEntries(relayConfig, envModels)
  if (!built) {
    return null
  }

  const patchPath = join(dir, 'orca-dsh-relay.patch.json')
  await writeFile(patchPath, JSON.stringify(built.patchEntries), { mode: 0o600 })

  const nextEnv: Record<string, string> = {}
  if (built.apiKey) {
    nextEnv[ORCA_DSH_RELAY_API_KEY_ENV] = built.apiKey
  }
  return { patchPath, env: nextEnv }
}
