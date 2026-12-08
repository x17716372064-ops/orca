import type {
  RelayProfile,
  ResolvedRelayConfig,
  ScopeRelayOverride,
  ThirdPartyRelayConfig
} from './relay-types'

export function maskRelaySecret(secret: string | null | undefined): string {
  if (!secret) {
    return ''
  }
  const trimmed = secret.trim()
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}****`
  }
  return `${trimmed.slice(0, 5)}****${trimmed.slice(-4)}`
}

export function normalizeRelayBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '')
}

export function parseRelayEnvText(text: string): Record<string, string> {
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

export function formatRelayEnvText(env: Record<string, string> | undefined): string {
  if (!env) {
    return ''
  }
  return Object.entries(env)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')
}

function findMatchingOverride(
  overrides: readonly ScopeRelayOverride[],
  scopeType: 'workspace' | 'project',
  scopeId: string | null | undefined,
  agentId: string
): ScopeRelayOverride | undefined {
  if (!scopeId) {
    return undefined
  }
  const active = overrides.filter(
    (o) => o.enabled && o.scopeType === scopeType && o.scopeId === scopeId
  )
  return active.find((o) => o.agentId === agentId) ?? active.find((o) => o.agentId === '*')
}

function findEnabledProfile(
  profiles: readonly RelayProfile[],
  profileId: string | null
): RelayProfile | null {
  if (!profileId) {
    return null
  }
  const found = profiles.find((p) => p.id === profileId)
  return found && found.enabled ? found : null
}

export function resolveRelayConfigForLaunch(
  config: ThirdPartyRelayConfig | undefined,
  target: { agentId: string; workspaceId?: string | null; projectId?: string | null }
): ResolvedRelayConfig {
  if (!config) {
    return {
      source: 'bypass',
      shouldInject: false,
      profile: null,
      envOverrides: {},
      argsOverride: [],
      reason: '未配置第三方中转'
    }
  }
  if (!config.masterEnabled) {
    return {
      source: 'paused',
      shouldInject: false,
      profile: null,
      envOverrides: {},
      argsOverride: [],
      reason: '全局中转总开关已暂停'
    }
  }

  const wsOverride = findMatchingOverride(
    config.overrides,
    'workspace',
    target.workspaceId,
    target.agentId
  )
  if (wsOverride) {
    if (wsOverride.mode === 'direct') {
      return {
        source: 'direct',
        shouldInject: false,
        profile: null,
        envOverrides: {},
        argsOverride: [],
        reason: `命中工作区覆盖（${wsOverride.scopeLabel}）：强制直连官方`
      }
    }
    const profile = findEnabledProfile(config.profiles, wsOverride.profileId)
    if (profile) {
      return {
        source: 'workspace',
        shouldInject: true,
        profile,
        modelOverride: wsOverride.modelOverride,
        envOverrides: wsOverride.envOverrides ?? {},
        argsOverride: wsOverride.argsOverride ?? [],
        reason: `命中工作区覆盖（${wsOverride.scopeLabel}）`
      }
    }
  }

  const projectOverride = findMatchingOverride(
    config.overrides,
    'project',
    target.projectId,
    target.agentId
  )
  if (projectOverride) {
    if (projectOverride.mode === 'direct') {
      return {
        source: 'direct',
        shouldInject: false,
        profile: null,
        envOverrides: {},
        argsOverride: [],
        reason: `命中项目覆盖（${projectOverride.scopeLabel}）：强制直连官方`
      }
    }
    const profile = findEnabledProfile(config.profiles, projectOverride.profileId)
    if (profile) {
      return {
        source: 'project',
        shouldInject: true,
        profile,
        modelOverride: projectOverride.modelOverride,
        envOverrides: projectOverride.envOverrides ?? {},
        argsOverride: projectOverride.argsOverride ?? [],
        reason: `命中项目覆盖（${projectOverride.scopeLabel}）`
      }
    }
  }

  const binding = config.bindings[target.agentId]
  if (binding?.enabled) {
    const profile = findEnabledProfile(config.profiles, binding.profileId)
    if (profile) {
      return {
        source: 'global',
        shouldInject: true,
        profile,
        modelOverride: binding.modelOverride,
        envOverrides: binding.envOverrides ?? {},
        argsOverride: binding.argsOverride ?? [],
        reason: `命中全局代理配置（${target.agentId}）`
      }
    }
  }

  return {
    source: 'bypass',
    shouldInject: false,
    profile: null,
    envOverrides: {},
    argsOverride: [],
    reason: '未启用中转，按默认直连启动'
  }
}

function appendCliArgs(command: string, args: readonly string[]): string {
  if (args.length === 0) {
    return command
  }
  const quoted = args.map((arg) =>
    /^[a-zA-Z0-9_./:-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '\\"')}"`
  )
  return `${command} ${quoted.join(' ')}`.trim()
}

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
  const model = (resolved.modelOverride || profile.defaultModel || '').trim()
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

  const appendedArgs = [...(profile.extraArgs ?? []), ...(resolved.argsOverride ?? [])]
  if (
    model &&
    (agentId === 'codex' || agentId === 'gemini') &&
    !appendedArgs.some((arg) => arg === '--model' || arg === '-m')
  ) {
    appendedArgs.push('--model', model)
  }

  return {
    env,
    command: appendCliArgs(baseCommand, appendedArgs)
  }
}
