import type { RelayProfile } from './relay-types'

const DEFAULT_BACKOFF_MS = [5 * 60_000, 15 * 60_000, 30 * 60_000] as const

const QUOTA_BODY_PATTERNS = [
  /rate_limit_error/i,
  /usage_limit/i,
  /insufficient_quota/i,
  /quota[_\s-]*exceeded/i,
  /too many requests/i,
  /credit balance is too low/i,
  /hit your (?:5-hour|7-day|weekly|usage|rate) limit/i
]

function headerValue(
  headers: Headers | Readonly<Record<string, string | string[] | undefined>> | undefined,
  name: string
): string | null {
  if (!headers) {
    return null
  }
  const target = name.toLowerCase()
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(target)
  }
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() !== target || val === undefined) {
      continue
    }
    return Array.isArray(val) ? val.join(', ') : val
  }
  return null
}

/** 识别官方响应或 SSE 首帧是否为额度耗尽 / 限流错误，避免误判常规 400/404。 */
export function isQuotaExhaustedResponse(
  status: number,
  bodyText: string,
  _headers?: Headers | Readonly<Record<string, string | string[] | undefined>>
): boolean {
  if (status === 429 || status === 529) {
    return true
  }
  if (status === 402 || status === 403 || status === 200) {
    return QUOTA_BODY_PATTERNS.some((pattern) => pattern.test(bodyText))
  }
  return false
}

/** 识别官方返回的跨渠道 thinking signature 校验失败（400）。 */
export function isThinkingSignatureError(status: number, bodyText: string): boolean {
  if (status !== 400) {
    return false
  }
  return (
    /invalid\s+`?signature`?/i.test(bodyText) ||
    /thinking\s+block.*signature/i.test(bodyText) ||
    /expected\s+`?thinking`?\s+or\s+`?redacted_thinking`?/i.test(bodyText)
  )
}

/** 切回官方遇到跨渠道 thinking 签名冲突时，剥离历史 thinking 块并关闭本轮 thinking。 */
export function stripThinkingBlocksForOfficialRetry(
  bodyJson: Record<string, unknown>
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...bodyJson }
  delete next.thinking
  if (!Array.isArray(next.messages)) {
    return next
  }
  next.messages = next.messages.map((msg) => {
    if (!msg || typeof msg !== 'object') {
      return msg
    }
    const record = msg as Record<string, unknown>
    if (record.role !== 'assistant' || !Array.isArray(record.content)) {
      return msg
    }
    const filtered = record.content.filter((block) => {
      if (!block || typeof block !== 'object') {
        return true
      }
      const blockType = (block as { type?: unknown }).type
      return blockType !== 'thinking' && blockType !== 'redacted_thinking'
    })
    return {
      ...record,
      content: filtered.length > 0 ? filtered : [{ type: 'text', text: '' }]
    }
  })
  return next
}

/** 从响应头或错误体解析官方恢复时间戳（毫秒），缺失时按退避档位计算冷却时间。 */
export function parseQuotaResetTimestamp(
  headers: Headers | Readonly<Record<string, string | string[] | undefined>> | undefined,
  bodyText: string,
  now: number,
  backoffAttempt = 0
): number {
  const retryAfter = headerValue(headers, 'retry-after')
  if (retryAfter) {
    const seconds = Number(retryAfter.trim())
    if (Number.isFinite(seconds) && seconds > 0) {
      return now + Math.round(seconds * 1000)
    }
    const parsedDate = Date.parse(retryAfter)
    if (Number.isFinite(parsedDate) && parsedDate > now) {
      return parsedDate
    }
  }

  for (const headerName of [
    'anthropic-ratelimit-unified-reset',
    'x-ratelimit-reset-requests',
    'x-ratelimit-reset-tokens',
    'x-ratelimit-reset'
  ]) {
    const raw = headerValue(headers, headerName)
    if (!raw) {
      continue
    }
    const numeric = Number(raw.trim())
    if (Number.isFinite(numeric) && numeric > 0) {
      const tsMs = numeric < 10_000_000_000 ? numeric * 1000 : numeric
      if (tsMs > now) {
        return tsMs
      }
    }
    const parsedDate = Date.parse(raw)
    if (Number.isFinite(parsedDate) && parsedDate > now) {
      return parsedDate
    }
  }

  const resetsAtMatch = /"resets_?[aA]t"\s*:\s*(\d+(?:\.\d+)?)/.exec(bodyText)
  if (resetsAtMatch) {
    const num = Number(resetsAtMatch[1])
    if (Number.isFinite(num) && num > 0) {
      const tsMs = num < 10_000_000_000 ? num * 1000 : num
      if (tsMs > now) {
        return tsMs
      }
    }
  }

  const idx = Math.min(Math.max(0, backoffAttempt), DEFAULT_BACKOFF_MS.length - 1)
  return now + DEFAULT_BACKOFF_MS[idx]
}

function normalizeCandidateName(model: string): string {
  return model
    .trim()
    .toLowerCase()
    .replace(/^orca-relay:[^:]+:/, '')
}

/** 为官方模型在中转站中匹配最相近的可用模型（精确同名 → 归一化模糊 → defaultModel）。 */
export function resolveFallbackModelForProfile(
  officialModel: string | null | undefined,
  profile: Pick<RelayProfile, 'cachedModels' | 'defaultModel'>
): string | null {
  const models = (profile.cachedModels ?? []).map((m) => m.trim()).filter(Boolean)
  const target = officialModel?.trim()
  if (target) {
    const exact = models.find((m) => m === target)
    if (exact) {
      return exact
    }
    const normTarget = normalizeCandidateName(target)
    const ci = models.find((m) => normalizeCandidateName(m) === normTarget)
    if (ci) {
      return ci
    }
    const baseTarget = normTarget.replace(/-\d{8}$/, '')
    const fuzzy = models.find((m) => {
      const normCandidate = normalizeCandidateName(m).replace(/-\d{8}$/, '')
      return normCandidate.includes(baseTarget) || baseTarget.includes(normCandidate)
    })
    if (fuzzy) {
      return fuzzy
    }
  }
  return profile.defaultModel?.trim() || models[0] || target || null
}

/** 切中转重试时清理官方 OAuth 认证头及不兼容的 anthropic-beta oauth 标记。 */
export function sanitizeRelayHeadersFromOfficial(headers: Record<string, string>): void {
  delete headers.authorization
  delete headers.Authorization
  delete headers['x-api-key']
  delete headers['X-Api-Key']
  delete headers['x-goog-api-key']

  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== 'anthropic-beta') {
      continue
    }
    const filtered = headers[key]
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part && !part.startsWith('oauth-'))
    if (filtered.length > 0) {
      headers[key] = filtered.join(',')
    } else {
      delete headers[key]
    }
  }
}
