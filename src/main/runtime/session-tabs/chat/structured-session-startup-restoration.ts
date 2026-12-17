import { ensureStructuredAgentSessionHostUnlessRefused } from '../../agent-session/installation/structured-agent-session-host-refusal'
import {
  ensureStructuredAgentSessionHostAfterStartupOpen,
  type StructuredAgentSessionHostRequest
} from '../../agent-session/installation/structured-agent-session-runtime'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'

export async function restoreStructuredAgentSessionStartup(input: {
  startupOpened?: Promise<unknown> | null
  ensureHost: (request?: StructuredAgentSessionHostRequest) => Promise<void>
  refreshMobileSessionPtyRecords: () => Promise<unknown>
}): Promise<void> {
  await ensureStructuredAgentSessionHostUnlessRefused(() =>
    ensureStructuredAgentSessionHostAfterStartupOpen(
      input.startupOpened ? input.startupOpened.then((v) => Boolean(v)) : undefined,
      input.ensureHost
    )
  )
  await input.refreshMobileSessionPtyRecords()
  await getStructuredAgentSessionHost()?.reconcileRestartLeases()
}
