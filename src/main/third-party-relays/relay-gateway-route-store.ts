import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { getThirdPartyRelayStore } from './relay-secret-store'
import type { GatewayRouteState } from './relay-gateway-official-handler'

export type GatewayRouteConfig = GatewayRouteState

const MAX_PERSISTED_ROUTES = 500
const PERSIST_DEBOUNCE_MS = 250

const routes = new Map<string, GatewayRouteConfig>()
const sessionRouteIds = new Map<string, string>()
let hydrated = false
let persistTimer: ReturnType<typeof setTimeout> | null = null

function getRoutesFilePath(): string {
  return join(homedir(), '.orca', 'relay-gateway-routes.json')
}

function canPersistToDisk(): boolean {
  return !process.env.VITEST && getThirdPartyRelayStore() !== null
}

function schedulePersistRoutes(): void {
  if (!canPersistToDisk()) {
    return
  }
  if (persistTimer) {
    clearTimeout(persistTimer)
  }
  persistTimer = setTimeout(() => {
    persistTimer = null
    const entries = Array.from(routes.entries()).slice(-MAX_PERSISTED_ROUTES)
    const sessionEntries = Array.from(sessionRouteIds.entries()).filter(([, rId]) =>
      entries.some(([id]) => id === rId)
    )
    const filePath = getRoutesFilePath()
    void mkdir(dirname(filePath), { recursive: true })
      .then(() =>
        writeFile(filePath, JSON.stringify({ routes: entries, sessionRouteIds: sessionEntries }))
      )
      .catch(() => undefined)
  }, PERSIST_DEBOUNCE_MS)
  persistTimer.unref?.()
}

export async function hydrateGatewayRoutesFromDisk(): Promise<void> {
  if (hydrated || !canPersistToDisk()) {
    return
  }
  hydrated = true
  try {
    const raw = await readFile(getRoutesFilePath(), 'utf8')
    const parsed = JSON.parse(raw) as {
      routes?: [string, GatewayRouteConfig][]
      sessionRouteIds?: [string, string][]
    }
    for (const [routeId, config] of parsed.routes ?? []) {
      if (typeof routeId === 'string' && config && !routes.has(routeId)) {
        routes.set(routeId, config)
      }
    }
    for (const [sessionId, routeId] of parsed.sessionRouteIds ?? []) {
      if (
        typeof sessionId === 'string' &&
        typeof routeId === 'string' &&
        !sessionRouteIds.has(sessionId)
      ) {
        sessionRouteIds.set(sessionId, routeId)
      }
    }
  } catch {
    // Missing or unreadable route cache starts cleanly with empty routes.
  }
}

export function registerGatewayRoute(
  routeId: string,
  config: GatewayRouteConfig,
  sessionId?: string
): void {
  routes.set(routeId, sessionId ? { ...config, sessionId } : config)
  if (sessionId) {
    sessionRouteIds.set(sessionId, routeId)
  }
  schedulePersistRoutes()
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
    (existing.profiles.find((profile) => profile.id === profileId) ??
      allProfiles.find((profile) => profile.id === profileId && profile.enabled))
  routes.set(routeId, {
    ...existing,
    activeProfileId: matched ? matched.id : null,
    activeModelId: matched ? modelId?.trim() || null : null,
    sessionRouteOverridden: true,
    failoverActive: false,
    failoverProfileId: null,
    failoverModelId: null,
    profiles:
      matched && !existing.profiles.some((profile) => profile.id === matched.id)
        ? [...existing.profiles, matched]
        : existing.profiles
  })
  schedulePersistRoutes()
  return true
}

export function getGatewaySessionRoute(sessionId: string): GatewayRouteConfig | undefined {
  return routes.get(sessionRouteIds.get(sessionId) ?? sessionId)
}

export function getGatewayRoute(routeId: string): GatewayRouteConfig | undefined {
  return routes.get(routeId)
}

export function patchGatewayRoute(routeId: string, patch: Partial<GatewayRouteConfig>): void {
  const latest = routes.get(routeId)
  if (latest) {
    routes.set(routeId, { ...latest, ...patch })
    schedulePersistRoutes()
  }
}

export function clearGatewaySessionOverridesForScope(
  workspaceId: string,
  agentId?: string
): number {
  let cleared = 0
  for (const [routeId, route] of routes.entries()) {
    if (
      route.workspaceId === workspaceId &&
      (!agentId || agentId === '*' || route.agentId === agentId)
    ) {
      routes.set(routeId, {
        ...route,
        sessionRouteOverridden: false,
        failoverActive: false,
        failoverProfileId: null,
        failoverModelId: null
      })
      cleared += 1
    }
  }
  if (cleared > 0) {
    schedulePersistRoutes()
  }
  return cleared
}

export function deleteGatewaySessionRoute(sessionId: string): boolean {
  const routeId = sessionRouteIds.get(sessionId) ?? sessionId
  sessionRouteIds.delete(sessionId)
  const deleted = routes.delete(routeId)
  if (deleted) {
    schedulePersistRoutes()
  }
  return deleted
}

export function clearGatewayRoutes(): void {
  routes.clear()
  sessionRouteIds.clear()
}
