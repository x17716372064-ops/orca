import type http from 'node:http'
import { Readable } from 'node:stream'
import {
  isQuotaExhaustedResponse,
  isUnsupportedRelayOptionError,
  stripRelayRequestOptions
} from '../../shared/third-party-relays/relay-failover'
import { relayGatewayFetch } from './relay-gateway-fetch'

function toNodeReadable(body: ReadableStream<Uint8Array>): Readable {
  return Readable.from(
    (async function* () {
      const reader = body.getReader()
      let completed = false
      try {
        while (true) {
          const { value, done } = await reader.read()
          if (done) {
            completed = true
            return
          }
          yield value
        }
      } finally {
        if (!completed) {
          await reader.cancel().catch(() => undefined)
        }
        reader.releaseLock()
      }
    })()
  )
}

export function readRequestBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export async function fetchWithOptionAutoStrip(args: {
  url: string
  method: string
  headers: Record<string, string>
  body: Buffer | undefined
  bodyWithoutOptions?: Buffer | undefined
  parsedBodyJson?: Record<string, unknown> | null
  injectedOptions: boolean
  signal: AbortSignal
}): Promise<{
  response: Response
  bufferedError?: { status: number; headers: Record<string, string | string[]>; buffer: Buffer }
}> {
  const response = await relayGatewayFetch(args.url, {
    method: args.method,
    headers: args.headers,
    body: args.body ? new Uint8Array(args.body) : undefined,
    signal: args.signal
  })
  if (!args.injectedOptions || (response.status !== 400 && response.status !== 422)) {
    return { response }
  }
  const errBody = await readLimitedResponseBody(response)
  if (!isUnsupportedRelayOptionError(response.status, errBody.text)) {
    return {
      response,
      bufferedError: {
        status: response.status,
        headers: filterUpstreamResponseHeaders(response),
        buffer: errBody.buffer
      }
    }
  }
  let strippedBody = args.bodyWithoutOptions
  if (!strippedBody && args.parsedBodyJson) {
    strippedBody = Buffer.from(
      JSON.stringify(stripRelayRequestOptions(args.parsedBodyJson)),
      'utf8'
    )
  }
  const retryRes = await relayGatewayFetch(args.url, {
    method: args.method,
    headers: args.headers,
    body: strippedBody ? new Uint8Array(strippedBody) : undefined,
    signal: args.signal
  })
  return { response: retryRes }
}

export function filterUpstreamResponseHeaders(
  upstreamRes: Response
): Record<string, string | string[]> {
  const outHeaders: Record<string, string | string[]> = {}
  upstreamRes.headers.forEach((value, key) => {
    const lower = key.toLowerCase()
    if (lower !== 'content-encoding' && lower !== 'transfer-encoding' && lower !== 'connection') {
      outHeaders[key] = value
    }
  })
  return outHeaders
}

export function pipeWebResponse(
  upstreamRes: Response,
  res: http.ServerResponse,
  onFirstByte?: () => void
): void {
  res.writeHead(upstreamRes.status, filterUpstreamResponseHeaders(upstreamRes))
  if (upstreamRes.body) {
    const nodeStream = toNodeReadable(upstreamRes.body)
    let closed = false
    const cleanup = () => {
      if (closed) {
        return
      }
      closed = true
      if (!nodeStream.destroyed) {
        nodeStream.destroy()
      }
      if (!res.writableEnded) {
        res.end()
      }
    }
    nodeStream.on('error', cleanup)
    res.on('error', cleanup)
    res.on('close', () => {
      if (!res.writableFinished) {
        cleanup()
      }
    })
    if (onFirstByte) {
      let fired = false
      nodeStream.on('data', () => {
        if (!fired) {
          fired = true
          onFirstByte()
        }
      })
    }
    nodeStream.pipe(res)
  } else {
    onFirstByte?.()
    res.end()
  }
}

export async function readLimitedResponseBody(
  res: Response,
  maxBytes = 65_536
): Promise<{ text: string; buffer: Buffer }> {
  if (!res.body) {
    return { text: '', buffer: Buffer.alloc(0) }
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      if (value && value.byteLength > 0) {
        const remaining = maxBytes - total
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value
        chunks.push(slice)
        total += slice.byteLength
        if (value.byteLength > remaining) {
          break
        }
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined)
  }
  const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)))
  return { text: buffer.toString('utf8'), buffer }
}

export async function pipePeekedSseResponse(
  upstreamRes: Response,
  bufferedChunks: Uint8Array[],
  reader: ReadableStreamDefaultReader<Uint8Array> | null,
  res: http.ServerResponse
): Promise<void> {
  res.writeHead(upstreamRes.status, filterUpstreamResponseHeaders(upstreamRes))
  for (const chunk of bufferedChunks) {
    if (res.writableEnded || res.destroyed) {
      break
    }
    res.write(Buffer.from(chunk))
  }
  if (!reader) {
    if (!res.writableEnded) {
      res.end()
    }
    return
  }
  let closed = false
  const cancelReader = () => {
    if (closed) {
      return
    }
    closed = true
    void reader.cancel().catch(() => undefined)
    if (!res.writableEnded) {
      res.end()
    }
  }
  res.on('error', cancelReader)
  res.on('close', () => {
    if (!res.writableFinished) {
      cancelReader()
    }
  })
  try {
    while (!closed) {
      const { value, done } = await reader.read()
      if (done || closed) {
        break
      }
      if (value && value.byteLength > 0 && !res.writableEnded && !res.destroyed) {
        res.write(Buffer.from(value))
      }
    }
  } catch {
    cancelReader()
  } finally {
    closed = true
    if (!res.writableEnded) {
      res.end()
    }
  }
}

export async function peekSseFirstFrame(
  res: Response,
  maxBytes = 16_384,
  timeoutMs = 3000
): Promise<{
  isQuotaError: boolean
  firstFrameText: string
  bufferedChunks: Uint8Array[]
  reader: ReadableStreamDefaultReader<Uint8Array> | null
}> {
  if (!res.body) {
    return { isQuotaError: false, firstFrameText: '', bufferedChunks: [], reader: null }
  }
  const reader = res.body.getReader()
  const bufferedChunks: Uint8Array[] = []
  let combined = ''
  let total = 0
  const deadline = Date.now() + timeoutMs

  while (total < maxBytes) {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) {
      break
    }
    const readResult = await Promise.race([
      reader.read(),
      new Promise<{ timeout: true }>((resolve) =>
        setTimeout(() => resolve({ timeout: true }), remainingMs)
      )
    ])
    if ('timeout' in readResult || readResult.done) {
      break
    }
    if (readResult.value && readResult.value.byteLength > 0) {
      bufferedChunks.push(readResult.value)
      total += readResult.value.byteLength
      combined += Buffer.from(readResult.value).toString('utf8')
      if (combined.includes('\n\n') || combined.includes('\r\n\r\n')) {
        break
      }
    }
  }

  const isQuotaError = isQuotaExhaustedResponse(200, combined)
  if (isQuotaError) {
    void reader.cancel().catch(() => undefined)
  }
  return {
    isQuotaError,
    firstFrameText: combined,
    bufferedChunks,
    reader: isQuotaError ? null : reader
  }
}
