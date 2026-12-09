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

const AUTO_MATCH_MODEL_VALUE = '__auto_match__'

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

function buildUpdatedBotRelayConfig(args: {
  config: ThirdPartyRelayConfig
  bot: Bot
  scopeId: string
  currentOverride: ScopeRelayOverride | undefined
  defaultProfileId: string | null
  nextMode: BotRelayMode
  patch?: { profileId?: string | null; modelOverride?: string; fallbackModel?: string | null }
}): ThirdPartyRelayConfig {
  const { config, bot, scopeId, currentOverride, defaultProfileId, nextMode, patch } = args
  const others = config.overrides.filter(
    (o) => !(o.scopeType === 'workspace' && o.scopeId === scopeId && o.agentId === bot.agent)
  )
  if (nextMode === 'global') {
    return { ...config, overrides: others }
  }
  const chosenProfileId =
    patch?.profileId !== undefined
      ? patch.profileId
      : (currentOverride?.fallbackProfileId ?? currentOverride?.profileId ?? defaultProfileId)
  const nextFallbackModel =
    patch?.fallbackModel !== undefined
      ? patch.fallbackModel
      : (currentOverride?.fallbackModel ?? null)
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
    fallbackModel: nextMode === 'official-fallback' ? nextFallbackModel : null,
    modelOverride:
      patch?.modelOverride !== undefined ? patch.modelOverride : currentOverride?.modelOverride,
    envOverrides: currentOverride?.envOverrides ?? {},
    argsOverride: currentOverride?.argsOverride ?? [],
    enabled: true,
    updatedAt: Date.now()
  }
  return {
    ...config,
    masterEnabled: nextMode === 'direct' ? config.masterEnabled : true,
    overrides: [...others, nextOverride]
  }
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

  const activeProfileId =
    currentOverride?.fallbackProfileId ?? currentOverride?.profileId ?? enabledProfiles[0]?.id ?? ''
  const activeProfile = enabledProfiles.find((p) => p.id === activeProfileId) ?? null
  const activeModels = activeProfile?.cachedModels ?? []

  const saveOverride = (
    nextMode: BotRelayMode,
    patch?: { profileId?: string | null; modelOverride?: string; fallbackModel?: string | null }
  ) => {
    void updateSettings({
      thirdPartyRelays: buildUpdatedBotRelayConfig({
        config,
        bot,
        scopeId,
        currentOverride,
        defaultProfileId: enabledProfiles[0]?.id ?? null,
        nextMode,
        patch
      })
    })
  }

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
                <Select
                  value={activeProfileId}
                  onValueChange={(nextProfileId) => {
                    const nextModels =
                      enabledProfiles.find((p) => p.id === nextProfileId)?.cachedModels ?? []
                    const keepFallback =
                      currentOverride?.fallbackModel &&
                      nextModels.includes(currentOverride.fallbackModel)
                        ? currentOverride.fallbackModel
                        : null
                    saveOverride(mode, { profileId: nextProfileId, fallbackModel: keepFallback })
                  }}
                >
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
              {mode === 'official-fallback' ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">兜底模型</span>
                    {activeModels.length > 0 ? (
                      <Select
                        value={
                          currentOverride?.fallbackModel &&
                          activeModels.includes(currentOverride.fallbackModel)
                            ? currentOverride.fallbackModel
                            : AUTO_MATCH_MODEL_VALUE
                        }
                        onValueChange={(val) =>
                          saveOverride(mode, {
                            fallbackModel: val === AUTO_MATCH_MODEL_VALUE ? null : val
                          })
                        }
                      >
                        <SelectTrigger className="h-7 w-56 text-xs">
                          <SelectValue placeholder="自动匹配同官方模型" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={AUTO_MATCH_MODEL_VALUE}>
                            自动匹配同官方模型（默认）
                          </SelectItem>
                          {activeModels.map((m) => (
                            <SelectItem key={m} value={m}>
                              {m}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Input
                        className="h-7 w-56 text-xs"
                        placeholder="留空则自动匹配同名模型"
                        value={currentOverride?.fallbackModel ?? ''}
                        onChange={(e) =>
                          saveOverride(mode, {
                            fallbackModel: e.target.value.trim() || null
                          })
                        }
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    仅此 Bot 优先消耗官方额度；遇到
                    429/限额无感切到所选兜底模型，恢复后自动切回官方。
                  </p>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">模型覆盖（可选）</span>
                  <Input
                    className="h-7 w-56 text-xs"
                    placeholder="留空则使用所选中转默认模型"
                    value={currentOverride?.modelOverride ?? ''}
                    onChange={(e) =>
                      saveOverride(mode, {
                        profileId: activeProfileId,
                        modelOverride: e.target.value
                      })
                    }
                  />
                </div>
              )}
            </div>
          )
        ) : null}
      </div>
    </SettingsInsetGroup>
  )
}
