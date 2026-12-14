import { Check, FolderInput, FolderMinus, FolderPlus } from 'lucide-react'
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from '@/components/ui/context-menu'
import { triggerOpenBotCustomFolderDialog, useBotCustomFolders } from './use-bot-custom-folders'

export function BotMoveToFolderMenuSub({ entryKey }: { entryKey: string }): React.JSX.Element {
  const { folders, moveEntryToFolder } = useBotCustomFolders()
  const sortedFolders = [...folders].sort((a, b) => a.order - b.order)
  const currentFolder = sortedFolders.find((f) => f.entryKeys.includes(entryKey)) ?? null

  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <FolderInput className="size-3.5" />
        移动到分组
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-44">
        {sortedFolders.map((folder) => {
          const isCurrent = currentFolder?.id === folder.id
          return (
            <ContextMenuItem
              key={folder.id}
              onSelect={() => {
                if (!isCurrent) {
                  moveEntryToFolder(entryKey, folder.id)
                }
              }}
            >
              <Check className={isCurrent ? 'size-3.5 opacity-100' : 'size-3.5 opacity-0'} />
              <span className="truncate">{folder.name}</span>
            </ContextMenuItem>
          )
        })}
        {currentFolder ? (
          <>
            {sortedFolders.length > 0 ? <ContextMenuSeparator /> : null}
            <ContextMenuItem onSelect={() => moveEntryToFolder(entryKey, null)}>
              <FolderMinus className="size-3.5" />
              移出当前分组
            </ContextMenuItem>
          </>
        ) : null}
        {sortedFolders.length > 0 || currentFolder ? <ContextMenuSeparator /> : null}
        <ContextMenuItem
          onSelect={() => triggerOpenBotCustomFolderDialog({ initialEntryKey: entryKey })}
        >
          <FolderPlus className="size-3.5" />
          新建分组并移入…
        </ContextMenuItem>
      </ContextMenuSubContent>
    </ContextMenuSub>
  )
}
