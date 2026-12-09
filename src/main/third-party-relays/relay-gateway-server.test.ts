import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ensureRelayGatewayPort,
  registerGatewayRoute,
  stopRelayGatewayForTest,
  updateGatewaySessionRoute
} from './relay-gateway-server'
import type { RelayProfile } from '../../shared/third-party-relays/relay-types'

function startMockUpstream(): Promise<{
  url: string
  requests: { path: string; body: string; auth: string | undefined }[]
  close: () => Promise<void>
}> {
  const requests: { path: string; body: string; auth: string | undefined }[] = []
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        requests.push({
          path: req.url ?? '/',
          body: Buffer.concat(chunks).toString('utf8'),
          auth:
            (req.headers.authorization as string | undefined) ??
            (req.headers['x-api-key'] as string | undefined)
        })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, upstream: req.url }))
      })
    })
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as AddressInfo).port
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        close: () => new Promise<void>((r) => srv.close(() => r()))
      })
    })
  })
}

describe('relay gateway server', () => {
  afterEach(() => {
    stopRelayGatewayForTest()
  })

  it('routes requests dynamically across multiple relay profiles by encoded model or session route', async () => {
    const upA = await startMockUpstream()
    const upB = await startMockUpstream()

    try {
      const port = await ensureRelayGatewayPort()
      const profileA: RelayProfile = {
        id: 'p-a',
        name: 'Relay A',
        protocol: 'anthropic',
        baseUrl: upA.url,
        authMode: 'anthropic-token',
        extraEnv: {},
        extraArgs: [],
        enabled: true,
        cachedModels: ['claude-a'],
        updatedAt: 1
      }
      const profileB: RelayProfile = {
        id: 'p-b',
        name: 'Relay B',
        protocol: 'anthropic',
        baseUrl: upB.url,
        authMode: 'anthropic-token',
        extraEnv: {},
        extraArgs: [],
        enabled: true,
        cachedModels: ['claude-b'],
        updatedAt: 1
      }

      registerGatewayRoute(
        'sess-1',
        {
          agentId: 'claude',
          protocol: 'anthropic',
          activeProfileId: 'p-a',
          profiles: [profileA, profileB]
        },
        'sess-1'
      )

      await fetch(`http://127.0.0.1:${port}/r/sess-1/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'claude-a', max_tokens: 10 })
      })
      expect(upA.requests).toHaveLength(1)
      expect(upB.requests).toHaveLength(0)

      updateGatewaySessionRoute('sess-1', 'p-b', 'claude-haiku-4-5-20251001')
      await fetch(`http://127.0.0.1:${port}/r/sess-1/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'claude-sonnet-4-5', max_tokens: 10 })
      })
      expect(upB.requests).toHaveLength(1)
      expect(JSON.parse(upB.requests[0]!.body).model).toBe('claude-haiku-4-5-20251001')

      await fetch(`http://127.0.0.1:${port}/r/sess-1/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'orca-relay:p-a:claude-a', max_tokens: 10 })
      })
      expect(upA.requests).toHaveLength(2)
      expect(JSON.parse(upA.requests[1]!.body).model).toBe('claude-a')
    } finally {
      await upA.close()
      await upB.close()
    }
  })
})
