import { useCallback, useEffect, useMemo, useState } from 'react'
import { Globe, Layers, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { forgetHostModelCatalogSnapshots } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { Badge } from '../../../ui/badge'
import { Button } from '../../../ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/tabs'
import { SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import {
  BUILTIN_RELAY_AGENT_PRESETS,
  getRelayAgentLabel,
  normalizeThirdPartyRelayConfig,
  RELAY_PROTOCOL_PRESETS
} from '../../../../../../shared/third-party-relays/relay-presets'
import type {
  AgentRelayBinding,
  RelayProfile,
  RelayScopeType,
  RelaySecretMeta,
  ScopeRelayOverride,
  ThirdPartyRelayConfig
} from '../../../../../../shared/third-party-relays/relay-types'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { RelayAgentBindingsTab } from './RelayAgentBindingsTab'
import { RelayProfileDialog } from './RelayProfileDialog'
import { ScopeOverrideDialog } from './ScopeOverrideDialog'

export function ThirdPartyRelaysSection({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => Promise<void> | void
}): React.JSX.Element {
  const repos = useAppStore((s) => s.repos)
  const worktreesByRepo = useAppStore((s) => s.worktreesByRepo)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)

  const config: ThirdPartyRelayConfig = useMemo(
    () => normalizeThirdPartyRelayConfig(settings.thirdPartyRelays),
    [settings.thirdPartyRelays]
  )

  const [secretsMeta, setSecretsMeta] = useState<Record<string, RelaySecretMeta>>({})
  const [relayDialogOpen, setRelayDialogOpen] = useState(false)
  const [editingProfile, setEditingProfile] = useState<RelayProfile | null>(null)
  const [scopeDialogOpen, setScopeDialogOpen] = useState(false)
  const [editingOverride, setEditingOverride] = useState<ScopeRelayOverride | null>(null)
  const [presetScope, setPresetScope] = useState<{ type: RelayScopeType; id: string } | null>(null)

  const profileIdsKey = useMemo(() => config.profiles.map((p) => p.id).join(','), [config.profiles])

  const refreshSecretsMeta = useCallback(async (ids: string[]) => {
    if (ids.length === 0) {
      setSecretsMeta({})
      return
    }
    try {
      const meta = await window.api.thirdPartyRelays.getSecretsMeta(ids)
      setSecretsMeta(meta)
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    const ids = profileIdsKey ? profileIdsKey.split(',') : []
    void refreshSecretsMeta(ids)
  }, [profileIdsKey, refreshSecretsMeta])

  const repoItems = useMemo(
    () => repos.map((r) => ({ id: r.id, label: r.displayName || r.path })),
    [repos]
  )

  const workspaceItems = useMemo(() => {
    const list: { id: string; label: string }[] = []
    for (const repo of repos) {
      const wts = worktreesByRepo[repo.id] ?? []
      for (const wt of wts) {
        list.push({
          id: wt.id,
          label: `${repo.displayName || repo.path} / ${wt.displayName || wt.branch || wt.path}`
        })
      }
    }
    return list
  }, [repos, worktreesByRepo])

  const agentIds = useMemo(() => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const preset of BUILTIN_RELAY_AGENT_PRESETS) {
      seen.add(preset.id)
      result.push(preset.id)
    }
    for (const id of config.customAgents ?? []) {
      if (!seen.has(id)) {
        seen.add(id)
        result.push(id)
      }
    }
    for (const id of Object.keys(config.bindings ?? {})) {
      if (id !== 'deepseek' && !seen.has(id)) {
        seen.add(id)
        result.push(id)
      }
    }
    return result
  }, [config.bindings, config.customAgents])

  const saveConfig = async (nextConfig: ThirdPartyRelayConfig): Promise<void> => {
    await updateSettings({ thirdPartyRelays: nextConfig })
    forgetHostModelCatalogSnapshots({ kind: 'local' })
  }

  const handleSaveRelay = async (
    nextProfile: RelayProfile,
    apiKey: string,
    clearKey: boolean
  ): Promise<void> => {
    if (clearKey) {
      await window.api.thirdPartyRelays.setSecret(nextProfile.id, null)
    } else if (apiKey.trim()) {
      await window.api.thirdPartyRelays.setSecret(nextProfile.id, apiKey.trim())
    }
    const exists = config.profiles.some((p) => p.id === nextProfile.id)
    const profiles = exists
      ? config.profiles.map((p) => (p.id === nextProfile.id ? nextProfile : p))
      : [...config.profiles, nextProfile]
    await saveConfig({ ...config, profiles })
    await refreshSecretsMeta(profiles.map((p) => p.id))
    toast.success(`已保存中转站「${nextProfile.name}」`)
  }

  const handleDeleteRelay = async (profile: RelayProfile): Promise<void> => {
    await window.api.thirdPartyRelays.setSecret(profile.id, null)
    const profiles = config.profiles.filter((p) => p.id !== profile.id)
    const nextBindings: ThirdPartyRelayConfig['bindings'] = {}
    for (const [aid, binding] of Object.entries(config.bindings)) {
      nextBindings[aid] =
        binding.profileId === profile.id ? { ...binding, profileId: null, enabled: false } : binding
    }
    const overrides = config.overrides.filter((o) => o.profileId !== profile.id)
    await saveConfig({ ...config, profiles, bindings: nextBindings, overrides })
    toast.success(`已删除中转站「${profile.name}」`)
  }

  const updateBinding = async (
    agentId: string,
    patch: Partial<AgentRelayBinding>
  ): Promise<void> => {
    const current: AgentRelayBinding = config.bindings[agentId] ?? {
      agentId,
      enabled: false,
      profileId: null,
      envOverrides: {},
      argsOverride: []
    }
    await saveConfig({
      ...config,
      bindings: {
        ...config.bindings,
        [agentId]: { ...current, ...patch }
      }
    })
  }

  const activeAgentCount = agentIds.filter((aid) => {
    const b = config.bindings[aid]
    return (
      b?.enabled && b.profileId && config.profiles.some((p) => p.id === b.profileId && p.enabled)
    )
  }).length

  return (
    <SettingsGroup
      title="第三方 API 中转（按代理独立配置）"
      description="集中管理多个第三方中转站，为 Claude、Codex、Gemini、DeepSeek 等每个代理或工作区独立配置与开关；自动兼容 Windows 与 WSL。"
      action={
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setEditingProfile(null)
            setRelayDialogOpen(true)
          }}
        >
          <Plus className="mr-1.5 size-3.5" />
          添加中转站
        </Button>
      }
    >
      <SettingsSwitchRow
        label="启用第三方中转总开关"
        description={
          config.masterEnabled
            ? `已启用 ${activeAgentCount} 个代理中转，${config.overrides.filter((o) => o.enabled).length} 条工作区/项目覆盖`
            : '总开关已暂停：所有代理均直连官方端点'
        }
        checked={config.masterEnabled}
        onChange={() => {
          void saveConfig({ ...config, masterEnabled: !config.masterEnabled })
        }}
      />

      <div className="pt-2">
        <Tabs defaultValue="agents">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="agents">代理独立配置</TabsTrigger>
            <TabsTrigger value="relays">中转站管理 ({config.profiles.length})</TabsTrigger>
            <TabsTrigger value="scopes">项目/工作区覆盖 ({config.overrides.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="agents">
            <RelayAgentBindingsTab
              config={config}
              agentIds={agentIds}
              onUpdateBinding={updateBinding}
              onSaveConfig={saveConfig}
              onAddCustomAgent={async (nextId) => {
                const customAgents = config.customAgents.includes(nextId)
                  ? config.customAgents
                  : [...config.customAgents, nextId]
                await saveConfig({ ...config, customAgents })
              }}
            />
          </TabsContent>

          <TabsContent value="relays" className="mt-4 space-y-3">
            {config.profiles.length === 0 ? (
              <div className="rounded-md border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
                还没有中转站，点击上方「添加中转站」即可配置（支持 Anthropic / OpenAI / Gemini /
                DeepSeek）。
              </div>
            ) : (
              config.profiles.map((profile) => {
                const meta = secretsMeta[profile.id]
                return (
                  <div
                    key={profile.id}
                    className="flex items-center justify-between gap-3 rounded-lg border bg-card/50 p-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <Globe className="size-3.5 text-muted-foreground shrink-0" />
                        <span className="text-sm font-medium truncate">{profile.name}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {RELAY_PROTOCOL_PRESETS[profile.protocol].label}
                        </Badge>
                        {profile.cachedModels.length > 0 ? (
                          <Badge variant="secondary" className="text-[10px]">
                            {profile.cachedModels.length} 个模型
                          </Badge>
                        ) : null}
                        {profile.lastTest ? (
                          <Badge
                            variant={profile.lastTest.ok ? 'secondary' : 'destructive'}
                            className="text-[10px]"
                          >
                            {profile.lastTest.ok
                              ? `连通 ${profile.lastTest.latencyMs}ms`
                              : '连接异常'}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {profile.baseUrl} · {meta?.hasKey ? `密钥: ${meta.keyHint}` : '未设置密钥'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingProfile(profile)
                          setRelayDialogOpen(true)
                        }}
                      >
                        编辑 / 测试
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8 text-destructive"
                        onClick={() => void handleDeleteRelay(profile)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )
              })
            )}
          </TabsContent>

          <TabsContent value="scopes" className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              <span>优先级：工作区覆盖 &gt; 项目覆盖 &gt; 全局代理配置</span>
              <div className="flex items-center gap-2">
                {activeWorktreeId ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingOverride(null)
                      setPresetScope({ type: 'workspace', id: activeWorktreeId })
                      setScopeDialogOpen(true)
                    }}
                  >
                    <Layers className="mr-1 size-3.5" />
                    覆盖当前工作区
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingOverride(null)
                    setPresetScope(null)
                    setScopeDialogOpen(true)
                  }}
                >
                  <Plus className="mr-1 size-3.5" />
                  新建覆盖规则
                </Button>
              </div>
            </div>

            {config.overrides.length === 0 ? (
              <div className="rounded-md border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
                暂无项目或工作区覆盖规则。
              </div>
            ) : (
              config.overrides.map((ov) => {
                const relayName =
                  config.profiles.find((p) => p.id === ov.profileId)?.name ?? '未知中转'
                return (
                  <div
                    key={ov.id}
                    className="flex items-center justify-between gap-3 rounded-lg border bg-card/50 p-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px]">
                          {ov.scopeType === 'workspace' ? '工作区' : '项目'}
                        </Badge>
                        <span className="text-sm font-medium truncate">{ov.scopeLabel}</span>
                        <Badge
                          variant={ov.mode === 'direct' ? 'destructive' : 'secondary'}
                          className="text-[10px]"
                        >
                          {ov.mode === 'direct' ? '强制直连' : relayName}
                        </Badge>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        生效代理：
                        {ov.agentId === '*' ? '全部代理 (*)' : getRelayAgentLabel(ov.agentId)}
                        {ov.modelOverride ? ` · 模型: ${ov.modelOverride}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingOverride(ov)
                          setPresetScope(null)
                          setScopeDialogOpen(true)
                        }}
                      >
                        编辑
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8 text-destructive"
                        onClick={() => {
                          void saveConfig({
                            ...config,
                            overrides: config.overrides.filter((item) => item.id !== ov.id)
                          })
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )
              })
            )}
          </TabsContent>
        </Tabs>
      </div>

      <RelayProfileDialog
        open={relayDialogOpen}
        onOpenChange={setRelayDialogOpen}
        editingProfile={editingProfile}
        secretMeta={editingProfile ? secretsMeta[editingProfile.id] : undefined}
        onSave={handleSaveRelay}
      />

      <ScopeOverrideDialog
        open={scopeDialogOpen}
        onOpenChange={setScopeDialogOpen}
        editingOverride={editingOverride}
        presetScope={presetScope}
        agentIds={agentIds}
        profiles={config.profiles}
        repos={repoItems}
        workspaces={workspaceItems}
        onSave={async (record) => {
          const exists = config.overrides.some((o) => o.id === record.id)
          const overrides = exists
            ? config.overrides.map((o) => (o.id === record.id ? record : o))
            : [...config.overrides, record]
          await saveConfig({ ...config, overrides })
        }}
      />
    </SettingsGroup>
  )
}
