import type http from 'node:http'
import {
  applyRelayRequestOptions,
  resolveFallbackModelForProfile,
  sanitizeRelayHeadersFromOfficial
} from '../../shared/third-party-relays/relay-failover'
import { isProtocolCompatibleForAgent } from '../../shared/third-party-relays/relay-foolproof'
import { resolveRelayConfigForLaunch } from '../../shared/third-party-relays/relay-resolver'
import { normalizeRelayBaseUrl } from '../../shared/third-party-relays/relay-text'
import type {
  RelayEffortLevel,
  RelayFastMode,
  RelayProfile,
  ThirdPartyRelayConfig
} from '../../shared/third-party-relays/relay-types'
import { getCachedRelaySecret } from './relay-secret-store'
export {
  filterUpstreamResponseHeaders,
  peekSseFirstFrame,
  pipeWebResponse,
  readLimitedResponseBody
} from './relay-gateway-stream'

const BARE_V1_RELAY_PATHS = new Set(['/chat/completions', '/responses', '/models'])

export function resolveLiveAutoFallbackPolicy(
  route: {
    agentId: string
    workspaceId?: string | null
    projectId?: string | null
    autoFallbackToRelay?: boolean
    fallbackProfileId?: string | null
    fallbackModel?: string | null
    fallbackEffort?: RelayEffortLevel | null
    fallbackFastMode?: RelayFastMode | null
  },
  storeConfig: ThirdPartyRelayConfig | undefined
): {
  enabled: boolean
  fallbackProfileId: string | null
  fallbackModel: string | null
  fallbackEffort: RelayEffortLevel | null
  fallbackFastMode: RelayFastMode | null
} {
  if (!storeConfig) {
    return {
      enabled: Boolean(route.autoFallbackToRelay),
      fallbackProfileId: route.fallbackProfileId ?? null,
      fallbackModel: route.fallbackModel ?? null,
      fallbackEffort: route.fallbackEffort ?? null,
      fallbackFastMode: route.fallbackFastMode ?? null
    }
  }
  const resolved = resolveRelayConfigForLaunch(storeConfig, {
    agentId: route.agentId,
    workspaceId: route.workspaceId ?? null,
    projectId: route.projectId ?? null
  })
  return {
    enabled: Boolean(resolved.autoFallbackToRelay),
    fallbackProfileId: resolved.fallbackProfileId ?? route.fallbackProfileId ?? null,
    fallbackModel: resolved.fallbackModel ?? route.fallbackModel ?? null,
    fallbackEffort: resolved.fallbackEffort ?? route.fallbackEffort ?? null,
    fallbackFastMode: resolved.fallbackFastMode ?? route.fallbackFastMode ?? null
  }
}

export function buildUpstreamUrl(
  baseUrl: string,
  upstreamPath: string,
  isRelayTarget = false
): string {
  const cleanBase = normalizeRelayBaseUrl(baseUrl)
  if (cleanBase.endsWith('/v1') && upstreamPath.startsWith('/v1/')) {
    return `${cleanBase}${upstreamPath.slice('/v1'.length)}`
  }
  const barePath = upstreamPath.split('?')[0] ?? upstreamPath
  if (isRelayTarget && !cleanBase.endsWith('/v1') && BARE_V1_RELAY_PATHS.has(barePath)) {
    return `${cleanBase}/v1${upstreamPath}`
  }
  return `${cleanBase}${upstreamPath}`
}

export function copySafeHeaders(incoming: http.IncomingHttpHeaders): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(incoming)) {
    if (v === undefined) {
      continue
    }
    const lower = k.toLowerCase()
    if (lower === 'host' || lower === 'content-length' || lower === 'connection') {
      continue
    }
    headers[k] = Array.isArray(v) ? v.join(', ') : v
  }
  return headers
}

