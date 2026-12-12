import { Loader2, Search, Zap } from 'lucide-react'
import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import { Switch } from '../../../ui/switch'
import { Textarea } from '../../../ui/textarea'
import { RELAY_PROTOCOL_PRESETS } from '../../../../../../shared/third-party-relays/relay-presets'
import type {
  RelayAuthMode,
  RelayProfile,
  RelayProtocol,
  RelaySecretMeta
} from '../../../../../../shared/third-party-relays/relay-types'
import { useTranslate } from '@/i18n/use-translate'

const NONE_VALUE = '__none__'

type RelayProfileDialogFormProps = {
  name: string
  setName: React.Dispatch<React.SetStateAction<string>>
  protocol: RelayProtocol
  setProtocol: React.Dispatch<React.SetStateAction<RelayProtocol>>
  protocolPreset: (typeof RELAY_PROTOCOL_PRESETS)[RelayProtocol]
  authMode: RelayAuthMode
  setAuthMode: React.Dispatch<React.SetStateAction<RelayAuthMode>>
  customEnvName: string
  setCustomEnvName: React.Dispatch<React.SetStateAction<string>>
  invalidate: () => void
  baseUrl: string
  setBaseUrl: React.Dispatch<React.SetStateAction<string>>
  editingProfile: RelayProfile | null
  secretMeta?: RelaySecretMeta
  apiKey: string
  setApiKey: React.Dispatch<React.SetStateAction<string>>
  clearKey: boolean
  setClearKey: React.Dispatch<React.SetStateAction<boolean>>
  probeBusy: boolean
  handleProbe: (method: 'testConnection' | 'fetchModels') => Promise<void>
  probeStatus: { ok: boolean; message: string } | null
  fetchedModels: string[]
  defaultModel: string
  setDefaultModel: React.Dispatch<React.SetStateAction<string>>
  extraEnv: string
  setExtraEnv: React.Dispatch<React.SetStateAction<string>>
  enabled: boolean
  setEnabled: React.Dispatch<React.SetStateAction<boolean>>
}

