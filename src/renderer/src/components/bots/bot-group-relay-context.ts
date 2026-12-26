import { useMemo } from 'react'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/groups/bot-group'
import type { SessionOptionsSurface } from '../../../../shared/native-chat/input/native-chat-session-options'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'

const NO_OPTIONS: SessionOptionsSurface = {
  getSnapshot: () => [],
  subscribe: () => () => {},
  setOption: async () => ({ snapshot: [] }),
  invokeAction: async () => ({ snapshot: [] })
}

export function useBotGroupRelayOptionsSurface(args: {
  optionSurface: SessionOptionsSurface | undefined
  group: BotGroup | undefined
  bots: readonly Bot[]
  recipientId: string | null | undefined
}): SessionOptionsSurface {
  const { optionSurface, group, bots, recipientId } = args
  const chosenMember = useMemo(
    () =>
      recipientId && group
        ? group.members.find((member) => member.botId === recipientId)
        : undefined,
    [recipientId, group]
  )
  const chosenBot = useMemo(
    () => (chosenMember ? bots.find((bot) => bot.id === chosenMember.botId) : undefined),
    [chosenMember, bots]
  )
  return useMemo(() => {
    if (!optionSurface) {
      return NO_OPTIONS
    }
    if (!chosenMember || !chosenBot) {
      return optionSurface
    }
    return {
      ...optionSurface,
      relayContext: {
        sessionId: chosenMember.sessionId,
        agent: chosenBot.agent,
        worktree: folderWorkspaceKey(chosenBot.folderWorkspaceId)
      }
    }
  }, [optionSurface, chosenMember, chosenBot])
}
