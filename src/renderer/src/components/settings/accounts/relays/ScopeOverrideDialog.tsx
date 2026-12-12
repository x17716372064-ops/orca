import { useEffect, useState } from 'react'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../../ui/dialog'
import { Input } from '../../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import { Switch } from '../../../ui/switch'
import { Textarea } from '../../../ui/textarea'
import {
  formatRelayEnvText,
  parseRelayEnvText
} from '../../../../../../shared/third-party-relays/relay-env-builder'
import { getRelayAgentLabel } from '../../../../../../shared/third-party-relays/relay-presets'
import type {
  RelayOverrideMode,
  RelayProfile,
  RelayScopeType,
  ScopeRelayOverride
} from '../../../../../../shared/third-party-relays/relay-types'

const NONE_VALUE = '__none__'
const ALL_AGENTS_VALUE = '*'

export function ScopeOverrideDialog({
  open,
  onOpenChange,
  editingOverride,
  presetScope,
  agentIds,
  profiles,
  repos,
  workspaces,
  onSave
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingOverride: ScopeRelayOverride | null
  presetScope: { type: RelayScopeType; id: string } | null
  agentIds: readonly string[]
  profiles: readonly RelayProfile[]
  repos: readonly { id: string; label: string }[]
  workspaces: readonly { id: string; label: string }[]
  onSave: (override: ScopeRelayOverride) => Promise<void>
}): React.JSX.Element {
  const [scopeType, setScopeType] = useState<RelayScopeType>('workspace')
  const [targetId, setTargetId] = useState(NONE_VALUE)
  const [agentId, setAgentId] = useState(ALL_AGENTS_VALUE)
  const [mode, setMode] = useState<RelayOverrideMode>('relay')
  const [profileId, setProfileId] = useState(NONE_VALUE)
  const [modelOverride, setModelOverride] = useState('')
  const [extraEnv, setExtraEnv] = useState('')
  const [enabled, setEnabled] = useState(true)

  useEffect(() => {
    if (!open) {
      return
    }
    if (editingOverride) {
      setScopeType(editingOverride.scopeType)
      setTargetId(editingOverride.scopeId)
      setAgentId(editingOverride.agentId)
      setMode(editingOverride.mode)
      setProfileId(editingOverride.profileId ?? NONE_VALUE)
      setModelOverride(editingOverride.modelOverride ?? '')
      setExtraEnv(formatRelayEnvText(editingOverride.envOverrides))
      setEnabled(editingOverride.enabled)
    } else {
      setScopeType(presetScope?.type ?? 'workspace')
      setTargetId(presetScope?.id ?? NONE_VALUE)
      setAgentId(ALL_AGENTS_VALUE)
      setMode('relay')
      setProfileId(NONE_VALUE)
      setModelOverride('')
      setExtraEnv('')
      setEnabled(true)
    }
  }, [open, editingOverride, presetScope])

  const handleSubmit = async (): Promise<void> => {
    const label =
      scopeType === 'workspace'
        ? (workspaces.find((w) => w.id === targetId)?.label ?? targetId)
        : (repos.find((r) => r.id === targetId)?.label ?? targetId)
    const id =
      editingOverride?.id ??
      `ovr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    try {
      await onSave({
        ...editingOverride,
        profileIds:
          mode === 'direct' || editingOverride?.profileId !== profileId
            ? undefined
            : editingOverride?.profileIds,
        id,
        scopeType,
        scopeId: targetId,
        scopeLabel: label,
        agentId,
        mode,
        profileId: mode === 'direct' ? null : profileId,
        modelOverride: modelOverride.trim() || undefined,
        envOverrides: parseRelayEnvText(extraEnv),
        argsOverride: editingOverride?.argsOverride ?? [],
        enabled,
        updatedAt: Date.now()
      })
      onOpenChange(false)
    } catch {
      // The queue reports the error. Keep the draft open.
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{editingOverride ? '编辑覆盖规则' : '新建项目/工作区覆盖'}</DialogTitle>
          <DialogDescription>覆盖规则优先级高于全局代理绑定。</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="space-y-1">
            <label className="text-xs font-medium">作用域类型</label>
            <Select
              value={scopeType}
              onValueChange={(v) => {
                setScopeType(v as RelayScopeType)
                setTargetId(NONE_VALUE)
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="workspace">工作区 (Worktree)</SelectItem>
                <SelectItem value="project">项目 (Repository)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium">
              {scopeType === 'workspace' ? '目标工作区' : '目标项目'}
            </label>
            <Select value={targetId} onValueChange={setTargetId}>
              <SelectTrigger>
                <SelectValue placeholder="请选择..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE_VALUE}>请选择...</SelectItem>
                {(scopeType === 'workspace' ? workspaces : repos).map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium">生效代理</label>
            <Select value={agentId} onValueChange={setAgentId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_AGENTS_VALUE}>全部代理 (*)</SelectItem>
                {agentIds.map((aid) => (
                  <SelectItem key={aid} value={aid}>
                    {getRelayAgentLabel(aid)} ({aid})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium">模式</label>
            <Select value={mode} onValueChange={(v) => setMode(v as RelayOverrideMode)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="relay">使用指定中转站</SelectItem>
                <SelectItem value="direct">沿用代理原配置（跳过内置中转）</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {mode === 'relay' ? (
            <>
              <div className="space-y-1">
                <label className="text-xs font-medium">中转站</label>
                <Select value={profileId} onValueChange={setProfileId}>
                  <SelectTrigger>
                    <SelectValue placeholder="选择中转站..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_VALUE}>选择中转站...</SelectItem>
                    {profiles.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">模型覆盖（可选）</label>
                <Input
                  value={modelOverride}
                  placeholder="留空跟随中转站默认"
                  onChange={(e) => setModelOverride(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">额外环境变量 (KEY=VALUE)</label>
                <Textarea
                  rows={2}
                  className="font-mono text-xs"
                  value={extraEnv}
                  onChange={(e) => setExtraEnv(e.target.value)}
                />
              </div>
            </>
          ) : null}

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium">启用规则</span>
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            disabled={targetId === NONE_VALUE || (mode === 'relay' && profileId === NONE_VALUE)}
            onClick={() => void handleSubmit()}
          >
            保存规则
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
