import { useEffect, useMemo, useState } from 'react'
import {
  triggerOpenBotCustomFolderDialog,
  useBotCustomFolders,
  OPEN_BOT_CUSTOM_FOLDER_DIALOG_EVENT,
  type OpenBotCustomFolderDialogDetail
} from './use-bot-custom-folders'
import { BotCustomFolderDialog, type BotFolderCandidateItem } from './BotCustomFolderDialog'
import { BotCustomFolderHeaderRow } from './BotCustomFolderHeaderRow'
import {
  buildGroupedBotDisplayItems,
  type BotCustomFolder,
  type GroupedBotDisplayItem
} from '../../../../shared/bots/bot-custom-folders'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/groups/bot-group'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import type { BotSidebarEntry } from '../../../../shared/bots/sidebar/bot-sidebar-entries'
import {
  botPreviewSignal,
  type BotPreviewFacts
} from '../../../../shared/bots/sidebar/bot-collapsed-preview'
import { botSidebarEntryKey } from './hosts/bot-sidebar-entry-keys'

type BotFolderPreviewFact = BotPreviewFacts & {
  bot: Pick<Bot | BotGroup, 'hostId' | 'id'>
}

export function useGroupedBotSidebarItems({
  entries,
  searchOpen,
  revealEntryId,
  facts
}: {
  entries: readonly BotSidebarEntry<Bot, BotGroup, FolderWorkspace>[]
  searchOpen: boolean
  revealEntryId?: string | null
  facts: readonly BotFolderPreviewFact[]
}): {
  displayItems: GroupedBotDisplayItem<BotSidebarEntry<Bot, BotGroup, FolderWorkspace>>[]
  renderFolderHeader: (
    item: Extract<
      GroupedBotDisplayItem<BotSidebarEntry<Bot, BotGroup, FolderWorkspace>>,
      { kind: 'folder' }
    >
  ) => React.JSX.Element
} {
  const { folders, toggleFolderCollapsed, deleteFolder, moveFolderOrder } = useBotCustomFolders()
  const sortedFolderIds = useMemo(
    () => [...folders].sort((a, b) => a.order - b.order).map((f) => f.id),
    [folders]
  )
  const factById = useMemo(
    () => new Map(facts.map((fact) => [botSidebarEntryKey(fact.bot), fact])),
    [facts]
  )
  const displayItems = useMemo(
    () =>
      buildGroupedBotDisplayItems(entries, folders, {
        forceExpandAll: searchOpen,
        revealEntryId
      }),
    [entries, folders, searchOpen, revealEntryId]
  )

  const renderFolderHeader = (
    item: Extract<
      GroupedBotDisplayItem<BotSidebarEntry<Bot, BotGroup, FolderWorkspace>>,
      { kind: 'folder' }
    >
  ): React.JSX.Element => {
    let attentionCount = 0
    let unreadCount = 0
    let workingCount = 0
    for (const key of item.activeEntryKeys) {
      const fact = factById.get(key)
      if (!fact) {
        continue
      }
      const sig = botPreviewSignal(fact)
      if (sig === 'attention') {
        attentionCount += 1
      } else if (sig === 'unread') {
        unreadCount += 1
      } else if (sig === 'working') {
        workingCount += 1
      }
    }
    const orderIdx = sortedFolderIds.indexOf(item.folder.id)
    return (
      <BotCustomFolderHeaderRow
        folder={item.folder}
        totalCount={item.totalCount}
        expanded={item.expanded}
        attentionCount={attentionCount}
        unreadCount={unreadCount}
        workingCount={workingCount}
        canMoveUp={orderIdx > 0}
        canMoveDown={orderIdx !== -1 && orderIdx < sortedFolderIds.length - 1}
        onToggle={() => toggleFolderCollapsed(item.folder.id)}
        onEdit={() => triggerOpenBotCustomFolderDialog({ folder: item.folder })}
        onMoveUp={() => moveFolderOrder(item.folder.id, 'up')}
        onMoveDown={() => moveFolderOrder(item.folder.id, 'down')}
        onDelete={() => deleteFolder(item.folder.id)}
      />
    )
  }

  return { displayItems, renderFolderHeader }
}

export function BotSidebarCustomFoldersHost({
  savedEntries
}: {
  savedEntries: readonly BotSidebarEntry<Bot, BotGroup, FolderWorkspace>[]
}): React.JSX.Element {
  const { folders, createFolder, updateFolder } = useBotCustomFolders()
  const [open, setOpen] = useState(false)
  const [editingFolder, setEditingFolder] = useState<BotCustomFolder | null>(null)
  const [initialEntryKey, setInitialEntryKey] = useState<string | undefined>(undefined)

  useEffect(() => {
    const handler = (event: Event): void => {
      const detail = (event as CustomEvent<OpenBotCustomFolderDialogDetail>).detail ?? {}
      setEditingFolder(detail.folder ?? null)
      setInitialEntryKey(detail.initialEntryKey)
      setOpen(true)
    }
    window.addEventListener(OPEN_BOT_CUSTOM_FOLDER_DIALOG_EVENT, handler)
    return () => window.removeEventListener(OPEN_BOT_CUSTOM_FOLDER_DIALOG_EVENT, handler)
  }, [])

  const candidates = useMemo<BotFolderCandidateItem[]>(() => {
    const folderByEntryKey = new Map<string, string>()
    for (const f of folders) {
      for (const k of f.entryKeys) {
        folderByEntryKey.set(k, f.name)
      }
    }
    return savedEntries.map((entry) => ({
      entryKey: entry.id,
      name: entry.kind === 'group' ? entry.group.name : entry.bot.name,
      kind: entry.kind,
      currentFolderName: folderByEntryKey.get(entry.id) ?? null
    }))
  }, [savedEntries, folders])

  return (
    <BotCustomFolderDialog
      open={open}
      folder={editingFolder}
      initialEntryKey={initialEntryKey}
      candidates={candidates}
      onOpenChange={setOpen}
      onSave={(payload) => {
        if (editingFolder) {
          updateFolder(editingFolder.id, payload)
        } else {
          createFolder(payload)
        }
      }}
    />
  )
}
