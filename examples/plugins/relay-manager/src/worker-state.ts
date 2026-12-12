import type { OrcaWorkerApi } from 'orca/worker'
import { normalizeBaseUrl } from './env-builder'
import { BUILTIN_AGENT_PRESETS } from './presets'
import { buildProfileViews, getProfileSecret, loadState, saveState } from './store'
import type {
  FocusedWorkspaceInfo,
  OrcaProjectInfo,
  OrcaWorkspaceInfo,
  ProfileProbeInput,
  RelayStateSnapshot,
  RelayStoreState
} from './types'

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

export async function readOrcaTopology(orca: OrcaWorkerApi): Promise<{
  projects: OrcaProjectInfo[]
  workspaces: OrcaWorkspaceInfo[]
  focused: FocusedWorkspaceInfo
}> {
  let projects: OrcaProjectInfo[] = []
  let workspaces: OrcaWorkspaceInfo[] = []
  let focused: FocusedWorkspaceInfo = {
    workspaceId: null,
    displayName: null,
    branch: null,
    projectId: null,
    projectName: null
  }

  if (orca.host.has('project.list')) {
    try {
      const res = await orca.host.call('project.list')
      projects = res.projects
        .filter((p) => !p.hidden)
        .map((p) => ({
          id: p.id,
          name: p.name,
          kind: p.kind,
          hostId: p.hostId,
          path: p.path
        }))
    } catch {
      // 权限未就绪或宿主暂不支持时优雅降级
    }
  }

  if (orca.host.has('workspace.list')) {
    try {
      const res = await orca.host.call('workspace.list')
      workspaces = res.workspaces.map((w) => ({
        id: w.id,
        kind: w.kind,
        name: w.name,
        projectId: w.projectId ?? null,
        projectName: w.project ?? null,
        branch: w.branch,
        path: w.path,
        hostId: w.hostId
      }))
    } catch {
      // 忽略异常
    }
  }

  if (orca.host.has('workspace.readContext')) {
    try {
      const ctx = await orca.host.call('workspace.readContext')
      if (ctx) {
        const matched = ctx.workspaceId
          ? workspaces.find((w) => w.id === ctx.workspaceId)
          : undefined
        focused = {
          workspaceId: ctx.workspaceId ?? null,
          displayName: ctx.displayName,
          branch: ctx.branch,
          projectId: matched?.projectId ?? null,
          projectName: matched?.projectName ?? null
        }
      }
    } catch {
      // 忽略异常
    }
  }

  return { projects, workspaces, focused }
}

export function toJsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

export async function buildSnapshot(
  orca: OrcaWorkerApi,
  state: RelayStoreState
): Promise<RelayStateSnapshot> {
  const [profiles, topology] = await Promise.all([
    buildProfileViews(state.profiles, orca.secrets),
    readOrcaTopology(orca)
  ])

  return toJsonSafe({
    masterEnabled: state.masterEnabled,
    profiles,
    bindings: state.bindings,
    overrides: state.overrides,
    discoveredAgents: state.discoveredAgents,
    recentLogs: state.recentLogs,
    projects: topology.projects,
    workspaces: topology.workspaces,
    focused: topology.focused
  })
}

export async function updateStatusBar(orca: OrcaWorkerApi, state: RelayStoreState): Promise<void> {
  if (!orca.host.has('statusBar.update')) {
    return
  }
  const activeBindings = Object.values(state.bindings).filter((b) => {
    if (!b.enabled || !b.profileId) {
      return false
    }
    return state.profiles.some((p) => p.id === b.profileId && p.enabled)
  }).length
  const activeOverrides = state.overrides.filter((o) => o.enabled).length

  try {
    if (!state.masterEnabled) {
      await orca.host.call('statusBar.update', {
        id: 'relay-status',
        text: 'Relay: 已暂停',
        icon: 'globe',
        tone: 'neutral',
        tooltip: '第三方中转总开关已关闭（点击在侧边栏管理）'
      })
      return
    }
    const suffix = activeOverrides > 0 ? ` · ${activeOverrides} 覆盖` : ''
    await orca.host.call('statusBar.update', {
      id: 'relay-status',
      text: `Relay: ${activeBindings} 代理${suffix}`,
      icon: 'globe',
      tone: activeBindings > 0 || activeOverrides > 0 ? 'accent' : 'neutral',
      tooltip: `已启用 ${activeBindings} 个代理中转，${activeOverrides} 条工作区/项目覆盖`
    })
  } catch {
    // 非桌面环境或状态栏不可用时忽略
  }
}

export async function commitState(
  orca: OrcaWorkerApi,
  state: RelayStoreState
): Promise<RelayStateSnapshot> {
  await saveState(orca.storage, state)
  await updateStatusBar(orca, state)
  const snapshot = await buildSnapshot(orca, state)
  orca.panels.post('state.changed', snapshot)
  return snapshot
}

export async function resolveProbeApiKey(
  orca: OrcaWorkerApi,
  input: ProfileProbeInput
): Promise<string | null> {
  if (input.apiKey && input.apiKey.trim()) {
    return input.apiKey.trim()
  }
  if (input.profileId && !input.clearApiKey) {
    const saved = (await loadState(orca.storage)).profiles.find((p) => p.id === input.profileId)
    if (
      saved &&
      saved.baseUrl === normalizeBaseUrl(input.baseUrl) &&
      saved.protocol === input.protocol
    ) {
      return getProfileSecret(orca.secrets, input.profileId)
    }
  }
  return null
}

export function isKnownAgent(state: RelayStoreState, agentId: string): boolean {
  if (BUILTIN_AGENT_PRESETS.some((p) => p.id === agentId)) {
    return true
  }
  if (state.discoveredAgents.includes(agentId)) {
    return true
  }
  return Boolean(state.bindings[agentId])
}
