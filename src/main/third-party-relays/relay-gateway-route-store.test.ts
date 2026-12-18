import { describe, expect, it } from 'vitest'
import {
  clearGatewaySessionOverridesForScope,
  getGatewaySessionRoute,
  registerGatewayRoute,
  updateGatewaySessionRoute
} from './relay-gateway-route-store'

describe('relay-gateway-route-store scope override clearing', () => {
  it('clears sessionRouteOverridden only for matching workspace and agent', () => {
    registerGatewayRoute(
      'r-bot-1',
      {
        agentId: 'codex',
        protocol: 'openai',
        workspaceId: 'ws-bot-1',
        activeProfileId: 'p1',
        activeModelId: 'gpt-6.2-sol',
        profiles: []
      },
      'sess-bot-1'
    )
    registerGatewayRoute(
      'r-bot-2',
      {
        agentId: 'codex',
        protocol: 'openai',
        workspaceId: 'ws-bot-2',
        activeProfileId: 'p1',
        activeModelId: 'gpt-6.2-sol',
        profiles: []
      },
      'sess-bot-2'
    )

    updateGatewaySessionRoute('sess-bot-1', null, 'gpt-6-luna')
    updateGatewaySessionRoute('sess-bot-2', null, 'gpt-6-luna')

    expect(getGatewaySessionRoute('sess-bot-1')?.sessionRouteOverridden).toBe(true)
    expect(getGatewaySessionRoute('sess-bot-2')?.sessionRouteOverridden).toBe(true)

    const cleared = clearGatewaySessionOverridesForScope('ws-bot-1', 'codex')
    expect(cleared).toBe(1)
    expect(getGatewaySessionRoute('sess-bot-1')?.sessionRouteOverridden).toBe(false)
    expect(getGatewaySessionRoute('sess-bot-2')?.sessionRouteOverridden).toBe(true)
  })
})
