import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Code,
  Collapsible,
  IconButton,
  Input,
  plugin,
  read,
  Row,
  Select,
  set,
  Stack,
  Switch,
  Text,
  Textarea
} from 'orca'
import { formatArgsText, formatEnvText, parseArgsText, parseEnvText } from './env-builder'
import { BUILTIN_AGENT_PRESETS, getAgentLabel, PROTOCOL_PRESETS } from './presets'
import type { AgentBinding, RelayStateSnapshot } from './types'
import {
  NONE_VALUE,
  snapshotAtom,
  customAgentInputAtom,
  agentPreviewMapAtom,
  agentExtraEnvDraftAtom,
  agentExtraArgsDraftAtom,
  runAction,
  cleanInput,
  allAgentIds
} from './panel-state'

function AgentCard({
  agentId,
  binding,
  snap
}: {
  agentId: string
  binding: AgentBinding
  snap: RelayStateSnapshot
}) {
  const label = getAgentLabel(agentId)
  const isBuiltin = BUILTIN_AGENT_PRESETS.some((p) => p.id === agentId)
  const boundProfile = snap.profiles.find((p) => p.id === binding.profileId) ?? null
  const preview = read(agentPreviewMapAtom)[agentId]
  const envDraftMap = read(agentExtraEnvDraftAtom)
  const argsDraftMap = read(agentExtraArgsDraftAtom)

  const envText = envDraftMap[agentId] ?? formatEnvText(binding.envOverrides)
  const argsText = argsDraftMap[agentId] ?? formatArgsText(binding.argsOverride)

  const profileOptions = [
    { value: NONE_VALUE, label: '选择中转站（未绑定）' },
    ...snap.profiles.map((p) => ({
      value: p.id,
      label: `${p.name} (${PROTOCOL_PRESETS[p.protocol].label})${p.enabled ? '' : ' [已停用]'}`
    }))
  ]

  const cachedModels = boundProfile?.cachedModels ?? []
  const modelOptions = [
    {
      value: NONE_VALUE,
      label: boundProfile?.defaultModel ? `跟随站点默认 (${boundProfile.defaultModel})` : '默认模型'
    },
    ...cachedModels.map((m) => ({ value: m, label: m }))
  ]

  const saveBinding = async (patch: Partial<AgentBinding>) => {
    const updated = cleanInput({
      agentId,
      ...patch
    })
    const next = await runAction(() => plugin.request('binding.save', updated))
    if (next) {
      set(snapshotAtom, next)
      const prev = await plugin.request(
        'preview.resolve',
        cleanInput({
          agentId,
          workspaceId: snap.focused.workspaceId
        })
      )
      set(agentPreviewMapAtom, { ...read(agentPreviewMapAtom), [agentId]: prev })
    }
  }

  return (
    <Card
      title={`${label} (${agentId})`}
      description={
        binding.enabled && boundProfile
          ? `中转: ${boundProfile.name}${binding.modelOverride ? ` · ${binding.modelOverride}` : ''}`
          : '未启用全局绑定'
      }
    >
      <Stack gap="sm">
        <Row justify="between" align="center">
          <Badge tone={binding.enabled && boundProfile?.enabled ? 'success' : 'neutral'}>
            {binding.enabled && boundProfile?.enabled ? '全局已绑定' : '全局未启用'}
          </Badge>
          <Row gap="xs" align="center">
            <Switch
              label="启用中转"
              checked={binding.enabled}
              onChange={(checked) => {
                void saveBinding({ enabled: checked })
              }}
            />
            {!isBuiltin ? (
              <IconButton
                icon="delete"
                label={`移除代理 ${agentId}`}
                variant="ghost"
                tone="danger"
                size="xs"
                onPress={() => {
                  void runAction(async () => {
                    const next = await plugin.request('binding.delete', { agentId })
                    set(snapshotAtom, next)
                  })
                }}
              />
            ) : null}
          </Row>
        </Row>

        <Select
          label="绑定中转站"
          value={binding.profileId ?? NONE_VALUE}
          options={profileOptions}
          onChange={(value) => {
            const nextProfileId = value === NONE_VALUE ? null : value
            void saveBinding({
              profileId: nextProfileId,
              enabled: Boolean(nextProfileId)
            })
          }}
        />

        {cachedModels.length > 0 ? (
          <Select
            label="从已获取模型选择"
            value={
              binding.modelOverride && cachedModels.includes(binding.modelOverride)
                ? binding.modelOverride
                : NONE_VALUE
            }
            options={modelOptions}
            onChange={(value) => {
              void saveBinding({ modelOverride: value === NONE_VALUE ? '' : value })
            }}
          />
        ) : null}

        <Input
          label="模型覆盖（可选，留空跟随中转站默认）"
          value={binding.modelOverride ?? ''}
          placeholder={boundProfile?.defaultModel || '例如 claude-sonnet-4-6 / deepseek-chat'}
          onChange={(value) => {
            void saveBinding({ modelOverride: value.trim() })
          }}
        />

        <Collapsible
          title="高级参数与实时注入预览"
          onChange={(open) => {
            if (open) {
              void plugin
                .request('preview.resolve', { agentId, workspaceId: snap.focused.workspaceId })
                .then((res) => {
                  set(agentPreviewMapAtom, { ...read(agentPreviewMapAtom), [agentId]: res })
                })
            }
          }}
        >
          <Stack gap="sm">
            <Textarea
              label="该代理专属环境变量 (每行 KEY=VALUE)"
              rows={2}
              value={envText}
              placeholder="HTTP_TIMEOUT=60000"
              onChange={(value) => {
                set(agentExtraEnvDraftAtom, { ...read(agentExtraEnvDraftAtom), [agentId]: value })
              }}
            />
            <Input
              label="追加 CLI 启动参数"
              value={argsText}
              placeholder="--verbose"
              onChange={(value) => {
                set(agentExtraArgsDraftAtom, { ...read(agentExtraArgsDraftAtom), [agentId]: value })
              }}
            />
            <Row justify="between">
              <Button
                size="xs"
                variant="outline"
                onPress={() => {
                  void plugin
                    .request('preview.resolve', { agentId, workspaceId: snap.focused.workspaceId })
                    .then((res) => {
                      set(agentPreviewMapAtom, { ...read(agentPreviewMapAtom), [agentId]: res })
                    })
                }}
              >
                刷新预览
              </Button>
              <Button
                size="xs"
                onPress={() => {
                  const parsedEnv = parseEnvText(envText)
                  const parsedArgs = parseArgsText(argsText)
                  void saveBinding({ envOverrides: parsedEnv, argsOverride: parsedArgs })
                }}
              >
                保存高级参数
              </Button>
            </Row>
            {preview ? (
              <Box padding="xs" border radius="sm" background="muted">
                <Stack gap="xs">
                  <Text size="xs" weight="medium">
                    生效来源: {preview.reason}
                  </Text>
                  {preview.env.length > 0 ? (
                    <Code block>
                      {preview.env.map((item) => `${item.key}=${item.value}`).join('\n')}
                    </Code>
                  ) : (
                    <Text size="xs" muted>
                      当前不追加环境变量
                    </Text>
                  )}
                </Stack>
              </Box>
            ) : null}
          </Stack>
        </Collapsible>
      </Stack>
    </Card>
  )
}

