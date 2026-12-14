import { describe, expect, it } from 'vitest'
import {
  assignEntryToCustomFolder,
  buildGroupedBotDisplayItems,
  moveCustomFolderOrder,
  type BotCustomFolder
} from './bot-custom-folders'

describe('bot custom folders', () => {
  const entries = [
    { id: 'local/group-1', label: '群聊1' },
    { id: 'local/bot-1', label: 'Bot1' },
    { id: 'local/bot-2', label: 'Bot2' },
    { id: 'local/bot-3', label: 'Bot3' }
  ]

  const baseFolders: BotCustomFolder[] = [
    {
      id: 'f1',
      name: '核心研发',
      color: 'blue',
      entryKeys: ['local/group-1', 'local/bot-1', 'local/deleted-bot'],
      collapsed: false,
      order: 0
    },
    {
      id: 'f2',
      name: '审查组',
      color: 'amber',
      entryKeys: ['local/bot-2'],
      collapsed: true,
      order: 1
    }
  ]

  it('keeps flat list when no custom folders exist', () => {
    const items = buildGroupedBotDisplayItems(entries, [])
    expect(items.map((i) => `${i.kind}:${i.id}`)).toEqual([
      'entry:local/group-1',
      'entry:local/bot-1',
      'entry:local/bot-2',
      'entry:local/bot-3'
    ])
  })

  it('groups bots and group chats, filters deleted keys, and respects collapsed state', () => {
    const items = buildGroupedBotDisplayItems(entries, baseFolders)
    expect(items.map((i) => `${i.kind}:${i.id}`)).toEqual([
      'folder:custom-folder:f1',
      'entry:local/group-1',
      'entry:local/bot-1',
      'folder:custom-folder:f2',
      'entry:local/bot-3'
    ])
    const f1Header = items[0]
    expect(f1Header?.kind === 'folder' && f1Header.totalCount).toBe(2)
  })

  it('auto-expands collapsed folder during search or reveal target match', () => {
    const searchItems = buildGroupedBotDisplayItems(entries, baseFolders, { forceExpandAll: true })
    expect(searchItems.some((i) => i.kind === 'entry' && i.id === 'local/bot-2')).toBe(true)

    const revealItems = buildGroupedBotDisplayItems(entries, baseFolders, {
      revealEntryId: 'local/bot-2'
    })
    expect(revealItems.some((i) => i.kind === 'entry' && i.id === 'local/bot-2')).toBe(true)
  })

  it('moves entries between folders and removes from folder when unassigned', () => {
    const moved = assignEntryToCustomFolder(baseFolders, 'local/group-1', 'f2')
    expect(moved.find((f) => f.id === 'f1')?.entryKeys).not.toContain('local/group-1')
    expect(moved.find((f) => f.id === 'f2')?.entryKeys).toContain('local/group-1')
    expect(moved.find((f) => f.id === 'f2')?.collapsed).toBe(false)

    const unassigned = assignEntryToCustomFolder(moved, 'local/group-1', null)
    expect(unassigned.find((f) => f.id === 'f2')?.entryKeys).not.toContain('local/group-1')
  })

  it('reorders folders up and down cleanly', () => {
    const reordered = moveCustomFolderOrder(baseFolders, 'f2', 'up')
    expect(reordered.map((f) => f.id)).toEqual(['f2', 'f1'])
    expect(reordered.map((f) => f.order)).toEqual([0, 1])
  })
})
