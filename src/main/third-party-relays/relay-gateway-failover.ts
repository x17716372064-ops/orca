import type http from 'node:http'
import {
  isQuotaExhaustedResponse,
  resolveFallbackModelForProfile,
  sanitizeRelayHeadersFromOfficial
} from '../../shared/third-party-relays/relay-failover'
import { normalizeRelayBaseUrl } from '../../shared/third-party-relays/relay-text'
import type { RelayProfile } from '../../shared/third-party-relays/relay-types'
import { getCachedRelaySecret } from './relay-secret-store'

export function buildUpstreamUrl(baseUrl: string, upstreamPath: string): string {
  const cleanBase = normalizeRelayBaseUrl(baseUrl)
  if (cleanBase.endsWith('/v1') && upstreamPath.startsWith('/v1/')) {
    return `${cleanBase}${upstreamPath.slice('/v1'.length)}`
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

export type GatewayProtocol = 'anthropic' | 'openai' | 'gemini'

export type OfficialCooldownState = {
  cooldownUntil: number
  backoffLevel: number
  probing: boolean
}

const DEFAULT_OFFICIAL_UPSTREAM_BASES: Record<GatewayProtocol, string> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com',
  gemini: 'https://generativelanguage.googleapis.com'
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
  preferredProfileId: string | null | undefined
): RelayProfile[] {
  const source = storeProfiles.length > 0 ? storeProfiles : routeProfiles
  const routeIds = new Set(routeProfiles.map((p) => p.id))
  const candidates = source.filter(
    (p) =>
      p.enabled &&
      (routeIds.size === 0 || routeIds.has(p.id)) &&
      (storeProfiles.length === 0 || Boolean(getCachedRelaySecret(p.id)))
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
}): { headers: Record<string, string>; body: Buffer | undefined; modelUsed: string | null } {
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
  let modelUsed: string | null = null
  if (args.parsedBodyJson) {
    const officialModel =
      typeof args.parsedBodyJson.model === 'string' ? args.parsedBodyJson.model : null
    const matchedModel = resolveFallbackModelForProfile(officialModel, args.profile)
    if (matchedModel) {
      modelUsed = matchedModel
      const cloned = { ...args.parsedBodyJson, model: matchedModel }
      body = Buffer.from(JSON.stringify(cloned), 'utf8')
      delete headers['content-encoding']
      delete headers['Content-Encoding']
    }
  }
  return { headers, body, modelUsed }
}

export async function readLimitedResponseBody(
  res: Response,
  maxBytes = 65_536
): Promise<{ text: string; buffer: Buffer }> {
  if (!res.body) {
    return { text: '', buffer: Buffer.alloc(0) }
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      if (value && value.byteLength > 0) {
        const remaining = maxBytes - total
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value
        chunks.push(slice)
        total += slice.byteLength
        if (value.byteLength > remaining) {
          break
        }
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined)
  }
  const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)))
  return { text: buffer.toString('utf8'), buffer }
}

export async function peekSseFirstFrame(
  res: Response,
  maxBytes = 16_384,
  timeoutMs = 3000
): Promise<{
  isQuotaError: boolean
  firstFrameText: string
  bufferedChunks: Uint8Array[]
  reader: ReadableStreamDefaultReader<Uint8Array> | null
}> {
  if (!res.body) {
    return { isQuotaError: false, firstFrameText: '', bufferedChunks: [], reader: null }
  }
  const reader = res.body.getReader()
  const bufferedChunks: Uint8Array[] = []
  let combined = ''
  let total = 0
  const deadline = Date.now() + timeoutMs

  while (total < maxBytes) {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) {
      break
    }
    const readResult = await Promise.race([
      reader.read(),
      new Promise<{ timeout: true }>((resolve) =>
        setTimeout(() => resolve({ timeout: true }), remainingMs)
      )
    ])
    if ('timeout' in readResult || readResult.done) {
      break
    }
    if (readResult.value && readResult.value.byteLength > 0) {
      bufferedChunks.push(readResult.value)
      total += readResult.value.byteLength
      combined += Buffer.from(readResult.value).toString('utf8')
      if (combined.includes('\n\n') || combined.includes('\r\n\r\n')) {
        break
      }
    }
  }

  const isQuotaError = isQuotaExhaustedResponse(200, combined)
  if (isQuotaError) {
    void reader.cancel().catch(() => undefined)
  }
  return {
    isQuotaError,
    firstFrameText: combined,
    bufferedChunks,
    reader: isQuotaError ? null : reader
  }
}
