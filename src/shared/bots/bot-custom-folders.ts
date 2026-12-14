export type BotCustomFolderColor = 'slate' | 'blue' | 'emerald' | 'amber' | 'rose' | 'violet'

export type BotCustomFolder = {
  id: string
  name: string
  color?: BotCustomFolderColor
  entryKeys: string[]
  collapsed?: boolean
  order: number
}

export type BotCustomFoldersGlobalSettings = {
  botCustomFolders?: BotCustomFolder[]
}

export type GroupedBotDisplayItem<T extends { id: string }> =
  | {
      kind: 'folder'
      id: string
      folder: BotCustomFolder
      totalCount: number
      activeEntryKeys: string[]
      expanded: boolean
    }
  | {
      kind: 'entry'
      id: string
      entry: T
      folderId: string | null
    }

export const BOT_CUSTOM_FOLDER_PREFIX = 'custom-folder:'

export function botCustomFolderRowId(folderId: string): string {
  return `${BOT_CUSTOM_FOLDER_PREFIX}${folderId}`
}

export function buildGroupedBotDisplayItems<T extends { id: string }>(
  entries: readonly T[],
  folders: readonly BotCustomFolder[],
  options?: {
    forceExpandAll?: boolean
    revealEntryId?: string | null
  }
): GroupedBotDisplayItem<T>[] {
  if (folders.length === 0) {
    return entries.map((entry) => ({
      kind: 'entry',
      id: entry.id,
      entry,
      folderId: null
    }))
  }

  const entryById = new Map(entries.map((entry) => [entry.id, entry]))
  const assignedIds = new Set<string>()
  const sortedFolders = [...folders].sort((a, b) => a.order - b.order)
  const result: GroupedBotDisplayItem<T>[] = []
  const forceExpandAll = options?.forceExpandAll === true
  const revealEntryId = options?.revealEntryId ?? null

  for (const folder of sortedFolders) {
    const activeEntryKeys: string[] = []
    for (const key of folder.entryKeys) {
      if (entryById.has(key) && !assignedIds.has(key)) {
        assignedIds.add(key)
        activeEntryKeys.push(key)
      }
    }
    const containsReveal = Boolean(revealEntryId && activeEntryKeys.includes(revealEntryId))
    const expanded = forceExpandAll || containsReveal || folder.collapsed !== true

    result.push({
      kind: 'folder',
      id: botCustomFolderRowId(folder.id),
      folder,
      totalCount: activeEntryKeys.length,
      activeEntryKeys,
      expanded
    })

    if (expanded) {
      for (const key of activeEntryKeys) {
        const entry = entryById.get(key)
        if (entry) {
          result.push({
            kind: 'entry',
            id: entry.id,
            entry,
            folderId: folder.id
          })
        }
      }
    }
  }

  for (const entry of entries) {
    if (!assignedIds.has(entry.id)) {
      result.push({
        kind: 'entry',
        id: entry.id,
        entry,
        folderId: null
      })
    }
  }

  return result
}

export function assignEntryToCustomFolder(
  folders: readonly BotCustomFolder[],
  entryKey: string,
  targetFolderId: string | null
): BotCustomFolder[] {
  return folders.map((folder) => {
    const filtered = folder.entryKeys.filter((k) => k !== entryKey)
    if (folder.id === targetFolderId) {
      return { ...folder, entryKeys: [...filtered, entryKey], collapsed: false }
    }
    return filtered.length === folder.entryKeys.length ? folder : { ...folder, entryKeys: filtered }
  })
}

export function moveCustomFolderOrder(
  folders: readonly BotCustomFolder[],
  folderId: string,
  direction: 'up' | 'down'
): BotCustomFolder[] {
  const sorted = [...folders].sort((a, b) => a.order - b.order)
  const index = sorted.findIndex((f) => f.id === folderId)
  if (index === -1) {
    return [...folders]
  }
  const targetIndex = direction === 'up' ? index - 1 : index + 1
  if (targetIndex < 0 || targetIndex >= sorted.length) {
    return sorted
  }
  const next = [...sorted]
  const [moved] = next.splice(index, 1)
  next.splice(targetIndex, 0, moved!)
  return next.map((f, idx) => ({ ...f, order: idx }))
}
