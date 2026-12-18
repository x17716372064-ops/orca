import { describe, expect, it } from 'vitest'
import { filterCodexPlusPollutedModels } from './relay-codex-sanitizer'
import { parseRelayModelId, stripRelayModelPrefix } from './relay-resolution'

describe('relay prefix stripping and codex++ sanitizer', () => {
  it('strips both lowercase and prettified Orca Relay prefixes without hurting normal models', () => {
    expect(parseRelayModelId('orca-relay:relay_mxf7ff7_qc4mc:gpt-6.3-astra')).toEqual({
      profileId: 'relay_mxf7ff7_qc4mc',
      modelId: 'gpt-6.3-astra'
    })
    expect(parseRelayModelId('Orca Relay:relay_mxf7ff7_qc4mc:gpt-6.3-astra')).toEqual({
      profileId: 'relay_mxf7ff7_qc4mc',
      modelId: 'gpt-6.3-astra'
    })
    expect(stripRelayModelPrefix('Orca Relay:relay_mxf7ff7_qc4mc:gpt-6.3-astra')).toBe(
      'gpt-6.3-astra'
    )
    expect(stripRelayModelPrefix('anthropic/claude-3.5:free')).toBe('anthropic/claude-3.5:free')
    expect(stripRelayModelPrefix('qwen:32b')).toBe('qwen:32b')
  })

  it('filters Codex++ polluted entries while preserving official and Orca relay models', () => {
    const models = [
      { id: 'gpt-5.4', label: 'GPT-5.4' },
      { id: 'gpt-5.3-codex', label: 'GPT-5.3-Codex' },
      { id: 'GPT-6.2-Sol (自动)', label: 'GPT-6.2-Sol (自动)' },
      { id: 'gpt-6.1-sol', displayName: 'GPT-6.1-Sol（自动）' },
      { id: 'GPT-6.1-Sol (coco*0.04)', label: 'GPT-6.1-Sol (coco*0.04)' },
      { id: 'GPT-6.3-Astra (ChatGPT Team)', label: 'GPT-6.3-Astra (ChatGPT Team)' },
      { id: 'gpt-5.1-terra', label: 'GPT-5.1 Terra' },
      { id: 'gpt-5.2-astra', label: 'GPT-5.2-Astra' },
      { id: 'gpt-6-luna', label: 'gpt-6-luna' },
      { id: 'orca-relay:p1:gpt-6.3-astra', label: 'gpt-6.3-astra · coco-gpt' }
    ]
    const clean = filterCodexPlusPollutedModels(models)
    expect(clean.map((m) => m.id)).toEqual([
      'gpt-5.4',
      'gpt-5.3-codex',
      'orca-relay:p1:gpt-6.3-astra'
    ])
  })
})
