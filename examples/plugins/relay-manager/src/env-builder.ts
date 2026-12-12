import type { EnvPreviewItem, LaunchPreviewResult, ResolvedConfig } from './types'

export { resolveEffectiveConfig } from './resolver'
const SENSITIVE_KEY_PATTERN = /(KEY|TOKEN|SECRET|PASSWORD|AUTH)/i

export function maskSecret(secret: string | null | undefined): string {
  if (!secret) {
    return ''
  }
  const trimmed = secret.trim()
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}****`
  }
  return `${trimmed.slice(0, 5)}****${trimmed.slice(-4)}`
}

export function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '')
}

export function parseEnvText(text: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) {
      continue
    }
    const eqIdx = line.indexOf('=')
    if (eqIdx <= 0) {
      continue
    }
    const key = line.slice(0, eqIdx).trim()
    let val = line.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1)
    }
    if (key) {
      result[key] = val
    }
  }
  return result
}

export function formatEnvText(env: Record<string, string> | undefined): string {
  if (!env) {
    return ''
  }
  return Object.entries(env)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')
}

export function parseArgsText(text: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }
  if (current) {
    tokens.push(current)
  }
  return tokens
}

export function formatArgsText(args: readonly string[] | undefined): string {
  if (!args || args.length === 0) {
    return ''
  }
  return args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(' ')
}

function appendCliArgs(command: string, args: readonly string[]): string {
  if (args.length === 0) {
    return command
  }
  const quoted = args.map((arg) => {
    if (/^[a-zA-Z0-9_./:-]+$/.test(arg)) {
      return arg
    }
    return `"${arg.replace(/"/g, '\\"')}"`
  })
  return `${command} ${quoted.join(' ')}`.trim()
}

export function buildLaunchInjection(
  resolved: ResolvedConfig,
  apiKey: string | null,
  baseCommand: string,
  agentId: string
): { env: Record<string, string>; command: string; appendedArgs: string[] } {
  if (!resolved.shouldInject || !resolved.profile) {
    return { env: {}, command: baseCommand, appendedArgs: [] }
  }

  const profile = resolved.profile
  const env: Record<string, string> = {}
  const baseUrl = normalizeBaseUrl(profile.baseUrl)
  const appendedArgs = [...(profile.extraArgs ?? []), ...(resolved.argsOverride ?? [])]
  const modelAgent = agentId === 'codex' || agentId === 'gemini'
  const hasModel = (args: string[]) => args.some((arg) => /^(--model|-m)(=|$)/.test(arg))
  const explicit = modelAgent && (hasModel(parseArgsText(baseCommand)) || hasModel(appendedArgs))
  const model = explicit ? '' : (resolved.modelOverride || profile.defaultModel || '').trim()
  const key = apiKey?.trim() || ''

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
    command: appendCliArgs(baseCommand, appendedArgs),
    appendedArgs
  }
}

export function buildMaskedPreview(
  resolved: ResolvedConfig,
  apiKey: string | null,
  agentId: string
): LaunchPreviewResult {
  const injection = buildLaunchInjection(resolved, apiKey, agentId, agentId)
  const env: EnvPreviewItem[] = Object.entries(injection.env).map(([key, value]) => {
    const isSecret = SENSITIVE_KEY_PATTERN.test(key) || (Boolean(apiKey) && value === apiKey)
    return {
      key,
      value: isSecret ? maskSecret(value) : value,
      masked: isSecret
    }
  })

  return {
    agentId,
    source: resolved.source,
    profileName: resolved.profile?.name ?? null,
    reason: resolved.reason,
    env,
    appendedArgs: injection.appendedArgs
  }
}
