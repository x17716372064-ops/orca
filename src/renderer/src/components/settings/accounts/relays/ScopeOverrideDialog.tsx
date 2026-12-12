import { useState } from 'react'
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
import { useTranslate } from '@/i18n/use-translate'

const NONE_VALUE = '__none__'
const ALL_AGENTS_VALUE = '*'

type ScopeOverrideDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingOverride: ScopeRelayOverride | null
  presetScope: { type: RelayScopeType; id: string } | null
  agentIds: readonly string[]
  profiles: readonly RelayProfile[]
  repos: readonly { id: string; label: string }[]
  workspaces: readonly { id: string; label: string }[]
  onSave: (override: ScopeRelayOverride) => Promise<void>
}

export function ScopeOverrideDialog(props: ScopeOverrideDialogProps): React.JSX.Element {
  const { open, onOpenChange, editingOverride, presetScope } = props
  const key = [
    editingOverride?.id ?? 'new',
    editingOverride?.updatedAt ?? 'new',
    presetScope?.type ?? '',
    presetScope?.id ?? ''
  ].join(':')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DialogContent className="max-w-md">
          <ScopeOverrideDialogEditor key={key} {...props} />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

function ScopeOverrideDialogEditor({
  editingOverride,
  presetScope,
  agentIds,
  profiles,
  repos,
  workspaces,
  onOpenChange,
  onSave
}: Omit<ScopeOverrideDialogProps, 'open'>): React.JSX.Element {
  const t = useTranslate()
  const [scopeType, setScopeType] = useState(
    () => editingOverride?.scopeType ?? presetScope?.type ?? 'workspace'
  )
  const [targetId, setTargetId] = useState(
    () => editingOverride?.scopeId ?? presetScope?.id ?? NONE_VALUE
  )
  const [agentId, setAgentId] = useState(() => editingOverride?.agentId ?? ALL_AGENTS_VALUE)
  const [mode, setMode] = useState<RelayOverrideMode>(() => editingOverride?.mode ?? 'relay')
  const [profileId, setProfileId] = useState(() => editingOverride?.profileId ?? NONE_VALUE)
  const [modelOverride, setModelOverride] = useState(() => editingOverride?.modelOverride ?? '')
  const [extraEnv, setExtraEnv] = useState(() => formatRelayEnvText(editingOverride?.envOverrides))
  const [enabled, setEnabled] = useState(() => editingOverride?.enabled ?? true)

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
    <>
      <DialogHeader>
        <DialogTitle>
          {editingOverride
            ? t(
                'auto.components.settings.accounts.relays.ScopeOverrideDialog.37d9125d08',
                '编辑覆盖规则'
              )
            : t(
                'auto.components.settings.accounts.relays.ScopeOverrideDialog.5bb7084960',
                '新建项目/工作区覆盖'
              )}
        </DialogTitle>
        <DialogDescription>
          {t(
            'auto.components.settings.accounts.relays.ScopeOverrideDialog.1433b13145',
            '覆盖规则优先级高于全局代理绑定。'
          )}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3 py-2">
        <div className="space-y-1">
          <label className="text-xs font-medium">
            {t(
              'auto.components.settings.accounts.relays.ScopeOverrideDialog.b60a0ec6f2',
              '作用域类型'
            )}
          </label>
          <Select
            value={scopeType}
            onValueChange={(v) => {
              const nextScopeType = (['workspace', 'project'] as const).find((value) => value === v)
              if (!nextScopeType) {
                return
              }
              setScopeType(nextScopeType)
              setTargetId(NONE_VALUE)
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="workspace">
                {t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.9b333c93a0',
                  '工作区 (Worktree)'
                )}
              </SelectItem>
              <SelectItem value="project">
                {t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.4fbd954d22',
                  '项目 (Repository)'
                )}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium">
            {scopeType === 'workspace'
              ? t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.0f9cc1b5ec',
                  '目标工作区'
                )
              : t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.04bd2de5d6',
                  '目标项目'
                )}
          </label>
          <Select value={targetId} onValueChange={setTargetId}>
            <SelectTrigger>
              <SelectValue
                placeholder={t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.444737a891',
                  '请选择...'
                )}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE_VALUE}>
                {t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.444737a891',
                  '请选择...'
                )}
              </SelectItem>
              {(scopeType === 'workspace' ? workspaces : repos).map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium">
            {t(
              'auto.components.settings.accounts.relays.ScopeOverrideDialog.7d62da4868',
              '生效代理'
            )}
          </label>
          <Select value={agentId} onValueChange={setAgentId}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_AGENTS_VALUE}>
                {t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.8f12c2b44e',
                  '全部代理 (*)'
                )}
              </SelectItem>
              {agentIds.map((aid) => (
                <SelectItem key={aid} value={aid}>
                  {getRelayAgentLabel(aid)} ({aid})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium">
            {t('auto.components.settings.accounts.relays.ScopeOverrideDialog.cf8b718183', '模式')}
          </label>
          <Select
            value={mode}
            onValueChange={(v) => {
              const nextMode = (['relay', 'direct'] as const).find((value) => value === v)
              if (nextMode) {
                setMode(nextMode)
              }
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="relay">
                {t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.78a32bb4fd',
                  '使用指定中转站'
                )}
              </SelectItem>
              <SelectItem value="direct">
                {t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.3eea0f51f4',
                  '沿用代理原配置（跳过内置中转）'
                )}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {mode === 'relay' ? (
          <>
            <div className="space-y-1">
              <label className="text-xs font-medium">
                {t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.b8f53a428f',
                  '中转站'
                )}
              </label>
              <Select value={profileId} onValueChange={setProfileId}>
                <SelectTrigger>
                  <SelectValue
                    placeholder={t(
                      'auto.components.settings.accounts.relays.ScopeOverrideDialog.3b6f1637f4',
                      '选择中转站...'
                    )}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_VALUE}>
                    {t(
                      'auto.components.settings.accounts.relays.ScopeOverrideDialog.3b6f1637f4',
                      '选择中转站...'
                    )}
                  </SelectItem>
                  {profiles.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">
                {t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.9c4214573d',
                  '模型覆盖（可选）'
                )}
              </label>
              <Input
                value={modelOverride}
                placeholder={t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.b4c4b4343a',
                  '留空跟随中转站默认'
                )}
                onChange={(e) => setModelOverride(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">
                {t(
                  'auto.components.settings.accounts.relays.ScopeOverrideDialog.f46e8371fa',
                  '额外环境变量 (KEY=VALUE)'
                )}
              </label>
              <Textarea
                rows={2}
                variant="code"
                value={extraEnv}
                onChange={(e) => setExtraEnv(e.target.value)}
              />
            </div>
          </>
        ) : null}

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs font-medium">
            {t(
              'auto.components.settings.accounts.relays.ScopeOverrideDialog.931eab8be6',
              '启用规则'
            )}
          </span>
          <Switch checked={enabled} onCheckedChange={setEnabled} />
        </div>
      </div>

      <DialogFooter>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>
          {t('auto.components.settings.accounts.relays.ScopeOverrideDialog.25ecafb82a', '取消')}
        </Button>
        <Button
          disabled={targetId === NONE_VALUE || (mode === 'relay' && profileId === NONE_VALUE)}
          onClick={() => void handleSubmit()}
        >
          {t('auto.components.settings.accounts.relays.ScopeOverrideDialog.a2cdb141d6', '保存规则')}
        </Button>
      </DialogFooter>
    </>
  )
}
