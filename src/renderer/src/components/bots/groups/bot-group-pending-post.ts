import { botGroupOwnerMessageBlocks } from '../../../../../shared/bots/groups/bot-group'
import { pendingCommentImages } from '../../../../../shared/bots/items/bot-item-pending-comment-uploads'
import type { NativeChatMessage } from '../../../../../shared/native-chat/native-chat-types'

export type BotGroupPendingPost = {
  id: string
  text: string
  images: string[]
  upload?: 'uploading' | 'failed'
  stalled?: true
}

export const botGroupPendingPostMessage = (post: BotGroupPendingPost): NativeChatMessage => ({
  id: post.id,
  role: 'user',
  blocks: botGroupOwnerMessageBlocks({
    text: post.text,
    images: pendingCommentImages(post.images)
  }),
  timestamp: null,
  source: 'transcript'
})

export type PendingUploadControl = {
  id: string
  decide: ((choice: 'retry' | 'discard') => void) | null
}

export function settlePendingDecision(
  active: PendingUploadControl | null,
  choice: 'retry' | 'discard'
): boolean {
  if (!active?.decide) {
    return false
  }
  const decide = active.decide
  active.decide = null
  decide(choice)
  return true
}

export function botGroupAttachmentBlockedNotice(
  noticeText: string | null | undefined,
  remoteCapability: 'unknown' | 'supported' | 'unsupported',
  hostName: string,
  t: (key: string, fallback: string, vars?: Record<string, string>) => string
): string {
  if (noticeText) {
    return noticeText
  }
  return remoteCapability === 'unsupported'
    ? t('bots.groups.attachmentsHostTooOld', '{{host}} needs an update to attach files in group chats.', {
        host: hostName
      })
    : t(
        'bots.groups.attachmentsHostUnreachable',
        "Can't reach {{host}}. Check that it's online and connected, then try again.",
        { host: hostName }
      )
}
