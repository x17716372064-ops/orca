import { describe, expect, it } from 'vitest'
import { splitBotCreateLaunch } from './bot-relay-launch-sync'

describe('bot-relay-launch-sync', () => {
  it('keeps official model launch intact without creating a relay override selection', () => {
    const launch = {
      model: 'gpt-6-luna',
      options: { effort: 'high', serviceTier: 'priority' }
    }
    const { launchForCreate, relaySelection } = splitBotCreateLaunch(launch)
    expect(launchForCreate).toEqual(launch)
    expect(relaySelection).toBeNull()
  })

  it('splits relay-encoded model out of bot.launch and extracts relay override fields', () => {
    const launch = {
      model: 'orca-relay:p1:gpt-6.2-sol',
      options: { effort: 'high', serviceTier: 'priority' }
    }
    const { launchForCreate, relaySelection } = splitBotCreateLaunch(launch)
    expect(launchForCreate).toEqual({ options: { effort: 'high', serviceTier: 'priority' } })
    expect(relaySelection).toEqual({
      profileId: 'p1',
      modelId: 'gpt-6.2-sol',
      effort: 'high',
      fastMode: 'fast'
    })
  })

  it('returns undefined launchForCreate when relay model is the sole field', () => {
    const { launchForCreate, relaySelection } = splitBotCreateLaunch({
      model: 'Orca Relay:coco-gpt:gpt-6.3-astra'
    })
    expect(launchForCreate).toBeUndefined()
    expect(relaySelection).toEqual({
      profileId: 'coco-gpt',
      modelId: 'gpt-6.3-astra',
      effort: null,
      fastMode: null
    })
  })

  it('recognizes serviceTier=fast as fastMode=fast from AgentLaunchPicker', () => {
    const { relaySelection } = splitBotCreateLaunch({
      model: 'orca-relay:p1:gpt-6.2-sol',
      options: { serviceTier: 'fast' }
    })
    expect(relaySelection?.fastMode).toBe('fast')
  })
})
