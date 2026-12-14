import { useCallback } from 'react'
import { useAppStore } from '@/store'
import {
  assignEntryToCustomFolder,
  moveCustomFolderOrder,
  type BotCustomFolder,
  type BotCustomFolderColor
} from '../../../../shared/bots/bot-custom-folders'

const EMPTY_FOLDERS: BotCustomFolder[] = []

export const OPEN_BOT_CUSTOM_FOLDER_DIALOG_EVENT = 'orca:open-bot-custom-folder-dialog'

export type OpenBotCustomFolderDialogDetail = {
  folder?: BotCustomFolder
  initialEntryKey?: string
}

export function triggerOpenBotCustomFolderDialog(detail: OpenBotCustomFolderDialogDetail): void {
  window.dispatchEvent(new CustomEvent(OPEN_BOT_CUSTOM_FOLDER_DIALOG_EVENT, { detail }))
}

function generateFolderId(): string {
  return `folder-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export function saveBotCustomFolders(folders: BotCustomFolder[]): Promise<unknown> {
  return useAppStore.getState().updateSettings({ botCustomFolders: folders })
}

export function useBotCustomFolders(): {
  folders: readonly BotCustomFolder[]
  createFolder: (input: { name: string; color?: BotCustomFolderColor; entryKeys: string[] }) => void
  updateFolder: (
    folderId: string,
    patch: Partial<Pick<BotCustomFolder, 'name' | 'color' | 'entryKeys' | 'collapsed'>>
  ) => void
  deleteFolder: (folderId: string) => void
  toggleFolderCollapsed: (folderId: string) => void
  moveEntryToFolder: (entryKey: string, targetFolderId: string | null) => void
  moveFolderOrder: (folderId: string, direction: 'up' | 'down') => void
} {
  const folders = useAppStore((s) => s.settings?.botCustomFolders ?? EMPTY_FOLDERS)

  const createFolder = useCallback(
    (input: { name: string; color?: BotCustomFolderColor; entryKeys: string[] }) => {
      const current = useAppStore.getState().settings?.botCustomFolders ?? EMPTY_FOLDERS
      const newId = generateFolderId()
      const selected = new Set(input.entryKeys)
      const cleaned = current.map((f) => ({
        ...f,
        entryKeys: f.entryKeys.filter((k) => !selected.has(k))
      }))
      const maxOrder = cleaned.reduce((acc, f) => Math.max(acc, f.order), -1)
      const next: BotCustomFolder[] = [
        ...cleaned,
        {
          id: newId,
          name: input.name.trim() || '未命名分组',
          color: input.color ?? 'slate',
          entryKeys: input.entryKeys,
          collapsed: false,
          order: maxOrder + 1
        }
      ]
      void saveBotCustomFolders(next)
    },
    []
  )

  const updateFolder = useCallback(
    (
      folderId: string,
      patch: Partial<Pick<BotCustomFolder, 'name' | 'color' | 'entryKeys' | 'collapsed'>>
    ) => {
      const current = useAppStore.getState().settings?.botCustomFolders ?? EMPTY_FOLDERS
      const selected = patch.entryKeys ? new Set(patch.entryKeys) : null
      const next = current.map((f) => {
        if (f.id === folderId) {
          return {
            ...f,
            ...patch,
            name: patch.name !== undefined ? patch.name.trim() || f.name : f.name
          }
        }
        return selected ? { ...f, entryKeys: f.entryKeys.filter((k) => !selected.has(k)) } : f
      })
      void saveBotCustomFolders(next)
    },
    []
  )

  const deleteFolder = useCallback((folderId: string) => {
    const current = useAppStore.getState().settings?.botCustomFolders ?? EMPTY_FOLDERS
    const next = current
      .filter((f) => f.id !== folderId)
      .sort((a, b) => a.order - b.order)
      .map((f, idx) => ({ ...f, order: idx }))
    void saveBotCustomFolders(next)
  }, [])

  const toggleFolderCollapsed = useCallback((folderId: string) => {
    const current = useAppStore.getState().settings?.botCustomFolders ?? EMPTY_FOLDERS
    const next = current.map((f) => (f.id === folderId ? { ...f, collapsed: !f.collapsed } : f))
    void saveBotCustomFolders(next)
  }, [])

  const moveEntryToFolder = useCallback((entryKey: string, targetFolderId: string | null) => {
    const current = useAppStore.getState().settings?.botCustomFolders ?? EMPTY_FOLDERS
    const next = assignEntryToCustomFolder(current, entryKey, targetFolderId)
    void saveBotCustomFolders(next)
  }, [])

  const moveFolderOrder = useCallback((folderId: string, direction: 'up' | 'down') => {
    const current = useAppStore.getState().settings?.botCustomFolders ?? EMPTY_FOLDERS
    const next = moveCustomFolderOrder(current, folderId, direction)
    void saveBotCustomFolders(next)
  }, [])

  return {
    folders,
    createFolder,
    updateFolder,
    deleteFolder,
    toggleFolderCollapsed,
    moveEntryToFolder,
    moveFolderOrder
  }
}
