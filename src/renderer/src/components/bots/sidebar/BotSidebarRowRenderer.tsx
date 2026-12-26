import React from 'react'
import { botRefKey } from '@/lib/bot-hosts'
import { botGroupMemberBots } from '../../../../../shared/bots/groups/bot-group-roster'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotGroup } from '../../../../../shared/bots/groups/bot-group'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { BotSidebarEntry as BotSidebarEntryRecord } from '../../../../../shared/bots/sidebar/bot-sidebar-entries'
import type { GroupedBotDisplayItem } from '../../../../../shared/bots/bot-custom-folders'
import { BotFolderRow } from '../folders/BotFolderRow'
import { BotSidebarDragFrame } from './ordering/BotSidebarDragFrame'
import { BotGroupRow } from './rows/BotGroupRow'
import type { BotSidebarRowSelection } from './rows/BotSidebarRow'
import type { BotSidebarEntry as BotSidebarEntryComponent } from './rows/BotSidebarEntry'
import type { useBotSidebarList } from './use-bot-sidebar-list'

type SidebarList = ReturnType<typeof useBotSidebarList>
type ListRow = SidebarList['rows'][number]
type RegularRow = Extract<
  BotSidebarEntryRecord<Bot, BotGroup, FolderWorkspace>,
  { kind: 'bot' | 'group' }
>
type CustomFolderRow = Extract<
  GroupedBotDisplayItem<BotSidebarEntryRecord<Bot, BotGroup, FolderWorkspace>>,
  { kind: 'folder' }
>
type EntryProps = React.ComponentProps<typeof BotSidebarEntryComponent>
type EntryWithFallbackProps = EntryProps & { fallback: React.ReactNode; recoveryEnabled: boolean }

export function renderBotSidebarListItem(args: {
  rowItem: GroupedBotDisplayItem<BotSidebarEntryRecord<Bot, BotGroup, FolderWorkspace>> | ListRow
  index: number
  fallback: React.ReactNode
  previewRef?: React.RefCallback<HTMLDivElement>
  focusRef?: (id: string) => React.Ref<HTMLDivElement> | undefined
  renderFolderHeader: (item: CustomFolderRow) => React.JSX.Element
  list: SidebarList
  review: React.ComponentProps<typeof BotFolderRow>['onReview']
  arrangedLength: number
  draggingId: string | null
  canDragFolders: boolean
  onFolderPointerDown: (event: React.PointerEvent<HTMLElement>, id: string) => void
  canReorder: boolean
  renameProps: (id: string) => { beginRename?: boolean; onBeginRenameConsumed?: () => void }
  allBots: readonly Bot[]
  activeGroupId: string | null | undefined
  keyboardPreviewId: string | undefined
  onOpenBot: () => void
  setEditingGroup: (group: BotGroup) => void
  deleteGroup: (group: BotGroup) => Promise<unknown>
  selectionForEntry: (entry: RegularRow) => BotSidebarRowSelection
  isActiveHome: (bot: Bot, homeId: string) => boolean
  tabScoped: boolean
  onShortcutWorkersChange: EntryProps['onShortcutWorkersChange']
  EagerEntry?: React.ComponentType<EntryProps>
  recoveryEnabled: boolean
  botEntryLoaded: boolean
  BotEntryWithFallback: React.ComponentType<EntryWithFallbackProps>
}): React.ReactNode {
  const { rowItem, list } = args
  if (rowItem.kind === 'folder') {
    if ('activeEntryKeys' in rowItem) {
      return args.renderFolderHeader(rowItem)
    }
    return (
      <BotFolderRow
        row={rowItem}
        permissions={list.permissions}
        onReview={args.review}
        filtered={rowItem.folder.keys.some((key) => list.savedIds.has(key))}
        showFilterHint={args.arrangedLength > 0}
        dragging={args.draggingId === rowItem.id}
        onPointerDown={
          args.canDragFolders ? (event) => args.onFolderPointerDown(event, rowItem.id) : undefined
        }
      />
    )
  }
  const isCustomEntry = 'entry' in rowItem && rowItem.kind === 'entry'
  const entry: RegularRow = isCustomEntry ? rowItem.entry : rowItem
  const rowRef = args.focusRef?.(entry.id) ?? args.previewRef
  const dragIndex = args.canReorder
    ? isCustomEntry
      ? args.index
      : args.index - list.topCount
    : undefined
  const rename = args.renameProps(entry.id)
  const folder = isCustomEntry ? undefined : list.folderOf(entry.id)
  const wrap = (child: React.ReactNode) =>
    folder ? (
      <div data-bot-parent-folder={folder.id} className="pl-3">
        {child}
      </div>
    ) : (
      child
    )
  if (entry.kind === 'group') {
    return wrap(
      <BotSidebarDragFrame id={entry.id} dragIndex={dragIndex} rowRef={rowRef}>
        <BotGroupRow
          group={entry.group}
          home={entry.home}
          members={botGroupMemberBots(entry.group, args.allBots)}
          isActive={!args.keyboardPreviewId && args.activeGroupId === entry.group.id}
          onOpen={args.onOpenBot}
          onManageMembers={() => args.setEditingGroup(entry.group)}
          onDelete={() => void args.deleteGroup(entry.group)}
          dragHandle={args.canReorder}
          {...rename}
          selection={args.selectionForEntry(entry)}
        />
      </BotSidebarDragFrame>
    )
  }
  const props: EntryProps = {
    bot: entry.bot,
    asks: list.permissions.get(botRefKey(entry.bot))?.length ?? 0,
    home: entry.home,
    rowRef,
    isActive: args.isActiveHome(entry.bot, entry.home.id),
    isPreviewed: args.keyboardPreviewId === entry.id,
    onOpen: args.onOpenBot,
    dragIndex,
    alwaysExpanded: args.tabScoped,
    ignoreSleepingWorkers: args.tabScoped,
    onShortcutWorkersChange: args.onShortcutWorkersChange,
    ...rename,
    selection: args.selectionForEntry(entry)
  }
  if (args.EagerEntry) {
    return wrap(<args.EagerEntry {...props} />)
  }
  if (!args.recoveryEnabled && !args.botEntryLoaded) {
    return args.fallback
  }
  const EntryWithFallback = args.BotEntryWithFallback
  return wrap(
    <EntryWithFallback fallback={args.fallback} recoveryEnabled={args.recoveryEnabled} {...props} />
  )
}
