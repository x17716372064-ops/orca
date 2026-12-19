import http from 'node:http'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ensureRelayGatewayPort,
  registerGatewayRoute,
  stopRelayGatewayForTest,
  updateGatewaySessionRoute
} from './relay-gateway-server'
import { pipePeekedSseResponse, pipeWebResponse } from './relay-gateway-stream'
import {
  clearOfficialCooldownsForTest,
  setOfficialUpstreamOverridesForTest
} from './relay-gateway-failover'
import { clearGatewaySessionOverridesForScope } from './relay-gateway-route-store'
import { setThirdPartyRelayStore } from './relay-secret-store'
import type { Store } from '../persistence/loading-store/store'
import type {
  RelayProfile,
  ThirdPartyRelayConfig
} from '../../shared/third-party-relays/relay-types'

function addressPort(server: http.Server): number {
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Mock upstream did not bind a TCP port')
  }
  return address.port
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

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
            firstHeaderValue(req.headers.authorization) ??
            firstHeaderValue(req.headers['x-api-key'])
        })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, upstream: req.url }))
      })
    })
    srv.listen(0, '127.0.0.1', () => {
      const port = addressPort(srv)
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
    vi.useRealTimers()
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

  it('auto-fallbacks on official 429, preserves regular 400 errors, and recovers with thinking strip', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-02T00:00:00.000Z'))
    const officialRequests: { headers: http.IncomingHttpHeaders; body: string }[] = []
    let officialMode: '429' | '400-regular' | '400-sig-then-ok' | 'sse-limit' = '429'

    const officialSrv = await new Promise<{ url: string; close: () => Promise<void> }>(
      (resolve) => {
        const srv = http.createServer((req, res) => {
          const chunks: Buffer[] = []
          req.on('data', (c: Buffer) => chunks.push(c))
          req.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf8')
            officialRequests.push({ headers: req.headers, body })
            if (officialMode === '429') {
              res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '1' })
              res.end(JSON.stringify({ error: { type: 'rate_limit_error' } }))
              return
            }
            if (officialMode === '400-regular') {
              res.writeHead(400, { 'content-type': 'application/json' })
              res.end(JSON.stringify({ error: { message: 'bad param' } }))
              return
            }
            if (officialMode === 'sse-limit') {
              res.writeHead(200, { 'content-type': 'text/event-stream' })
              res.end(
                'event: error\ndata: {"type":"error","error":{"type":"rate_limit_error"}}\n\n'
              )
              return
            }
            const parsed: unknown = JSON.parse(body)
            if (isRecord(parsed) && parsed.thinking) {
              res.writeHead(400, { 'content-type': 'application/json' })
              res.end(
                JSON.stringify({ error: { message: 'Invalid `signature` in `thinking` block' } })
              )
              return
            }
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ ok: true, from: 'official-recovered' }))
          })
        })
        srv.listen(0, '127.0.0.1', () => {
          const p = addressPort(srv)
          resolve({
            url: `http://127.0.0.1:${p}`,
            close: () => new Promise<void>((r) => srv.close(() => r()))
          })
        })
      }
    )

    const relayUp = await startMockUpstream()
    try {
      setOfficialUpstreamOverridesForTest({ anthropic: officialSrv.url })
      const port = await ensureRelayGatewayPort()
      const relayProfile: RelayProfile = {
        id: 'p-fallback',
        name: 'Fallback Relay',
        protocol: 'anthropic',
        baseUrl: relayUp.url,
        authMode: 'anthropic-token',
        extraEnv: {},
        extraArgs: [],
        enabled: true,
        cachedModels: ['claude-sonnet-4-6-relay'],
        defaultModel: 'claude-sonnet-4-6-relay',
        updatedAt: 1
      }

      registerGatewayRoute(
        'sess-failover',
        {
          agentId: 'claude',
          protocol: 'anthropic',
          activeProfileId: null,
          autoFallbackToRelay: true,
          fallbackProfileId: 'p-fallback',
          fallbackModel: 'explicit-relay-model',
          profiles: [relayProfile]
        },
        'sess-failover'
      )

      // 1. Official 400 regular must NOT failover and must preserve error body
      officialMode = '400-regular'
      const badRes = await fetch(`http://127.0.0.1:${port}/r/sess-failover/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 10 })
      })
      expect(badRes.status).toBe(400)
      expect(await badRes.text()).toContain('bad param')
      expect(relayUp.requests).toHaveLength(0)

      // 2. Official 429 retries seamlessly on relay & strips oauth-* beta
      officialMode = '429'
      const okRes = await fetch(`http://127.0.0.1:${port}/r/sess-failover/v1/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer official-oauth-token',
          'anthropic-beta': 'claude-code-20250219,oauth-2025-04-20'
        },
        body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 10 })
      })
      expect(okRes.status).toBe(200)
      expect(relayUp.requests).toHaveLength(1)
      expect(JSON.parse(relayUp.requests[0]!.body).model).toBe('explicit-relay-model')

      // 3. During cooldown, goes directly to relay without hitting official again
      const countBeforeCooldownReq = officialRequests.length
      await fetch(`http://127.0.0.1:${port}/r/sess-failover/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 10 })
      })
      expect(officialRequests.length).toBe(countBeforeCooldownReq)
      expect(relayUp.requests).toHaveLength(2)

      // 4. After cooldown expires, probes official and strips thinking signature 400 automatically
      vi.setSystemTime(new Date('2026-01-02T00:00:01.100Z'))
      officialMode = '400-sig-then-ok'
      const recoverRes = await fetch(`http://127.0.0.1:${port}/r/sess-failover/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-6',
          thinking: { type: 'enabled', budget_tokens: 1024 },
          messages: [
            {
              role: 'assistant',
              content: [
                { type: 'thinking', thinking: 'x', signature: 'relay-sig' },
                { type: 'text', text: 'ok' }
              ]
            }
          ]
        })
      })
      expect(recoverRes.status).toBe(200)
      expect(await recoverRes.text()).toContain('official-recovered')

      // 5. HTTP 200 SSE first-frame rate_limit_error also triggers seamless relay retry
      clearOfficialCooldownsForTest()
      setOfficialUpstreamOverridesForTest({ anthropic: officialSrv.url })
      officialMode = 'sse-limit'
      const sseFallbackRes = await fetch(`http://127.0.0.1:${port}/r/sess-failover/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 10 })
      })
      expect(sseFallbackRes.status).toBe(200)
      expect(relayUp.requests).toHaveLength(3)
    } finally {
      clearOfficialCooldownsForTest()
      await officialSrv.close()
      await relayUp.close()
    }
  })

  it('injects effort and fastMode on relay and auto-strips them on 400 unsupported field', async () => {
    const seenBodies: Record<string, unknown>[] = []
    const srv = await new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
      const server = http.createServer((req, res) => {
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          const parsedValue: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (!isRecord(parsedValue)) {
            res.writeHead(400)
            res.end()
            return
          }
          const parsed = parsedValue
          seenBodies.push(parsed)
          if (parsed.speed === 'fast') {
            res.writeHead(400, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ error: { message: 'Extra inputs are not permitted: speed' } }))
            return
          }
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: true }))
        })
      })
      server.listen(0, '127.0.0.1', () => {
        resolve({
          url: `http://127.0.0.1:${addressPort(server)}`,
          close: () => new Promise<void>((r) => server.close(() => r()))
        })
      })
    })
    try {
      const port = await ensureRelayGatewayPort()
      registerGatewayRoute(
        'sess-opt',
        {
          agentId: 'claude',
          protocol: 'anthropic',
          activeProfileId: 'p-opt',
          fallbackEffort: 'high',
          fallbackFastMode: 'fast',
          profiles: [
            {
              id: 'p-opt',
              name: 'Relay Opt',
              protocol: 'anthropic',
              baseUrl: srv.url,
              authMode: 'anthropic-token',
              extraEnv: {},
              extraArgs: [],
              enabled: true,
              cachedModels: ['claude-sonnet-4-6'],
              updatedAt: 1
            }
          ]
        },
        'sess-opt'
      )
      const res = await fetch(`http://127.0.0.1:${port}/r/sess-opt/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'claude-sonnet-4-6', messages: [] })
      })
      expect(res.status).toBe(200)
      expect(seenBodies).toHaveLength(2)
      expect(seenBodies[0]?.speed).toBe('fast')
      expect(seenBodies[0]?.output_config).toEqual({ effort: 'high' })
      expect(seenBodies[1]?.speed).toBeUndefined()
    } finally {
      await srv.close()
    }
  })

  it('hot-applies updated bot modelOverride, profileId, and effort from live store without restart', async () => {
    const up = await startMockUpstream()
    let liveConfig: ThirdPartyRelayConfig = {
      version: 1,
      masterEnabled: true,
      profiles: [
        {
          id: 'p1',
          name: 'CocoGPT',
          protocol: 'openai',
          baseUrl: up.url,
          authMode: 'openai-api-key',
          extraEnv: {},
          extraArgs: [],
          enabled: true,
          cachedModels: ['gpt-6.3-astra', 'gpt-6.2-sol'],
          updatedAt: 1
        }
      ],
      bindings: {},
      overrides: [
        {
          id: 'ov-bot',
          scopeType: 'workspace',
          scopeId: 'ws-bot-1',
          scopeLabel: 'Bot 1',
          agentId: 'codex',
          mode: 'relay',
          profileId: 'p1',
          modelOverride: 'gpt-6.3-astra',
          fallbackEffort: 'medium',
          envOverrides: {},
          argsOverride: [],
          enabled: true,
          updatedAt: 1
        }
      ],
      customAgents: []
    }
    setThirdPartyRelayStore({
      getSettings: () => ({ thirdPartyRelays: liveConfig }),
      getRepos: () => []
    } as unknown as Store)
    try {
      const port = await ensureRelayGatewayPort()
      registerGatewayRoute(
        'sess-hot',
        {
          agentId: 'codex',
          protocol: 'openai',
          workspaceId: 'ws-bot-1',
          activeProfileId: 'p1',
          activeModelId: 'gpt-6.3-astra',
          profiles: liveConfig.profiles
        },
        'sess-hot'
      )

      await fetch(`http://127.0.0.1:${port}/r/sess-hot/v1/responses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-5.4', input: 'hi' })
      })
      expect(JSON.parse(up.requests[0]!.body).model).toBe('gpt-6.3-astra')

      liveConfig = {
        ...liveConfig,
        overrides: [
          {
            ...liveConfig.overrides[0]!,
            modelOverride: 'gpt-6.2-sol',
            fallbackEffort: 'max'
          }
        ]
      }
      await fetch(`http://127.0.0.1:${port}/r/sess-hot/v1/responses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-5.4', input: 'hi again' })
      })
      const second = JSON.parse(up.requests[1]!.body)
      expect(second.model).toBe('gpt-6.2-sol')
      expect(second.reasoning).toEqual({ effort: 'xhigh' })
    } finally {
      setThirdPartyRelayStore(null)
      await up.close()
    }
  })

  it('hot-applies bot setting model change to an active group member session after clearing scope override', async () => {
    const up = await startMockUpstream()
    let liveConfig: ThirdPartyRelayConfig = {
      version: 1,
      masterEnabled: true,
      profiles: [
        {
          id: 'p1',
          name: 'CocoGPT',
          protocol: 'openai',
          baseUrl: up.url,
          authMode: 'openai-api-key',
          extraEnv: {},
          extraArgs: [],
          enabled: true,
          cachedModels: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-sol'],
          updatedAt: 1
        }
      ],
      bindings: {},
      overrides: [
        {
          id: 'bot-group-override',
          scopeType: 'workspace',
          scopeId: 'folder:bot-ws-group-member',
          scopeLabel: 'Bot Group Member',
          agentId: 'codex',
          mode: 'relay',
          profileId: 'p1',
          modelOverride: 'gpt-6.3-astra',
          envOverrides: {},
          argsOverride: [],
          enabled: true,
          updatedAt: 1
        }
      ],
      customAgents: []
    }
    setThirdPartyRelayStore({
      getSettings: () => ({ thirdPartyRelays: liveConfig }),
      getRepos: () => []
    } as unknown as Store)
    try {
      const port = await ensureRelayGatewayPort()
      registerGatewayRoute(
        'bot-group-member-1',
        {
          agentId: 'codex',
          protocol: 'openai',
          workspaceId: 'folder:bot-ws-group-member',
          activeProfileId: 'p1',
          activeModelId: 'gpt-6.3-astra',
          profiles: liveConfig.profiles
        },
        'bot-group-member-1'
      )

      updateGatewaySessionRoute('bot-group-member-1', 'p1', 'gpt-6.1-sol')
      await fetch(`http://127.0.0.1:${port}/r/bot-group-member-1/v1/responses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-5.4', input: 'group reply 1' })
      })
      expect(JSON.parse(up.requests[0]!.body).model).toBe('gpt-6.1-sol')

      liveConfig = {
        ...liveConfig,
        overrides: [{ ...liveConfig.overrides[0]!, modelOverride: 'gpt-6.2-sol' }]
      }
      clearGatewaySessionOverridesForScope('folder:bot-ws-group-member', 'codex')
      await fetch(`http://127.0.0.1:${port}/r/bot-group-member-1/v1/responses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-5.4', input: 'group reply 2' })
      })
      expect(JSON.parse(up.requests[1]!.body).model).toBe('gpt-6.2-sol')
    } finally {
      setThirdPartyRelayStore(null)
      await up.close()
    }
  })

  it('retries once on transient upstream 502 before first byte', async () => {
    let calls = 0
    const srv = http.createServer((_req, res) => {
      calls += 1
      if (calls === 1) {
        res.writeHead(502, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'temporary bad gateway' } }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, attempt: calls }))
    })
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve))
    const upUrl = `http://127.0.0.1:${addressPort(srv)}`
    try {
      const profile: RelayProfile = {
        id: 'p1',
        name: 'Coco',
        protocol: 'openai',
        baseUrl: upUrl,
        authMode: 'openai-api-key',
        defaultModel: 'gpt-6.2-sol',
        extraEnv: {},
        extraArgs: [],
        enabled: true,
        cachedModels: ['gpt-6.2-sol'],
        updatedAt: 1
      }
      registerGatewayRoute('sess-transient-502', {
        agentId: 'codex',
        protocol: 'openai',
        activeProfileId: 'p1',
        activeModelId: 'gpt-6.2-sol',
        autoFallbackToRelay: false,
        fallbackProfileId: null,
        fallbackModel: null,
        profiles: [profile]
      })
      const port = await ensureRelayGatewayPort()
      const res = await fetch(`http://127.0.0.1:${port}/r/sess-transient-502/v1/responses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-6.2-sol', input: 'hi' })
      })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true, attempt: 2 })
      expect(calls).toBe(2)
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()))
    }
  })

  it('safely ends response without uncaughtException when upstream stream errors mid-flight', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"ok":true}\n\n'))
      },
      pull(controller) {
        controller.error(new TypeError('terminated'))
      }
    })
    const fakeResponse = new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' }
    })
    const streamRes = new PassThrough()
    const mockRes = streamRes as unknown as http.ServerResponse
    mockRes.writeHead = (() => mockRes) as unknown as http.ServerResponse['writeHead']

    const uncaught: unknown[] = []
    const onUncaught = (err: unknown) => uncaught.push(err)
    process.on('uncaughtException', onUncaught)
    try {
      pipeWebResponse(fakeResponse, mockRes)
      await new Promise((resolve) => setTimeout(resolve, 60))
      expect(uncaught).toEqual([])
      expect(mockRes.writableEnded).toBe(true)
    } finally {
      process.off('uncaughtException', onUncaught)
    }
  })

  it('retries twice with backoff on transient upstream 503 before first byte', async () => {
    let calls = 0
    const srv = http.createServer((_req, res) => {
      calls += 1
      if (calls <= 2) {
        res.writeHead(503, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'temporarily unavailable' } }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, attempt: calls }))
    })
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve))
    const upUrl = `http://127.0.0.1:${addressPort(srv)}`
    try {
      const profile: RelayProfile = {
        id: 'p1',
        name: 'Coco',
        protocol: 'openai',
        baseUrl: upUrl,
        authMode: 'openai-api-key',
        defaultModel: 'gpt-6.2-sol',
        extraEnv: {},
        extraArgs: [],
        enabled: true,
        cachedModels: ['gpt-6.2-sol'],
        updatedAt: 1
      }
      registerGatewayRoute('sess-transient-503', {
        agentId: 'codex',
        protocol: 'openai',
        activeProfileId: 'p1',
        activeModelId: 'gpt-6.2-sol',
        autoFallbackToRelay: false,
        fallbackProfileId: null,
        fallbackModel: null,
        profiles: [profile]
      })
      const port = await ensureRelayGatewayPort()
      const res = await fetch(`http://127.0.0.1:${port}/r/sess-transient-503/v1/responses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-6.2-sol', input: 'hi' })
      })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true, attempt: 3 })
      expect(calls).toBe(3)
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()))
    }
  })

  it('safely ends peeked SSE response when upstream errors mid-flight', async () => {
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new TypeError('terminated'))
      }
    })
    const fakeResponse = new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' }
    })
    const reader = fakeResponse.body!.getReader()
    const streamRes = new PassThrough()
    const mockRes = streamRes as unknown as http.ServerResponse
    mockRes.writeHead = (() => mockRes) as unknown as http.ServerResponse['writeHead']

    await pipePeekedSseResponse(
      fakeResponse,
      [new TextEncoder().encode('data: {"ok":true}\n\n')],
      reader,
      mockRes
    )
    expect(mockRes.writableEnded).toBe(true)
  })
})
