import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  EmptyState,
  files,
  Heading,
  plugin,
  read,
  Row,
  Separator,
  set,
  Stack,
  Text,
  Textarea
} from 'orca'
import { getAgentLabel } from './presets'
import type { RelayStateSnapshot } from './types'
import {
  snapshotAtom,
  infoBannerAtom,
  agentPreviewMapAtom,
  agentExtraEnvDraftAtom,
  agentExtraArgsDraftAtom,
  scopeFormOpenAtom,
  relayFormOpenAtom,
  importJsonAtom,
  reviewAtom,
  runAction
} from './panel-state'

export function LogsTab({ snap }: { snap: RelayStateSnapshot }) {
  const importText = read(importJsonAtom)

  return (
    <Stack gap="sm">
      <Row justify="between" align="center">
        <Heading level={3}>最近启动拦截记录</Heading>
        {snap.recentLogs.length > 0 ? (
          <Button
            size="xs"
            variant="ghost"
            onPress={() => {
              void runAction(async () => {
                const next = await plugin.request('logs.clear')
                set(snapshotAtom, next)
              })
            }}
          >
            清空记录
          </Button>
        ) : null}
      </Row>

      {snap.recentLogs.length === 0 ? (
        <EmptyState
          title="暂无启动拦截记录"
          description="新建代理终端时会自动记录命中的规则与注入的环境变量键名（不含密钥）。"
          icon="terminal"
        />
      ) : (
        <Stack gap="xs">
          {snap.recentLogs.slice(0, 15).map((entry) => (
            <Box key={entry.id} padding="xs" border radius="sm" background="card">
              <Stack gap="xs">
                <Row justify="between" align="center">
                  <Row gap="xs" align="center">
                    <Text size="xs" weight="semibold">
                      {getAgentLabel(entry.agentId)}
                    </Text>
                    <Badge
                      tone={
                        entry.source === 'workspace' ||
                        entry.source === 'project' ||
                        entry.source === 'global'
                          ? 'success'
                          : entry.source === 'direct'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {entry.source}
                    </Badge>
                  </Row>
                  <Text size="xs" muted>
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </Text>
                </Row>
                <Text size="xs" muted>
                  {entry.profileName ? `中转: ${entry.profileName}` : (entry.note ?? '沿用原配置')}
                  {entry.injectedEnvKeys.length > 0
                    ? ` · 注入: ${entry.injectedEnvKeys.join(', ')}`
                    : ''}
                </Text>
              </Stack>
            </Box>
          ))}
        </Stack>
      )}

      <Separator />

      <Card
        title="配置导入 / 导出"
        description="仅导出基础配置，排除专用密钥、额外环境变量、启动参数和探测缓存。分享前请检查名称、地址及模型。"
      >
        <Stack gap="sm">
          <Button
            size="sm"
            variant="outline"
            icon="download"
            onPress={() => {
              void runAction(async () => {
                const { json } = await plugin.request('state.export')
                const res = await files.saveAs({
                  suggestedName: 'orca-relay-config.json',
                  mimeType: 'application/json',
                  data: json
                })
                if (res.status === 'saved') {
                  set(infoBannerAtom, '已导出基础配置，额外变量和参数需要另行配置')
                }
              })
            }}
          >
            导出配置 JSON
          </Button>
          <Textarea
            label="粘贴配置 JSON 导入"
            rows={3}
            value={importText}
            placeholder='{"version":1,"profiles":[...]}'
            onChange={(v) => {
              set(reviewAtom, null)
              set(importJsonAtom, v)
            }}
          />
          <Button
            size="sm"
            disabled={!importText.trim()}
            onPress={() => {
              void runAction(async () => {
                const preview = read(reviewAtom)
                if (!preview || preview.json !== importText) {
                  const result = await plugin.request('state.inspect', { json: importText })
                  if (read(importJsonAtom) === importText) {
                    set(reviewAtom, {
                      json: importText,
                      summary: `将替换全部配置（包括高级参数），站点 ${snap.profiles.length} → ${result.profiles}，规则 ${snap.overrides.length} → ${result.overrides}，总开关${result.enabled ? '开启' : '关闭'}`
                    })
                  }
                  return
                }
                const next = await plugin.request('state.import', {
                  json: importText,
                  confirmed: true
                })
                set(reviewAtom, null)
                set(agentExtraEnvDraftAtom, {})
                set(agentExtraArgsDraftAtom, {})
                set(agentPreviewMapAtom, {})
                set(scopeFormOpenAtom, false)
                set(relayFormOpenAtom, false)
                set(snapshotAtom, next)
                set(importJsonAtom, '')
                set(infoBannerAtom, '配置已导入，请在中转站页补充对应 API Key')
              })
            }}
          >
            {read(reviewAtom) ? '确认替换配置' : '检查导入配置'}
          </Button>
          {read(reviewAtom) ? <Callout tone="warning">{read(reviewAtom)?.summary}</Callout> : null}
        </Stack>
      </Card>
    </Stack>
  )
}
