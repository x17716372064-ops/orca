import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { gunzipSync } from 'node:zlib'
import {
  parseRelayModelId,
  resolveRelayConfigForLaunch
} from '../../shared/third-party-relays/relay-resolver'
import type { ThirdPartyRelayConfig } from '../../shared/third-party-relays/relay-types'
import {
  applyRelayAuthHeaders,
  buildUpstreamUrl,
  clearOfficialCooldownsForTest,
  copySafeHeaders,
  pipeWebResponse,
  stripPlaceholderAuth
} from './relay-gateway-failover'
import {
  forwardOfficialWithFailover,
  type GatewayRouteState
} from './relay-gateway-official-handler'
import { getCachedRelaySecret, getThirdPartyRelayStore } from './relay-secret-store'

export const RELAY_GATEWAY_PLACEHOLDER_KEY = 'orca-relay-managed'
export type GatewayRouteConfig = GatewayRouteState

const routes = new Map<string, GatewayRouteConfig>()
const sessionRouteIds = new Map<string, string>()

let server: http.Server | null = null
let listeningPort: number | null = null
let startingPromise: Promise<number> | null = null

export function registerGatewayRoute(
  routeId: string,
  config: GatewayRouteConfig,
  sessionId?: string
): void {
  routes.set(routeId, config)
  if (sessionId) {
    sessionRouteIds.set(sessionId, routeId)
  }
}

export function updateGatewaySessionRoute(
  sessionId: string,
  profileId: string | null,
  modelId?: string | null
): boolean {
  const routeId = sessionRouteIds.get(sessionId) ?? sessionId
  const existing = routes.get(routeId)
  if (!existing) {
    return false
  }
  const allProfiles = getThirdPartyRelayStore()?.getSettings().thirdPartyRelays?.profiles ?? []
  const matched =
    profileId &&
    (existing.profiles.find((p) => p.id === profileId) ??
      allProfiles.find((p) => p.id === profileId && p.enabled))
  routes.set(routeId, {
    ...existing,
    activeProfileId: matched ? matched.id : null,
    activeModelId: matched ? modelId?.trim() || null : null,
    failoverActive: false,
    failoverProfileId: null,
    failoverModelId: null,
    profiles:
      matched && !existing.profiles.some((p) => p.id === matched.id)
        ? [...existing.profiles, matched]
        : existing.profiles
  })
  return true
}

export function getGatewaySessionRoute(sessionId: string): GatewayRouteConfig | undefined {
  return routes.get(sessionRouteIds.get(sessionId) ?? sessionId)
}

export function getGatewayRoute(routeId: string): GatewayRouteConfig | undefined {
  return routes.get(routeId)
}

function readRequestBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function resolveLiveAutoFallbackPolicy(
  route: GatewayRouteConfig,
  storeConfig: ThirdPartyRelayConfig | undefined
): { enabled: boolean; fallbackProfileId: string | null; fallbackModel: string | null } {
  if (!storeConfig) {
    return {
      enabled: Boolean(route.autoFallbackToRelay),
      fallbackProfileId: route.fallbackProfileId ?? null,
      fallbackModel: route.fallbackModel ?? null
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
    fallbackModel: resolved.fallbackModel ?? route.fallbackModel ?? null
  }
}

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
  const route = routes.get(routeId)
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
          ? gunzipSync(bodyToSend).toString('utf8')
          : bodyToSend.toString('utf8')
      parsedBodyJson = JSON.parse(jsonText) as Record<string, unknown>
      if (typeof parsedBodyJson.model === 'string') {
        const encoded = parseRelayModelId(parsedBodyJson.model)
        if (encoded) {
          targetProfileId = encoded.profileId
          parsedBodyJson.model = encoded.modelId
          bodyToSend = Buffer.from(JSON.stringify(parsedBodyJson), 'utf8')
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
  const livePolicy =
    !targetProfileId && !explicitEncodedModel
      ? resolveLiveAutoFallbackPolicy(route, storeConfig)
      : { enabled: false, fallbackProfileId: null, fallbackModel: null }
  const autoFallbackOn = livePolicy.enabled

  const controller = new AbortController()
  req.on('close', () => {
    if (!res.writableEnded) {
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
        route.activeModelId &&
        parsedBodyJson &&
        typeof parsedBodyJson.model === 'string' &&
        parsedBodyJson.model !== route.activeModelId
      ) {
        parsedBodyJson.model = route.activeModelId
        bodyToSend = Buffer.from(JSON.stringify(parsedBodyJson), 'utf8')
        delete headers['content-encoding']
        delete headers['Content-Encoding']
      }
      if (profile) {
        const apiKey = getCachedRelaySecret(profile.id) ?? ''
        applyRelayAuthHeaders(headers, profile, apiKey)
        const upstreamUrl = buildUpstreamUrl(profile.baseUrl, upstreamPath)
        const upstreamRes = await fetch(upstreamUrl, {
          method: req.method ?? 'POST',
          headers,
          body: bodyToSend ? new Uint8Array(bodyToSend) : undefined,
          signal: controller.signal
        })
        pipeWebResponse(upstreamRes, res)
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
      upstreamPath,
      method: req.method ?? 'POST',
      headers,
      parsedBodyJson,
      bodyToSend,
      signal: controller.signal,
      res,
      updateRoute: (patch) => {
        const latest = routes.get(routeId) ?? route
        routes.set(routeId, { ...latest, ...patch })
      }
    })
  } catch (error) {
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          error: error instanceof Error ? error.message : 'Relay gateway upstream error'
        })
      )
    } else if (!res.writableEnded) {
      res.end()
    }
  }
}

export function ensureRelayGatewayPort(): Promise<number> {
  if (listeningPort !== null) {
    return Promise.resolve(listeningPort)
  }
  if (startingPromise) {
    return startingPromise
  }
  startingPromise = new Promise<number>((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      void handleGatewayRequest(req, res)
    })
    srv.on('error', (err) => {
      startingPromise = null
      reject(err)
    })
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address() as AddressInfo | null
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
  routes.clear()
  sessionRouteIds.clear()
  clearOfficialCooldownsForTest()
  if (server) {
    server.close()
    server = null
  }
  listeningPort = null
  startingPromise = null
}
