import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import { BotRelayProfileControls } from './BotRelayProfileControls'
import { SettingsInsetGroup } from './BotSettingsRows'
import { useTranslate } from '@/i18n/use-translate'

type BotRelayMode = 'global' | 'direct' | 'official-fallback' | 'relay'
const BOT_RELAY_MODES = ['global', 'direct', 'official-fallback', 'relay'] as const

const MODE_LABELS: Record<BotRelayMode, string> = {
  global: '跟随全局设置',
  direct: '沿用代理原配置（跳过内置中转）',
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

export function buildUpdatedBotRelayConfig(args: {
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
  const t = useTranslate()
  const relayConfig = useAppStoreKey('settings', (s) => s?.thirdPartyRelays)
  const updateSettings = useAppStore.getState().updateSettings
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
    }).then(() =>
      window.api?.thirdPartyRelays?.clearScopeSessionOverrides?.({
        workspaceId: scopeId,
        agentId: bot.agent
      })
    )
    if (
      bot.agent === 'codex' &&
      (mode === 'global' || mode === 'direct') &&
      (nextMode === 'relay' || nextMode === 'official-fallback')
    ) {
      toast.info(
        '已保存中转策略；新建对话或群聊线程将立即挂载中转，已有直连订阅会话需新开线程后生效。'
      )
    }
  }

  const refreshModels = () => {
    if (!activeProfile) {
      return
    }
    setFetchingModels(true)
    void autoFetchRelayProfileModels(activeProfile.id)
      .then((msg) => toast[msg ? 'success' : 'error'](msg ?? '未能拉取到模型列表'))
      .finally(() => setFetchingModels(false))
  }

  const statusBadgeText =
    mode === 'global' || mode === 'direct'
      ? MODE_LABELS[mode]
      : `${mode === 'official-fallback' ? '官方优先' : '固定中转'} · ${activeProfile?.name ?? '未选站'}`

  if (!supportsRelay) {
    return (
      <SettingsInsetGroup
        title={t(
          'auto.components.bots.settings.view.BotRelayPolicyGroup.4b842635ab',
          '中转与额度兜底（仅当前 Bot）'
        )}
      >
        <div className="space-y-2 px-3 py-2.5 text-xs">
          <p className="rounded border border-status-warning-border bg-status-warning-background px-2 py-1.5 text-[11px] text-status-warning-text ">
            {t(
              'auto.components.bots.settings.view.BotRelayPolicyGroup.82982cad22',
              '当前代理的启动方式不支持第三方 API 中转。'
            )}
          </p>
          {currentOverride ? (
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7"
                onClick={() => saveOverride('global')}
              >
                {t(
                  'auto.components.bots.settings.view.BotRelayPolicyGroup.7c8ed6bbb9',
                  '清除残留中转配置'
                )}
              </Button>
            </div>
          ) : null}
        </div>
      </SettingsInsetGroup>
    )
  }

  return (
    <SettingsInsetGroup
      title={t(
        'auto.components.bots.settings.view.BotRelayPolicyGroup.4b842635ab',
        '中转与额度兜底（仅当前 Bot）'
      )}
    >
      <div className="space-y-2.5 px-3 py-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-muted-foreground">
              {t('auto.components.bots.settings.view.BotRelayPolicyGroup.d208718033', '线路策略')}
            </span>
            <Badge variant={mode === 'global' ? 'outline' : 'secondary'}>{statusBadgeText}</Badge>
          </div>
          <Select
            value={mode}
            onValueChange={(val) => {
              const nextMode = BOT_RELAY_MODES.find((candidate) => candidate === val)
              if (nextMode) {
                saveOverride(nextMode)
              }
            }}
          >
            <SelectTrigger className="h-7 w-56">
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

        {bot.agent === 'antigravity' ? (
          <p className="rounded border border-status-warning-border bg-status-warning-background px-2 py-1.5 text-[11px] text-status-warning-text ">
            {t(
              'thirdPartyRelays.antigravityCliRelaySettings',
              'Antigravity CLI 可接 Gemini 协议中转。在 ~/.gemini/antigravity-cli/settings.json 设置 modelProvider: gemini 后，ORCA 会注入 GOOGLE_GEMINI_BASE_URL 和 GEMINI_API_KEY。桌面端 Antigravity 2.15.0+ 官方支持 Enterprise Gateway，需组织管理员配置 AGY_LLM_GATEWAY_* 或 admin_settings.json。这是 Google Cloud Gemini Enterprise 路由，与通用 Gemini API Key 中转不同。ORCA 当前仅为 Antigravity CLI 注入固定中转，不支持官方额度自动兜底。'
            )}
          </p>
        ) : null}

        {(mode === 'official-fallback' || mode === 'relay') && sortedProfiles.length === 0 ? (
          <p className="text-[11px] text-status-warning-text ">
            {t(
              'auto.components.bots.settings.view.BotRelayPolicyGroup.204e79aeb1',
              '尚未添加启用的中转站，请先在「设置 → AI 提供商账户 → 第三方 API 中转」中添加中转站。'
            )}
          </p>
        ) : null}

        <BotRelayProfileControls
          agentId={bot.agent}
          mode={mode}
          sortedProfiles={sortedProfiles}
          secretsMeta={secretsMeta}
          activeProfileId={activeProfileId}
          activeProfile={activeProfile}
          activeModels={activeModels}
          currentOverride={currentOverride}
          fetchingModels={fetchingModels}
          onSaveOverride={saveOverride}
          onRefreshModels={refreshModels}
        />

        {warnings.map((w) => (
          <p
            key={w.message}
            className={`rounded px-2 py-1 text-[11px] ${
              w.level === 'warning'
                ? 'border border-status-warning-border bg-status-warning-background text-status-warning-text '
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
