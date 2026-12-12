import type { OrcaWorkerApi } from 'orca/worker'
import { buildLaunchInjection, resolveEffectiveConfig } from './env-builder'
import { appendLaunchLog, getProfileSecret, loadState, saveState } from './store'
import { newId, isKnownAgent } from './worker-state'

export function registerLaunch(
  orca: OrcaWorkerApi,
  serial: <T>(action: () => Promise<T>) => Promise<T>
) {
  async function resolveProjectIdForWorkspace(workspaceId: string | null): Promise<string | null> {
    if (!workspaceId || !orca.host.has('workspace.list')) {
      return null
    }
    try {
      const res = await orca.host.call('workspace.list')
      return res.workspaces.find((ws) => ws.id === workspaceId)?.projectId ?? null
    } catch {
      return null
    }
  }

  orca.hooks.on('agent.launch.before', async (event, next) => {
    try {
      const state = await loadState(orca.storage)

      const projectId = await resolveProjectIdForWorkspace(event.workspaceId)
      const resolved = resolveEffectiveConfig(state, {
        agentId: event.agent,
        workspaceId: event.workspaceId,
        projectId
      })

      const apiKey = resolved.profile
        ? await getProfileSecret(orca.secrets, resolved.profile.id)
        : null
      const injection = buildLaunchInjection(resolved, apiKey, event.command, event.agent)

      const entry = {
        id: newId('log'),
        timestamp: Date.now(),
        agentId: event.agent,
        workspaceId: event.workspaceId,
        projectId,
        source: resolved.source,
        profileName: resolved.profile?.name ?? null,
        injectedEnvKeys: Object.keys(injection.env),
        note: resolved.reason
      }
      // Never put log I/O on the launch deadline.
      void serial(async () => {
        const latest = await loadState(orca.storage)
        if (event.agent && !isKnownAgent(latest, event.agent)) {
          latest.discoveredAgents.push(event.agent)
          latest.bindings[event.agent] = {
            agentId: event.agent,
            enabled: false,
            profileId: null,
            envOverrides: {},
            argsOverride: []
          }
        }
        await saveState(orca.storage, appendLaunchLog(latest, entry))
      }).catch(() => orca.log('[relay] 启动记录写入失败'))
      if (resolved.source === 'unresolved') {
        return { deny: resolved.reason }
      }
      if (!resolved.shouldInject) {
        return next(event)
      }

      return next({
        ...event,
        command: injection.command,
        env: {
          ...event.env,
          ...injection.env
        }
      })
    } catch (err) {
      orca.log(
        `[relay] agent.launch.before failed open: ${err instanceof Error ? err.message : String(err)}`
      )
      return next(event)
    }
  })

  return resolveProjectIdForWorkspace
}
