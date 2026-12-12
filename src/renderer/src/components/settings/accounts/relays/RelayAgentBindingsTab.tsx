import { useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '../../../ui/badge'
import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import { Switch } from '../../../ui/switch'
import { Textarea } from '../../../ui/textarea'
import {
  formatRelayEnvText,
  getBindingProfileIds,
  parseRelayEnvText
} from '../../../../../../shared/third-party-relays/relay-env-builder'
import { autoFetchRelayProfileModels } from './apply-relay-model-catalog'
import { RelayAgentFallbackControls } from './RelayAgentFallbackControls'
import {
  isRelayAutoFallbackSupported,
  isThirdPartyRelaySupported
} from '../../../../../../shared/third-party-relays/relay-foolproof'
import {
  getRelayAgentLabel,
  RELAY_PROTOCOL_PRESETS
} from '../../../../../../shared/third-party-relays/relay-presets'
import type {
  AgentRelayBinding,
  ThirdPartyRelayConfig
} from '../../../../../../shared/third-party-relays/relay-types'
import { useTranslate } from '@/i18n/use-translate'

const NONE_VALUE = '__none__'

export function RelayAgentBindingsTab({
  config,
  agentIds,
  onUpdateBinding,
  onAddCustomAgent,
  onSaveConfig
}: {
  config: ThirdPartyRelayConfig
  agentIds: readonly string[]
  onUpdateBinding: (agentId: string, patch: Partial<AgentRelayBinding>) => Promise<void>
  onAddCustomAgent: (agentId: string) => Promise<void>
  onSaveConfig?: (
    change: (current: ThirdPartyRelayConfig) => ThirdPartyRelayConfig | null
  ) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const [customAgentInput, setCustomAgentInput] = useState('')
  const [expandedAgentId, setExpandedAgentId] = useState<string | null>(null)
  const [agentEnvDrafts, setAgentEnvDrafts] = useState<Record<string, string>>({})

  return (
    <div className="mt-4 space-y-3">
      {config.profiles.length === 0 ? (
        <div className="rounded-md border border-dashed px-4 py-3 text-xs text-muted-foreground">
          {t(
            'auto.components.settings.accounts.relays.RelayAgentBindingsTab.bbd1c1d38c',
            '暂无中转站配置。请先点击右上角「添加中转站」或切换到「中转站管理」添加一个站点，再为各个代理绑定。'
          )}
        </div>
      ) : null}

      {agentIds.map((agentId) => {
        const binding: AgentRelayBinding = config.bindings[agentId] ?? {
          agentId,
          enabled: false,
          profileId: null,
          envOverrides: {},
          argsOverride: []
        }
        const selectedIds = getBindingProfileIds(binding)
        const selectedProfiles = config.profiles.filter((p) => selectedIds.includes(p.id))
        const boundProfile = selectedProfiles[0] ?? null
        const allCachedModels = Array.from(
          new Set(selectedProfiles.flatMap((p) => p.cachedModels ?? []))
        )
        const isExpanded = expandedAgentId === agentId
        const envDraft = agentEnvDrafts[agentId] ?? formatRelayEnvText(binding.envOverrides)

        return (
          <div key={agentId} className="rounded-lg border bg-card/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="text-sm font-medium">{getRelayAgentLabel(agentId)}</span>
                <span className="text-xs text-muted-foreground">({agentId})</span>
                {binding.enabled &&
                binding.autoFallbackToRelay &&
                isRelayAutoFallbackSupported(agentId) ? (
                  <Badge variant="default">
                    {t(
                      'auto.components.settings.accounts.relays.RelayAgentBindingsTab.8738e0fe32',
                      '官方优先兜底'
                    )}
                  </Badge>
                ) : binding.enabled && binding.coexistWithOfficial ? (
                  <Badge variant="secondary">
                    {t(
                      'auto.components.settings.accounts.relays.RelayAgentBindingsTab.c47565b88e',
                      '共存模式'
                    )}
                  </Badge>
                ) : null}
                {binding.enabled && selectedProfiles.some((p) => p.enabled) ? (
                  selectedProfiles
                    .filter((p) => p.enabled)
                    .map((p) => (
                      <Badge key={p.id} variant="secondary">
                        {p.name}
                      </Badge>
                    ))
                ) : (
                  <Badge variant="outline">
                    {t(
                      'auto.components.settings.accounts.relays.RelayAgentBindingsTab.f5f4694494',
                      '未启用全局绑定'
                    )}
                  </Badge>
                )}
              </div>
              <Switch
                checked={binding.enabled}
                onCheckedChange={(checked) => {
                  void onUpdateBinding(agentId, { enabled: checked })
                }}
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {config.profiles.map((p) => {
                  const checked = selectedIds.includes(p.id)
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        const nextIds = checked
                          ? selectedIds.filter((id) => id !== p.id)
                          : [...selectedIds, p.id]
                        void onUpdateBinding(agentId, {
                          profileIds: nextIds,
                          profileId: nextIds[0] ?? null,
                          enabled: nextIds.length > 0
                        })
                        if (
                          !checked &&
                          (!p.cachedModels || p.cachedModels.length === 0) &&
                          onSaveConfig
                        ) {
                          void autoFetchRelayProfileModels(p.id, onSaveConfig).then((msg) => {
                            if (msg) {
                              toast.success(msg)
                            }
                          })
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors ${
                        checked
                          ? 'border-primary bg-primary/10 font-medium text-foreground'
                          : 'border-border/60 bg-background/60 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span>{checked ? '✓' : '+'}</span>
                      <span>{p.name}</span>
                      <span className="text-[10px] opacity-70">
                        ({RELAY_PROTOCOL_PRESETS[p.protocol].label})
                      </span>
                    </button>
                  )
                })}
              </div>

              {allCachedModels.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Select
                    value={
                      binding.modelOverride && allCachedModels.includes(binding.modelOverride)
                        ? binding.modelOverride
                        : NONE_VALUE
                    }
                    onValueChange={(value) => {
                      void onUpdateBinding(agentId, {
                        modelOverride: value === NONE_VALUE ? undefined : value
                      })
                    }}
                  >
                    <SelectTrigger className="h-8">
                      <SelectValue
                        placeholder={t(
                          'auto.components.settings.accounts.relays.RelayAgentBindingsTab.64e3e9387d',
                          '从缓存模型快捷选择...'
                        )}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE}>
                        {boundProfile?.defaultModel
                          ? t(
                              'auto.components.settings.accounts.relays.RelayAgentBindingsTab.b4014f7388',
                              '跟随默认 ({{value0}})',
                              { value0: boundProfile.defaultModel }
                            )
                          : t(
                              'auto.components.settings.accounts.relays.RelayAgentBindingsTab.5147b10c28',
                              '使用默认模型'
                            )}
                      </SelectItem>
                      {allCachedModels.map((m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    className="h-8"
                    value={binding.modelOverride ?? ''}
                    placeholder={t(
                      'auto.components.settings.accounts.relays.RelayAgentBindingsTab.3e84c28f07',
                      '或手动输入默认模型 ID...'
                    )}
                    onChange={(e) => {
                      void onUpdateBinding(agentId, {
                        modelOverride: e.target.value.trim() || undefined
                      })
                    }}
                  />
                </div>
              ) : (
                <Input
                  className="h-8"
                  value={binding.modelOverride ?? ''}
                  placeholder={
                    boundProfile?.defaultModel ||
                    t(
                      'auto.components.settings.accounts.relays.RelayAgentBindingsTab.c79202f979',
                      '默认模型覆盖（可选）'
                    )
                  }
                  onChange={(e) => {
                    void onUpdateBinding(agentId, {
                      modelOverride: e.target.value.trim() || undefined
                    })
                  }}
                />
              )}
              {binding.coexistWithOfficial && selectedIds.length === 0 ? (
                <p className="text-[11px] text-status-warning">
                  {t(
                    'auto.components.settings.accounts.relays.RelayAgentBindingsTab.1bb42c94cf',
                    '已开启共存模式，请至少勾选上方一个中转站，否则模型列表中不会出现中转模型。'
                  )}
                </p>
              ) : null}
            </div>

            {agentId === 'antigravity' ? (
              <p className="rounded border border-status-warning-border bg-status-warning-background px-2.5 py-1.5 text-[11px] text-status-warning-text ">
                {t(
                  'thirdPartyRelays.antigravityCliRelaySettings',
                  'Antigravity CLI 可接 Gemini 协议中转。在 ~/.gemini/antigravity-cli/settings.json 设置 modelProvider: gemini 后，ORCA 会注入 GOOGLE_GEMINI_BASE_URL 和 GEMINI_API_KEY。桌面端 Antigravity 2.15.0+ 官方支持 Enterprise Gateway，需组织管理员配置 AGY_LLM_GATEWAY_* 或 admin_settings.json。这是 Google Cloud Gemini Enterprise 路由，与通用 Gemini API Key 中转不同。ORCA 当前仅为 Antigravity CLI 注入固定中转，不支持官方额度自动兜底。'
                )}
              </p>
            ) : !isThirdPartyRelaySupported(agentId) ? (
              <p className="rounded border border-status-warning-border bg-status-warning-background px-2.5 py-1.5 text-[11px] text-status-warning-text ">
                {t(
                  'thirdPartyRelays.agentNotSupported',
                  '当前代理的启动方式不支持第三方 API 中转。'
                )}
              </p>
            ) : isRelayAutoFallbackSupported(agentId) ? (
              <RelayAgentFallbackControls
                agentId={agentId}
                binding={binding}
                selectedProfiles={selectedProfiles}
                onUpdateBinding={onUpdateBinding}
              />
            ) : null}

            <div className="flex items-center justify-between gap-2">
              {agentId !== 'dsh' ? (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch
                    checked={Boolean(binding.coexistWithOfficial)}
                    onCheckedChange={(checked) => {
                      void onUpdateBinding(agentId, { coexistWithOfficial: checked })
                    }}
                  />
                  <span>
                    {t(
                      'auto.components.settings.accounts.relays.RelayAgentBindingsTab.7c4262ee1c',
                      '共存模式：仅选中转模型时走中转（官方模型直连官方）'
                    )}
                  </span>
                </label>
              ) : (
                <span className="text-[11px] text-muted-foreground">
                  {t(
                    'auto.components.settings.accounts.relays.RelayAgentBindingsTab.cbfdefd0aa',
                    'dsh 已原生支持官方模型与 orca-relay 中转模型同会话共存'
                  )}
                </span>
              )}
              <button
                type="button"
                className="shrink-0 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setExpandedAgentId(isExpanded ? null : agentId)}
              >
                {isExpanded
                  ? t(
                      'auto.components.settings.accounts.relays.RelayAgentBindingsTab.c09aaf9504',
                      '收起专属环境变量 ▲'
                    )
                  : t(
                      'auto.components.settings.accounts.relays.RelayAgentBindingsTab.65119e957a',
                      '配置专属环境变量 ▼'
                    )}
              </button>
            </div>
            {agentId === 'codex' && binding.enabled ? (
              <p className="text-[11px] text-muted-foreground">
                {t(
                  'auto.components.settings.accounts.relays.RelayAgentBindingsTab.50e090f83f',
                  '提示：Codex CLI 使用 /v1/responses 协议，请确认所选中转通道已开启 Responses API 兼容（如新版 NewAPI / OneAPI）。'
                )}
              </p>
            ) : null}

            {isExpanded ? (
              <div className="space-y-2 border-t pt-2">
                <Textarea
                  rows={2}
                  variant="code"
                  placeholder={t(
                    'auto.components.settings.accounts.relays.RelayAgentBindingsTab.251543ba2c',
                    '每行 KEY=VALUE，例如 HTTP_TIMEOUT=60000'
                  )}
                  value={envDraft}
                  onChange={(e) =>
                    setAgentEnvDrafts({ ...agentEnvDrafts, [agentId]: e.target.value })
                  }
                />
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void onUpdateBinding(agentId, { envOverrides: parseRelayEnvText(envDraft) })
                      toast.success(
                        t(
                          'auto.components.settings.accounts.relays.RelayAgentBindingsTab.2d48c64d10',
                          '已保存 {{value0}} 专属环境变量',
                          { value0: getRelayAgentLabel(agentId) }
                        )
                      )
                    }}
                  >
                    {t(
                      'auto.components.settings.accounts.relays.RelayAgentBindingsTab.67d72c7764',
                      '保存环境变量'
                    )}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        )
      })}

      <div className="flex items-center gap-2 pt-1">
        <Input
          className="h-8"
          value={customAgentInput}
          placeholder={t(
            'auto.components.settings.accounts.relays.RelayAgentBindingsTab.0bc34c12c9',
            '添加自定义代理 ID（如 cursor / qoder）'
          )}
          onChange={(e) => setCustomAgentInput(e.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!customAgentInput.trim()}
          onClick={() => {
            const nextId = customAgentInput.trim()
            if (!nextId) {
              return
            }
            void onAddCustomAgent(nextId)
            setCustomAgentInput('')
          }}
        >
          {t(
            'auto.components.settings.accounts.relays.RelayAgentBindingsTab.43957631e9',
            '添加代理'
          )}
        </Button>
      </div>
    </div>
  )
}
