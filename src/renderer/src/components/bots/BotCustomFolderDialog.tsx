import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import type {
  BotCustomFolder,
  BotCustomFolderColor
} from '../../../../shared/bots/bot-custom-folders'

export type BotFolderCandidateItem = {
  entryKey: string
  name: string
  kind: 'bot' | 'group'
  currentFolderName?: string | null
}

const COLOR_OPTIONS: { value: BotCustomFolderColor; label: string; dotClass: string }[] = [
  { value: 'slate', label: '默认', dotClass: 'bg-zinc-400' },
  { value: 'blue', label: '蓝色', dotClass: 'bg-sky-500' },
  { value: 'emerald', label: '绿色', dotClass: 'bg-emerald-500' },
  { value: 'amber', label: '琥珀', dotClass: 'bg-amber-500' },
  { value: 'rose', label: '玫红', dotClass: 'bg-rose-500' },
  { value: 'violet', label: '紫罗兰', dotClass: 'bg-violet-500' }
]

export function BotCustomFolderDialog({
  open,
  folder,
  initialEntryKey,
  candidates,
  onOpenChange,
  onSave
}: {
  open: boolean
  folder: BotCustomFolder | null
  initialEntryKey?: string
  candidates: readonly BotFolderCandidateItem[]
  onOpenChange: (open: boolean) => void
  onSave: (payload: { name: string; color: BotCustomFolderColor; entryKeys: string[] }) => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [color, setColor] = useState<BotCustomFolderColor>('blue')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])

  useEffect(() => {
    if (!open) {
      return
    }
    if (folder) {
      setName(folder.name)
      setColor(folder.color ?? 'slate')
      setSelectedKeys(folder.entryKeys)
    } else {
      setName('')
      setColor('blue')
      setSelectedKeys(initialEntryKey ? [initialEntryKey] : [])
    }
  }, [open, folder, initialEntryKey])

  const toggleKey = (entryKey: string): void => {
    setSelectedKeys((prev) =>
      prev.includes(entryKey) ? prev.filter((k) => k !== entryKey) : [...prev, entryKey]
    )
  }

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault()
    if (!name.trim()) {
      return
    }
    onSave({ name: name.trim(), color, entryKeys: selectedKeys })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{folder ? '编辑自定义分组' : '新建自定义分组'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">分组名称</label>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：核心研发组、审查助手、日常工具…"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">文件夹标记颜色</label>
            <div className="flex flex-wrap gap-2">
              {COLOR_OPTIONS.map((opt) => {
                const active = color === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setColor(opt.value)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors',
                      active
                        ? 'border-primary bg-primary/10 font-medium text-foreground'
                        : 'border-border/70 text-muted-foreground hover:bg-muted/60'
                    )}
                  >
                    <span className={cn('size-2 rounded-full', opt.dotClass)} />
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-foreground">
                收纳的 Bot 与群聊 ({selectedKeys.length})
              </label>
              {selectedKeys.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSelectedKeys([])}
                  className="text-[11px] text-muted-foreground hover:text-foreground"
                >
                  清空选择
                </button>
              ) : null}
            </div>
            <div className="scrollbar-sleek max-h-56 space-y-1 overflow-y-auto rounded-md border p-1.5">
              {candidates.length === 0 ? (
                <div className="py-4 text-center text-xs text-muted-foreground">
                  暂无可归类的 Bot 或群聊
                </div>
              ) : (
                candidates.map((item) => {
                  const checked = selectedKeys.includes(item.entryKey)
                  return (
                    <button
                      key={item.entryKey}
                      type="button"
                      onClick={() => toggleKey(item.entryKey)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors',
                        checked ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50'
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            'flex size-4 shrink-0 items-center justify-center rounded border',
                            checked
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-muted-foreground/40'
                          )}
                        >
                          {checked ? <Check className="size-3" /> : null}
                        </span>
                        <span className="truncate font-medium">{item.name}</span>
                        <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                          {item.kind === 'group' ? '群聊' : '单聊'}
                        </span>
                      </span>
                      {!checked && item.currentFolderName ? (
                        <span className="shrink-0 text-[10px] text-muted-foreground">
                          当前: {item.currentFolderName}
                        </span>
                      ) : null}
                    </button>
                  )
                })
              )}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {folder ? '保存分组' : '创建分组'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
