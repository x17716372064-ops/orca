import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Globe, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { forgetHostModelCatalogSnapshots } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { Badge } from '../../../ui/badge'
import { Button } from '../../../ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/tabs'
import { SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import {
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
import { RelayScopeOverridesTab } from './RelayScopeOverridesTab'
import { ScopeOverrideDialog } from './ScopeOverrideDialog'
import {
  deriveRelayAgentIds,
  pruneStaleRelayLaunchChoices,
  removeRelayProfileFromConfig
} from './apply-relay-model-catalog'

export function ThirdPartyRelaysSection({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => Promise<void> | void
}): React.JSX.Element {
  const repos = useAppStore((s) => s.repos)
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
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

  const agentIds = useMemo(() => deriveRelayAgentIds(config), [config])

  const queue = useRef(Promise.resolve())
  const saveConfig = (
    change: (current: ThirdPartyRelayConfig) => ThirdPartyRelayConfig | null
  ): Promise<void> => {
    const task = queue.current.then(async () => {
      const nextConfig = change(
        normalizeThirdPartyRelayConfig(useAppStore.getState().settings?.thirdPartyRelays ?? config)
      )
      if (!nextConfig) {
        return
      }
      const pruned = pruneStaleRelayLaunchChoices(
        useAppStore.getState().settings?.agentLaunchChoices,
        nextConfig
      )
      await updateSettings({
        thirdPartyRelays: nextConfig,
        ...(pruned ? { agentLaunchChoices: pruned } : {})
      })
      forgetHostModelCatalogSnapshots({ kind: 'local' })
    })
    queue.current = task.catch((error) => {
      toast.error(String(error))
    })
    return task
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
    await saveConfig((current) => {
      const exists = current.profiles.some((p) => p.id === nextProfile.id)
      const profiles = exists
        ? current.profiles.map((p) => (p.id === nextProfile.id ? nextProfile : p))
        : [...current.profiles, nextProfile]
      return { ...current, profiles }
    })
    await refreshSecretsMeta(
      (useAppStore.getState().settings?.thirdPartyRelays?.profiles ?? []).map((p) => p.id)
    )
    toast.success(`已保存中转站「${nextProfile.name}」`)
  }

  const handleDeleteRelay = async (profile: RelayProfile): Promise<void> => {
    await window.api.thirdPartyRelays.setSecret(profile.id, null)
    await saveConfig((current) => removeRelayProfileFromConfig(current, profile.id))
    toast.success(`已删除中转站「${profile.name}」`)
  }

  const updateBinding = async (
    agentId: string,
    patch: Partial<AgentRelayBinding>
  ): Promise<void> => {
    await saveConfig((latest) => {
      const current: AgentRelayBinding = latest.bindings[agentId] ?? {
        agentId,
        enabled: false,
        profileId: null,
        envOverrides: {},
        argsOverride: []
      }
      return {
        ...latest,
        bindings: {
          ...latest.bindings,
          [agentId]: { ...current, ...patch }
        }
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
            : '内置中转已暂停，沿用代理原配置，其他插件仍可能生效'
        }
        checked={config.masterEnabled}
        onChange={() => {
          void saveConfig((current) => ({ ...current, masterEnabled: !current.masterEnabled }))
        }}
      />

      <SettingsSwitchRow
        label="聊天界面显示实时模型 / 速度 / 上下文 / 缓存"
        description="开启后在单聊输入框上方实时展示当前模型、输出速度、上下文与缓存，并在每条回复底部保留快照（群聊仅在消息底部展示）。"
        checked={config.showChatLiveMetrics !== false}
        onChange={() => {
          void saveConfig((current) => ({
            ...current,
            showChatLiveMetrics: current.showChatLiveMetrics === false
          }))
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
                await saveConfig((current) => ({
                  ...current,
                  customAgents: [...new Set([...current.customAgents, nextId])]
                }))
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

          <TabsContent value="scopes">
            <RelayScopeOverridesTab
              config={config}
              activeWorktreeId={activeWorktreeId}
              onSaveConfig={saveConfig}
              onOpenNew={(preset) => {
                setEditingOverride(null)
                setPresetScope(preset)
                setScopeDialogOpen(true)
              }}
              onOpenEdit={(ov) => {
                setEditingOverride(ov)
                setPresetScope(null)
                setScopeDialogOpen(true)
              }}
            />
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
          await saveConfig((current) => {
            if (
              record.enabled &&
              current.overrides.some(
                (o) =>
                  o.id !== record.id &&
                  o.enabled &&
                  o.scopeType === record.scopeType &&
                  o.scopeId === record.scopeId &&
                  o.agentId === record.agentId
              )
            ) {
              throw new Error('该作用域和代理已有启用规则，请编辑或停用原规则')
            }
            const exists = current.overrides.some((o) => o.id === record.id)
            const overrides = exists
              ? current.overrides.map((o) => (o.id === record.id ? record : o))
              : [...current.overrides, record]
            return { ...current, overrides }
          })
        }}
      />
    </SettingsGroup>
  )
}
