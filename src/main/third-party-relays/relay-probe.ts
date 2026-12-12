import { normalizeRelayBaseUrl } from '../../shared/third-party-relays/relay-env-builder'
import type {
  RelayAuthMode,
  RelayFetchModelsResult,
  RelayProtocol,
  RelayTestSummary
} from '../../shared/third-party-relays/relay-types'

const REQUEST_TIMEOUT_MS = 10_000

export type RelayProbeOptions = {
  protocol: RelayProtocol
  baseUrl: string
  authMode: RelayAuthMode
  apiKey?: string | null
  fetcher?: typeof fetch
}

function buildModelsEndpoint(protocol: RelayProtocol, rawBaseUrl: string): string {
  const base = normalizeRelayBaseUrl(rawBaseUrl)
  if (protocol === 'gemini') {
    if (base.endsWith('/v1beta') || base.endsWith('/v1')) {
      return `${base}/models`
    }
    return `${base}/v1beta/models`
  }
  if (base.endsWith('/v1') || base.endsWith('/v1/')) {
    return `${base}/models`
  }
  return `${base}/v1/models`
}

function buildHeaders(
  protocol: RelayProtocol,
  authMode: RelayAuthMode,
  apiKey: string | null | undefined
): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  const key = apiKey?.trim()
  if (!key) {
    return headers
  }

  if (protocol === 'gemini' || authMode === 'gemini-api-key') {
    headers['x-goog-api-key'] = key
    headers.Authorization = `Bearer ${key}`
    return headers
  }
  if (
    protocol === 'anthropic' ||
    authMode === 'anthropic-token' ||
    authMode === 'anthropic-api-key'
  ) {
    headers['x-api-key'] = key
    headers['anthropic-version'] = '2023-06-01'
    headers.Authorization = `Bearer ${key}`
    return headers
  }
  headers.Authorization = `Bearer ${key}`
  return headers
}

export function extractRelayModelIds(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') {
    return []
  }
  const obj = payload as Record<string, unknown>
  const ids = new Set<string>()

  if (Array.isArray(obj.data)) {
    for (const item of obj.data) {
      if (item && typeof item === 'object') {
        const id = (item as Record<string, unknown>).id
        if (typeof id === 'string' && id.trim()) {
          ids.add(id.trim())
        }
      } else if (typeof item === 'string' && item.trim()) {
        ids.add(item.trim())
      }
    }
  }

  if (Array.isArray(obj.models)) {
    for (const item of obj.models) {
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>
        const rawName =
          typeof record.id === 'string'
            ? record.id
            : typeof record.name === 'string'
              ? record.name
              : null
        if (rawName && rawName.trim()) {
          ids.add(rawName.trim().replace(/^models\//, ''))
        }
      } else if (typeof item === 'string' && item.trim()) {
        ids.add(item.trim().replace(/^models\//, ''))
      }
    }
  }

  return Array.from(ids).sort((a, b) => a.localeCompare(b))
}

function classifyHttpFailure(status: number): string {
  if (status === 401 || status === 403) {
    return `鉴权失败 (HTTP ${status})，请检查 API Key 或鉴权方式`
  }
  if (status === 404) {
    return `端点不存在 (HTTP 404)，部分中转可能未开放 /models`
  }
  if (status === 429) {
    return `请求过于频繁或额度受限 (HTTP 429)`
  }
  if (status >= 500) {
    return `中转服务端异常 (HTTP ${status})`
  }
  return `请求返回异常状态码 HTTP ${status}`
}

export async function probeRelayModels(
  options: RelayProbeOptions
): Promise<RelayFetchModelsResult> {
  const base = normalizeRelayBaseUrl(options.baseUrl)
  if (!base || !/^https?:\/\//i.test(base)) {
    return {
      ok: false,
      latencyMs: 0,
      models: [],
      message: '请填写有效的 http:// 或 https:// Base URL'
    }
  }

  const endpoint = buildModelsEndpoint(options.protocol, base)
  const headers = buildHeaders(options.protocol, options.authMode, options.apiKey)
  const fetcher = options.fetcher ?? fetch
  const startedAt = Date.now()

  try {
    const response = await fetcher(endpoint, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
    const latencyMs = Date.now() - startedAt
    if (!response.ok) {
      return {
        ok: false,
        latencyMs,
        status: response.status,
        models: [],
        message: classifyHttpFailure(response.status)
      }
    }

    let json: unknown = null
    try {
      json = await response.json()
    } catch (error) {
      if (error instanceof Error && /Abort|Timeout/.test(error.name)) {
        throw error
      }
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        status: response.status,
        models: [],
        message: `HTTP ${response.status}，响应不是 JSON 模型列表`
      }
    }

    const models = extractRelayModelIds(json)
    return {
      ok: models.length > 0,
      latencyMs: Date.now() - startedAt,
      status: response.status,
      models,
      message:
        models.length > 0
          ? `模型接口可用，获取到 ${models.length} 个模型`
          : `HTTP ${response.status}，未解析到可用模型`
    }
  } catch (error) {
    const latencyMs = Date.now() - startedAt
    const msg = error instanceof Error ? error.message : String(error)
    const isTimeout = msg.toLowerCase().includes('timeout') || msg.toLowerCase().includes('abort')
    return {
      ok: false,
      latencyMs,
      models: [],
      message: isTimeout ? `连接超时（>${REQUEST_TIMEOUT_MS / 1000}s）` : `网络请求失败：${msg}`
    }
  }
}

export async function testRelayConnection(options: RelayProbeOptions): Promise<RelayTestSummary> {
  const res = await probeRelayModels(options)
  return {
    ok: res.ok,
    latencyMs: res.latencyMs,
    status: res.status,
    message: res.message,
    testedAt: Date.now()
  }
}
