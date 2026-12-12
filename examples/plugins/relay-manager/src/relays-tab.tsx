import {
  Badge,
  Button,
  Callout,
  Card,
  Collapsible,
  EmptyState,
  IconButton,
  Input,
  plugin,
  read,
  Row,
  Select,
  set,
  Spinner,
  Stack,
  Switch,
  Text,
  Textarea
} from 'orca'
import { parseArgsText, parseEnvText } from './env-builder'
import { PROTOCOL_PRESETS } from './presets'
import type { RelayStateSnapshot } from './types'
import {
  NONE_VALUE,
  snapshotAtom,
  relayFormOpenAtom,
  relayEditIdAtom,
  relayNameAtom,
  relayProtocolAtom,
  relayBaseUrlAtom,
  relayApiKeyAtom,
  relayClearKeyAtom,
  relayAuthModeAtom,
  relayCustomKeyEnvAtom,
  relayDefaultModelAtom,
  relayExtraEnvAtom,
  relayExtraArgsAtom,
  relayEnabledAtom,
  relayProbeBusyAtom,
  relayProbeMessageAtom,
  relayFetchedModelsAtom,
  testAtom,
  probeRevision,
  startProbe,
  resetProbe,
  runAction,
  cleanInput,
  openRelayEditor
} from './panel-state'

