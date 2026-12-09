import type http from 'node:http'
import { Readable } from 'node:stream'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import {
  isQuotaExhaustedResponse,
  isThinkingSignatureError,
  parseQuotaResetTimestamp,
  stripThinkingBlocksForOfficialRetry
} from '../../shared/third-party-relays/relay-failover'
import type { RelayProfile } from '../../shared/third-party-relays/relay-types'
import {
  buildFallbackRequestPayload,
  buildUpstreamUrl,
  clearOfficialCooldown,
  evaluateCooldownDecision,
  peekSseFirstFrame,
  readLimitedResponseBody,
  recordOfficialCooldown,
  releaseOfficialProbe,
  resolveOfficialUpstreamBase,
  selectFallbackCandidates,
  type GatewayProtocol
} from './relay-gateway-failover'
import { getCachedRelaySecret } from './relay-secret-store'

export type GatewayRouteState = {
  agentId: string
  protocol: GatewayProtocol
  workspaceId?: string | null
  projectId?: string | null
  activeProfileId: string | null
  activeModelId?: string | null
  autoFallbackToRelay?: boolean
  fallbackProfileId?: string | null
  failoverActive?: boolean
  failoverProfileId?: string | null
  failoverModelId?: string | null
  hadFailoverTurns?: boolean
  profiles: RelayProfile[]
}

export function filterUpstreamResponseHeaders(
  upstreamRes: Response
): Record<string, string | string[]> {
  const outHeaders: Record<string, string | string[]> = {}
  upstreamRes.headers.forEach((value, key) => {
    const lower = key.toLowerCase()
    if (lower !== 'content-encoding' && lower !== 'transfer-encoding' && lower !== 'connection') {
      outHeaders[key] = value
    }
  })
  return outHeaders
}

export function pipeWebResponse(upstreamRes: Response, res: http.ServerResponse): void {
  res.writeHead(upstreamRes.status, filterUpstreamResponseHeaders(upstreamRes))
  if (upstreamRes.body) {
    const nodeStream = Readable.fromWeb(
      upstreamRes.body as unknown as WebReadableStream<Uint8Array>
    )
    nodeStream.pipe(res)
  } else {
    res.end()
  }
}

async function pipePeekedSseResponse(
  upstreamRes: Response,
  bufferedChunks: Uint8Array[],
  reader: ReadableStreamDefaultReader<Uint8Array> | null,
  res: http.ServerResponse
): Promise<void> {
  res.writeHead(upstreamRes.status, filterUpstreamResponseHeaders(upstreamRes))
  for (const chunk of bufferedChunks) {
    res.write(Buffer.from(chunk))
  }
  if (!reader) {
    res.end()
    return
  }
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      if (value && value.byteLength > 0) {
        res.write(Buffer.from(value))
      }
    }
  } finally {
    if (!res.writableEnded) {
      res.end()
    }
  }
}

async function tryFallbackProfiles(args: {
  candidates: readonly RelayProfile[]
  upstreamPath: string
  method: string
  baseHeaders: Record<string, string>
  parsedBodyJson: Record<string, unknown> | null
  rawBody: Buffer | undefined
  signal: AbortSignal
  onFailoverSuccess: (profileId: string, modelUsed: string | null) => void
}): Promise<Response | null> {
  let lastRes: Response | null = null
  for (const candidate of args.candidates) {
    const apiKey = getCachedRelaySecret(candidate.id) ?? ''
    const payload = buildFallbackRequestPayload({
      profile: candidate,
      baseHeaders: args.baseHeaders,
      parsedBodyJson: args.parsedBodyJson,
      rawBody: args.rawBody,
      apiKey
    })
    const url = buildUpstreamUrl(candidate.baseUrl, args.upstreamPath)
    const response = await fetch(url, {
      method: args.method,
      headers: payload.headers,
      body: payload.body ? new Uint8Array(payload.body) : undefined,
      signal: args.signal
    })
    lastRes = response
    if (response.ok) {
      args.onFailoverSuccess(candidate.id, payload.modelUsed)
      return response
    }
  }
  return lastRes
}

export async function forwardOfficialWithFailover(args: {
  route: GatewayRouteState
  storeProfiles: readonly RelayProfile[]
  autoFallbackOn: boolean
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
  const candidates = autoFallbackOn
    ? selectFallbackCandidates(route.profiles, storeProfiles, route.fallbackProfileId)
    : []
  const cooldown = autoFallbackOn
    ? evaluateCooldownDecision(route.protocol, Date.now())
    : { useFallbackDirectly: false, acquiredProbe: false, state: null }

  const onFailoverSuccess = (profileId: string, modelUsed: string | null) => {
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
      onFailoverSuccess
    })
    if (fallbackRes) {
      pipeWebResponse(fallbackRes, args.res)
      return
    }
  }

  const officialUrl = buildUpstreamUrl(resolveOfficialUpstreamBase(route.protocol), upstreamPath)
  let officialRes: Response
  try {
    officialRes = await fetch(officialUrl, {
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
      const retryRes = await fetch(officialUrl, {
        method,
        headers: retryHeaders,
        body: new Uint8Array(retryBody),
        signal: args.signal
      })
      if (retryRes.ok) {
        clearFailoverState()
      }
      pipeWebResponse(retryRes, args.res)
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
      const fallbackRes = await tryFallbackProfiles({
        candidates,
        upstreamPath,
        method,
        baseHeaders: headers,
        parsedBodyJson,
        rawBody: args.bodyToSend,
        signal: args.signal,
        onFailoverSuccess
      })
      if (fallbackRes) {
        pipeWebResponse(fallbackRes, args.res)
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
        const fallbackRes = await tryFallbackProfiles({
          candidates,
          upstreamPath,
          method,
          baseHeaders: headers,
          parsedBodyJson,
          rawBody: args.bodyToSend,
          signal: args.signal,
          onFailoverSuccess
        })
        if (fallbackRes) {
          pipeWebResponse(fallbackRes, args.res)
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
  pipeWebResponse(officialRes, args.res)
}
