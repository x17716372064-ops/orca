import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordGatewayLiveHint } from './relay-live-metrics'
import {
  clearRelayUsageStats,
  getSessionLiveMetrics,
  getTurnLiveMetric,
  recordJournalTurnUsage,
  setRelayUsageStoragePathForTest
} from './relay-usage-store'

describe('relay live metrics', () => {
  let tempDir: string
  let usageFile: string

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-02T00:00:02.000Z'))
    tempDir = mkdtempSync(join(tmpdir(), 'orca-live-metrics-'))
    usageFile = join(tempDir, 'usage.jsonl')
    setRelayUsageStoragePathForTest(usageFile)
  })

  afterEach(async () => {
    await clearRelayUsageStats()
    setRelayUsageStoragePathForTest(null)
    rmSync(tempDir, { recursive: true, force: true })
    vi.useRealTimers()
  })

  it('tracks streaming running turn and freezes completed turn with gateway ttft hint', async () => {
    const startedAt = 1_767_312_001_000
    recordGatewayLiveHint({
      sessionId: 'sess-1',
      ttftMs: 320,
      sourceType: 'relay',
      relayId: 'p1',
      relayName: 'deepkey',
      model: 'claude-sonnet-4-6',
      failoverActive: true
    })

    recordJournalTurnUsage({
      sessionId: 'sess-1',
      turnId: 'turn-1',
      agent: 'claude',
      state: 'running',
      startedAt,
      contextUsage: {
        used: {
          kind: 'estimate',
          capturedAt: startedAt,
          usage: {
            inputTokens: 1000,
            outputTokens: 120,
            cacheReadInputTokens: 3000,
            cacheCreationInputTokens: 0
          }
        },
        window: { tokens: 200_000, capturedAt: startedAt }
      }
    })

    const streaming = await getSessionLiveMetrics('sess-1')
    expect(streaming.latest?.status).toBe('streaming')
    expect(streaming.latest?.outputTokens).toBe(120)
    expect(streaming.latest?.outputTps).toBeGreaterThan(0)
    expect(streaming.latest?.failoverActive).toBe(true)
    expect(streaming.latest?.ttftMs).toBe(320)

    recordJournalTurnUsage({
      sessionId: 'sess-1',
      turnId: 'turn-1',
      agent: 'claude',
      state: 'completed',
      startedAt,
      completedAt: startedAt + 2000,
      durationMs: 2000,
      contextUsage: {
        used: {
          kind: 'estimate',
          capturedAt: startedAt + 2000,
          usage: {
            inputTokens: 1000,
            outputTokens: 200,
            cacheReadInputTokens: 3000,
            cacheCreationInputTokens: 0
          }
        },
        window: { tokens: 200_000, capturedAt: startedAt + 2000 }
      }
    })

    const completed = await getTurnLiveMetric('turn-1')
    expect(completed?.status).toBe('completed')
    expect(completed?.outputTps).toBe(100)
    expect(completed?.contextUsedTokens).toBe(4000)
    expect(completed?.contextWindowTokens).toBe(200_000)
    expect(completed?.ttftMs).toBe(320)

    await clearRelayUsageStats()
    expect(await getTurnLiveMetric('turn-1')).toBeNull()
  })
})
