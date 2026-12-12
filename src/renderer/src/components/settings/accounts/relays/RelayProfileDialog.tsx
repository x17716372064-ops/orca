import { useEffect, useRef, useState } from 'react'
import { Loader2, Search, Zap } from 'lucide-react'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../../ui/dialog'
import { Input } from '../../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import { Switch } from '../../../ui/switch'
import { Textarea } from '../../../ui/textarea'
import {
  formatRelayEnvText,
  normalizeRelayBaseUrl,
  parseRelayEnvText
} from '../../../../../../shared/third-party-relays/relay-env-builder'
import { RELAY_PROTOCOL_PRESETS } from '../../../../../../shared/third-party-relays/relay-presets'
import type {
  RelayAuthMode,
  RelayProfile,
  RelayProtocol,
  RelaySecretMeta,
  RelayTestSummary
} from '../../../../../../shared/third-party-relays/relay-types'

const NONE_VALUE = '__none__'

export function RelayProfileDialog({
  open,
  onOpenChange,
  editingProfile,
  secretMeta,
  onSave
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingProfile: RelayProfile | null
  secretMeta?: RelaySecretMeta
  onSave: (profile: RelayProfile, apiKey: string, clearKey: boolean) => Promise<void>
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [protocol, setProtocol] = useState<RelayProtocol>('anthropic')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [authMode, setAuthMode] = useState<RelayAuthMode>('anthropic-token')
  const [customEnvName, setCustomEnvName] = useState('')
  const [defaultModel, setDefaultModel] = useState('')
  const [extraEnv, setExtraEnv] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [probeBusy, setProbeBusy] = useState(false)
  const [probeStatus, setProbeStatus] = useState<{ ok: boolean; message: string } | null>(null)
  const [latestTest, setLatestTest] = useState<RelayTestSummary | undefined>(undefined)
  const [fetchedModels, setFetchedModels] = useState<string[]>([])
  const revision = useRef(0)
  const invalidate = () => {
    revision.current++
    setProbeBusy(false)
    setProbeStatus(null)
    setLatestTest(undefined)
    setFetchedModels([])
  }

  useEffect(() => {
    revision.current++
    setProbeBusy(false)
    if (!open) {
      return
    }
    setProbeStatus(null)
    setLatestTest(editingProfile?.lastTest)
    setApiKey('')
    setClearKey(false)
    if (editingProfile) {
      setName(editingProfile.name)
      setProtocol(editingProfile.protocol)
      setBaseUrl(editingProfile.baseUrl)
      setAuthMode(editingProfile.authMode)
      setCustomEnvName(editingProfile.apiKeyEnvName ?? '')
      setDefaultModel(editingProfile.defaultModel ?? '')
      setExtraEnv(formatRelayEnvText(editingProfile.extraEnv))
      setEnabled(editingProfile.enabled)
      setFetchedModels(editingProfile.cachedModels ?? [])
    } else {
      setName('')
      setProtocol('anthropic')
      setBaseUrl('')
      setAuthMode(RELAY_PROTOCOL_PRESETS.anthropic.defaultAuthMode)
      setCustomEnvName('')
      setDefaultModel('')
      setExtraEnv('')
      setEnabled(true)
      setFetchedModels([])
    }
  }, [open, editingProfile])

  const protocolPreset = RELAY_PROTOCOL_PRESETS[protocol]
  const sameEndpoint =
    editingProfile &&
    editingProfile.protocol === protocol &&
    normalizeRelayBaseUrl(editingProfile.baseUrl) === normalizeRelayBaseUrl(baseUrl)
  const probeId = !clearKey && sameEndpoint ? editingProfile.id : undefined

  const handleProbe = async (method: 'testConnection' | 'fetchModels'): Promise<void> => {
    const ticket = ++revision.current
    setProbeBusy(true)
    setProbeStatus(null)
    try {
      const res = await window.api.thirdPartyRelays[method]({
        profileId: probeId,
        protocol,
        baseUrl,
        authMode,
        apiKey: apiKey.trim() || undefined
      })
      if (ticket !== revision.current) {
        return
      }
      setProbeStatus({ ok: res.ok, message: res.message })
      setLatestTest({
        ok: res.ok,
        message: res.message,
        status: res.status,
        latencyMs: res.latencyMs,
        testedAt: Date.now()
      })
      if ('models' in res) {
        setFetchedModels(res.ok ? res.models : [])
      } else if (!res.ok) {
        setFetchedModels([])
      }
    } catch (error) {
      if (ticket !== revision.current) {
        return
      }
      invalidate()
      setProbeStatus({ ok: false, message: error instanceof Error ? error.message : String(error) })
    }
    if (ticket === revision.current) {
      setProbeBusy(false)
    }
  }

  const handleSubmit = async (): Promise<void> => {
    if (!name.trim() || !baseUrl.trim()) {
      return
    }
    const id =
      editingProfile?.id ??
      `relay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    const profile: RelayProfile = {
      id,
      name: name.trim(),
      protocol,
      baseUrl: normalizeRelayBaseUrl(baseUrl),
      authMode,
      apiKeyEnvName: customEnvName.trim() || undefined,
      defaultModel: defaultModel.trim() || undefined,
      extraEnv: parseRelayEnvText(extraEnv),
      extraArgs: editingProfile?.extraArgs ?? [],
      enabled,
      cachedModels: fetchedModels,
      lastTest: latestTest,
      updatedAt: Date.now()
    }
    await onSave(profile, apiKey, clearKey)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto scrollbar-sleek">
        <DialogHeader>
          <DialogTitle>{editingProfile ? '编辑中转站' : '添加第三方中转站'}</DialogTitle>
          <DialogDescription>
            API Key 使用本机安全存储加密保存，不在明文设置中出现。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="space-y-1">
            <label className="text-xs font-medium">中转站名称</label>
            <Input
              value={name}
              placeholder="例如 公司 OneAPI / DeepSeek 官方"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">协议预设</label>
              <Select
                value={protocol}
                onValueChange={(v) => {
                  const nextP = v as RelayProtocol
                  invalidate()
                  setProtocol(nextP)
                  setAuthMode(RELAY_PROTOCOL_PRESETS[nextP].defaultAuthMode)
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.values(RELAY_PROTOCOL_PRESETS).map((p) => (
                    <SelectItem key={p.protocol} value={p.protocol}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">鉴权环境变量</label>
              <Select
                value={authMode}
                onValueChange={(v) => {
                  invalidate()
                  setAuthMode(v as RelayAuthMode)
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {protocolPreset.authModes.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {authMode === 'custom-env' ? (
            <div className="space-y-1">
              <label className="text-xs font-medium">自定义密钥环境变量名</label>
              <Input
                value={customEnvName}
                placeholder="例如 MY_RELAY_API_KEY"
                onChange={(e) => {
                  invalidate()
                  setCustomEnvName(e.target.value)
                }}
              />
            </div>
          ) : null}

          <div className="space-y-1">
            <label className="text-xs font-medium">Base URL</label>
            <Input
              value={baseUrl}
              placeholder={protocolPreset.baseUrlPlaceholder}
              onChange={(e) => {
                invalidate()
                setBaseUrl(e.target.value)
              }}
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium">
              API Key{' '}
              {editingProfile && secretMeta?.hasKey
                ? `（已保存 ${secretMeta.keyHint}，留空保留原密钥）`
                : ''}
            </label>
            <Input
              type="password"
              value={apiKey}
              placeholder="sk-..."
              onChange={(e) => {
                invalidate()
                setApiKey(e.target.value)
                if (e.target.value) {
                  setClearKey(false)
                }
              }}
            />
            {editingProfile && secretMeta?.hasKey ? (
              <div className="flex items-center gap-2 pt-1">
                <Switch
                  checked={clearKey}
                  onCheckedChange={(v) => {
                    invalidate()
                    if (v) {
                      setApiKey('')
                    }
                    setClearKey(v)
                  }}
                />
                <span className="text-xs text-muted-foreground">清空已保存密钥</span>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={probeBusy}
              onClick={() => void handleProbe('testConnection')}
            >
              {probeBusy ? (
                <Loader2 className="mr-1.5 size-3.5 animate-spin" />
              ) : (
                <Zap className="mr-1.5 size-3.5" />
              )}
              测试连接
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={probeBusy}
              onClick={() => void handleProbe('fetchModels')}
            >
              <Search className="mr-1.5 size-3.5" />
              获取模型
            </Button>
          </div>

          {probeStatus ? (
            <div
              className={`rounded-md border px-3 py-2 text-xs ${
                probeStatus.ok
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'border-destructive/40 bg-destructive/10 text-destructive'
              }`}
            >
              {probeStatus.message}
            </div>
          ) : null}

          {fetchedModels.length > 0 ? (
            <div className="space-y-1">
              <label className="text-xs font-medium">
                从已获取模型中选择（共 {fetchedModels.length} 个）
              </label>
              <Select
                value={
                  defaultModel && fetchedModels.includes(defaultModel) ? defaultModel : NONE_VALUE
                }
                onValueChange={(v) => {
                  if (v !== NONE_VALUE) {
                    setDefaultModel(v)
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="点选默认模型..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_VALUE}>选择模型...</SelectItem>
                  {fetchedModels.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="space-y-1">
            <label className="text-xs font-medium">默认模型（可选）</label>
            <Input
              value={defaultModel}
              placeholder={
                protocolPreset.defaultModelPlaceholder || '例如 claude-sonnet-4-6 / deepseek-chat'
              }
              onChange={(e) => setDefaultModel(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium">额外环境变量（每行 KEY=VALUE，可选）</label>
            <Textarea
              rows={2}
              className="font-mono text-xs"
              value={extraEnv}
              placeholder="ANTHROPIC_SMALL_FAST_MODEL=claude-haiku"
              onChange={(e) => setExtraEnv(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium">启用此中转站</span>
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            disabled={probeBusy || !name.trim() || !baseUrl.trim()}
            onClick={() => void handleSubmit()}
          >
            保存中转站
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