export function RelaysTab({ snap }: { snap: RelayStateSnapshot }) {
  const formOpen = read(relayFormOpenAtom)
  const editId = read(relayEditIdAtom)
  const name = read(relayNameAtom)
  const protocol = read(relayProtocolAtom)
  const baseUrl = read(relayBaseUrlAtom)
  const apiKey = read(relayApiKeyAtom)
  const clearKey = read(relayClearKeyAtom)
  const authMode = read(relayAuthModeAtom)
  const customKeyEnv = read(relayCustomKeyEnvAtom)
  const defaultModel = read(relayDefaultModelAtom)
  const extraEnv = read(relayExtraEnvAtom)
  const extraArgs = read(relayExtraArgsAtom)
  const enabled = read(relayEnabledAtom)
  const probeBusy = read(relayProbeBusyAtom)
  const probeMessage = read(relayProbeMessageAtom)
  const fetchedModels = read(relayFetchedModelsAtom)
  const test = read(testAtom)

  const preset = PROTOCOL_PRESETS[protocol]
  const editingProfile = editId ? snap.profiles.find((p) => p.id === editId) : undefined

  const runProbe = async (fetchModels: boolean) => {
    const revision = startProbe()
    set(relayProbeBusyAtom, true)
    set(relayProbeMessageAtom, null)
    try {
      const res = await plugin.request(
        fetchModels ? 'profile.fetchModels' : 'profile.test',
        cleanInput({
          clearApiKey: clearKey,
          profileId: editId ?? undefined,
          protocol,
          baseUrl,
          authMode,
          apiKey: apiKey.trim() || undefined
        })
      )
      if (revision !== probeRevision) {
        return
      }
      set(relayProbeMessageAtom, { ok: res.ok, text: res.message })
      set(testAtom, {
        ok: res.ok,
        status: res.status,
        latencyMs: res.latencyMs,
        message: res.message,
        testedAt: Date.now()
      })
      if ('models' in res) {
        set(relayFetchedModelsAtom, res.ok ? res.models : [])
      } else if (!res.ok) {
        set(relayFetchedModelsAtom, [])
      }
    } catch (err) {
      if (revision !== probeRevision) {
        return
      }
      resetProbe()
      set(relayProbeMessageAtom, {
        ok: false,
        text: err instanceof Error ? err.message : String(err)
      })
    } finally {
      if (revision === probeRevision) {
        set(relayProbeBusyAtom, false)
      }
    }
  }

  return (
    <Stack gap="sm">
      <Row justify="between" align="center">
        <Text size="xs" muted>
          API Key 使用 OS Keyring 加密存储，不在配置文件中明文保存。
        </Text>
        <Button size="sm" icon="add" onPress={() => openRelayEditor()}>
          新建中转站
        </Button>
      </Row>

      {formOpen ? (
        <Card title={editId ? '编辑中转站' : '新建中转站'}>
          <Stack gap="sm">
            <Input
              label="中转站名称"
              value={name}
              placeholder="例如 公司OneAPI / DeepSeek中转"
              onChange={(v) => set(relayNameAtom, v)}
            />

            <Select
              label="协议预设"
              value={protocol}
              options={Object.values(PROTOCOL_PRESETS).map((item) => ({
                value: item.protocol,
                label: item.label
              }))}
              onChange={(v) => {
                const nextProtocol = Object.values(PROTOCOL_PRESETS).find(
                  (item) => item.protocol === v
                )?.protocol
                if (!nextProtocol) {
                  return
                }
                resetProbe()
                set(relayProtocolAtom, nextProtocol)
                set(relayAuthModeAtom, PROTOCOL_PRESETS[nextProtocol].defaultAuthMode)
              }}
            />

            <Input
              label="Base URL"
              value={baseUrl}
              placeholder={preset.baseUrlPlaceholder}
              onChange={(v) => {
                resetProbe()
                set(relayBaseUrlAtom, v)
              }}
            />

            <Input
              label={
                editingProfile?.hasKey
                  ? `API Key（已保存 ${editingProfile.keyHint}，更换地址或协议请重新填写）`
                  : 'API Key'
              }
              type="password"
              value={apiKey}
              placeholder="sk-..."
              onChange={(v) => {
                resetProbe()
                set(relayApiKeyAtom, v)
                if (v) {
                  set(relayClearKeyAtom, false)
                }
              }}
            />

            {editingProfile?.hasKey ? (
              <Switch
                label="清空已保存的 API Key"
                checked={clearKey}
                onChange={(v) => {
                  resetProbe()
                  if (v) {
                    set(relayApiKeyAtom, '')
                  }
                  set(relayClearKeyAtom, v)
                }}
              />
            ) : null}

            <Select
              label="鉴权环境变量方式"
              value={authMode}
              options={preset.authModes.map((m) => ({ value: m.value, label: m.label }))}
              onChange={(v) => {
                resetProbe()
                const mode = preset.authModes.find((m) => m.value === v)
                if (mode) {
                  set(relayAuthModeAtom, mode.value)
                }
              }}
            />

            {authMode === 'custom-env' ? (
              <Input
                label="自定义密钥环境变量名"
                value={customKeyEnv}
                placeholder="例如 MY_RELAY_API_KEY"
                onChange={(v) => {
                  resetProbe()
                  set(relayCustomKeyEnvAtom, v)
                }}
              />
            ) : null}

            <Row gap="xs" align="center">
              <Button
                size="sm"
                variant="outline"
                icon="zap"
                disabled={probeBusy}
                onPress={() => runProbe(false)}
              >
                测试连接
              </Button>
              <Button
                size="sm"
                variant="outline"
                icon="search"
                disabled={probeBusy}
                onPress={() => runProbe(true)}
              >
                获取模型
              </Button>
              {probeBusy ? <Spinner label="正在探测中转站" labelHidden /> : null}
            </Row>

            {probeMessage ? (
              <Callout
                tone={probeMessage.ok ? 'success' : 'danger'}
                title={probeMessage.ok ? '探测成功' : '探测失败'}
              >
                {probeMessage.text}
              </Callout>
            ) : null}

            {fetchedModels.length > 0 ? (
              <Select
                label={`从已获取模型中选择（共 ${fetchedModels.length} 个）`}
                value={
                  defaultModel && fetchedModels.includes(defaultModel) ? defaultModel : NONE_VALUE
                }
                options={[
                  { value: NONE_VALUE, label: '选择默认模型...' },
                  ...fetchedModels.map((m) => ({ value: m, label: m }))
                ]}
                onChange={(v) => {
                  if (v !== NONE_VALUE) {
                    set(relayDefaultModelAtom, v)
                  }
                }}
              />
            ) : null}

            <Input
              label="默认模型（可选）"
              value={defaultModel}
              placeholder={preset.defaultModelPlaceholder || '例如 gpt-5 / deepseek-chat'}
              onChange={(v) => set(relayDefaultModelAtom, v)}
            />

            <Collapsible title="公共额外环境变量与 CLI 参数">
              <Stack gap="xs">
                <Textarea
                  label="额外环境变量 (每行 KEY=VALUE)"
                  rows={2}
                  value={extraEnv}
                  placeholder="ANTHROPIC_SMALL_FAST_MODEL=claude-haiku"
                  onChange={(v) => set(relayExtraEnvAtom, v)}
                />
                <Input
                  label="额外 CLI 参数"
                  value={extraArgs}
                  placeholder="--no-telemetry"
                  onChange={(v) => set(relayExtraArgsAtom, v)}
                />
              </Stack>
            </Collapsible>

            <Switch
              label="启用此中转站"
              checked={enabled}
              onChange={(v) => set(relayEnabledAtom, v)}
            />

            <Row justify="end" gap="xs">
              <Button variant="ghost" onPress={() => set(relayFormOpenAtom, false)}>
                取消
              </Button>
              <Button
                disabled={probeBusy || !name.trim() || !baseUrl.trim()}
                onPress={() => {
                  void runAction(async () => {
                    const next = await plugin.request(
                      'profile.save',
                      cleanInput({
                        id: editId ?? undefined,
                        name: name.trim(),
                        protocol,
                        baseUrl: baseUrl.trim(),
                        authMode,
                        apiKeyEnvName: customKeyEnv.trim() || undefined,
                        apiKey: apiKey.trim() || undefined,
                        clearApiKey: clearKey,
                        probe: test ? { models: fetchedModels, test } : undefined,
                        defaultModel: defaultModel.trim() || undefined,
                        extraEnv: parseEnvText(extraEnv),
                        extraArgs: parseArgsText(extraArgs),
                        enabled
                      })
                    )
                    set(snapshotAtom, next)
                    set(relayFormOpenAtom, false)
                  })
                }}
              >
                保存中转站
              </Button>
            </Row>
          </Stack>
        </Card>
      ) : null}

      {snap.profiles.length === 0 ? (
        <EmptyState
          title="还没有添加中转站"
          description="点击右上角「新建中转站」，支持 Anthropic / OpenAI / Gemini / DeepSeek 及自定义环境变量。"
          icon="plug"
        />
      ) : (
        snap.profiles.map((profile) => (
          <Card
            key={profile.id}
            title={profile.name}
            description={`${profile.baseUrl} · ${profile.hasKey ? `密钥: ${profile.keyHint}` : '未设置密钥'}`}
          >
            <Stack gap="xs">
              <Row gap="xs" wrap align="center">
                <Badge tone={profile.enabled ? 'accent' : 'neutral'}>
                  {PROTOCOL_PRESETS[profile.protocol].label}
                </Badge>
                {profile.cachedModels.length > 0 ? (
                  <Badge tone="neutral">{profile.cachedModels.length} 个模型</Badge>
                ) : null}
                {profile.lastTest ? (
                  <Badge tone={profile.lastTest.ok ? 'success' : 'danger'}>
                    {profile.lastTest.ok ? `连通 ${profile.lastTest.latencyMs}ms` : '连接异常'}
                  </Badge>
                ) : null}
              </Row>
              <Row justify="end" gap="xs">
                <Button size="xs" variant="outline" onPress={() => openRelayEditor(profile)}>
                  编辑 / 测试
                </Button>
                <IconButton
                  icon="delete"
                  label={`删除中转站 ${profile.name}`}
                  size="xs"
                  variant="ghost"
                  tone="danger"
                  onPress={() => {
                    void runAction(async () => {
                      const next = await plugin.request('profile.delete', { id: profile.id })
                      set(snapshotAtom, next)
                    })
                  }}
                />
              </Row>
            </Stack>
          </Card>
        ))
      )}
    </Stack>
  )
}
