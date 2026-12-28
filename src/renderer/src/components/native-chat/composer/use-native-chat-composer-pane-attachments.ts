import { useCallback } from 'react'
import { useNativeChatComposerAttachments } from '../attachments/chips/use-native-chat-composer-attachments'
import { useNativeChatFileDrops } from '../attachments/intake/use-native-chat-file-drops'
import { useNativeChatComposerHandle } from './editor/use-native-chat-composer-handle'

type ComposerAttachmentOptions = Parameters<typeof useNativeChatComposerAttachments>[0]
type ComposerFileDropOptions = Parameters<typeof useNativeChatFileDrops>[0]
type ComposerHandleOptions = Parameters<typeof useNativeChatComposerHandle>[1]

type PaneAttachmentOptions = Pick<
  ComposerFileDropOptions,
  'paneKey' | 'targetPtyId' | 'structuredTransport' | 'terminalTabId'
> &
  Pick<
    ComposerAttachmentOptions,
    'caret' | 'disabled' | 'isComposing' | 'textareaRef' | 'setCaret' | 'setDraft' | 'setNotice'
  > & {
    draftScopeKey: string
  }

export function useNativeChatComposerPaneAttachments({
  paneKey,
  draftScopeKey,
  targetPtyId,
  structuredTransport,
  terminalTabId,
  caret,
  disabled,
  isComposing,
  textareaRef,
  setCaret,
  setDraft,
  setNotice
}: PaneAttachmentOptions): {
  resolveTarget: ComposerAttachmentOptions['resolveTarget']
  attachments: ReturnType<typeof useNativeChatComposerAttachments>
  fileDrops: ReturnType<typeof useNativeChatFileDrops>
} {
  const resolveTarget = useCallback<ComposerAttachmentOptions['resolveTarget']>(
    () => (targetPtyId ? { ptyId: targetPtyId } : null),
    [targetPtyId]
  )
  const attachments = useNativeChatComposerAttachments({
    attachmentScopeKey: draftScopeKey,
    allowWithoutTarget: Boolean(structuredTransport),
    acceptsImages: structuredTransport?.acceptsImages !== false,
    imageReferences: Boolean(structuredTransport),
    caret,
    disabled,
    isComposing,
    resolveTarget,
    textareaRef,
    setCaret,
    setDraft,
    setNotice
  })
  const fileDrops = useNativeChatFileDrops({
    paneKey,
    draftScopeKey,
    targetPtyId,
    structuredTransport,
    terminalTabId,
    structuredWorktreeId: structuredTransport?.worktreeId,
    structuredSession: structuredTransport,
    disabled,
    attachResolvedPaths: attachments.attachResolvedPaths,
    pendingChips: attachments.pendingChips,
    setNotice
  })
  return { resolveTarget, attachments, fileDrops }
}

type PanePasteHandlerOptions = Pick<
  ComposerHandleOptions,
  | 'textareaRef'
  | 'isComposing'
  | 'caret'
  | 'setDraft'
  | 'setCaret'
  | 'setActiveSuggestion'
  | 'agent'
  | 'disabled'
  | 'setNotice'
> & {
  localHandle: Parameters<typeof useNativeChatComposerHandle>[0]
  resend: ComposerHandleOptions['resend']
  draftScopeKey: string
  acceptsImages?: boolean
  paneKey: string
  targetPtyId: ComposerFileDropOptions['targetPtyId']
  structuredTransport: ComposerFileDropOptions['structuredTransport']
  attachments: ReturnType<typeof useNativeChatComposerAttachments>
  fileDrops: ReturnType<typeof useNativeChatFileDrops>
}

export function useNativeChatComposerPanePasteHandler({
  localHandle,
  resend,
  draftScopeKey,
  acceptsImages,
  paneKey,
  targetPtyId,
  structuredTransport,
  textareaRef,
  isComposing,
  caret,
  setDraft,
  setCaret,
  setActiveSuggestion,
  agent,
  disabled,
  setNotice,
  attachments,
  fileDrops
}: PanePasteHandlerOptions): ReturnType<typeof useNativeChatComposerHandle> {
  return useNativeChatComposerHandle(localHandle, {
    resend,
    attachmentScopeKey: draftScopeKey,
    acceptsImages,
    textareaRef,
    isComposing,
    caret,
    setDraft,
    setCaret,
    setActiveSuggestion,
    targetKey: JSON.stringify([
      paneKey,
      targetPtyId,
      structuredTransport?.sessionId,
      structuredTransport?.worktreeId,
      structuredTransport?.runtimeEnvironmentId
    ]),
    agent,
    disabled,
    resolveAttachmentOwner: fileDrops.resolveAttachmentOwner,
    attachCopiedFiles: fileDrops.attachExternalPaths,
    captureCopiedFiles: fileDrops.captureCopiedFiles,
    captureExternalPaths: fileDrops.captureExternalPaths,
    beginPendingImageAttachment: attachments.beginPendingImageAttachment,
    // Settles into the scope cache, which outlives a composer a prompt card unmounted.
    resolvePendingImageAttachment: attachments.pendingChips.resolve,
    revealPendingImageAttachment: attachments.revealPendingImageAttachment,
    dropPendingImageAttachment: attachments.dropPendingImageAttachment,
    pastedTextEditor: structuredTransport ? attachments.scopeEditor : null,
    setNotice
  })
}
