import http from 'node:http'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { applyRelayRequestOptions } from '../../shared/third-party-relays/relay-failover'
import { parseRelayJsonObject } from '../../shared/third-party-relays/relay-json'
import {
  parseRelayModelId,
  resolveRelayConfigForLaunch
} from '../../shared/third-party-relays/relay-resolver'
import { fetchWithOptionAutoStrip, readRequestBody } from './relay-gateway-stream'
import {
  applyRelayAuthHeaders,
  buildUpstreamUrl,
  clearOfficialCooldownsForTest,
  copySafeHeaders,
  pipeWebResponse,
  resolveLiveAutoFallbackPolicy,
  stripPlaceholderAuth
} from './relay-gateway-failover'
import { forwardOfficialWithFailover } from './relay-gateway-official-handler'
import {
  clearGatewayRoutes,
  getGatewayRoute,
  hydrateGatewayRoutesFromDisk,
  patchGatewayRoute
} from './relay-gateway-route-store'
import {
  getCachedRelaySecret,
  getThirdPartyRelayStore,
  preloadRelaySecretsCache
} from './relay-secret-store'
import { recordGatewayLiveHint } from './relay-live-metrics'

const gunzipAsync = promisify(gunzip)

export const RELAY_GATEWAY_PLACEHOLDER_KEY = 'orca-relay-managed'
export type { GatewayRouteConfig } from './relay-gateway-route-store'
export {
  getGatewaySessionRoute,
  registerGatewayRoute,
  updateGatewaySessionRoute
} from './relay-gateway-route-store'

let server: http.Server | null = null
let listeningPort: number | null = null
let startingPromise: Promise<number> | null = null

async function handleGatewayRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  const rawUrl = req.url ?? '/'
  const match = /^\/r\/([^/]+)(\/.*)?$/.exec(rawUrl)
  if (!match) {
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'Relay route not found' }))
    return
  }

  const routeId = decodeURIComponent(match[1])
  const upstreamPath = match[2] || '/'
  const route = getGatewayRoute(routeId)
  if (!route) {
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'Unknown relay session route' }))
    return
  }

  const rawBody = await readRequestBody(req)
  let bodyToSend: Buffer | undefined = rawBody.length > 0 ? rawBody : undefined
  let targetProfileId = route.activeProfileId

  const contentType = String(req.headers['content-type'] ?? '').toLowerCase()
  const contentEncoding = String(req.headers['content-encoding'] ?? '').toLowerCase()
  let reserialized = false
  let explicitEncodedModel = false
  let parsedBodyJson: Record<string, unknown> | null = null
  if (bodyToSend && contentType.includes('application/json')) {
    try {
      const jsonText =
        contentEncoding === 'gzip'
          ? (await gunzipAsync(bodyToSend)).toString('utf8')
          : bodyToSend.toString('utf8')
      const parsed = parseRelayJsonObject(jsonText)
      parsedBodyJson = parsed
      if (parsed && typeof parsed.model === 'string') {
        const encoded = parseRelayModelId(parsed.model)
        if (encoded) {
          targetProfileId = encoded.profileId
          parsed.model = encoded.modelId
          bodyToSend = Buffer.from(JSON.stringify(parsed), 'utf8')
          reserialized = true
          explicitEncodedModel = true
        }
      }
    } catch {
      parsedBodyJson = null
    }
  }

  const storeConfig = getThirdPartyRelayStore()?.getSettings().thirdPartyRelays
  const storeProfiles = storeConfig?.profiles ?? []
  const livePolicy = resolveLiveAutoFallbackPolicy(route, storeConfig)
  if (!explicitEncodedModel && !route.sessionRouteOverridden && storeConfig) {
    targetProfileId = livePolicy.activeProfileId
  }
  const effectiveActiveModelId =
    !route.sessionRouteOverridden && storeConfig ? livePolicy.activeModelId : route.activeModelId
  const autoFallbackOn = !targetProfileId && !explicitEncodedModel && livePolicy.enabled

  const requestStartedAt = Date.now()
  const controller = new AbortController()
  res.on('close', () => {
    if (!res.writableFinished) {
      controller.abort()
    }
  })

  const headers = copySafeHeaders(req.headers)
  if (reserialized) {
    delete headers['content-encoding']
    delete headers['Content-Encoding']
  }

  try {
    if (targetProfileId) {
      const enabledFromStore = storeProfiles.find((p) => p.id === targetProfileId && p.enabled)
      const fromRoute = route.profiles.find((p) => p.id === targetProfileId)
      let profile = enabledFromStore ?? (storeProfiles.length === 0 ? (fromRoute ?? null) : null)
      if (!profile && storeConfig) {
        const fallback = resolveRelayConfigForLaunch(storeConfig, { agentId: route.agentId })
        if (fallback.shouldInject && fallback.profile) {
          profile = fallback.profile
        }
      }
      if (
        !explicitEncodedModel &&
        profile &&
        effectiveActiveModelId &&
        parsedBodyJson &&
        typeof parsedBodyJson.model === 'string' &&
        parsedBodyJson.model !== effectiveActiveModelId
      ) {
        parsedBodyJson.model = effectiveActiveModelId
        bodyToSend = Buffer.from(JSON.stringify(parsedBodyJson), 'utf8')
        delete headers['content-encoding']
        delete headers['Content-Encoding']
      }
      if (profile) {
        const apiKey = getCachedRelaySecret(profile.id) ?? ''
        applyRelayAuthHeaders(headers, profile, apiKey)
        const upstreamUrl = buildUpstreamUrl(profile.baseUrl, upstreamPath, true)
        const bodyWithoutOptions = bodyToSend
        let injectedOptions = false
        if (parsedBodyJson) {
          const optRes = applyRelayRequestOptions(parsedBodyJson, {
            protocol: profile.protocol,
            upstreamPath,
            effort: livePolicy.fallbackEffort,
            fastMode: livePolicy.fallbackFastMode,
            preserveExisting: !route.failoverActive
          })
          if (optRes.modified) {
            injectedOptions = true
            bodyToSend = Buffer.from(JSON.stringify(optRes.body), 'utf8')
            delete headers['content-encoding']
            delete headers['Content-Encoding']
          }
        }
        const attempt = await fetchWithOptionAutoStrip({
          url: upstreamUrl,
          method: req.method ?? 'POST',
          headers,
          body: bodyToSend,
          bodyWithoutOptions,
          parsedBodyJson,
          injectedOptions,
          signal: controller.signal
        })
        if (attempt.bufferedError) {
          res.writeHead(attempt.bufferedError.status, attempt.bufferedError.headers)
          res.end(attempt.bufferedError.buffer)
          return
        }
        const requestModel =
          parsedBodyJson && typeof parsedBodyJson.model === 'string'
            ? parsedBodyJson.model
            : undefined
        pipeWebResponse(attempt.response, res, () => {
          recordGatewayLiveHint({
            sessionId: route.sessionId ?? routeId,
            ttftMs: Math.max(0, Date.now() - requestStartedAt),
            sourceType: 'relay',
            relayId: profile.id,
            relayName: profile.name,
            model: requestModel,
            failoverActive: false
          })
        })
        return
      }
    }

    stripPlaceholderAuth(headers, RELAY_GATEWAY_PLACEHOLDER_KEY)
    await forwardOfficialWithFailover({
      route,
      storeProfiles,
      autoFallbackOn,
      liveFallbackProfileId: livePolicy.fallbackProfileId,
      liveFallbackModel: livePolicy.fallbackModel,
      liveFallbackEffort: livePolicy.fallbackEffort,
      liveFallbackFastMode: livePolicy.fallbackFastMode,
      upstreamPath,
      method: req.method ?? 'POST',
      headers,
      parsedBodyJson,
      bodyToSend,
      signal: controller.signal,
      res,
      updateRoute: (patch) => {
        patchGatewayRoute(routeId, patch)
      }
    })
  } catch (error) {
    const message =
      error instanceof Error && error.message ? error.message : 'Relay gateway upstream error'
    if (!controller.signal.aborted) {
      console.warn('[relay-gateway] upstream request failed', { routeId, targetProfileId, message })
    }
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          error: {
            message,
            type: 'gateway_error'
          }
        })
      )
    } else if (!res.writableEnded) {
      res.end()
    }
  }
}