export function RelayProfileDialogForm({
  name,
  setName,
  protocol,
  setProtocol,
  protocolPreset,
  authMode,
  setAuthMode,
  customEnvName,
  setCustomEnvName,
  invalidate,
  baseUrl,
  setBaseUrl,
  editingProfile,
  secretMeta,
  apiKey,
  setApiKey,
  clearKey,
  setClearKey,
  probeBusy,
  handleProbe,
  probeStatus,
  fetchedModels,
  defaultModel,
  setDefaultModel,
  extraEnv,
  setExtraEnv,
  enabled,
  setEnabled
}: RelayProfileDialogFormProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="space-y-3 py-2">
      <div className="space-y-1">
        <label className="text-xs font-medium">
          {t(
            'auto.components.settings.accounts.relays.RelayProfileDialog.4452650e2e',
            '中转站名称'
          )}
        </label>
        <Input
          value={name}
          placeholder={t(
            'auto.components.settings.accounts.relays.RelayProfileDialog.9409fc147b',
            '例如 公司 OneAPI / DeepSeek 官方'
          )}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-medium">
            {t(
              'auto.components.settings.accounts.relays.RelayProfileDialog.9d39202148',
              '协议预设'
            )}
          </label>
          <Select
            value={protocol}
            onValueChange={(v) => {
              const nextPreset = Object.values(RELAY_PROTOCOL_PRESETS).find(
                (preset) => preset.protocol === v
              )
              if (!nextPreset) {
                return
              }
              const nextP = nextPreset.protocol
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
          <label className="text-xs font-medium">
            {t(
              'auto.components.settings.accounts.relays.RelayProfileDialog.6ae6fe6d9a',
              '鉴权环境变量'
            )}
          </label>
          <Select
            value={authMode}
            onValueChange={(v) => {
              const nextAuthMode = protocolPreset.authModes.find((mode) => mode.value === v)
              if (!nextAuthMode) {
                return
              }
              invalidate()
              setAuthMode(nextAuthMode.value)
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
          <label className="text-xs font-medium">
            {t(
              'auto.components.settings.accounts.relays.RelayProfileDialog.d0e3e38645',
              '自定义密钥环境变量名'
            )}
          </label>
          <Input
            value={customEnvName}
            placeholder={t(
              'auto.components.settings.accounts.relays.RelayProfileDialog.bea2b9a1ec',
              '例如 MY_RELAY_API_KEY'
            )}
            onChange={(e) => {
              invalidate()
              setCustomEnvName(e.target.value)
            }}
          />
        </div>
      ) : null}

      <div className="space-y-1">
        <label className="text-xs font-medium">
          {t('auto.components.settings.accounts.relays.RelayProfileDialog.4162ddaa9e', 'Base URL')}
        </label>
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
          {t('auto.components.settings.accounts.relays.RelayProfileDialog.2575621e05', 'API Key')}{' '}
          {editingProfile && secretMeta?.hasKey
            ? t(
                'auto.components.settings.accounts.relays.RelayProfileDialog.902ed780dc',
                '（已保存 {{value0}}，留空保留原密钥）',
                { value0: secretMeta.keyHint }
              )
            : ''}
        </label>
        <Input
          type="password"
          value={apiKey}
          placeholder={t(
            'auto.components.settings.accounts.relays.RelayProfileDialog.bfee6d4221',
            'sk-...'
          )}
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
            <span className="text-xs text-muted-foreground">
              {t(
                'auto.components.settings.accounts.relays.RelayProfileDialog.456950d7d3',
                '清空已保存密钥'
              )}
            </span>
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
          {t('auto.components.settings.accounts.relays.RelayProfileDialog.8d1a47ba18', '测试连接')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={probeBusy}
          onClick={() => void handleProbe('fetchModels')}
        >
          <Search className="mr-1.5 size-3.5" />
          {t('auto.components.settings.accounts.relays.RelayProfileDialog.cc8b6956be', '获取模型')}
        </Button>
      </div>

      {probeStatus ? (
        <div
          className={`rounded-md border px-3 py-2 text-xs ${
            probeStatus.ok
              ? 'border-status-success-border bg-status-success-background text-status-success'
              : 'border-destructive/40 bg-destructive/10 text-destructive'
          }`}
        >
          {probeStatus.message}
        </div>
      ) : null}

      {fetchedModels.length > 0 ? (
        <div className="space-y-1">
          <label className="text-xs font-medium">
            {t(
              'auto.components.settings.accounts.relays.RelayProfileDialog.9508e2b32c',
              '从已获取模型中选择（共'
            )}
            {fetchedModels.length}{' '}
            {t('auto.components.settings.accounts.relays.RelayProfileDialog.3f1d0870d4', '个）')}
          </label>
          <Select
            value={defaultModel && fetchedModels.includes(defaultModel) ? defaultModel : NONE_VALUE}
            onValueChange={(v) => {
              if (v !== NONE_VALUE) {
                setDefaultModel(v)
              }
            }}
          >
            <SelectTrigger>
              <SelectValue
                placeholder={t(
                  'auto.components.settings.accounts.relays.RelayProfileDialog.af97de2b45',
                  '点选默认模型...'
                )}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE_VALUE}>
                {t(
                  'auto.components.settings.accounts.relays.RelayProfileDialog.30a9da5a8e',
                  '选择模型...'
                )}
              </SelectItem>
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
        <label className="text-xs font-medium">
          {t(
            'auto.components.settings.accounts.relays.RelayProfileDialog.3e83622bb2',
            '默认模型（可选）'
          )}
        </label>
        <Input
          value={defaultModel}
          placeholder={
            protocolPreset.defaultModelPlaceholder ||
            t(
              'auto.components.settings.accounts.relays.RelayProfileDialog.40fa2bebb9',
              '例如 claude-sonnet-4-6 / deepseek-chat'
            )
          }
          onChange={(e) => setDefaultModel(e.target.value)}
        />
      </div>

      <div className="space-y-1">
        <label className="text-xs font-medium">
          {t(
            'auto.components.settings.accounts.relays.RelayProfileDialog.a6a2ce8ac4',
            '额外环境变量（每行 KEY=VALUE，可选）'
          )}
        </label>
        <Textarea
          rows={2}
          variant="code"
          value={extraEnv}
          placeholder={t(
            'auto.components.settings.accounts.relays.RelayProfileDialog.d818863fb2',
            'ANTHROPIC_SMALL_FAST_MODEL=claude-haiku'
          )}
          onChange={(e) => setExtraEnv(e.target.value)}
        />
      </div>

      <div className="flex items-center justify-between pt-1">
        <span className="text-xs font-medium">
          {t(
            'auto.components.settings.accounts.relays.RelayProfileDialog.429ff65a25',
            '启用此中转站'
          )}
        </span>
        <Switch checked={enabled} onCheckedChange={setEnabled} />
      </div>
    </div>
  )
}
