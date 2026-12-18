import { getThirdPartyRelayStore } from './relay-secret-store'
import type { GatewayRouteState } from './relay-gateway-official-handler'

export type GatewayRouteConfig = GatewayRouteState

const routes = new Map<string, GatewayRouteConfig>()
const sessionRouteIds = new Map<string, string>()

export function registerGatewayRoute(
  routeId: string,
  config: GatewayRouteConfig,
  sessionId?: string
): void {
  routes.set(routeId, sessionId ? { ...config, sessionId } : config)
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
  return cleared
}

export function deleteGatewaySessionRoute(sessionId: string): boolean {
  const routeId = sessionRouteIds.get(sessionId) ?? sessionId
  sessionRouteIds.delete(sessionId)
  return routes.delete(routeId)
}

export function clearGatewayRoutes(): void {
  routes.clear()
  sessionRouteIds.clear()
}
