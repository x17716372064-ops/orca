import type http from 'node:http'
import {
  isQuotaExhaustedResponse,
  isThinkingSignatureError,
  parseQuotaResetTimestamp,
  stripThinkingBlocksForOfficialRetry
} from '../../shared/third-party-relays/relay-failover'
import type {
  RelayEffortLevel,
  RelayFastMode,
  RelayProfile
} from '../../shared/third-party-relays/relay-types'
import { relayGatewayFetch } from './relay-gateway-fetch'
import { fetchWithOptionAutoStrip, pipePeekedSseResponse } from './relay-gateway-stream'
import {
  buildFallbackRequestPayload,
  buildUpstreamUrl,
  clearOfficialCooldown,
  evaluateCooldownDecision,
  filterUpstreamResponseHeaders,
  peekSseFirstFrame,
  pipeWebResponse,
  readLimitedResponseBody,
  recordOfficialCooldown,
  releaseOfficialProbe,
  resolveOfficialUpstreamBase,
  selectFallbackCandidates,
  type GatewayProtocol
} from './relay-gateway-failover'
import { getCachedRelaySecret } from './relay-secret-store'
import { createOfficialFirstByteRecorders, recordGatewayLiveHint } from './relay-live-metrics'

export type GatewayRouteState = {
  sessionId?: string
  agentId: string
  protocol: GatewayProtocol
  workspaceId?: string | null
  projectId?: string | null
  activeProfileId: string | null
  activeModelId?: string | null
  sessionRouteOverridden?: boolean
  autoFallbackToRelay?: boolean
  fallbackProfileId?: string | null
  fallbackModel?: string | null
  fallbackEffort?: RelayEffortLevel | null
  fallbackFastMode?: RelayFastMode | null
  failoverActive?: boolean
  failoverProfileId?: string | null
  failoverModelId?: string | null
  hadFailoverTurns?: boolean
  profiles: RelayProfile[]
}

type FallbackAttemptResult = {
  response: Response
  bufferedError?: { status: number; headers: Record<string, string | string[]>; buffer: Buffer }
}

function sendFallbackAttemptResult(
  r: FallbackAttemptResult,
  res: http.ServerResponse,
  onFirstByte?: () => void
): void {
  if (r.bufferedError) {
    onFirstByte?.()
    res.writeHead(r.bufferedError.status, r.bufferedError.headers)
    res.end(r.bufferedError.buffer)
    return
  }
  pipeWebResponse(r.response, res, onFirstByte)
}

async function tryFallbackProfiles(args: {
  candidates: readonly RelayProfile[]
  upstreamPath: string
  method: string
  baseHeaders: Record<string, string>
  parsedBodyJson: Record<string, unknown> | null
  rawBody: Buffer | undefined
  signal: AbortSignal
  explicitFallbackModel?: string | null
  preferredProfileId?: string | null
  fallbackEffort?: RelayEffortLevel | null
  fallbackFastMode?: RelayFastMode | null
  onFailoverSuccess: (profileId: string, modelUsed: string | null) => void
}): Promise<FallbackAttemptResult | null> {
  let lastResult: FallbackAttemptResult | null = null
  for (const candidate of args.candidates) {
    const apiKey = getCachedRelaySecret(candidate.id) ?? ''
    const payload = buildFallbackRequestPayload({
      profile: candidate,
      baseHeaders: args.baseHeaders,
      parsedBodyJson: args.parsedBodyJson,
      rawBody: args.rawBody,
      apiKey,
      upstreamPath: args.upstreamPath,
      explicitFallbackModel: args.explicitFallbackModel,
      preferredProfileId: args.preferredProfileId,
      fallbackEffort: args.fallbackEffort,
      fallbackFastMode: args.fallbackFastMode
    })
    const url = buildUpstreamUrl(candidate.baseUrl, args.upstreamPath, true)
    const attempt = await fetchWithOptionAutoStrip({
      url,
      method: args.method,
      headers: payload.headers,
      body: payload.body,
      bodyWithoutOptions: payload.bodyWithoutOptions,
      parsedBodyJson: args.parsedBodyJson,
      injectedOptions: payload.injectedOptions,
      signal: args.signal
    })
    lastResult = attempt
    if (attempt.response.ok) {
      args.onFailoverSuccess(candidate.id, payload.modelUsed)
      return attempt
    }
  }
  return lastResult
}

