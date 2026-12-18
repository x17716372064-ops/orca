import type { NativeChatContextUsageSummary } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import type { SessionOptionDescriptor } from '../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatComposerDetails } from './controls/NativeChatComposerDetails'
import { NativeChatComposerLiveMetricsBar } from '../usage/NativeChatLiveMetricsBar'
import type { NativeChatComposerProps } from './native-chat-composer-types'

type PaneFooterProps = Pick<
  NativeChatComposerProps,
  'terminalTabId' | 'structuredTransport' | 'isWorking'
>

type PaneMetricsProps = Pick<
  NativeChatComposerProps,
  'room' | 'editSession' | 'launchPrompt' | 'isWorking'
> & {
  sessionOptionsSnapshot: SessionOptionDescriptor[]
  sessionId: string | undefined
  agent?: string
  worktreeId?: string | null
  contextUsage: NativeChatContextUsageSummary | null
}

export function NativeChatComposerPaneFooter({
  terminalTabId,
  structuredTransport,
  isWorking
}: PaneFooterProps): React.JSX.Element {
  return (
    <NativeChatComposerDetails
      terminalTabId={terminalTabId}
      structuredTransport={structuredTransport}
      isWorking={isWorking}
    />
  )
}

export function NativeChatComposerPaneMetrics({
  room,
  editSession,
  launchPrompt,
  sessionOptionsSnapshot,
  sessionId,
  agent,
  worktreeId,
  isWorking,
  contextUsage
}: PaneMetricsProps): React.JSX.Element {
  return (
    <NativeChatComposerLiveMetricsBar
      room={room}
      editSession={editSession}
      launchPrompt={launchPrompt}
      sessionOptionsSnapshot={sessionOptionsSnapshot}
      sessionId={sessionId}
      agent={agent}
      worktreeId={worktreeId}
      isWorking={isWorking}
      contextUsage={contextUsage}
    />
  )
}
