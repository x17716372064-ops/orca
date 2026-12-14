import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Pencil,
  Trash2,
  Users
} from 'lucide-react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { cn } from '@/lib/class-names'
import type {
  BotCustomFolder,
  BotCustomFolderColor
} from '../../../../shared/bots/bot-custom-folders'

const FOLDER_COLOR_CLASSES: Record<BotCustomFolderColor, string> = {
  slate: 'text-muted-foreground',
  blue: 'text-sky-500',
  emerald: 'text-emerald-500',
  amber: 'text-amber-500',
  rose: 'text-rose-500',
  violet: 'text-violet-500'
}

export function BotCustomFolderHeaderRow({
  folder,
  totalCount,
  expanded,
  attentionCount,
  unreadCount,
  workingCount,
  canMoveUp,
  canMoveDown,
  onToggle,
  onEdit,
  onMoveUp,
  onMoveDown,
  onDelete
}: {
  folder: BotCustomFolder
  totalCount: number
  expanded: boolean
  attentionCount: number
  unreadCount: number
  workingCount: number
  canMoveUp: boolean
  canMoveDown: boolean
  onToggle: () => void
  onEdit: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  onDelete: () => void
}): React.JSX.Element {
  const colorClass = FOLDER_COLOR_CLASSES[folder.color ?? 'slate']
  const FolderIcon = expanded ? FolderOpen : Folder
  const ChevronIcon = expanded ? ChevronDown : ChevronRight

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <button
          type="button"
          onClick={onToggle}
          className={cn(
            'group/folder flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-xs font-medium text-muted-foreground transition-colors',
            'hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
          )}
        >
          <ChevronIcon className="size-3.5 shrink-0 opacity-70" />
          <FolderIcon className={cn('size-3.5 shrink-0', colorClass)} />
          <span className="min-w-0 flex-1 truncate text-foreground/90">{folder.name}</span>
          {!expanded && (attentionCount > 0 || unreadCount > 0 || workingCount > 0) ? (
            <span className="flex shrink-0 items-center gap-1">
              {workingCount > 0 ? (
                <span
                  title={`${workingCount} 个运行中`}
                  className="size-1.5 animate-pulse rounded-full bg-emerald-500"
                />
              ) : null}
              {attentionCount > 0 ? (
                <span
                  title={`${attentionCount} 个需要你`}
                  className="rounded bg-amber-500/15 px-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400"
                >
                  {attentionCount}
                </span>
              ) : unreadCount > 0 ? (
                <span
                  title={`${unreadCount} 个未读`}
                  className="size-1.5 rounded-full bg-sky-500"
                />
              ) : null}
            </span>
          ) : null}
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground/80">
            {totalCount}
          </span>
        </button>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuItem onSelect={onEdit}>
          <Users className="size-3.5" />
          管理分组与成员…
        </ContextMenuItem>
        <ContextMenuItem onSelect={onEdit}>
          <Pencil className="size-3.5" />
          重命名 / 改色…
        </ContextMenuItem>
        <ContextMenuItem onSelect={onToggle}>
          {expanded ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          {expanded ? '折叠分组' : '展开分组'}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem disabled={!canMoveUp} onSelect={onMoveUp}>
          <ArrowUp className="size-3.5" />
          上移分组
        </ContextMenuItem>
        <ContextMenuItem disabled={!canMoveDown} onSelect={onMoveDown}>
          <ArrowDown className="size-3.5" />
          下移分组
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 className="size-3.5" />
          解散分组（保留 Bot）
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