const DEFAULT_RELAY_GATEWAY_PORT = 43120

export async function ensureRelayGatewayPort(): Promise<number> {
  await preloadRelaySecretsCache()
  await hydrateGatewayRoutesFromDisk()
  if (listeningPort !== null) {
    return listeningPort
  }
  if (startingPromise) {
    return startingPromise
  }
  startingPromise = new Promise<number>((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      void handleGatewayRequest(req, res)
    })
    srv.requestTimeout = 0
    srv.timeout = 0
    srv.headersTimeout = 60_000
    const preferredPort = process.env.VITEST ? 0 : DEFAULT_RELAY_GATEWAY_PORT
    let fellBack = false
    const onListenError = (err: NodeJS.ErrnoException) => {
      if (!fellBack && preferredPort !== 0 && err.code === 'EADDRINUSE') {
        fellBack = true
        srv.listen(0, '127.0.0.1')
        return
      }
      startingPromise = null
      reject(err)
    }
    srv.on('error', onListenError)
    srv.listen(preferredPort, '127.0.0.1', () => {
      srv.off('error', onListenError)
      const address = srv.address()
      const addr = address && typeof address !== 'string' ? address : null
      if (!addr) {
        reject(new Error('Failed to bind relay gateway port'))
        return
      }
      server = srv
      listeningPort = addr.port
      resolve(addr.port)
    })
  })
  return startingPromise
}

export function getRelayGatewayPortSync(): number | null {
  return listeningPort
}

export function stopRelayGatewayForTest(): void {
  clearGatewayRoutes()
  clearOfficialCooldownsForTest()
  if (server) {
    server.close()
    server = null
  }
  listeningPort = null
  startingPromise = null
}
