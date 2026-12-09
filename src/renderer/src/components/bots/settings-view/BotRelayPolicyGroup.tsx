import { useAppStore } from '@/store'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import type { Bot } from '../../../../../shared/bot-types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { createDefaultThirdPartyRelayConfig } from '../../../../../shared/third-party-relays/relay-presets'
import type {
  ScopeRelayOverride,
  ThirdPartyRelayConfig
} from '../../../../../shared/third-party-relays/relay-types'
import { SettingsInsetGroup } from './BotSettingsRows'

type BotRelayMode = 'global' | 'direct' | 'official-fallback' | 'relay'

const MODE_LABELS: Record<BotRelayMode, string> = {
  global: '跟随全局设置',
  direct: '仅使用官方（强制直连）',
  'official-fallback': '官方优先 · 额度耗尽自动切中转',
  relay: '固定使用中转站'
}

function readCurrentBotOverride(
  config: ThirdPartyRelayConfig | undefined,
  scopeId: string,
  agentId: string
): ScopeRelayOverride | undefined {
  return config?.overrides.find(
    (o) =>
      o.enabled &&
      o.scopeType === 'workspace' &&
      o.scopeId === scopeId &&
      (o.agentId === agentId || o.agentId === '*')
  )
}

function resolveBotRelayMode(override: ScopeRelayOverride | undefined): BotRelayMode {
  if (!override) {
    return 'global'
  }
  if (override.mode === 'direct') {
    return 'direct'
  }
  return override.autoFallbackToRelay ? 'official-fallback' : 'relay'
}

export function BotRelayPolicyGroup({ bot }: { bot: Bot }): React.JSX.Element {
  const relayConfig = useAppStore((s) => s.settings?.thirdPartyRelays)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const config = relayConfig ?? createDefaultThirdPartyRelayConfig()
  const enabledProfiles = config.profiles.filter((p) => p.enabled)
  const scopeId = folderWorkspaceKey(bot.folderWorkspaceId)
  const currentOverride = readCurrentBotOverride(config, scopeId, bot.agent)
  const mode = resolveBotRelayMode(currentOverride)
  const supportsGatewayFallback = bot.agent !== 'dsh'

  const saveOverride = (
    nextMode: BotRelayMode,
    profileId?: string | null,
    modelOverride?: string
  ) => {
    const others = config.overrides.filter(
      (o) => !(o.scopeType === 'workspace' && o.scopeId === scopeId && o.agentId === bot.agent)
    )
    if (nextMode === 'global') {
      void updateSettings({ thirdPartyRelays: { ...config, overrides: others } })
      return
    }
    const chosenProfileId =
      profileId ??
      currentOverride?.fallbackProfileId ??
      currentOverride?.profileId ??
      enabledProfiles[0]?.id ??
      null
    const nextOverride: ScopeRelayOverride = {
      id: currentOverride?.id ?? `bot-${bot.id}`,
      scopeType: 'workspace',
      scopeId,
      scopeLabel: `Bot: ${bot.name}`,
      agentId: bot.agent,
      mode: nextMode === 'direct' ? 'direct' : 'relay',
      profileId: nextMode === 'direct' ? null : chosenProfileId,
      profileIds: nextMode === 'direct' || !chosenProfileId ? [] : [chosenProfileId],
      autoFallbackToRelay: nextMode === 'official-fallback',
      fallbackProfileId: nextMode === 'official-fallback' ? chosenProfileId : null,
      modelOverride: modelOverride ?? currentOverride?.modelOverride,
      envOverrides: currentOverride?.envOverrides ?? {},
      argsOverride: currentOverride?.argsOverride ?? [],
      enabled: true,
      updatedAt: Date.now()
    }
    void updateSettings({
      thirdPartyRelays: {
        ...config,
        masterEnabled: nextMode === 'direct' ? config.masterEnabled : true,
        overrides: [...others, nextOverride]
      }
    })
  }

  const activeProfileId =
    currentOverride?.fallbackProfileId ?? currentOverride?.profileId ?? enabledProfiles[0]?.id ?? ''

  return (
    <SettingsInsetGroup title="中转与额度兜底（仅当前 Bot）">
      <div className="space-y-2.5 px-3 py-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">线路策略</span>
          <Select value={mode} onValueChange={(val) => saveOverride(val as BotRelayMode)}>
            <SelectTrigger className="h-7 w-56 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="global">{MODE_LABELS.global}</SelectItem>
              <SelectItem value="direct">{MODE_LABELS.direct}</SelectItem>
              {supportsGatewayFallback ? (
                <SelectItem value="official-fallback">
                  {MODE_LABELS['official-fallback']}
                </SelectItem>
              ) : null}
              <SelectItem value="relay">{MODE_LABELS.relay}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {mode === 'official-fallback' || mode === 'relay' ? (
          enabledProfiles.length === 0 ? (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              尚未添加启用的中转站，请先在「设置 → AI 提供商账户 → 第三方 API 中转」中添加中转站。
            </p>
          ) : (
            <div className="space-y-2 border-t border-border/40 pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  {mode === 'official-fallback' ? '兜底中转站' : '指定中转站'}
                </span>
                <Select value={activeProfileId} onValueChange={(val) => saveOverride(mode, val)}>
                  <SelectTrigger className="h-7 w-56 text-xs">
                    <SelectValue placeholder="选择中转站" />
                  </SelectTrigger>
                  <SelectContent>
                    {enabledProfiles.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {mode === 'relay' ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">模型覆盖（可选）</span>
                  <Input
                    className="h-7 w-56 text-xs"
                    placeholder="留空则使用所选中转默认模型"
                    value={currentOverride?.modelOverride ?? ''}
                    onChange={(e) => saveOverride(mode, activeProfileId, e.target.value)}
                  />
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  仅此 Bot 优先消耗官方额度；遇到
                  429/限额无感切到所选中转同模型，恢复后自动切回官方。
                </p>
              )}
            </div>
          )
        ) : null}
      </div>
    </SettingsInsetGroup>
  )
}
