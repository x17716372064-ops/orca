import { useLayoutEffect, type RefObject } from 'react'
import * as Dictation from './editor/use-native-chat-dictation'
import type { NativeChatComposerInput } from './editor/native-chat-composer-input'
import { useNativeChatContextUsageSummary } from '../usage/use-native-chat-context-usage-summary'
import type { NativeChatContextUsageSummary } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatComposerDetails } from './controls/NativeChatComposerDetails'
import { NativeChatComposerLiveMetricsBar } from '../usage/NativeChatLiveMetricsBar'
import type { NativeChatComposerProps } from './native-chat-composer-types'

type PaneFooterProps = Pick<
  NativeChatComposerProps,
  'terminalTabId' | 'structuredTransport' | 'isWorking'
>

type PaneMetricsProps = Pick<
  NativeChatComposerProps,
  'room' | 'editSession' | 'launchPrompt' | 'isWorking' | 'structuredTransport' | 'agent'
> & {
  sessionOptionsSnapshot: SessionOptionDescriptor[]
  sessionOptionsSurface: SessionOptionsSurface | null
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
  sessionOptionsSurface,
  structuredTransport,
  agent,
  isWorking,
  contextUsage
}: PaneMetricsProps): React.JSX.Element {
  return (
    <NativeChatComposerLiveMetricsBar
      room={room}
      editSession={editSession}
      launchPrompt={launchPrompt}
      sessionOptionsSnapshot={sessionOptionsSnapshot}
      sessionId={structuredTransport?.sessionId}
      agent={sessionOptionsSurface?.relayContext?.agent ?? agent}
      worktreeId={
        sessionOptionsSurface?.relayContext?.worktree ?? structuredTransport?.worktreeId ?? null
      }
      isWorking={isWorking}
      contextUsage={contextUsage}
    />
  )
}

export function buildNativeChatComposerPaneSurfaces(props: PaneFooterProps & PaneMetricsProps): {
  workspaceFooter: React.JSX.Element | undefined
  liveMetricsBar: React.JSX.Element
} {
  const workspaceFooter =
    props.editSession || props.launchPrompt ? undefined : (
      <NativeChatComposerPaneFooter
        terminalTabId={props.terminalTabId}
        structuredTransport={props.structuredTransport}
        isWorking={props.isWorking}
      />
    )
  const liveMetricsBar = (
    <NativeChatComposerPaneMetrics
      room={props.room}
      editSession={props.editSession}
      launchPrompt={props.launchPrompt}
      sessionOptionsSnapshot={props.sessionOptionsSnapshot}
      sessionOptionsSurface={props.sessionOptionsSurface}
      structuredTransport={props.structuredTransport}
      agent={props.agent}
      isWorking={props.isWorking}
      contextUsage={props.contextUsage}
    />
  )
  return { workspaceFooter, liveMetricsBar }
}

export function useNativeChatComposerPaneSurfaces(
  props: Omit<PaneFooterProps & PaneMetricsProps, 'contextUsage'> & {
    textareaRef: RefObject<NativeChatComposerInput | null>
    disabled: boolean
    root: RefObject<HTMLDivElement | null>
    hasNotices: boolean
  }
) {
  const dict = Dictation.useNativeChatDictation(props.textareaRef, props.disabled)
  const contextUsage = useNativeChatContextUsageSummary(props.structuredTransport)
  const surfaces = buildNativeChatComposerPaneSurfaces({ ...props, contextUsage })
  useLayoutEffect(() => {
    const sibling = props.root.current?.parentElement
    if (sibling?.hasAttribute('data-native-chat-composer-dock-sibling')) {
      sibling.toggleAttribute('data-composer-has-notices', props.hasNotices)
    }
  }, [props.hasNotices, props.root])
  return {
    dictationProps: Dictation.nativeChatDictationFieldProps(dict),
    contextUsage,
    ...surfaces,
    sessionOptionProps: {
      sessionOptionsSurface: props.sessionOptionsSurface,
      sessionOptionsSnapshot: props.sessionOptionsSnapshot,
      sessionOptionsPickerRequest: props.structuredTransport?.optionPickerRequest ?? null,
      harnessSwitch: props.structuredTransport?.harnessSwitch ?? null,
      numberImages: Boolean(props.structuredTransport),
      attachmentEnvironmentId: props.structuredTransport?.runtimeEnvironmentId ?? undefined,
      positionTarget: props.editSession ? undefined : props.terminalTabId
    }
  }
}
