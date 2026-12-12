import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { RelayStateSnapshot } from './types'

function createMockSnapshot(): RelayStateSnapshot {
  return {
    masterEnabled: true,
    profiles: [
      {
        id: 'relay-1',
        name: 'OneAPI',
        protocol: 'anthropic',
        baseUrl: 'https://oneapi.example.com',
        authMode: 'anthropic-token',
        defaultModel: 'claude-sonnet-4-6',
        extraEnv: {},
        extraArgs: [],
        enabled: true,
        cachedModels: ['claude-sonnet-4-6', 'claude-opus-4-6'],
        hasKey: true,
        keyHint: 'sk-on****1234',
        updatedAt: 1
      }
    ],
    bindings: {
      claude: {
        agentId: 'claude',
        enabled: true,
        profileId: 'relay-1',
        envOverrides: {},
        argsOverride: []
      },
      deepseek: {
        agentId: 'deepseek',
        enabled: false,
        profileId: null,
        envOverrides: {},
        argsOverride: []
      }
    },
    overrides: [],
    discoveredAgents: [],
    recentLogs: [],
    projects: [
      { id: 'proj-1', name: 'DemoProject', kind: 'git', hostId: 'local', path: 'D:/demo' }
    ],
    workspaces: [
      {
        id: 'ws-1',
        kind: 'worktree',
        name: 'main',
        projectId: 'proj-1',
        projectName: 'DemoProject',
        branch: 'main',
        path: 'D:/demo',
        hostId: 'local'
      }
    ],
    focused: {
      workspaceId: 'ws-1',
      displayName: 'DemoProject / main',
      branch: 'main',
      projectId: 'proj-1',
      projectName: 'DemoProject'
    }
  }
}

test('panel renders agents, relays, scopes tabs and supports test/fetch actions', async () => {
  let current = createMockSnapshot()

  const host = mockHost({
    requests: {
      'state.get': () => current,
      'master.toggle': ({ enabled }) => {
        current = { ...current, masterEnabled: enabled }
        return current
      },
      'profile.test': () => ({
        ok: true,
        latencyMs: 42,
        status: 200,
        message: '连接成功 (42ms)，获取到 2 个模型',
        testedAt: Date.now()
      }),
      'profile.fetchModels': () => ({
        ok: true,
        latencyMs: 55,
        status: 200,
        models: ['claude-sonnet-4-6', 'claude-opus-4-6'],
        message: '连接成功 (55ms)，获取到 2 个模型'
      })
    }
  })

  const view = await mount(panel, { host })
  assert.ok(view.find({ text: /第三方中转管理/ }))
  assert.ok(view.find({ text: /Claude Code \(claude\)/ }))
  assert.ok(view.find({ text: /DeepSeek \(deepseek\)/ }))

  // 切换到中转站标签页并测试编辑与连通性探测
  await view.select({ type: 'Tabs' }, 'relays')
  assert.ok(view.find({ label: 'OneAPI' }))
  await view.press({ text: '编辑 / 测试' })
  await view.press({ text: '测试连接' })
  await view.settled()
  assert.ok(
    view.find({ text: /42ms/ }),
    `Expected 42ms in view, summary: ${JSON.stringify(view.summary())}`
  )

  await view.press({ text: '获取模型' })
  await view.settled()
  assert.ok(
    view.find({ text: /55ms/ }),
    `Expected 55ms in view, summary: ${JSON.stringify(view.summary())}`
  )

  // 切换到项目/工作区标签页
  await view.select({ type: 'Tabs' }, 'scopes')
  assert.ok(view.find({ text: /为当前工作区添加覆盖/ }))

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
