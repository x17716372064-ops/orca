import { Layers, Plus, Trash2 } from 'lucide-react'
import { Badge } from '../../../ui/badge'
import { Button } from '../../../ui/button'
import { getRelayAgentLabel } from '../../../../../../shared/third-party-relays/relay-presets'
import type {
  RelayScopeType,
  ScopeRelayOverride,
  ThirdPartyRelayConfig
} from '../../../../../../shared/third-party-relays/relay-types'
import { useTranslate } from '@/i18n/use-translate'

export function RelayScopeOverridesTab({
  config,
  activeWorktreeId,
  onSaveConfig,
  onOpenNew,
  onOpenEdit
}: {
  config: ThirdPartyRelayConfig
  activeWorktreeId: string | null | undefined
  onSaveConfig: (change: (current: ThirdPartyRelayConfig) => ThirdPartyRelayConfig) => Promise<void>
  onOpenNew: (preset: { type: RelayScopeType; id: string } | null) => void
  onOpenEdit: (ov: ScopeRelayOverride) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        <span>
          {t(
            'auto.components.settings.accounts.relays.RelayScopeOverridesTab.b81ade4d2d',
            '优先级：Bot / 工作区覆盖 &gt; 项目覆盖 &gt; 全局代理配置'
          )}
        </span>
        <div className="flex items-center gap-2">
          {activeWorktreeId ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onOpenNew({ type: 'workspace', id: activeWorktreeId })}
            >
              <Layers className="mr-1 size-3.5" />
              {t(
                'auto.components.settings.accounts.relays.RelayScopeOverridesTab.102ea4f9a4',
                '覆盖当前工作区'
              )}
            </Button>
          ) : null}
          <Button size="sm" onClick={() => onOpenNew(null)}>
            <Plus className="mr-1 size-3.5" />
            {t(
              'auto.components.settings.accounts.relays.RelayScopeOverridesTab.7a1a41ace3',
              '新建覆盖规则'
            )}
          </Button>
        </div>
      </div>

      {config.overrides.length === 0 ? (
        <div className="rounded-md border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
          {t(
            'auto.components.settings.accounts.relays.RelayScopeOverridesTab.75392f7566',
            '暂无 Bot、项目或工作区覆盖规则。'
          )}
        </div>
      ) : (
        config.overrides.map((ov) => {
          const isBot = ov.scopeLabel.startsWith('Bot:')
          const relayName =
            config.profiles.find((p) => p.id === (ov.fallbackProfileId ?? ov.profileId))?.name ??
            '未知中转'
          const modeBadge =
            ov.mode === 'direct'
              ? '沿用代理原配置'
              : ov.autoFallbackToRelay
                ? `官方优先 → ${relayName}`
                : relayName
          return (
            <div
              key={ov.id}
              className="flex items-center justify-between gap-3 rounded-lg border bg-card/50 p-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={isBot ? 'default' : 'outline'}>
                    {isBot
                      ? t(
                          'auto.components.settings.accounts.relays.RelayScopeOverridesTab.b8328c8fe9',
                          'Bot 专属'
                        )
                      : ov.scopeType === 'workspace'
                        ? t(
                            'auto.components.settings.accounts.relays.RelayScopeOverridesTab.043b8c05cf',
                            '工作区'
                          )
                        : t(
                            'auto.components.settings.accounts.relays.RelayScopeOverridesTab.9960a1e3d9',
                            '项目'
                          )}
                  </Badge>
                  <span className="truncate text-sm font-medium">{ov.scopeLabel}</span>
                  <Badge variant={ov.mode === 'direct' ? 'destructive' : 'secondary'}>
                    {modeBadge}
                  </Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  {t(
                    'auto.components.settings.accounts.relays.RelayScopeOverridesTab.65166cd502',
                    '生效代理：'
                  )}
                  {ov.agentId === '*'
                    ? t(
                        'auto.components.settings.accounts.relays.RelayScopeOverridesTab.e3ec480dc5',
                        '全部代理 (*)'
                      )
                    : getRelayAgentLabel(ov.agentId)}
                  {ov.fallbackModel
                    ? t(
                        'auto.components.settings.accounts.relays.RelayScopeOverridesTab.bc3bbdd22d',
                        ' · 兜底: {{value0}}',
                        { value0: ov.fallbackModel }
                      )
                    : ''}
                  {ov.modelOverride
                    ? t(
                        'auto.components.settings.accounts.relays.RelayScopeOverridesTab.0fc33c7d2a',
                        ' · 模型: {{value0}}',
                        { value0: ov.modelOverride }
                      )
                    : ''}
                  {ov.fallbackEffort
                    ? t(
                        'auto.components.settings.accounts.relays.RelayScopeOverridesTab.ede71a24a9',
                        ' · 推理: {{value0}}',
                        { value0: ov.fallbackEffort }
                      )
                    : ''}
                  {ov.fallbackFastMode === 'fast'
                    ? t(
                        'auto.components.settings.accounts.relays.RelayScopeOverridesTab.1b7c5a67b9',
                        '· ⚡Fast'
                      )
                    : ''}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={() => onOpenEdit(ov)}>
                  {t(
                    'auto.components.settings.accounts.relays.RelayScopeOverridesTab.95bdbd1c39',
                    '编辑'
                  )}
                </Button>
                <Button
                  size="icon"
                  variant="ghost-destructive"
                  onClick={() => {
                    void onSaveConfig((current) => ({
                      ...current,
                      overrides: current.overrides.filter((item) => item.id !== ov.id)
                    }))
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}
