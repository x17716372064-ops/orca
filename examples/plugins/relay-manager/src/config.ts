import { PROTOCOL_PRESETS } from './presets'
import { record } from './record'
import { migrateState } from './store'
import type { RelayStoreState, ScopeOverride } from './types'

function requireValid(ok: unknown, field: string): asserts ok {
  if (!ok) {
    throw new Error(`配置无效，请检查${field}`)
  }
}

function id(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    !!value &&
    value.trim() === value &&
    value !== '__none__' &&
    !(value in Object.prototype)
  )
}

function checkExtras(env: unknown, args: unknown, model: unknown) {
  requireValid(
    record(env) && Object.entries(env).every(([k, v]) => id(k) && typeof v === 'string'),
    '环境变量'
  )
  requireValid(
    Array.isArray(args) && args.every((a) => typeof a === 'string' && a.trim()),
    '启动参数'
  )
  requireValid(model === undefined || typeof model === 'string', '模型')
}

export function checkRules(rules: ScopeOverride[]) {
  const keys = new Set<string>()
  for (const rule of rules) {
    if (!rule.enabled) {
      continue
    }
    const key = JSON.stringify([rule.scopeType, rule.scopeId, rule.agentId])
    if (keys.has(key)) {
      throw new Error('同一作用域和代理已有启用的规则，请编辑或停用原规则')
    }
    keys.add(key)
  }
}

export function parseConfig(json: string): RelayStoreState {
  const raw: unknown = JSON.parse(json)
  requireValid(
    record(raw) &&
      raw.version === 1 &&
      typeof raw.masterEnabled === 'boolean' &&
      Array.isArray(raw.profiles) &&
      Array.isArray(raw.overrides) &&
      record(raw.bindings) &&
      Array.isArray(raw.discoveredAgents) &&
      raw.discoveredAgents.every(id),
    '版本及必填字段'
  )
  const profiles = new Set<string>()
  for (const p of raw.profiles) {
    requireValid(
      record(p) &&
        id(p.id) &&
        !profiles.has(p.id) &&
        typeof p.name === 'string' &&
        p.name.trim() &&
        typeof p.enabled === 'boolean' &&
        typeof p.baseUrl === 'string' &&
        /^https?:\/\/[^/\s]+/i.test(p.baseUrl) &&
        typeof p.protocol === 'string' &&
        Object.hasOwn(PROTOCOL_PRESETS, p.protocol) &&
        Object.values(PROTOCOL_PRESETS)
          .find((item) => item.protocol === p.protocol)
          ?.authModes.some((m) => m.value === p.authMode) &&
        (p.apiKeyEnvName === undefined || typeof p.apiKeyEnvName === 'string'),
      '中转站或重复 ID'
    )
    new URL(p.baseUrl)
    checkExtras(p.extraEnv, p.extraArgs, p.defaultModel)
    profiles.add(p.id)
  }
  for (const [key, b] of Object.entries(raw.bindings)) {
    requireValid(
      id(key) &&
        record(b) &&
        key === b.agentId &&
        typeof b.enabled === 'boolean' &&
        (b.profileId === null || (id(b.profileId) && profiles.has(b.profileId))),
      '代理绑定或中转站引用'
    )
    checkExtras(b.envOverrides, b.argsOverride, b.modelOverride)
  }
  const rules = new Set<string>()
  for (const r of raw.overrides) {
    requireValid(
      record(r) &&
        id(r.id) &&
        !rules.has(r.id) &&
        id(r.agentId) &&
        id(r.scopeId) &&
        (r.scopeType === 'project' || r.scopeType === 'workspace') &&
        typeof r.enabled === 'boolean' &&
        ((r.mode === 'direct' && r.profileId === null) ||
          (r.mode === 'relay' && id(r.profileId) && profiles.has(r.profileId))),
      '覆盖规则或中转站引用'
    )
    checkExtras(r.envOverrides, r.argsOverride, r.modelOverride)
    rules.add(r.id)
  }
  const state = migrateState(raw)
  checkRules(state.overrides)
  for (const profile of state.profiles) {
    profile.cachedModels = []
    delete profile.lastTest
  }
  return state
}

// Free-form fields and probe responses cannot be reliably redacted by key name.
export function exportConfig(state: RelayStoreState) {
  const profiles = state.profiles.map(
    ({ lastTest: _test, cachedModels: _models, extraEnv: _env, extraArgs: _args, ...p }) => {
      const url = new URL(p.baseUrl)
      if (
        !/^https?:$/.test(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      ) {
        throw new Error('导出前请移除站点地址中的用户信息、查询参数和片段')
      }
      return { ...p, extraEnv: {}, extraArgs: [] }
    }
  )
  const omitExtras = <T extends { envOverrides: Record<string, string>; argsOverride: string[] }>(
    item: T
  ) => ({ ...item, envOverrides: {}, argsOverride: [] })
  const bindings = Object.fromEntries(
    Object.entries(state.bindings).map(([key, b]) => [key, omitExtras(b)])
  )
  const json = JSON.stringify(
    {
      version: 1,
      masterEnabled: state.masterEnabled,
      profiles,
      bindings,
      overrides: state.overrides.map(omitExtras),
      discoveredAgents: state.discoveredAgents
    },
    null,
    2
  )
  parseConfig(json)
  return { json }
}
