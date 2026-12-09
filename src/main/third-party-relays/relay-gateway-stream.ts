import type http from 'node:http'
import { Readable } from 'node:stream'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { isQuotaExhaustedResponse } from '../../shared/third-party-relays/relay-failover'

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

export function pipeWebResponse(upstreamRes: Response, res: http.ServerResponse): void {
  res.writeHead(upstreamRes.status, filterUpstreamResponseHeaders(upstreamRes))
  if (upstreamRes.body) {
    const nodeStream = Readable.fromWeb(
      upstreamRes.body as unknown as WebReadableStream<Uint8Array>
    )
    nodeStream.pipe(res)
  } else {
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
