import { appendRelayCliArgs, normalizeRelayBaseUrl } from './relay-text'
import { stripRelayModelPrefix } from './relay-resolver'
import type { ResolvedRelayConfig } from './relay-types'

export {
  formatRelayEnvText,
  maskRelaySecret,
  normalizeRelayBaseUrl,
  parseRelayEnvText
} from './relay-text'
export {
  encodeRelayModelId,
  getBindingProfileIds,
  parseRelayModelId,
  resolveRelayConfigForLaunch,
  stripRelayModelPrefix
} from './relay-resolver'

export function buildRelayLaunchInjection(
  resolved: ResolvedRelayConfig,
  apiKey: string | null,
  baseCommand: string,
  agentId: string
): { env: Record<string, string>; command: string } {
  if (!resolved.shouldInject || !resolved.profile) {
    return { env: {}, command: baseCommand }
  }

  const profile = resolved.profile
  const env: Record<string, string> = {}
  const baseUrl = normalizeRelayBaseUrl(profile.baseUrl)
  const appendedArgs = [...(profile.extraArgs ?? []), ...(resolved.argsOverride ?? [])]
  const modelAgent = agentId === 'codex' || agentId === 'gemini'
  const tokens = baseCommand.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []
  const explicit =
    modelAgent &&
    [...tokens, ...appendedArgs].some((arg) =>
      /^(--model|-m)(=|$)/.test(arg.replace(/^["']|["']$/g, ''))
    )
  const model = explicit
    ? ''
    : stripRelayModelPrefix(resolved.modelOverride || profile.defaultModel || '').trim()
  const key = apiKey?.trim() || ''

  // dsh uses an isolated --patch provider ("orca-relay") + ORCA_DSH_RELAY_API_KEY so official
  // DeepSeek models and relay models coexist in the same session without overwriting global env vars.
  if (agentId !== 'dsh') {
    switch (profile.protocol) {
      case 'anthropic': {
        if (baseUrl) {
          env.ANTHROPIC_BASE_URL = baseUrl
        }
        if (key) {
          if (profile.authMode === 'anthropic-api-key') {
            env.ANTHROPIC_API_KEY = key
          } else if (profile.authMode === 'custom-env' && profile.apiKeyEnvName?.trim()) {
            env[profile.apiKeyEnvName.trim()] = key
          } else {
            env.ANTHROPIC_AUTH_TOKEN = key
          }
        }
        if (model) {
          env.ANTHROPIC_MODEL = model
        }
        break
      }
      case 'openai': {
        if (baseUrl) {
          env.OPENAI_BASE_URL = baseUrl
        }
        if (key) {
          if (profile.authMode === 'custom-env' && profile.apiKeyEnvName?.trim()) {
            env[profile.apiKeyEnvName.trim()] = key
          } else {
            env.OPENAI_API_KEY = key
          }
        }
        if (model) {
          env.OPENAI_MODEL = model
        }
        break
      }
      case 'gemini': {
        if (baseUrl) {
          env.GOOGLE_GEMINI_BASE_URL = baseUrl
        }
        if (key) {
          if (profile.authMode === 'custom-env' && profile.apiKeyEnvName?.trim()) {
            env[profile.apiKeyEnvName.trim()] = key
          } else {
            env.GEMINI_API_KEY = key
          }
        }
        if (model) {
          env.GEMINI_MODEL = model
        }
        break
      }
      case 'deepseek': {
        if (profile.authMode === 'anthropic-token') {
          if (baseUrl) {
            env.ANTHROPIC_BASE_URL = baseUrl
          }
          if (key) {
            env.ANTHROPIC_AUTH_TOKEN = key
          }
          if (model) {
            env.ANTHROPIC_MODEL = model
          }
        } else {
          if (baseUrl) {
            env.DEEPSEEK_BASE_URL = baseUrl
            env.OPENAI_BASE_URL = baseUrl
          }
          if (key) {
            if (profile.authMode === 'openai-api-key') {
              env.OPENAI_API_KEY = key
            } else if (profile.authMode === 'custom-env' && profile.apiKeyEnvName?.trim()) {
              env[profile.apiKeyEnvName.trim()] = key
            } else {
              env.DEEPSEEK_API_KEY = key
              env.OPENAI_API_KEY = key
            }
          }
          if (model) {
            env.DEEPSEEK_MODEL = model
            env.OPENAI_MODEL = model
          }
        }
        break
      }
      case 'custom': {
        if (key) {
          if (profile.authMode === 'openai-api-key') {
            env.OPENAI_API_KEY = key
          } else if (profile.authMode === 'anthropic-token') {
            env.ANTHROPIC_AUTH_TOKEN = key
          } else if (profile.authMode === 'anthropic-api-key') {
            env.ANTHROPIC_API_KEY = key
          } else if (profile.authMode === 'gemini-api-key') {
            env.GEMINI_API_KEY = key
          } else if (profile.authMode === 'deepseek-api-key') {
            env.DEEPSEEK_API_KEY = key
          } else if (profile.apiKeyEnvName?.trim()) {
            env[profile.apiKeyEnvName.trim()] = key
          }
        }
        break
      }
    }

    if (agentId === 'grok') {
      if (baseUrl && !env.XAI_BASE_URL) {
        env.XAI_BASE_URL = baseUrl
      }
      if (key && !env.XAI_API_KEY) {
        env.XAI_API_KEY = key
      }
    } else if (agentId === 'kimi') {
      if (baseUrl && !env.KIMI_CODE_BASE_URL) {
        env.KIMI_CODE_BASE_URL = baseUrl
      }
      if (key && !env.KIMI_API_KEY) {
        env.KIMI_API_KEY = key
      }
    }
  }

  for (const [k, v] of Object.entries(profile.extraEnv ?? {})) {
    if (k.trim()) {
      env[k.trim()] = v
    }
  }
  for (const [k, v] of Object.entries(resolved.envOverrides ?? {})) {
    if (k.trim()) {
      env[k.trim()] = v
    }
  }

  if (model && modelAgent) {
    appendedArgs.push('--model', model)
  }

  return {
    env,
    command: appendRelayCliArgs(baseCommand, appendedArgs)
  }
}
