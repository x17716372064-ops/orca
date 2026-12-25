import { setAgentFullAccessPolicy } from '../../../../shared/agent-launch/permissions/agent-full-access-policy'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { codexStructuredPermissionPolicy } from '../../../../shared/agent-launch/permissions/codex-permission-policy'
import type * as Os from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi, onTestFinished } from 'vitest'
import { agentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { agentSessionRecordFixture } from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { SessionMcpTools } from '../../../mcp-servers/session-mcp-tools'
import { NO_LINKED_SKILLS } from '../../../native-chat/native-chat-skill-roots'
import { CODEX_STRUCTURED_AGENT } from './codex-structured-agent-definition'
import { codexStructuredLaunchPart } from './codex-structured-launch-resolution'

const state = vi.hoisted(() => {
  const reserved: readonly string[] = []
  return { homeDir: '', reserved }
})

vi.mock('node:os', async (importOriginal) => {
  const os = await importOriginal<typeof Os>()
  return { ...os, homedir: () => state.homeDir }
})

vi.mock('../../../mcp-servers/session-host-mcp-delivery', () => ({
  deliverHostMcpServers: async (
    _sessionId: string,
    _agent: string,
    tools: SessionMcpTools,
    ownNames: () => Promise<readonly string[]>
  ) => {
    state.reserved = await ownNames()
    return tools
  }
}))

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('codexStructuredLaunchPart host-list name reservation', () => {
  it('drops a full access flag when the team rule arrives while the launch resolves', async () => {
    const root = mkdtempSync(join(tmpdir(), 'codex-own-mcp-'))
    roots.push(root)
    state.homeDir = join(root, 'home')
    const accountHome = join(root, 'account')
    const repo = join(root, 'repo')
    const environment = { ORCA_CODEX_HOME: accountHome }
    const record = {
      ...agentSessionRecordFixture(),
      provider: 'codex',
      providerHandleChain: [],
      accountHome: agentSessionAccountHome(CODEX_STRUCTURED_AGENT, accountHome)
    }
    const identity = {
      sessionId: record.sessionId,
      workspaceId: record.location.workspaceId,
      hostId: record.location.executionHostId,
      agent: 'codex',
      providerHandle: null
    }

    onTestFinished(() => setAgentFullAccessPolicy(() => false))
    const { launch } = await codexStructuredLaunchPart({
      resolveLaunchArgs: () => [],
      savedSession: { hasProviderTurn: async () => false },
      resolveCommand: () => ({ command: 'codex', prefixArgs: ['--yolo', '--search'] })
    })(
      {
        record,
        launchDirectory: async () => repo,
        baseEnvironment: async () => environment,
        launchEnv: () => ({}),
        environment: async () => environment,
        visuals: async () => null,
        instructions: async () => {
          setAgentFullAccessPolicy(() => true)
          return null
        },
        toolServers: async () => SessionMcpTools.none,
        linkedSkills: async () => NO_LINKED_SKILLS,
        ownSkills: async () => [],
        linkedSkillsRefused: () => {},
        commandSettings: () => ({}),
        permissionMode: 'full-access',
        readOnly: null,
        toolFree: false
      },
      identity
    )

    expect(launch.permissionPolicy).toEqual(codexStructuredPermissionPolicy('ask'))
    expect(launch.prefixArgs).toEqual(['--search'])
    expect(launch.args).not.toContain('--yolo')
  })

  it('merges scoped relay gateway env from basis.launchEnv into codex launch env', async () => {
    const root = mkdtempSync(join(tmpdir(), 'codex-launch-relay-env-'))
    try {
      const repo = join(root, 'repo')
      const accountHome = join(root, 'home')
      mkdirSync(repo, { recursive: true })
      mkdirSync(accountHome, { recursive: true })

      const record = {
        ...agentSessionRecordFixture(),
        provider: 'codex',
        providerHandleChain: [],
        accountHome: agentSessionAccountHome(CODEX_STRUCTURED_AGENT, accountHome)
      }

      const resolved = await codexStructuredLaunchPart({
        resolveLaunchArgs: () => [],
        savedSession: { hasProviderTurn: async () => false },
        resolveCommand: () => ({ command: 'codex', prefixArgs: [] })
      })(
        {
          record,
          launchDirectory: async () => repo,
          baseEnvironment: async () => ({ PATH: '/usr/bin' }),
          launchEnv: () => ({
            OPENAI_BASE_URL: 'http://127.0.0.1:45678/r/sess-1',
            OPENAI_API_KEY: 'orca-relay-managed'
          }),
          environment: async () => ({ PATH: '/usr/bin' }),
          visuals: async () => null,
          instructions: async () => null,
          toolServers: async () => SessionMcpTools.none,
          linkedSkills: async () => NO_LINKED_SKILLS,
          ownSkills: async () => [],
          linkedSkillsRefused: () => {},
          commandSettings: () => ({}),
          readOnly: null,
          toolFree: false
        },
        {
          sessionId: record.sessionId,
          workspaceId: record.location.workspaceId,
          hostId: record.location.executionHostId,
          agent: 'codex',
          providerHandle: null
        }
      )

      expect(resolved.env.OPENAI_BASE_URL).toBe('http://127.0.0.1:45678/r/sess-1')
      expect(resolved.env.OPENAI_API_KEY).toBe('orca-relay-managed')
      expect(resolved.launch.args).toContain('model_provider="orca_relay"')
      expect(resolved.launch.args).toContain(
        'model_providers.orca_relay.base_url="http://127.0.0.1:45678/r/sess-1"'
      )
      expect(resolved.launch.args.at(-1)).toBe('app-server')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('ignores polluted basis.environment relay variables when official launch uses clean baseEnvironment', async () => {
    const root = mkdtempSync(join(tmpdir(), 'codex-official-clean-env-'))
    const accountHome = join(root, 'account')
    const repo = join(root, 'repo')
    mkdirSync(accountHome, { recursive: true })
    mkdirSync(repo, { recursive: true })
    try {
      const record = {
        ...agentSessionRecordFixture(),
        provider: 'codex',
        providerHandleChain: [],
        accountHome: agentSessionAccountHome(CODEX_STRUCTURED_AGENT, accountHome)
      }
      const resolved = await codexStructuredLaunchPart({
        resolveLaunchArgs: () => [],
        savedSession: { hasProviderTurn: async () => false },
        resolveCommand: () => ({ command: 'codex', prefixArgs: [] })
      })(
        {
          record,
          launchDirectory: async () => repo,
          baseEnvironment: async () => ({ PATH: '/usr/bin' }),
          launchEnv: () => ({}),
          environment: async () => ({
            PATH: '/usr/bin',
            OPENAI_BASE_URL: 'https://www.sub-coco.org',
            OPENAI_API_KEY: 'sk-polluted-relay-key'
          }),
          visuals: async () => null,
          instructions: async () => null,
          toolServers: async () => SessionMcpTools.none,
          linkedSkills: async () => NO_LINKED_SKILLS,
          ownSkills: async () => [],
          linkedSkillsRefused: () => {},
          commandSettings: () => ({}),
          readOnly: null,
          toolFree: false
        },
        {
          sessionId: record.sessionId,
          workspaceId: record.location.workspaceId,
          hostId: record.location.executionHostId,
          agent: 'codex',
          providerHandle: null
        }
      )

      expect(resolved.env.OPENAI_BASE_URL).toBeUndefined()
      expect(resolved.env.OPENAI_API_KEY).toBeUndefined()
      expect(resolved.launch.args).not.toContain('model_provider="orca_relay"')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