export function applyRelayAuthHeaders(
  headers: Record<string, string>,
  profile: RelayProfile,
  apiKey: string
): void {
  delete headers.authorization
  delete headers.Authorization
  delete headers['x-api-key']
  delete headers['X-Api-Key']
  delete headers['x-goog-api-key']
  if (!apiKey) {
    return
  }
  if (profile.authMode === 'anthropic-api-key') {
    headers['x-api-key'] = apiKey
  } else if (profile.authMode === 'gemini-api-key') {
    headers['x-goog-api-key'] = apiKey
  } else {
    headers.authorization = `Bearer ${apiKey}`
  }
}

export function stripPlaceholderAuth(headers: Record<string, string>, placeholder: string): void {
  if (headers.authorization?.includes(placeholder)) {
    delete headers.authorization
  }
  if (headers.Authorization?.includes(placeholder)) {
    delete headers.Authorization
  }
  if (headers['x-api-key'] === placeholder) {
    delete headers['x-api-key']
  }
  if (headers['X-Api-Key'] === placeholder) {
    delete headers['X-Api-Key']
  }
}

export type GatewayProtocol = 'anthropic' | 'openai' | 'gemini' | 'deepseek'

export type OfficialCooldownState = {
  cooldownUntil: number
  backoffLevel: number
  probing: boolean
}

const DEFAULT_OFFICIAL_UPSTREAM_BASES: Record<GatewayProtocol, string> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com',
  gemini: 'https://generativelanguage.googleapis.com',
  deepseek: 'https://api.deepseek.com'
}

let officialOverridesForTest: Partial<Record<GatewayProtocol, string>> | null = null
const officialCooldowns = new Map<GatewayProtocol, OfficialCooldownState>()

export function setOfficialUpstreamOverridesForTest(
  overrides: Partial<Record<GatewayProtocol, string>> | null
): void {
  officialOverridesForTest = overrides
}

export function clearOfficialCooldownsForTest(): void {
  officialCooldowns.clear()
  officialOverridesForTest = null
}

export function resolveOfficialUpstreamBase(protocol: GatewayProtocol): string {
  return officialOverridesForTest?.[protocol] ?? DEFAULT_OFFICIAL_UPSTREAM_BASES[protocol]
}

export function getOfficialCooldownState(protocol: GatewayProtocol): OfficialCooldownState | null {
  return officialCooldowns.get(protocol) ?? null
}

export function listOfficialCooldowns(
  now = Date.now()
): { protocol: GatewayProtocol; cooldownUntil: number; backoffLevel: number }[] {
  const result: { protocol: GatewayProtocol; cooldownUntil: number; backoffLevel: number }[] = []
  for (const [protocol, state] of officialCooldowns.entries()) {
    if (state.cooldownUntil > now) {
      result.push({
        protocol,
        cooldownUntil: state.cooldownUntil,
        backoffLevel: state.backoffLevel
      })
    }
  }
  return result
}

export function recordOfficialCooldown(
  protocol: GatewayProtocol,
  cooldownUntil: number,
  backoffLevel: number
): void {
  officialCooldowns.set(protocol, { cooldownUntil, backoffLevel, probing: false })
}

export function clearOfficialCooldown(protocol: GatewayProtocol): void {
  officialCooldowns.delete(protocol)
}

/** 决定本次官方请求是否应先走中转冷却、还是仅放行 1 个并发请求去官方探测恢复。 */
export function evaluateCooldownDecision(
  protocol: GatewayProtocol,
  now: number
): { useFallbackDirectly: boolean; acquiredProbe: boolean; state: OfficialCooldownState | null } {
  const state = officialCooldowns.get(protocol) ?? null
  if (!state) {
    return { useFallbackDirectly: false, acquiredProbe: false, state: null }
  }
  if (now < state.cooldownUntil) {
    return { useFallbackDirectly: true, acquiredProbe: false, state }
  }
  if (state.probing) {
    return { useFallbackDirectly: true, acquiredProbe: false, state }
  }
  state.probing = true
  return { useFallbackDirectly: false, acquiredProbe: true, state }
}

