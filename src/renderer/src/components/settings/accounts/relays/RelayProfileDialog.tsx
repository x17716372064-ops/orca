import { useRef, useState } from 'react'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../../ui/dialog'
import { RelayProfileDialogForm } from './RelayProfileDialogForm'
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
import { useTranslate } from '@/i18n/use-translate'

type RelayProfileDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingProfile: RelayProfile | null
  secretMeta?: RelaySecretMeta
  onSave: (profile: RelayProfile, apiKey: string, clearKey: boolean) => Promise<void>
}

export function RelayProfileDialog(props: RelayProfileDialogProps): React.JSX.Element {
  const { open, onOpenChange, editingProfile } = props
  const key = `${editingProfile?.id ?? 'new'}:${editingProfile?.updatedAt ?? 'new'}`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DialogContent className="max-w-lg max-h-[85vh]">
          <RelayProfileDialogEditor key={key} {...props} />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

function RelayProfileDialogEditor({
  editingProfile,
  secretMeta,
  onOpenChange,
  onSave
}: Omit<RelayProfileDialogProps, 'open'>): React.JSX.Element {
  const t = useTranslate()
  const [name, setName] = useState(() => editingProfile?.name ?? '')
  const [protocol, setProtocol] = useState<RelayProtocol>(
    () => editingProfile?.protocol ?? 'anthropic'
  )
  const [baseUrl, setBaseUrl] = useState(() => editingProfile?.baseUrl ?? '')
  const [apiKey, setApiKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [authMode, setAuthMode] = useState<RelayAuthMode>(
    () => editingProfile?.authMode ?? RELAY_PROTOCOL_PRESETS.anthropic.defaultAuthMode
  )
  const [customEnvName, setCustomEnvName] = useState(() => editingProfile?.apiKeyEnvName ?? '')
  const [defaultModel, setDefaultModel] = useState(() => editingProfile?.defaultModel ?? '')
  const [extraEnv, setExtraEnv] = useState(() => formatRelayEnvText(editingProfile?.extraEnv))
  const [enabled, setEnabled] = useState(() => editingProfile?.enabled ?? true)
  const [probeBusy, setProbeBusy] = useState(false)
  const [probeStatus, setProbeStatus] = useState<{ ok: boolean; message: string } | null>(null)
  const [latestTest, setLatestTest] = useState<RelayTestSummary | undefined>(
    () => editingProfile?.lastTest
  )
  const [fetchedModels, setFetchedModels] = useState<string[]>(
    () => editingProfile?.cachedModels ?? []
  )
  const revision = useRef(0)
  const invalidate = () => {
    revision.current++
    setProbeBusy(false)
    setProbeStatus(null)
    setLatestTest(undefined)
    setFetchedModels([])
  }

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
    <div className="max-h-[85vh] overflow-y-auto scrollbar-sleek">
      <DialogHeader>
        <DialogTitle>
          {editingProfile
            ? t(
                'auto.components.settings.accounts.relays.RelayProfileDialog.db939e59d5',
                '编辑中转站'
              )
            : t(
                'auto.components.settings.accounts.relays.RelayProfileDialog.e92b6c7359',
                '添加第三方中转站'
              )}
        </DialogTitle>
        <DialogDescription>
          {t(
            'auto.components.settings.accounts.relays.RelayProfileDialog.ee91d0daaa',
            'API Key 使用本机安全存储加密保存，不在明文设置中出现。'
          )}
        </DialogDescription>
      </DialogHeader>

      <RelayProfileDialogForm
        name={name}
        setName={setName}
        protocol={protocol}
        setProtocol={setProtocol}
        protocolPreset={protocolPreset}
        authMode={authMode}
        setAuthMode={setAuthMode}
        customEnvName={customEnvName}
        setCustomEnvName={setCustomEnvName}
        invalidate={invalidate}
        baseUrl={baseUrl}
        setBaseUrl={setBaseUrl}
        editingProfile={editingProfile}
        secretMeta={secretMeta}
        apiKey={apiKey}
        setApiKey={setApiKey}
        clearKey={clearKey}
        setClearKey={setClearKey}
        probeBusy={probeBusy}
        handleProbe={handleProbe}
        probeStatus={probeStatus}
        fetchedModels={fetchedModels}
        defaultModel={defaultModel}
        setDefaultModel={setDefaultModel}
        extraEnv={extraEnv}
        setExtraEnv={setExtraEnv}
        enabled={enabled}
        setEnabled={setEnabled}
      />

      <DialogFooter>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>
          {t('auto.components.settings.accounts.relays.RelayProfileDialog.488008ec03', '取消')}
        </Button>
        <Button
          disabled={probeBusy || !name.trim() || !baseUrl.trim()}
          onClick={() => void handleSubmit()}
        >
          {t(
            'auto.components.settings.accounts.relays.RelayProfileDialog.a44edb94c4',
            '保存中转站'
          )}
        </Button>
      </DialogFooter>
    </div>
  )
}
