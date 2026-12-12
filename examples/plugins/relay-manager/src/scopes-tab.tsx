import {
  Badge,
  Button,
  Callout,
  Card,
  EmptyState,
  IconButton,
  Input,
  plugin,
  read,
  Row,
  Select,
  set,
  Stack,
  Switch,
  Textarea
} from 'orca'
import { parseEnvText } from './env-builder'
import { getAgentLabel } from './presets'
import type { RelayStateSnapshot } from './types'
import {
  NONE_VALUE,
  ALL_AGENTS_VALUE,
  snapshotAtom,
  scopeEditingIdAtom,
  scopeFormOpenAtom,
  scopeTypeAtom,
  scopeTargetIdAtom,
  scopeAgentIdAtom,
  scopeModeAtom,
  scopeProfileIdAtom,
  scopeModelOverrideAtom,
  scopeExtraEnvAtom,
  scopeEnabledAtom,
  runAction,
  cleanInput,
  allAgentIds,
  openScopeEditor
} from './panel-state'

export function ScopesTab({ snap }: { snap: RelayStateSnapshot }) {
  const formOpen = read(scopeFormOpenAtom)
  const scopeType = read(scopeTypeAtom)
  const targetId = read(scopeTargetIdAtom)
  const agentId = read(scopeAgentIdAtom)
  const mode = read(scopeModeAtom)
  const profileId = read(scopeProfileIdAtom)
  const modelOverride = read(scopeModelOverrideAtom)
  const extraEnv = read(scopeExtraEnvAtom)
  const enabled = read(scopeEnabledAtom)
  const editingId = read(scopeEditingIdAtom)

  const targetOptions =
    scopeType === 'workspace'
      ? [
          { value: NONE_VALUE, label: '选择工作区...' },
          ...snap.workspaces.map((w) => ({
            value: w.id,
            label: `${w.projectName ? `${w.projectName} / ` : ''}${w.name}${w.branch ? ` (${w.branch})` : ''}`
          }))
        ]
      : [
          { value: NONE_VALUE, label: '选择项目...' },
          ...snap.projects.map((p) => ({ value: p.id, label: p.name }))
        ]

  const agentOptions = [
    { value: ALL_AGENTS_VALUE, label: '全部代理 (*)' },
    ...allAgentIds(snap).map((id) => ({ value: id, label: `${getAgentLabel(id)} (${id})` }))
  ]

  const profileOptions = [
    { value: NONE_VALUE, label: '选择中转站...' },
    ...snap.profiles.map((p) => ({ value: p.id, label: `${p.name} (${p.protocol})` }))
  ]

  const resolveScopeLabel = (): string => {
    if (scopeType === 'workspace') {
      const ws = snap.workspaces.find((w) => w.id === targetId)
      return ws ? `${ws.projectName ? `${ws.projectName}/` : ''}${ws.name}` : targetId
    }
    const proj = snap.projects.find((p) => p.id === targetId)
    return proj ? proj.name : targetId
  }

  return (
    <Stack gap="sm">
      <Callout tone="accent" title="优先级说明">
        工作区覆盖 &gt; 项目覆盖 &gt; 全局代理配置。沿用原配置时，其他中转仍可能生效。
      </Callout>

      <Row gap="xs" wrap>
        {snap.focused.workspaceId ? (
          <Button
            size="sm"
            variant="outline"
            icon="branch"
            onPress={() =>
              openScopeEditor({
                scopeType: 'workspace',
                scopeId: snap.focused.workspaceId ?? undefined
              })
            }
          >
            为当前工作区添加覆盖
          </Button>
        ) : null}
        {snap.focused.projectId ? (
          <Button
            size="sm"
            variant="outline"
            icon="folder"
            onPress={() =>
              openScopeEditor({
                scopeType: 'project',
                scopeId: snap.focused.projectId ?? undefined
              })
            }
          >
            为当前项目添加覆盖
          </Button>
        ) : null}
        <Button size="sm" icon="add" onPress={() => openScopeEditor({})}>
          新建覆盖规则
        </Button>
      </Row>

      {formOpen ? (
        <Card title={editingId ? '编辑覆盖规则' : '新建覆盖规则'}>
          <Stack gap="sm">
            <Select
              label="作用域类型"
              value={scopeType}
              options={[
                { value: 'workspace', label: '工作区 (Workspace)' },
                { value: 'project', label: '项目 (Project)' }
              ]}
              onChange={(v) => {
                set(scopeTypeAtom, v === 'project' ? 'project' : 'workspace')
                set(scopeTargetIdAtom, NONE_VALUE)
              }}
            />

            <Select
              label={scopeType === 'workspace' ? '目标工作区' : '目标项目'}
              value={targetId}
              options={targetOptions}
              onChange={(v) => set(scopeTargetIdAtom, v)}
            />

            <Select
              label="生效代理"
              value={agentId}
              options={agentOptions}
              onChange={(v) => set(scopeAgentIdAtom, v)}
            />

            <Select
              label="覆盖模式"
              value={mode}
              options={[
                { value: 'relay', label: '使用指定中转站' },
                { value: 'direct', label: '沿用代理原配置（跳过本插件）' }
              ]}
              onChange={(v) => set(scopeModeAtom, v === 'direct' ? 'direct' : 'relay')}
            />

            {mode === 'relay' ? (
              <>
                <Select
                  label="中转站"
                  value={profileId}
                  options={profileOptions}
                  onChange={(v) => set(scopeProfileIdAtom, v)}
                />
                <Input
                  label="模型覆盖（可选）"
                  value={modelOverride}
                  placeholder="留空跟随中转站默认"
                  onChange={(v) => set(scopeModelOverrideAtom, v)}
                />
                <Textarea
                  label="额外环境变量 (每行 KEY=VALUE)"
                  rows={2}
                  value={extraEnv}
                  onChange={(v) => set(scopeExtraEnvAtom, v)}
                />
              </>
            ) : null}

            <Switch
              label="启用此覆盖规则"
              checked={enabled}
              onChange={(v) => set(scopeEnabledAtom, v)}
            />

            <Row justify="end" gap="xs">
              <Button variant="ghost" onPress={() => set(scopeFormOpenAtom, false)}>
                取消
              </Button>
              <Button
                disabled={targetId === NONE_VALUE || (mode === 'relay' && profileId === NONE_VALUE)}
                onPress={() => {
                  void runAction(async () => {
                    const next = await plugin.request(
                      'override.save',
                      cleanInput({
                        id: editingId ?? undefined,
                        scopeType,
                        scopeId: targetId,
                        scopeLabel: resolveScopeLabel(),
                        agentId,
                        mode,
                        profileId: mode === 'direct' ? null : profileId,
                        modelOverride: modelOverride.trim() || undefined,
                        envOverrides: parseEnvText(extraEnv),
                        argsOverride:
                          snap.overrides.find((r) => r.id === editingId)?.argsOverride ?? [],
                        enabled
                      })
                    )
                    set(snapshotAtom, next)
                    set(scopeFormOpenAtom, false)
                  })
                }}
              >
                保存规则
              </Button>
            </Row>
          </Stack>
        </Card>
      ) : null}

      {snap.overrides.length === 0 ? (
        <EmptyState
          title="暂无项目/工作区覆盖"
          description="可为仓库或分支指定中转站，或沿用代理原配置。"
          icon="layers"
        />
      ) : (
        snap.overrides.map((ov) => {
          const relayName = snap.profiles.find((p) => p.id === ov.profileId)?.name ?? '未找到中转站'
          return (
            <Card
              key={ov.id}
              title={`${ov.scopeType === 'workspace' ? '工作区' : '项目'}: ${ov.scopeLabel}`}
              description={`代理: ${ov.agentId === '*' ? '全部(*)' : getAgentLabel(ov.agentId)} · ${
                ov.mode === 'direct' ? '沿用代理原配置' : `中转: ${relayName}`
              }`}
            >
              <Row justify="between" align="center">
                <Badge
                  tone={ov.enabled ? (ov.mode === 'direct' ? 'warning' : 'accent') : 'neutral'}
                >
                  {ov.enabled ? (ov.mode === 'direct' ? '跳过插件' : '中转覆盖') : '已停用'}
                </Badge>
                <Row gap="xs">
                  <Button
                    size="xs"
                    variant="ghost"
                    onPress={() => openScopeEditor({ override: ov })}
                  >
                    编辑
                  </Button>
                  <IconButton
                    icon="delete"
                    label="删除覆盖规则"
                    size="xs"
                    variant="ghost"
                    tone="danger"
                    onPress={() => {
                      void runAction(async () => {
                        const next = await plugin.request('override.delete', { id: ov.id })
                        set(snapshotAtom, next)
                      })
                    }}
                  />
                </Row>
              </Row>
            </Card>
          )
        })
      )}
    </Stack>
  )
}