export function releaseOfficialProbe(protocol: GatewayProtocol): void {
  const state = officialCooldowns.get(protocol)
  if (state) {
    state.probing = false
  }
}

export function selectFallbackCandidates(
  routeProfiles: readonly RelayProfile[],
  storeProfiles: readonly RelayProfile[],
  preferredProfileId: string | null | undefined,
  agentId?: string
): RelayProfile[] {
  const source = storeProfiles.length > 0 ? storeProfiles : routeProfiles
  const routeIds = new Set(routeProfiles.map((p) => p.id))
  const candidates = source.filter(
    (p) =>
      p.enabled &&
      (routeIds.size === 0 || routeIds.has(p.id)) &&
      (storeProfiles.length === 0 || Boolean(getCachedRelaySecret(p.id))) &&
      (!agentId || p.id === preferredProfileId || isProtocolCompatibleForAgent(agentId, p.protocol))
  )
  if (!preferredProfileId) {
    return candidates
  }
  const preferred = candidates.find((p) => p.id === preferredProfileId)
  if (!preferred) {
    return candidates
  }
  return [preferred, ...candidates.filter((p) => p.id !== preferredProfileId)]
}

export function buildFallbackRequestPayload(args: {
  profile: RelayProfile
  baseHeaders: Record<string, string>
  parsedBodyJson: Record<string, unknown> | null
  rawBody: Buffer | undefined
  apiKey: string
  upstreamPath?: string
  explicitFallbackModel?: string | null
  preferredProfileId?: string | null
  fallbackEffort?: RelayEffortLevel | null
  fallbackFastMode?: RelayFastMode | null
}): {
  headers: Record<string, string>
  body: Buffer | undefined
  modelUsed: string | null
  injectedOptions: boolean
  bodyWithoutOptions: Buffer | undefined
} {
  const headers = { ...args.baseHeaders }
  sanitizeRelayHeadersFromOfficial(headers)
  if (args.apiKey) {
    if (args.profile.authMode === 'anthropic-api-key') {
      headers['x-api-key'] = args.apiKey
    } else if (args.profile.authMode === 'gemini-api-key') {
      headers['x-goog-api-key'] = args.apiKey
    } else {
      headers.authorization = `Bearer ${args.apiKey}`
    }
  }

  let body = args.rawBody
  let bodyWithoutOptions = args.rawBody
  let modelUsed: string | null = null
  let injectedOptions = false
  if (args.parsedBodyJson) {
    const officialModel =
      typeof args.parsedBodyJson.model === 'string' ? args.parsedBodyJson.model : null
    const explicit = args.explicitFallbackModel?.trim() || null
    const useExplicit =
      Boolean(explicit) &&
      (!args.preferredProfileId ||
        args.profile.id === args.preferredProfileId ||
        (args.profile.cachedModels ?? []).includes(explicit!))
    const matchedModel = useExplicit
      ? explicit
      : resolveFallbackModelForProfile(officialModel, args.profile)
    let workingJson = matchedModel
      ? { ...args.parsedBodyJson, model: matchedModel }
      : args.parsedBodyJson
    if (matchedModel) {
      modelUsed = matchedModel
    }
    const baseBuffer = Buffer.from(JSON.stringify(workingJson), 'utf8')
    bodyWithoutOptions = baseBuffer
    const optResult = applyRelayRequestOptions(workingJson, {
      protocol: args.profile.protocol,
      upstreamPath: args.upstreamPath ?? '',
      effort: args.fallbackEffort,
      fastMode: args.fallbackFastMode
    })
    if (optResult.modified) {
      workingJson = optResult.body
      injectedOptions = true
      body = Buffer.from(JSON.stringify(workingJson), 'utf8')
    } else if (matchedModel) {
      body = baseBuffer
    }
    if (matchedModel || optResult.modified) {
      delete headers['content-encoding']
      delete headers['Content-Encoding']
    }
  }
  return { headers, body, modelUsed, injectedOptions, bodyWithoutOptions }
}
