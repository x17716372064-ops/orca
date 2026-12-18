import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { isProtocolCompatibleForAgent } from '../../../../../shared/third-party-relays/relay-foolproof'
import type {
  RelayEffortLevel,
  RelayFastMode,
  RelayProfile,
  RelaySecretMeta,
  ScopeRelayOverride
} from '../../../../../shared/third-party-relays/relay-types'
import { RelayOptionPills } from '../../settings/accounts/relays/RelayOptionPills'
import { translate } from '@/i18n/i18n'

const AUTO_MATCH_MODEL_VALUE = '__auto_match__'
type BotRelayMode = 'global' | 'direct' | 'official-fallback' | 'relay'
type OverridePatch = {
  profileId?: string | null
  modelOverride?: string
  fallbackModel?: string | null
  fallbackEffort?: RelayEffortLevel | null
  fallbackFastMode?: RelayFastMode | null
}

export function BotRelayProfileControls({
  agentId,
  mode,
  sortedProfiles,
  secretsMeta,
  activeProfileId,
  activeProfile,
  activeModels,
  currentOverride,
  fetchingModels,
  onSaveOverride,
  onRefreshModels
}: {
  agentId: string
  mode: BotRelayMode
  sortedProfiles: RelayProfile[]
  secretsMeta: Record<string, RelaySecretMeta>
  activeProfileId: string
  activeProfile: RelayProfile | null
  activeModels: string[]
  currentOverride: ScopeRelayOverride | undefined
  fetchingModels: boolean
  onSaveOverride: (mode: BotRelayMode, patch?: OverridePatch) => void
  onRefreshModels: () => void
}): React.JSX.Element | null {
  return (
    <>
      {(mode === 'official-fallback' || mode === 'relay') && sortedProfiles.length > 0 ? (
        <div className="space-y-2 border-t border-border/40 pt-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">
              {mode === 'official-fallback'
                ? translate(
                    'auto.components.bots.settings.view.BotRelayPolicyGroup.55b3794c52',
                    '兜底中转站'
                  )
                : translate(
                    'auto.components.bots.settings.view.BotRelayPolicyGroup.3d84130912',
                    '指定中转站'
                  )}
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
                const keepOverride =
                  currentOverride?.modelOverride &&
                  nextModels.includes(currentOverride.modelOverride)
                    ? currentOverride.modelOverride
                    : undefined
                onSaveOverride(mode, {
                  profileId: nextProfileId,
                  fallbackModel: keepFallback,
                  modelOverride: keepOverride
                })
              }}
            >
              <SelectTrigger className="h-7 w-56">
                <SelectValue
                  placeholder={translate(
                    'auto.components.bots.settings.view.BotRelayPolicyGroup.e5e98db172',
                    '选择中转站'
                  )}
                />
              </SelectTrigger>
              <SelectContent>
                {sortedProfiles.map((p) => {
                  const compatible = isProtocolCompatibleForAgent(agentId, p.protocol)
                  const missingKey = secretsMeta[p.id]?.hasKey === false
                  return (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                      {!compatible
                        ? translate(
                            'auto.components.bots.settings.view.BotRelayPolicyGroup.61d807495c',
                            '⚠协议不匹配'
                          )
                        : ''}
                      {missingKey
                        ? translate(
                            'auto.components.bots.settings.view.BotRelayPolicyGroup.6bcb749754',
                            '(未填密钥)'
                          )
                        : ''}
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>

          {(() => {
            const isFallback = mode === 'official-fallback'
            const currentModel = isFallback
              ? (currentOverride?.fallbackModel ?? '')
              : (currentOverride?.modelOverride ?? '')
            const selectOptions =
              currentModel && !activeModels.includes(currentModel)
                ? [currentModel, ...activeModels]
                : activeModels
            const saveModel = (nextModel: string | null) => {
              if (isFallback) {
                onSaveOverride(mode, { fallbackModel: nextModel })
              } else {
                onSaveOverride(mode, {
                  profileId: activeProfileId,
                  modelOverride: nextModel ?? undefined
                })
              }
            }
            return (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  {isFallback
                    ? translate(
                        'auto.components.bots.settings.view.BotRelayPolicyGroup.45cbdfcb40',
                        '兜底模型'
                      )
                    : translate(
                        'auto.components.bots.settings.view.BotRelayPolicyGroup.87ad1003bb',
                        '模型覆盖（可选）'
                      )}
                </span>
                <div className="flex w-56 items-center gap-1">
                  {selectOptions.length > 0 ? (
                    <Select
                      value={currentModel || AUTO_MATCH_MODEL_VALUE}
                      onValueChange={(val) =>
                        saveModel(val === AUTO_MATCH_MODEL_VALUE ? null : val)
                      }
                    >
                      <SelectTrigger className="h-7 flex-1">
                        <SelectValue
                          placeholder={
                            isFallback
                              ? translate(
                                  'auto.components.bots.settings.view.BotRelayPolicyGroup.5ee11813d9',
                                  '自动匹配同官方模型'
                                )
                              : translate(
                                  'auto.components.bots.settings.view.BotRelayPolicyGroup.946090de54',
                                  '留空则使用所选中转默认模型'
                                )
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={AUTO_MATCH_MODEL_VALUE}>
                          {isFallback
                            ? translate(
                                'auto.components.bots.settings.view.BotRelayPolicyGroup.1b1321ee76',
                                '自动匹配同官方模型（默认）'
                              )
                            : '使用所选中转默认模型'}
                        </SelectItem>
                        {selectOptions.map((m) => (
                          <SelectItem key={m} value={m}>
                            {m}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      className="h-7 flex-1"
                      placeholder={
                        isFallback
                          ? translate(
                              'auto.components.bots.settings.view.BotRelayPolicyGroup.f8ad420b4b',
                              '点击右侧刷新或手填'
                            )
                          : '点击右侧刷新获取模型，或手填'
                      }
                      value={currentModel}
                      onChange={(e) => saveModel(e.target.value.trim() || null)}
                    />
                  )}
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    disabled={fetchingModels || !activeProfile}
                    title={translate(
                      'auto.components.bots.settings.view.BotRelayPolicyGroup.49b7a79320',
                      '刷新该中转站模型列表'
                    )}
                    onClick={onRefreshModels}
                  >
                    <RefreshCw className={`size-3 ${fetchingModels ? 'animate-spin' : ''}`} />
                  </Button>
                </div>
              </div>
            )
          })()}

          <RelayOptionPills
            effort={currentOverride?.fallbackEffort}
            fastMode={currentOverride?.fallbackFastMode}
            onChangeEffort={(nextEffort) => onSaveOverride(mode, { fallbackEffort: nextEffort })}
            onChangeFastMode={(nextFast) => onSaveOverride(mode, { fallbackFastMode: nextFast })}
          />
        </div>
      ) : null}
    </>
  )
}
