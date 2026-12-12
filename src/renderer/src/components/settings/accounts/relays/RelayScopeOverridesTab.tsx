import { Layers, Plus, Trash2 } from 'lucide-react'
import { Badge } from '../../../ui/badge'
import { Button } from '../../../ui/button'
import { getRelayAgentLabel } from '../../../../../../shared/third-party-relays/relay-presets'
import type {
  RelayScopeType,
  ScopeRelayOverride,
  ThirdPartyRelayConfig
} from '../../../../../../shared/third-party-relays/relay-types'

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
  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        <span>优先级：Bot / 工作区覆盖 &gt; 项目覆盖 &gt; 全局代理配置</span>
        <div className="flex items-center gap-2">
          {activeWorktreeId ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onOpenNew({ type: 'workspace', id: activeWorktreeId })}
            >
              <Layers className="mr-1 size-3.5" />
              覆盖当前工作区
            </Button>
          ) : null}
          <Button size="sm" onClick={() => onOpenNew(null)}>
            <Plus className="mr-1 size-3.5" />
            新建覆盖规则
          </Button>
        </div>
      </div>

      {config.overrides.length === 0 ? (
        <div className="rounded-md border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
          暂无 Bot、项目或工作区覆盖规则。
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
                  <Badge variant={isBot ? 'default' : 'outline'} className="text-[10px]">
                    {isBot ? 'Bot 专属' : ov.scopeType === 'workspace' ? '工作区' : '项目'}
                  </Badge>
                  <span className="truncate text-sm font-medium">{ov.scopeLabel}</span>
                  <Badge
                    variant={ov.mode === 'direct' ? 'destructive' : 'secondary'}
                    className="text-[10px]"
                  >
                    {modeBadge}
                  </Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  生效代理：{ov.agentId === '*' ? '全部代理 (*)' : getRelayAgentLabel(ov.agentId)}
                  {ov.fallbackModel ? ` · 兜底: ${ov.fallbackModel}` : ''}
                  {ov.modelOverride ? ` · 模型: ${ov.modelOverride}` : ''}
                  {ov.fallbackEffort ? ` · 推理: ${ov.fallbackEffort}` : ''}
                  {ov.fallbackFastMode === 'fast' ? ' · ⚡Fast' : ''}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={() => onOpenEdit(ov)}>
                  编辑
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8 text-destructive"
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
