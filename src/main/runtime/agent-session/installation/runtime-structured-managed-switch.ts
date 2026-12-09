import type { OrderedAccountProvider } from '../../../../shared/agent-accounts/provider-account-order'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type {
  AccountSwitchSettings,
  AccountSwitchStatePatch
} from '../../../providers/accounts/automatic-account-switch'
import type { HostAutomaticAccountSwitchRequest } from '../../../providers/accounts/automatic-switch-adapter'
import type { RecoveryContextCache } from '../lifecycle/structured-session-recovery-options'
import { getThirdPartyRelayStore } from '../../../third-party-relays/relay-secret-store'
import { runManagedSwitchWithRelayFallback } from '../../../third-party-relays/relay-session-failover'
import type { RuntimeAccountController } from '../environment/runtime-account-controller'
import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { liveProviderAccountHomes } from '../../../native-chat/agent-session-wire/host/structured-agent-session-account-switch'

export async function executeManagedSwitch(deps: {
  provider: OrderedAccountProvider
  input: HostAutomaticAccountSwitchRequest
  settings: () => AccountSwitchSettings
  accounts: RuntimeAccountController
  updateSettings: ((patch: AccountSwitchStatePatch) => void) | undefined
  transcripts: WeakMap<AgentSessionRecord, RecoveryContextCache>
  launchEnv: (agent: StructuredAgentId, s: AccountSwitchSettings) => Record<string, string>
  launchHome: (record: AgentSessionRecord) => Promise<AgentSessionAccountHome | null>
  resolveWorkspacePath: (id: string) => Promise<string>
}) {
  const selection = deps.accounts.hostAccountSelection(deps.provider)
  if (!selection?.accountMutationIdle()) {
    return
  }
  const [{ MANAGED_ACCOUNT_LANES, switchAccountAfterLimit }, { structuredSessionRecoveryOptions }] =
    await Promise.all([
      import('../../../providers/accounts/automatic-account-switch'),
      import('../lifecycle/structured-session-recovery-options')
    ])
  return runManagedSwitchWithRelayFallback({
    provider: deps.provider,
    cuts: deps.input.cuts,
    automaticAccountSwitching: deps.settings().automaticAccountSwitching === true,
    relayConfig: getThirdPartyRelayStore()?.getSettings().thirdPartyRelays,
    runOfficialSwitch: () =>
      switchAccountAfterLimit(
        { ...deps.input, provider: deps.provider },
        {
          lane: MANAGED_ACCOUNT_LANES[deps.provider],
          settings: deps.settings,
          saveState: (patch: AccountSwitchStatePatch) => deps.updateSettings?.(patch),
          rateLimits: deps.accounts.usageRateLimits(),
          liveAccountHomes: () =>
            liveProviderAccountHomes(getStructuredAgentSessionHost(), deps.provider),
          markSignedOut: (id, signedOutAt) => selection.markAccountSignedOut(id, signedOutAt),
          now: Date.now,
          launchEnv: () => ({
            ...process.env,
            ...deps.launchEnv(deps.provider, deps.settings())
          }),
          launchHome: (record) => deps.launchHome(record),
          transcript: async (record, env, assertCurrent) => {
            const cache = deps.transcripts.get(record) ?? {}
            deps.transcripts.set(record, cache)
            const recovery = await structuredSessionRecoveryOptions(record, env, {
              cache,
              resolveWorkspacePath: deps.resolveWorkspacePath,
              assertCurrent
            })
            return recovery.transcriptPath
          },
          canPrepare: selection.accountMutationIdle,
          select: (id, beforeCommit) => selection.selectHostAccountIfIdle(id, beforeCommit)
        }
      )
  })
}