export async function forwardOfficialWithFailover(args: {
  route: GatewayRouteState
  storeProfiles: readonly RelayProfile[]
  autoFallbackOn: boolean
  liveFallbackProfileId?: string | null
  liveFallbackModel?: string | null
  liveFallbackEffort?: RelayEffortLevel | null
  liveFallbackFastMode?: RelayFastMode | null
  upstreamPath: string
  method: string
  headers: Record<string, string>
  parsedBodyJson: Record<string, unknown> | null
  bodyToSend: Buffer | undefined
  signal: AbortSignal
  res: http.ServerResponse
  updateRoute: (patch: Partial<GatewayRouteState>) => void
}): Promise<void> {
  const { route, storeProfiles, autoFallbackOn, upstreamPath, method, headers, parsedBodyJson } =
    args
  const preferredProfileId = args.liveFallbackProfileId ?? route.fallbackProfileId ?? null
  const explicitFallbackModel = args.liveFallbackModel ?? route.fallbackModel ?? null
  const fallbackEffort = args.liveFallbackEffort ?? route.fallbackEffort ?? null
  const fallbackFastMode = args.liveFallbackFastMode ?? route.fallbackFastMode ?? null
  const { recordOfficialFirstByte, recordFallbackFirstByte } = createOfficialFirstByteRecorders({
    sessionId: route.sessionId ?? '',
    requestStartedAt: Date.now(),
    officialModelName:
      parsedBodyJson && typeof parsedBodyJson.model === 'string' ? parsedBodyJson.model : undefined,
    preferredProfileId,
    failoverProfileId: route.failoverProfileId,
    failoverModelId: route.failoverModelId,
    explicitFallbackModel,
    storeProfiles,
    routeProfiles: route.profiles
  })
  const candidates = autoFallbackOn
    ? selectFallbackCandidates(route.profiles, storeProfiles, preferredProfileId, route.agentId)
    : []
  const runFallback = (): Promise<FallbackAttemptResult | null> =>
    tryFallbackProfiles({
      candidates,
      upstreamPath,
      method,
      baseHeaders: headers,
      parsedBodyJson,
      rawBody: args.bodyToSend,
      signal: args.signal,
      explicitFallbackModel,
      preferredProfileId,
      fallbackEffort,
      fallbackFastMode,
      onFailoverSuccess
    })
  const cooldown = autoFallbackOn
    ? evaluateCooldownDecision(route.protocol, Date.now())
    : { useFallbackDirectly: false, acquiredProbe: false, state: null }

  const onFailoverSuccess = (profileId: string, modelUsed: string | null) => {
    const matchedProfile =
      storeProfiles.find((p) => p.id === profileId) ??
      route.profiles.find((p) => p.id === profileId)
    if (route.sessionId) {
      recordGatewayLiveHint({
        sessionId: route.sessionId,
        sourceType: 'relay',
        relayId: profileId,
        relayName: matchedProfile?.name || '兜底中转',
        ...(modelUsed ? { model: modelUsed } : {}),
        failoverActive: true
      })
    }
    args.updateRoute({
      failoverActive: true,
      failoverProfileId: profileId,
      failoverModelId: modelUsed,
      hadFailoverTurns: true
    })
  }
  const clearFailoverState = () => {
    clearOfficialCooldown(route.protocol)
    args.updateRoute({ failoverActive: false, failoverProfileId: null, failoverModelId: null })
  }

  if (autoFallbackOn && cooldown.useFallbackDirectly && candidates.length > 0) {
    const fallbackRes = await tryFallbackProfiles({
      candidates,
      upstreamPath,
      method,
      baseHeaders: headers,
      parsedBodyJson,
      rawBody: args.bodyToSend,
      signal: args.signal,
      explicitFallbackModel,
      preferredProfileId,
      fallbackEffort,
      fallbackFastMode,
      onFailoverSuccess
    })
    if (fallbackRes) {
      sendFallbackAttemptResult(fallbackRes, args.res, recordFallbackFirstByte)
      return
    }
  }

  const officialUrl = buildUpstreamUrl(resolveOfficialUpstreamBase(route.protocol), upstreamPath)
  let officialRes: Response
  try {
    officialRes = await relayGatewayFetch(officialUrl, {
      method,
      headers,
      body: args.bodyToSend ? new Uint8Array(args.bodyToSend) : undefined,
      signal: args.signal
    })
  } finally {
    if (cooldown.acquiredProbe) {
      releaseOfficialProbe(route.protocol)
    }
  }

  if (
    autoFallbackOn &&
    officialRes.status === 400 &&
    route.hadFailoverTurns &&
    parsedBodyJson &&
    !officialRes.ok
  ) {
    const errBody = await readLimitedResponseBody(officialRes)
    if (isThinkingSignatureError(officialRes.status, errBody.text)) {
      const strippedJson = stripThinkingBlocksForOfficialRetry(parsedBodyJson)
      const retryBody = Buffer.from(JSON.stringify(strippedJson), 'utf8')
      const retryHeaders = { ...headers }
      delete retryHeaders['content-encoding']
      delete retryHeaders['Content-Encoding']
      const retryRes = await relayGatewayFetch(officialUrl, {
        method,
        headers: retryHeaders,
        body: new Uint8Array(retryBody),
        signal: args.signal
      })
      if (retryRes.ok) {
        clearFailoverState()
      }
      pipeWebResponse(retryRes, args.res, recordOfficialFirstByte)
      return
    }
    args.res.writeHead(officialRes.status, filterUpstreamResponseHeaders(officialRes))
    args.res.end(errBody.buffer)
    return
  }

  if (autoFallbackOn && candidates.length > 0) {
    const resContentType = String(officialRes.headers.get('content-type') ?? '').toLowerCase()
    if (officialRes.ok && resContentType.includes('text/event-stream')) {
      const peeked = await peekSseFirstFrame(officialRes)
      if (!peeked.isQuotaError) {
        if (cooldown.state) {
          clearFailoverState()
        }
        recordOfficialFirstByte()
        await pipePeekedSseResponse(officialRes, peeked.bufferedChunks, peeked.reader, args.res)
        return
      }
      const nextLevel = cooldown.state ? cooldown.state.backoffLevel + 1 : 0
      const resetAt = parseQuotaResetTimestamp(
        officialRes.headers,
        peeked.firstFrameText,
        Date.now(),
        nextLevel
      )
      recordOfficialCooldown(route.protocol, resetAt, nextLevel)
      const fallbackRes = await runFallback()
      if (fallbackRes) {
        sendFallbackAttemptResult(fallbackRes, args.res, recordFallbackFirstByte)
        return
      }
    }

    if (!officialRes.ok) {
      const errBody = await readLimitedResponseBody(officialRes)
      if (isQuotaExhaustedResponse(officialRes.status, errBody.text, officialRes.headers)) {
        const nextLevel = cooldown.state ? cooldown.state.backoffLevel + 1 : 0
        const resetAt = parseQuotaResetTimestamp(
          officialRes.headers,
          errBody.text,
          Date.now(),
          nextLevel
        )
        recordOfficialCooldown(route.protocol, resetAt, nextLevel)
        const fallbackRes = await runFallback()
        if (fallbackRes) {
          sendFallbackAttemptResult(fallbackRes, args.res, recordFallbackFirstByte)
          return
        }
      }
      args.res.writeHead(officialRes.status, filterUpstreamResponseHeaders(officialRes))
      args.res.end(errBody.buffer)
      return
    }
  }

  if (cooldown.state && officialRes.ok) {
    clearFailoverState()
  }
  pipeWebResponse(officialRes, args.res, recordOfficialFirstByte)
}
