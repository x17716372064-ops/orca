import type { RelayEffortLevel, RelayFastMode, RelayProfile, RelayProtocol } from './relay-types'
import { isRecord } from './relay-json'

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
  if ('get' in headers && typeof headers.get === 'function') {
    return headers.get(target)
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
    if (!isRecord(msg)) {
      return msg
    }
    if (msg.role !== 'assistant' || !Array.isArray(msg.content)) {
      return msg
    }
    const filtered = msg.content.filter((block) => {
      const blockType = isRecord(block) ? block.type : undefined
      return blockType !== 'thinking' && blockType !== 'redacted_thinking'
    })
    return {
      ...msg,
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

function isInferenceEndpoint(upstreamPath: string): boolean {
  const bare = (upstreamPath.split('?')[0] ?? upstreamPath).toLowerCase()
  if (bare.includes('count_tokens')) {
    return false
  }
  return (
    bare.endsWith('/messages') ||
    bare.endsWith('/responses') ||
    bare.endsWith('/chat/completions') ||
    bare.endsWith('/completions') ||
    bare.includes(':generatecontent') ||
    bare.includes(':streamgeneratecontent')
  )
}

/** 按目标协议注入推理程度与 Fast 模式，自动跳过 count_tokens 等非推理端点。 */
export function applyRelayRequestOptions(
  bodyJson: Record<string, unknown>,
  options: {
    protocol: RelayProtocol
    upstreamPath: string
    effort?: RelayEffortLevel | null
    fastMode?: RelayFastMode | null
    preserveExisting?: boolean
  }
): { body: Record<string, unknown>; modified: boolean } {
  const { protocol, upstreamPath, effort, fastMode, preserveExisting } = options
  if ((!effort && !fastMode) || !isInferenceEndpoint(upstreamPath)) {
    return { body: bodyJson, modified: false }
  }

  const bare = (upstreamPath.split('?')[0] ?? upstreamPath).toLowerCase()
  const next: Record<string, unknown> = { ...bodyJson }
  let modified = false
  const preserve = preserveExisting === true

  if (protocol === 'anthropic' || bare.endsWith('/messages')) {
    if (effort) {
      const anthropicEffort = effort === 'xhigh' ? 'high' : effort
      const existingCfg = isRecord(next.output_config) ? next.output_config : {}
      if (!preserve || existingCfg.effort === undefined) {
        next.output_config = { ...existingCfg, effort: anthropicEffort }
        modified = true
      }
    }
    if (fastMode === 'fast' && (!preserve || next.speed === undefined)) {
      next.speed = 'fast'
      modified = true
    } else if (fastMode === 'standard' && 'speed' in next && !preserve) {
      delete next.speed
      modified = true
    }
    return { body: next, modified }
  }

  if (bare.endsWith('/responses')) {
    if (effort) {
      const openaiEffort = effort === 'max' ? 'xhigh' : effort
      const existingReasoning = isRecord(next.reasoning) ? next.reasoning : {}
      if (!preserve || existingReasoning.effort === undefined) {
        next.reasoning = { ...existingReasoning, effort: openaiEffort }
        modified = true
      }
    }
  } else if (effort && (!preserve || next.reasoning_effort === undefined)) {
    next.reasoning_effort = effort === 'xhigh' || effort === 'max' ? 'high' : effort
    modified = true
  }

  if (fastMode === 'fast' && (!preserve || next.service_tier === undefined)) {
    next.service_tier = 'priority'
    modified = true
  } else if (fastMode === 'standard' && 'service_tier' in next && !preserve) {
    delete next.service_tier
    modified = true
  }
  return { body: next, modified }
}

/** 识别中转站不支持 speed / service_tier / output_config / reasoning_effort 的 400 报错。 */
export function isUnsupportedRelayOptionError(status: number, bodyText: string): boolean {
  if (status !== 400 && status !== 422) {
    return false
  }
  return (
    /(?:extra[_\s-]*inputs|unknown[_\s-]*field|unrecognized[_\s-]*key|unexpected[_\s-]*keyword|unsupported)/i.test(
      bodyText
    ) && /(?:speed|service_tier|output_config|reasoning_effort|reasoning)/i.test(bodyText)
  )
}

/** 从请求体剥离额外注入的 Fast/Effort 扩展参数以便兼容不支持的第三方中转。 */
export function stripRelayRequestOptions(
  bodyJson: Record<string, unknown>
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...bodyJson }
  delete next.speed
  delete next.service_tier
  delete next.output_config
  delete next.reasoning_effort
  return next
}
