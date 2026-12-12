import {
  Badge,
  Box,
  Button,
  Callout,
  Heading,
  plugin,
  read,
  Row,
  set,
  Spinner,
  Stack,
  Switch,
  Tab,
  Tabs,
  Text
} from 'orca'
import type { RelayStateSnapshot } from './types'
import {
  snapshotAtom,
  activeTabAtom,
  errorBannerAtom,
  infoBannerAtom,
  runAction,
  refreshState
} from './panel-state'

export { setup } from './panel-state'
import { AgentsTab } from './agents-tab'
import { ScopesTab } from './scopes-tab'
import { RelaysTab } from './relays-tab'
import { LogsTab } from './logs-tab'
function HeaderSection({ snap }: { snap: RelayStateSnapshot }) {
  const activeCount = Object.values(snap.bindings).filter((b) => {
    if (!b.enabled || !b.profileId) {
      return false
    }
    return snap.profiles.some((p) => p.id === b.profileId && p.enabled)
  }).length

  return (
    <Box padding="sm" border radius="md" background="card">
      <Stack gap="xs">
        <Row justify="between" align="center">
          <Row gap="xs" align="center">
            <Heading level={3}>第三方中转管理</Heading>
            <Badge tone={snap.masterEnabled ? (activeCount > 0 ? 'accent' : 'neutral') : 'warning'}>
              {snap.masterEnabled ? `已启用 ${activeCount} 代理` : '已暂停'}
            </Badge>
          </Row>
          <Switch
            label="总开关"
            checked={snap.masterEnabled}
            onChange={(checked) => {
              void runAction(async () => {
                const next = await plugin.request('master.toggle', { enabled: checked })
                set(snapshotAtom, next)
              })
            }}
          />
        </Row>
        <Text size="xs" muted truncate>
          {snap.focused.workspaceId
            ? `当前工作区: ${snap.focused.displayName ?? snap.focused.workspaceId}${snap.focused.branch ? ` (${snap.focused.branch})` : ''}`
            : '当前未聚焦工作区（将按全局配置预览）'}
        </Text>
      </Stack>
    </Box>
  )
}

export default function Panel() {
  const snap = read(snapshotAtom)
  const activeTab = read(activeTabAtom)
  const errorBanner = read(errorBannerAtom)
  const infoBanner = read(infoBannerAtom)

  if (!snap) {
    return (
      <Stack gap="sm" align="center">
        {errorBanner ? (
          <>
            <Callout tone="danger" title="加载失败">
              {errorBanner}
            </Callout>
            <Button size="sm" variant="outline" icon="refresh" onPress={() => void refreshState()}>
              重试加载
            </Button>
          </>
        ) : (
          <Spinner label="正在加载第三方中转配置..." />
        )}
      </Stack>
    )
  }

  return (
    <Stack gap="sm">
      <HeaderSection snap={snap} />

      {errorBanner ? <Callout tone="danger">{errorBanner}</Callout> : null}
      {infoBanner ? <Callout tone="success">{infoBanner}</Callout> : null}

      <Tabs
        label="第三方中转管理"
        value={activeTab}
        onChange={(nextTab) => {
          set(activeTabAtom, nextTab)
          set(infoBannerAtom, null)
        }}
      >
        <Tab value="agents" label="代理" icon="bot">
          <AgentsTab snap={snap} />
        </Tab>
        <Tab value="scopes" label="覆盖" icon="layers">
          <ScopesTab snap={snap} />
        </Tab>
        <Tab value="relays" label="中转站" icon="globe">
          <RelaysTab snap={snap} />
        </Tab>
        <Tab value="logs" label="日志" icon="file-text">
          <LogsTab snap={snap} />
        </Tab>
      </Tabs>
    </Stack>
  )
}
