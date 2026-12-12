import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { extractModelIds, probeRelayModels } from './relay-client'
import * as main from './worker'

test('worker stores secret in secrets (not storage) and injects per-agent relay on launch hook', async () => {
  const host = mockHost({
    results: {
      'project.list': {
        projects: [{ id: 'proj-1', name: 'Demo', kind: 'git', hostId: 'local', path: 'D:/demo' }],
        truncated: false
      },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws-1',
            kind: 'worktree',
            name: 'main',
            projectId: 'proj-1',
            project: 'Demo',
            path: 'D:/demo',
            branch: 'main',
            hostId: 'local'
          }
        ],
        truncated: false
      },
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'Demo / main',
        terminals: []
      }
    }
  })

  const worker = await mountWorker(main, { host })

  const snapAfterSave = await worker.request('profile.save', {
    id: 'relay-claude',
    name: 'Anthropic Relay',
    protocol: 'anthropic',
    baseUrl: 'https://anthropic-relay.test',
    authMode: 'anthropic-token',
    apiKey: 'sk-ant-super-secret-1234',
    defaultModel: 'claude-sonnet-4-6',
    extraEnv: {},
    extraArgs: [],
    enabled: true
  })

  assert.equal(snapAfterSave.profiles.length, 1)
  assert.equal(snapAfterSave.profiles[0].hasKey, true)
  assert.ok(!JSON.stringify(host.data().storage).includes('sk-ant-super-secret-1234'))
  assert.equal(host.data().secrets['relay_key:relay-claude'], 'sk-ant-super-secret-1234')

  await worker.request('binding.save', {
    agentId: 'claude',
    enabled: true,
    profileId: 'relay-claude',
    envOverrides: {},
    argsOverride: []
  })

  const claudeLaunch = await worker.hooks.fire('agent.launch.before', {
    agent: 'claude',
    workspaceId: 'ws-1',
    workspaceKind: 'worktree',
    command: 'claude',
    env: { EXISTING_VAR: '1' }
  })
  assert.equal(claudeLaunch.kind, 'continue')
  assert.equal(claudeLaunch.event.env.ANTHROPIC_BASE_URL, 'https://anthropic-relay.test')
  assert.equal(claudeLaunch.event.env.ANTHROPIC_AUTH_TOKEN, 'sk-ant-super-secret-1234')
  assert.equal(claudeLaunch.event.env.EXISTING_VAR, '1')

  // 未配置的未来新代理不仅透传，还会被自动发现并记录
  const futureLaunch = await worker.hooks.fire('agent.launch.before', {
    agent: 'future-agent',
    workspaceId: 'ws-1',
    workspaceKind: 'worktree',
    command: 'future-agent',
    env: {}
  })
  assert.equal(futureLaunch.kind, 'continue')
  assert.deepEqual(futureLaunch.event.env, {})

  const snapAfterDiscovery = await worker.request('state.get')
  assert.ok(snapAfterDiscovery.discoveredAgents.includes('future-agent'))
  assert.equal(worker.refusals.length, 0)
  await worker.deactivate()
})

test('probeRelayModels parses OpenAI, Anthropic, and Gemini model payloads', async () => {
  assert.deepEqual(
    extractModelIds({
      data: [{ id: 'gpt-5-codex' }, { id: 'deepseek-chat' }]
    }),
    ['deepseek-chat', 'gpt-5-codex']
  )

  assert.deepEqual(
    extractModelIds({
      models: [{ name: 'models/gemini-2.5-pro' }, { name: 'models/gemini-2.5-flash' }]
    }),
    ['gemini-2.5-flash', 'gemini-2.5-pro']
  )

  const res = await probeRelayModels({
    protocol: 'deepseek',
    baseUrl: 'https://ds.example.com',
    authMode: 'deepseek-api-key',
    apiKey: 'sk-test',
    fetcher: async (url) => {
      assert.equal(String(url), 'https://ds.example.com/v1/models')
      return new Response(
        JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' }
        }
      )
    }
  })

  assert.equal(res.ok, true)
  assert.deepEqual(res.models, ['deepseek-chat', 'deepseek-reasoner'])
})