export function AgentsTab({ snap }: { snap: RelayStateSnapshot }) {
  const agentIds = allAgentIds(snap)
  const customInput = read(customAgentInputAtom)

  return (
    <Stack gap="sm">
      {snap.profiles.length === 0 ? (
        <Callout tone="accent" title="尚未配置中转站">
          请先切换到「中转站」标签页添加一个第三方中转站，然后在此为各个代理独立绑定。
        </Callout>
      ) : null}

      {agentIds.map((agentId) => {
        const binding: AgentBinding = snap.bindings[agentId] ?? {
          agentId,
          enabled: false,
          profileId: null,
          envOverrides: {},
          argsOverride: []
        }
        return <AgentCard key={agentId} agentId={agentId} binding={binding} snap={snap} />
      })}

      <Card title="添加自定义代理" description="适配新版本或自定义 CLI 代理 ID">
        <Row gap="xs" align="end">
          <Box grow>
            <Input
              label="代理 ID"
              labelHidden
              value={customInput}
              placeholder="输入 Orca 代理 ID，如 qoder / cursor"
              onChange={(v) => set(customAgentInputAtom, v)}
            />
          </Box>
          <Button
            icon="add"
            disabled={!customInput.trim()}
            onPress={() => {
              const id = customInput.trim()
              if (!id) {
                return
              }
              void runAction(async () => {
                const next = await plugin.request('agent.register', { agentId: id })
                set(snapshotAtom, next)
                set(customAgentInputAtom, '')
              })
            }}
          >
            添加
          </Button>
        </Row>
      </Card>
    </Stack>
  )
}
