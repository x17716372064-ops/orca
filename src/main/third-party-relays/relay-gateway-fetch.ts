const GATEWAY_STREAM_TIMEOUT_MS = 30 * 60_000
const GATEWAY_CONNECT_TIMEOUT_MS = 30_000
const TRANSIENT_RETRY_DELAY_MS = 800
const TRANSIENT_HTTP_STATUSES = new Set([502, 503, 504])

let gatewayDispatcherPromise: Promise<unknown | undefined> | null = null

function getRelayGatewayDispatcher(): Promise<unknown | undefined> {
  if (!gatewayDispatcherPromise) {
    // Import undici Agent directly to bypass the default 5-minute headers/body timeouts on long streams.
    gatewayDispatcherPromise = import('undici/lib/dispatcher/agent.js')
      .then(
        (mod) =>
          new mod.default({
            headersTimeout: GATEWAY_STREAM_TIMEOUT_MS,
            bodyTimeout: GATEWAY_STREAM_TIMEOUT_MS,
            connectTimeout: GATEWAY_CONNECT_TIMEOUT_MS
          })
      )
      .catch(() => undefined)
  }
  return gatewayDispatcherPromise
}

function sleepWithSignal(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new Error('Aborted'))
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new Error('Aborted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Execute an upstream fetch with extended streaming timeouts and a single transient retry
 * before any response headers are forwarded downstream.
 */
export async function relayGatewayFetch(url: string, init: RequestInit): Promise<Response> {
  const dispatcher = await getRelayGatewayDispatcher()
  const requestInit = (dispatcher ? { ...init, dispatcher } : init) as RequestInit
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, requestInit)
      if (attempt === 0 && !init.signal?.aborted && TRANSIENT_HTTP_STATUSES.has(response.status)) {
        await response.body?.cancel().catch(() => undefined)
        await sleepWithSignal(TRANSIENT_RETRY_DELAY_MS, init.signal)
        continue
      }
      return response
    } catch (error) {
      if (attempt > 0 || init.signal?.aborted) {
        throw error
      }
      await sleepWithSignal(TRANSIENT_RETRY_DELAY_MS, init.signal)
    }
  }
  return fetch(url, requestInit)
}
