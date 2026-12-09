import { useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import type { Bot } from '../../../../../shared/bot-types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import {
  getRelayFoolproofWarnings,
  isProtocolCompatibleForAgent,
  isRelayAutoFallbackSupported,
  isThirdPartyRelaySupported,
  sortProfilesByCompatibility
} from '../../../../../shared/third-party-relays/relay-foolproof'
import { createDefaultThirdPartyRelayConfig } from '../../../../../shared/third-party-relays/relay-presets'
import type {
  RelayEffortLevel,
  RelayFastMode,
  RelaySecretMeta,
  ScopeRelayOverride,
  ThirdPartyRelayConfig
} from '../../../../../shared/third-party-relays/relay-types'
import { autoFetchRelayProfileModels } from '../../settings/accounts/relays/apply-relay-model-catalog'
import { RelayOptionPills } from '../../settings/accounts/relays/RelayOptionPills'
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

type OverridePatch = {
  profileId?: string | null
  modelOverride?: string
  fallbackModel?: string | null
  fallbackEffort?: RelayEffortLevel | null
  fallbackFastMode?: RelayFastMode | null
}

function buildUpdatedBotRelayConfig(args: {
  config: ThirdPartyRelayConfig
  bot: Bot
  scopeId: string
  currentOverride: ScopeRelayOverride | undefined
  defaultProfileId: string | null
  nextMode: BotRelayMode
  patch?: OverridePatch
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
    fallbackModel:
      nextMode === 'official-fallback'
        ? patch?.fallbackModel !== undefined
          ? patch.fallbackModel
          : (currentOverride?.fallbackModel ?? null)
        : null,
    fallbackEffort:
      nextMode === 'direct'
        ? null
        : patch?.fallbackEffort !== undefined
          ? patch.fallbackEffort
          : (currentOverride?.fallbackEffort ?? null),
    fallbackFastMode:
      nextMode === 'direct'
        ? null
        : patch?.fallbackFastMode !== undefined
          ? patch.fallbackFastMode
          : (currentOverride?.fallbackFastMode ?? null),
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
  const sortedProfiles = useMemo(
    () =>
      sortProfilesByCompatibility(
        bot.agent,
        config.profiles.filter((p) => p.enabled)
      ),
    [bot.agent, config.profiles]
  )
  const profileIdsKey = sortedProfiles.map((p) => p.id).join(',')
  const [secretsMeta, setSecretsMeta] = useState<Record<string, RelaySecretMeta>>({})
  const [fetchingModels, setFetchingModels] = useState(false)

  useEffect(() => {
    const ids = profileIdsKey ? profileIdsKey.split(',') : []
    const api = window.api?.thirdPartyRelays
    if (ids.length === 0 || !api?.getSecretsMeta) {
      return
    }
    let cancelled = false
    void api.getSecretsMeta(ids).then((meta) => {
      if (!cancelled) {
        setSecretsMeta(meta)
      }
    })
    return () => {
      cancelled = true
    }
  }, [profileIdsKey])

  const scopeId = folderWorkspaceKey(bot.folderWorkspaceId)
  const currentOverride = readCurrentBotOverride(config, scopeId, bot.agent)
  const mode = resolveBotRelayMode(currentOverride)
  const supportsRelay = isThirdPartyRelaySupported(bot.agent)
  const supportsGatewayFallback = isRelayAutoFallbackSupported(bot.agent)

  const activeProfileId =
    currentOverride?.fallbackProfileId ?? currentOverride?.profileId ?? sortedProfiles[0]?.id ?? ''
  const activeProfile = sortedProfiles.find((p) => p.id === activeProfileId) ?? null
  const activeModels = activeProfile?.cachedModels ?? []
  const warnings = getRelayFoolproofWarnings({
    agentId: bot.agent,
    mode,
    profile: activeProfile,
    hasKey: activeProfile ? secretsMeta[activeProfile.id]?.hasKey : undefined,
    fallbackModel: currentOverride?.fallbackModel
  })

  const saveOverride = (nextMode: BotRelayMode, patch?: OverridePatch) => {
    void updateSettings({
      thirdPartyRelays: buildUpdatedBotRelayConfig({
        config,
        bot,
        scopeId,
        currentOverride,
        defaultProfileId: sortedProfiles[0]?.id ?? null,
        nextMode,
        patch
      })
    })
  }

  const refreshModels = () => {
    if (!activeProfile) {
      return
    }
    setFetchingModels(true)
    void autoFetchRelayProfileModels(activeProfile.id, (nextCfg) =>
      updateSettings({ thirdPartyRelays: nextCfg })
    )
      .then((msg) => toast[msg ? 'success' : 'error'](msg ?? '未能拉取到模型列表'))
      .finally(() => setFetchingModels(false))
  }

  const statusBadgeText =
    mode === 'global'
      ? '跟随全局'
      : mode === 'direct'
        ? '仅直连官方'
        : mode === 'official-fallback'
          ? `官方优先 · ${activeProfile?.name ?? '未选站'}`
          : `固定中转 · ${activeProfile?.name ?? '未选站'}`

  if (!supportsRelay) {
    return (
      <SettingsInsetGroup title="中转与额度兜底（仅当前 Bot）">
        <div className="space-y-2 px-3 py-2.5 text-xs">
          <p className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
            Antigravity 智能体使用 Google 专有官方通道，无法切至第三方 Anthropic/OpenAI
            中转。如需官方额度耗尽自动切中转，请使用 Claude / Codex / Gemini / DeepSeek
            等标准智能体；Antigravity 多账号可在账户设置中开启自动切号。
          </p>
          {currentOverride ? (
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => saveOverride('global')}
              >
                清除残留中转配置
              </Button>
            </div>
          ) : null}
        </div>
      </SettingsInsetGroup>
    )
  }

  return (
    <SettingsInsetGroup title="中转与额度兜底（仅当前 Bot）">
      <div className="space-y-2.5 px-3 py-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-muted-foreground">线路策略</span>
            <Badge
              variant={mode === 'global' ? 'outline' : 'secondary'}
              className="max-w-36 truncate text-[10px]"
            >
              {statusBadgeText}
            </Badge>
          </div>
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

        {(mode === 'official-fallback' || mode === 'relay') && sortedProfiles.length === 0 ? (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">
            尚未添加启用的中转站，请先在「设置 → AI 提供商账户 → 第三方 API 中转」中添加中转站。
          </p>
        ) : null}

        {(mode === 'official-fallback' || mode === 'relay') && sortedProfiles.length > 0 ? (
          <div className="space-y-2 border-t border-border/40 pt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">
                {mode === 'official-fallback' ? '兜底中转站' : '指定中转站'}
              </span>
              <Select
                value={activeProfileId}
                onValueChange={(nextProfileId) => {
                  const nextModels =
                    sortedProfiles.find((p) => p.id === nextProfileId)?.cachedModels ?? []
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
                  {sortedProfiles.map((p) => {
                    const compatible = isProtocolCompatibleForAgent(bot.agent, p.protocol)
                    const missingKey = secretsMeta[p.id]?.hasKey === false
                    return (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                        {!compatible ? ' ⚠协议不匹配' : ''}
                        {missingKey ? ' (未填密钥)' : ''}
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
            </div>

            {mode === 'official-fallback' ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">兜底模型</span>
                <div className="flex w-56 items-center gap-1">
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
                      <SelectTrigger className="h-7 flex-1 text-xs">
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
                      className="h-7 flex-1 text-xs"
                      placeholder="留空自动匹配"
                      value={currentOverride?.fallbackModel ?? ''}
                      onChange={(e) =>
                        saveOverride(mode, { fallbackModel: e.target.value.trim() || null })
                      }
                    />
                  )}
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    disabled={fetchingModels || !activeProfile}
                    title="刷新该中转站模型列表"
                    onClick={refreshModels}
                  >
                    <RefreshCw className={`size-3 ${fetchingModels ? 'animate-spin' : ''}`} />
                  </Button>
                </div>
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

            <RelayOptionPills
              effort={currentOverride?.fallbackEffort}
              fastMode={currentOverride?.fallbackFastMode}
              onChangeEffort={(nextEffort) => saveOverride(mode, { fallbackEffort: nextEffort })}
              onChangeFastMode={(nextFast) => saveOverride(mode, { fallbackFastMode: nextFast })}
            />
          </div>
        ) : null}

        {warnings.map((w) => (
          <p
            key={w.message}
            className={`rounded px-2 py-1 text-[11px] ${
              w.level === 'warning'
                ? 'border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'bg-muted/50 text-muted-foreground'
            }`}
          >
            {w.message}
          </p>
        ))}
      </div>
    </SettingsInsetGroup>
  )
}
