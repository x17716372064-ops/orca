import { AGY_HOST_SELECTION } from '../../../antigravity/accounts/agy-account-selection'
import { antigravityChatSignIn } from '../../../antigravity/chat/antigravity-chat-account'
import { followAgyHostMove } from '../../../providers/accounts/automatic-antigravity-follow'
import type { AutomaticSwitchAdapter } from '../../../providers/accounts/automatic-switch-adapter'
import { onwardAdapterMethods } from '../../../providers/accounts/automatic-switch-onward'
import { automaticAccountSwitchAfter } from '../../../../shared/settings/host-owned-settings'
import { resolveHostStructuredAgentLaunchEnvironment } from '../launch/structured-agent-launch-support'
import type { HostAutomaticSwitchAdapterDeps } from './automatic-switch-host-adapters'
import { switchTargetHold } from './switch-target-hold'

export function createAntigravityAutomaticSwitchAdapter(
  deps: HostAutomaticSwitchAdapterDeps,
  agyTerminal: AutomaticSwitchAdapter['terminal']
): AutomaticSwitchAdapter {
  return {
    provider: 'antigravity',
    label: 'Antigravity',
    targetHold: switchTargetHold('antigravity', deps.settings, deps.usageRateLimits),
    after: () =>
      deps.isAgyHost() ? automaticAccountSwitchAfter(deps.settings(), 'antigravity') : Infinity,
    idle: () => true,
    stateKey: (now) =>
      deps.stateKey('antigravity', now, `:${antigravityChatSignIn.get().revision}`),
    ...onwardAdapterMethods('antigravity', deps.settings, deps.launchAccountId),
    terminal: agyTerminal,
    followHostMove: followAgyHostMove(deps, AGY_HOST_SELECTION.target),
    switch: async (input) => {
      const store = deps.requireStore()
      if (
        !(await (deps.isAgyHostReady ? deps.isAgyHostReady() : deps.isAgyHost())) ||
        !store.flushPendingOrThrowAsync ||
        !store.updateSettings
      ) {
        return input.stop?.('could-not-check')
      }
      const rateLimits = deps.usageRateLimits()
      const { switchAntigravityAfterLimit } =
        await import('../../../providers/accounts/automatic-antigravity-account-switch')
      return switchAntigravityAfterLimit(input, {
        runtime: {
          requireStore: () => store,
          getUsageRateLimits: () => rateLimits,
          onAntigravityAccountSwitched: (change) => deps.onAntigravityAccountSwitched(change)
        },
        settings: deps.settings,
        saveState: (patch) => {
          store.updateSettings?.(patch)
        },
        flushState: () =>
          store.flushPendingOrThrowAsync!({ drainToStableGeneration: false, trackedOnly: true }),
        launchEnvironment: (value) =>
          resolveHostStructuredAgentLaunchEnvironment('antigravity', value, true),
        now: Date.now
      })
    }
  }
}
