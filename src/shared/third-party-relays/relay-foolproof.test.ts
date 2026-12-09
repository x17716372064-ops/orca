import { describe, expect, it } from 'vitest'
import {
  getRelayFoolproofWarnings,
  isProtocolCompatibleForAgent,
  sortProfilesByCompatibility
} from './relay-foolproof'

describe('relay-foolproof', () => {
  it('detects agent protocol compatibility and sorts compatible profiles first', () => {
    expect(isProtocolCompatibleForAgent('claude', 'anthropic')).toBe(true)
    expect(isProtocolCompatibleForAgent('claude', 'openai')).toBe(false)
    expect(isProtocolCompatibleForAgent('codex', 'openai')).toBe(true)
    expect(isProtocolCompatibleForAgent('codex', 'anthropic')).toBe(false)
    expect(isProtocolCompatibleForAgent('claude', 'custom')).toBe(true)

    const sorted = sortProfilesByCompatibility('claude', [
      { id: '1', protocol: 'openai' as const },
      { id: '2', protocol: 'anthropic' as const },
      { id: '3', protocol: 'gemini' as const }
    ])
    expect(sorted.map((p) => p.id)).toEqual(['2', '1', '3'])
  })

  it('produces clear warnings for protocol mismatch, missing API key, and direct lock', () => {
    const mismatchAndNoKey = getRelayFoolproofWarnings({
      agentId: 'claude',
      mode: 'official-fallback',
      profile: { name: 'coco-gpt', protocol: 'openai', cachedModels: [] },
      hasKey: false,
      fallbackModel: 'claude-sonnet-4-5'
    })
    expect(mismatchAndNoKey.some((w) => w.level === 'warning' && w.message.includes('协议'))).toBe(
      true
    )
    expect(
      mismatchAndNoKey.some((w) => w.level === 'warning' && w.message.includes('API Key'))
    ).toBe(true)
    expect(
      mismatchAndNoKey.some((w) => w.level === 'info' && w.message.includes('claude-sonnet-4-5'))
    ).toBe(true)

    const directNotice = getRelayFoolproofWarnings({
      agentId: 'claude',
      mode: 'direct',
      profile: null,
      hasKey: undefined
    })
    expect(directNotice).toHaveLength(1)
    expect(directNotice[0]?.message).toContain('直连官方')
  })
})
