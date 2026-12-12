import { assert, mockHost, mountWorker, test, mount } from 'orca/testing'
import * as main from './worker'
import * as panel from './panel'
import { createDefaultState } from './store'
import { parseConfig } from './config'
import { buildLaunchInjection, resolveEffectiveConfig } from './env-builder'
import { probeRelayModels } from './relay-client'
import type { RelayProfile, ScopeOverride, RelayStateSnapshot } from './types'

const p: RelayProfile = {
  id: 'p',
  protocol: 'openai',
  name: 'P',
  baseUrl: 'https://p.example',
  enabled: true,
  authMode: 'openai-api-key',
  extraEnv: {},
  extraArgs: [],
  defaultModel: 'default',
  cachedModels: ['old'],
  updatedAt: 1
}
const rule: ScopeOverride = {
  id: 'r',
  scopeType: 'project',
  scopeId: 'pr',
  scopeLabel: 'pr',
  agentId: 'codex',
  mode: 'direct',
  enabled: true,
  profileId: null,
  envOverrides: {},
  argsOverride: ['--verbose'],
  updatedAt: 1
}
const launch = {
  agent: 'codex',
  workspaceId: 'ws',
  workspaceKind: 'worktree' as const,
  command: 'codex',
  env: { OPENAI_BASE_URL: 'https://old.example' }
}
function seed() {
  const state = createDefaultState()
  state.profiles = [{ ...p }]
  state.bindings.codex = { ...state.bindings.codex, enabled: true, profileId: 'p' }
  return state
}
async function worker() {
  return mountWorker(main, { host: mockHost({ storage: { relay_manager_state: seed() } }) })
}
test('invalid or unconfirmed imports preserve paused state and profiles', async () => {
  const w = await worker()
  await w.request('master.toggle', { enabled: false })
  for (const data of [
    {},
    null,
    [],
    { ...seed(), version: 2 },
    { ...seed(), profiles: [] },
    { ...seed(), profiles: [p, p] },
    { ...seed(), overrides: [rule, rule] }
  ]) {
    await assert.rejects(w.request('state.import', { json: JSON.stringify(data), confirmed: true }))
  }
  const json = JSON.stringify(seed())
  await assert.rejects(w.request('state.import', { json, confirmed: false }))
  const before = await w.request('state.get')
  assert.equal(before.masterEnabled, false)
  assert.equal(before.profiles.length, 1)
  assert.equal((await w.request('state.inspect', { json })).profiles, 1)
  assert.equal((await w.request('state.import', { json, confirmed: true })).masterEnabled, true)
  await w.deactivate()
})
test('concurrent saves, discovery, logs and pause preserve all changes', async () => {
  const w = await worker()
  await Promise.all([
    ...Array.from({ length: 12 }, (_, i) => w.request('profile.save', { ...p, id: `a${i}` })),
    w.request('master.toggle', { enabled: false }),
    w.hooks.fire('agent.launch.before', { ...launch, agent: 'new-agent' })
  ])
  const s = await w.request('state.get')
  assert.equal(s.profiles.length, 13)
  assert.equal(s.masterEnabled, false)
  assert.equal(s.recentLogs.length, 1)
  assert.ok(s.discoveredAgents.includes('new-agent'))
  await w.deactivate()
})
test('binding edits merge against the latest saved fields', async () => {
  const w = await worker()
  await Promise.all([
    w.request('binding.save', { agentId: 'codex', enabled: false }),
    w.request('binding.save', { agentId: 'codex', modelOverride: 'm' })
  ])
  const b = (await w.request('state.get')).bindings.codex
  assert.equal(b.enabled, false)
  assert.equal(b.modelOverride, 'm')
  assert.equal(b.profileId, 'p')
  assert.ok(
    !(await w.request('binding.save', { agentId: 'codex', modelOverride: '' })).bindings.codex
      .modelOverride
  )
  await w.deactivate()
})
test('bypass preserves original environment and command without promising the endpoint', async () => {
  const w = await worker()
  await w.request('override.save', { ...rule, scopeType: 'workspace', scopeId: 'ws' })
  const r = await w.hooks.fire('agent.launch.before', launch)
  assert.equal(r.kind, 'continue')
  assert.deepEqual(r.event, launch)
  const preview = await w.request('preview.resolve', { agentId: 'codex', workspaceId: 'ws' })
  assert.equal(preview.source, 'direct')
  assert.deepEqual(preview.env, [])
  await w.deactivate()
})
test('reject non-model HTTP responses and timeouts', async () => {
  for (const body of ['<html>Welcome</html>', '{}', '{"data":[]}', '{"error":"oops"}']) {
    assert.equal(
      (await probeRelayModels({ ...p, fetcher: async () => new Response(body) })).ok,
      false
    )
  }
  assert.equal(
    (
      await probeRelayModels({
        ...p,
        fetcher: async () => {
          throw new Error('timeout')
        }
      })
    ).ok,
    false
  )
})
test('draft probes never write back and changing endpoints clears the saved result', async () => {
  const w = await worker()
  await w.request('profile.save', {
    ...p,
    probe: { models: ['a'], test: { ok: true, latencyMs: 2, message: 'ok', testedAt: 1 } }
  })
  await w.request('profile.fetchModels', { ...p, profileId: 'p', baseUrl: '' })
  assert.deepEqual((await w.request('state.get')).profiles[0].cachedModels, ['a'])
  const next = await w.request('profile.save', { ...p, baseUrl: 'https://other.example' })
  assert.deepEqual(next.profiles[0].cachedModels, [])
  assert.equal(next.profiles[0].lastTest, undefined)
  await w.deactivate()
})
test('duplicate active scopes rejected, wildcard and disabled alternatives allowed', async () => {
  const w = await worker()
  await w.request('override.save', rule)
  await assert.rejects(w.request('override.save', { ...rule, id: 'two' }))
  await w.request('override.save', { ...rule, id: 'two', enabled: false })
  await w.request('override.save', {
    ...rule,
    id: 'all',
    agentId: '*',
    mode: 'relay',
    profileId: 'p'
  })
  const s = await w.request('state.get')
  assert.equal(s.overrides.length, 3)
  assert.equal(resolveEffectiveConfig(s, { agentId: 'codex', projectId: 'pr' }).source, 'direct')
  assert.equal(resolveEffectiveConfig(s, { agentId: 'gemini', projectId: 'pr' }).source, 'project')
  await w.deactivate()
})
test('portable export omits free-form fields at all three levels and can be imported', async () => {
  const w = await worker()
  const extras = { envOverrides: { X: 'placeholder' }, argsOverride: ['placeholder'] }
  await w.request('profile.save', {
    ...p,
    extraArgs: extras.argsOverride,
    extraEnv: extras.envOverrides
  })
  await w.request('binding.save', { ...seed().bindings.codex, ...extras })
  await w.request('override.save', { ...rule, ...extras })
  const { json } = await w.request('state.export')
  assert.ok(!json.includes('placeholder'))
  assert.equal(parseConfig(json).bindings.codex.profileId, 'p')
  assert.deepEqual((await w.request('state.get')).profiles[0].extraArgs, ['placeholder'])
  await w.deactivate()
})
test('unknown project blocks accidental global fallback but permits explicit workspace', async () => {
  const host = mockHost({
    storage: { relay_manager_state: seed() },
    results: { 'workspace.list': { workspaces: [], truncated: true } }
  })
  const w = await mountWorker(main, { host })
  await w.request('override.save', rule)
  assert.equal(
    (await w.request('preview.resolve', { agentId: 'codex', workspaceId: 'ws' })).source,
    'unresolved'
  )
  assert.equal((await w.hooks.fire('agent.launch.before', launch)).kind, 'deny')
  await w.request('override.save', {
    ...rule,
    id: 'ws',
    scopeType: 'workspace',
    scopeId: 'ws',
    mode: 'relay',
    profileId: 'p'
  })
  assert.equal((await w.hooks.fire('agent.launch.before', launch)).kind, 'continue')
  await w.deactivate()
})
test('logging failure does not change launch decision', async () => {
  const w = await mountWorker(
    {
      default: (api) =>
        main.default({
          ...api,
          storage: {
            ...api.storage,
            get: async () => seed(),
            set: async () => {
              throw new Error('unavailable')
            }
          }
        })
    },
    { host: mockHost() }
  )
  const r = await w.hooks.fire('agent.launch.before', launch)
  assert.equal(r.kind, 'continue')
  assert.equal(r.event.env.OPENAI_BASE_URL, p.baseUrl)
  await w.request('state.get')
  assert.ok(w.logs.some((line) => line.includes('写入失败')))
  await w.deactivate()
})
test('explicit model takes precedence over profile default', () => {
  const resolved = resolveEffectiveConfig(seed(), { agentId: 'codex' })
  for (const agent of ['codex', 'gemini']) {
    for (const flag of ['--model chosen', '-m chosen', '--model=chosen', '-m=chosen']) {
      const command = `${agent} ${flag}`
      assert.equal(buildLaunchInjection(resolved, null, command, agent).command, command)
    }
    assert.deepEqual(
      buildLaunchInjection({ ...resolved, argsOverride: ['--model=chosen'] }, null, agent, agent)
        .appendedArgs,
      ['--model=chosen']
    )
  }
})
test('scope edit roundtrip retains stored command arguments', async () => {
  let args: string[] | undefined
  const snapshot: RelayStateSnapshot = {
    ...seed(),
    profiles: [{ ...p, hasKey: false }],
    overrides: [{ ...rule, mode: 'relay', profileId: 'p' }],
    projects: [{ id: 'pr', name: 'pr', kind: 'folder', hostId: null, path: '/example' }],
    workspaces: [],
    focused: {
      workspaceId: null,
      projectId: null,
      projectName: null,
      branch: null,
      displayName: null
    }
  }
  const host = mockHost({
    requests: {
      'state.get': () => snapshot,
      'override.save': (input) => {
        args = input.argsOverride
        return snapshot
      }
    }
  })
  const v = await mount(panel, { host })
  await v.select({ type: 'Tabs' }, 'scopes')
  await v.press({ text: '编辑' })
  await v.press({ text: '保存规则' })
  await v.settled()
  await v.unmount()
  assert.deepEqual(args, ['--verbose'])
})
