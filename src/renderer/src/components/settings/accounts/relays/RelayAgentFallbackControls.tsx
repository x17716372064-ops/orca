import { useEffect, useState } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import { Input } from '../../../ui/input'
import { Switch } from '../../../ui/switch'
import {
  getRelayFoolproofWarnings,
  isProtocolCompatibleForAgent,
  sortProfilesByCompatibility
} from '../../../../../../shared/third-party-relays/relay-foolproof'
import type {
  AgentRelayBinding,
  RelayProfile,
  RelaySecretMeta
} from '../../../../../../shared/third-party-relays/relay-types'
import { RelayOptionPills } from './RelayOptionPills'
import { useTranslate } from '@/i18n/use-translate'

const AUTO_FIRST_VALUE = '__auto_first__'
const AUTO_MATCH_MODEL_VALUE = '__auto_match__'

export function RelayAgentFallbackControls({
  agentId,
  binding,
  selectedProfiles,
  onUpdateBinding
}: {
  agentId: string
  binding: AgentRelayBinding
  selectedProfiles: readonly RelayProfile[]
  onUpdateBinding: (agentId: string, patch: Partial<AgentRelayBinding>) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const enabledProfiles = sortProfilesByCompatibility(
    agentId,
    selectedProfiles.filter((p) => p.enabled)
  )
  const profileIdsKey = enabledProfiles.map((p) => p.id).join(',')
  const [secretsMeta, setSecretsMeta] = useState<Record<string, RelaySecretMeta>>({})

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

  const isFallbackOn = Boolean(binding.autoFallbackToRelay)
  const activeProfile =
    enabledProfiles.find((p) => p.id === binding.fallbackProfileId) ?? enabledProfiles[0] ?? null
  const activeModels = activeProfile?.cachedModels ?? []
  const warnings = isFallbackOn
    ? getRelayFoolproofWarnings({
        agentId,
        mode: 'official-fallback',
        profile: activeProfile,
        hasKey: activeProfile ? secretsMeta[activeProfile.id]?.hasKey : undefined,
        fallbackModel: binding.fallbackModel
      })
    : []

  return (
    <div className="space-y-1.5 rounded-md border border-border/50 bg-background/50 px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-foreground">
            {t(
              'auto.components.settings.accounts.relays.RelayAgentFallbackControls.e97a9c7601',
              '官方优先 · 额度耗尽自动切中转'
            )}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {t(
              'auto.components.settings.accounts.relays.RelayAgentFallbackControls.fa2411959c',
              '开启后默认先消耗官方额度，遇 429/限额自动切中转续跑，恢复后自动切回官方；可随时关闭。'
            )}
          </div>
        </div>
        <Switch
          checked={isFallbackOn}
          onCheckedChange={(checked) => {
            void onUpdateBinding(agentId, {
              autoFallbackToRelay: checked,
              ...(checked && !binding.enabled && enabledProfiles.length > 0
                ? { enabled: true }
                : {})
            })
          }}
        />
      </div>

      {isFallbackOn ? (
        enabledProfiles.length === 0 ? (
          <p className="text-[11px] text-status-warning-text ">
            {t(
              'auto.components.settings.accounts.relays.RelayAgentFallbackControls.f5215a98e8',
              '请先在上方至少勾选一个已启用的中转站作为兜底备用通道。'
            )}
          </p>
        ) : (
          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                {t(
                  'auto.components.settings.accounts.relays.RelayAgentFallbackControls.18f3c1801b',
                  '优先兜底中转站'
                )}
              </span>
              <Select
                value={binding.fallbackProfileId ?? AUTO_FIRST_VALUE}
                onValueChange={(value) => {
                  const nextId = value === AUTO_FIRST_VALUE ? null : value
                  const nextProfile = nextId
                    ? enabledProfiles.find((p) => p.id === nextId)
                    : enabledProfiles[0]
                  const nextModels = nextProfile?.cachedModels ?? []
                  const keepModel =
                    binding.fallbackModel && nextModels.includes(binding.fallbackModel)
                      ? binding.fallbackModel
                      : null
                  void onUpdateBinding(agentId, {
                    fallbackProfileId: nextId,
                    fallbackModel: keepModel
                  })
                }}
              >
                <SelectTrigger className="h-7 w-52">
                  <SelectValue
                    placeholder={t(
                      'auto.components.settings.accounts.relays.RelayAgentFallbackControls.ffe3c4c7e2',
                      '默认取首个已选中转站'
                    )}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO_FIRST_VALUE}>
                    {t(
                      'auto.components.settings.accounts.relays.RelayAgentFallbackControls.cf3335c716',
                      '默认（首个已选中转站）'
                    )}
                  </SelectItem>
                  {enabledProfiles.map((p) => {
                    const compatible = isProtocolCompatibleForAgent(agentId, p.protocol)
                    const missingKey = secretsMeta[p.id]?.hasKey === false
                    return (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                        {!compatible
                          ? t(
                              'auto.components.settings.accounts.relays.RelayAgentFallbackControls.ff6509fdaa',
                              '⚠协议不匹配'
                            )
                          : ''}
                        {missingKey
                          ? t(
                              'auto.components.settings.accounts.relays.RelayAgentFallbackControls.b4c2e957a2',
                              '(未填密钥)'
                            )
                          : ''}
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                {t(
                  'auto.components.settings.accounts.relays.RelayAgentFallbackControls.03c6c51953',
                  '兜底模型'
                )}
              </span>
              {activeModels.length > 0 ? (
                <Select
                  value={
                    binding.fallbackModel && activeModels.includes(binding.fallbackModel)
                      ? binding.fallbackModel
                      : AUTO_MATCH_MODEL_VALUE
                  }
                  onValueChange={(val) => {
                    void onUpdateBinding(agentId, {
                      fallbackModel: val === AUTO_MATCH_MODEL_VALUE ? null : val
                    })
                  }}
                >
                  <SelectTrigger className="h-7 w-52">
                    <SelectValue
                      placeholder={t(
                        'auto.components.settings.accounts.relays.RelayAgentFallbackControls.2b97749b0e',
                        '自动匹配同官方模型'
                      )}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO_MATCH_MODEL_VALUE}>
                      {t(
                        'auto.components.settings.accounts.relays.RelayAgentFallbackControls.d3bd23273c',
                        '自动匹配同官方模型（默认）'
                      )}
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
                  className="h-7 w-52"
                  placeholder={t(
                    'auto.components.settings.accounts.relays.RelayAgentFallbackControls.baa15a5000',
                    '留空则自动匹配同名模型'
                  )}
                  value={binding.fallbackModel ?? ''}
                  onChange={(e) => {
                    void onUpdateBinding(agentId, {
                      fallbackModel: e.target.value.trim() || null
                    })
                  }}
                />
              )}
            </div>

            <RelayOptionPills
              effort={binding.fallbackEffort}
              fastMode={binding.fallbackFastMode}
              onChangeEffort={(nextEffort) =>
                void onUpdateBinding(agentId, { fallbackEffort: nextEffort })
              }
              onChangeFastMode={(nextFast) =>
                void onUpdateBinding(agentId, { fallbackFastMode: nextFast })
              }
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
        )
      ) : null}
    </div>
  )
}
