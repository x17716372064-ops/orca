import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { resolveStructuredAgentSessionForkIntent } from '../../../native-chat/agent-session-wire/acquisition/structured-agent-session-fork-intent'
import {
  captureStructuredAgentCliSource,
  structuredAgentCliSourceFromEvidence
} from '../../../native-chat/conversation-adoption/structured-agent-cli-source'
import type { OrcaRuntimeWithRestoreStructuredAgentSessionTabsOnce as RestoreStructuredAgentSessionTabsOnceMethods } from './structured-session-tab-restoration'
import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { OrcaRuntimeWithStructuredResumeFolderCheck } from './structured-session-resume-folder-check'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  resolveCommittedStructuredAgentSessionAdoptionIntent,
  requireUnownedStructuredAgentSessionAdoption,
  resolveStructuredAgentSessionAdoptionForCreate,
  type StructuredAgentSessionCreateIntentInput
} from '../../agent-session/ownership/structured-agent-session-create-adoption'
import { buildCreateSupportAdoption } from './structured-session-adopt-helper'
import type { AgentSessionAttachParams } from '../../../native-chat/agent-session-wire/acquisition/structured-agent-session-attach'
import { resolveHostStructuredAgentLaunchEnvironment } from '../../agent-session/launch/structured-agent-launch-support'
import { structuredAgentCreateSupportAt } from '../../agent-session/launch/structured-agent-create-support-at'
import type { StructuredAgentCreateSupportOptions } from '../../agent-session/launch/structured-agent-create-support-at'
import { structuredAgentRuntimeMetadata } from '../../agent-session/installation/structured-agent-runtime-metadata'
import { structuredLaunchSeedOptions } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import { hasPersistedStructuredAgentSessionStore } from './structured-session-store-presence'
import { ensureStructuredAgentSessionHostUnlessRefused } from '../../agent-session/installation/structured-agent-session-host-refusal'
import { ensureStructuredAgentSessionHostAfterStartupOpen } from '../../agent-session/installation/structured-agent-session-runtime'
import { isFloatingWorkspaceSelector } from '../../../../shared/workspace/identity/floating-workspace-worktree'
import { folderIdOfSelector } from '../../../../shared/workspace/identity/workspace-scope'
import {
  isLocalBotHomeDirectory,
  lookupFolderWorkspace
} from '../../../workspaces/cleanup/chat-history/deleted-bot-home-paths'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { registerStructuredSessionRelayAttribution } from '../../../third-party-relays/relay-usage-store'
import { ensureRelayGatewayPort } from '../../../third-party-relays/relay-gateway-server'
import { resolveFixedRelaySeedOptions } from '../../../../shared/third-party-relays/relay-bot-override'

export abstract class OrcaRuntimeWithGetStructuredAgentSessionCreateSupport extends OrcaRuntimeWithStructuredResumeFolderCheck {
  protected abstract restoreStructuredAgentSessionTabsOnce(
    ...args: Parameters<
      RestoreStructuredAgentSessionTabsOnceMethods['restoreStructuredAgentSessionTabsOnce']
    >
  ): ReturnType<
    RestoreStructuredAgentSessionTabsOnceMethods['restoreStructuredAgentSessionTabsOnce']
  >

  /** A workspace, or a repo a workspace is about to be created in, which runs where the repo does. */
  async getStructuredAgentSessionCreateSupport(
    place: string | { repo: string },
    agent: StructuredAgentId,
    options?: StructuredAgentCreateSupportOptions
  ): ReturnType<typeof structuredAgentCreateSupportAt> {
    const accountHome = () => this.resolveStructuredAgentAccountHome(agent, 'read')
    const at = { ...options, agent, runtime: this, accountHome }
    if (typeof place === 'string') {
      const target = () => this.resolveRuntimeFileTarget(place)
      const location = await this.resolveStructuredAgentSessionLocation(place)
      return structuredAgentCreateSupportAt({
        ...at,
        location,
        workspacePath: async () => (await target()).worktree.path
      })
    }
    const repo = await this.resolveRepoSelector(place.repo)
    const location = this.structuredAgentSessionLocationForRepo(repo)
    return structuredAgentCreateSupportAt({ ...at, location, workspacePath: async () => repo.path })
  }

  /** Use this runtime's registered definition to pin account home; reads/create must not install the host just to inspect it. */
  protected requireRegisteredStructuredAgent(agent: StructuredAgentId) {
    const definition = structuredAgentRuntimeMetadata(agent)?.definition
    if (!definition) {
      throw agentSessionRefusalError('structured_agent_session_unsupported', {
        reason: 'hostUnsupported'
      })
    }
    return definition
  }

  /** Share new-chat selection between create and createSupport so client pickers show what create will run. */
  structuredAgentSessionLaunchSeedOptions(
    agent: StructuredAgentId,
    source: 'chat' | 'configured' = 'configured'
  ): Record<string, string> | undefined {
    return structuredLaunchSeedOptions(this.requireStore().getSettings(), agent, source)
  }

  async resolveStructuredAgentSessionCreateIntent(
    input: StructuredAgentSessionCreateIntentInput
  ): Promise<AgentSessionAttachParams & { hostLaunchDirectory?: string }> {
    if (input.resumeFrom) {
      const { providerSessionId } = input.resumeFrom
      try {
        requireUnownedStructuredAgentSessionAdoption({
          host: getStructuredAgentSessionHost(),
          agent: input.agent,
          providerSessionId,
          selfSessionId: input.envelope.sessionId
        })
      } catch (ownerConflict) {
        // Refuse transfer from a live terminal or the chat's first send starts a second writer.
        await this.assertStructuredAdoptionTerminalWritersExited(input.agent, providerSessionId)
        throw ownerConflict
      }
    }
    const structuredAgentCliSourceEvidence =
      input.structuredAgentCliSourceEvidence ??
      (input.resumeFrom?.cliSource
        ? captureStructuredAgentCliSource(
            () => this.getAgentProviderSessionRows(),
            input.resumeFrom.cliSource,
            (source) => this.getStructuredAgentCliSourceRoute(source)
          )
        : undefined)
    const botFolderId = folderIdOfSelector(input.worktree)
    const botFolder = botFolderId
      ? lookupFolderWorkspace(this.requireStore(), botFolderId)
      : undefined
    const botHomeFolder = botFolder && !botFolder.connectionId ? botFolder.folderPath : undefined
    const hostLaunchDirectory = isFloatingWorkspaceSelector(input.worktree)
      ? (await this.resolveRuntimeFileTarget(input.worktree)).worktree.path
      : isLocalBotHomeDirectory(botHomeFolder)
        ? botHomeFolder
        : undefined
    // A fork runs where its source runs, and an adopted conversation where it was saved.
    const resolved = input.forkFrom
      ? await resolveStructuredAgentSessionForkIntent({
          ...input,
          forkFrom: input.forkFrom,
          host: getStructuredAgentSessionHost(),
          location: await this.resolveStructuredAgentSessionLocation(input.worktree)
        })
      : await this.resolveStructuredAgentSessionIntent(
          { ...input, structuredAgentCliSourceEvidence },
          this.structuredAgentAccountHomeResolver(
            input.agent,
            input.worktree,
            'launch',
            hostLaunchDirectory
          )
        )
    return !resolved.hostLaunchDirectory && hostLaunchDirectory
      ? { ...resolved, hostLaunchDirectory }
      : resolved
  }

  protected async resolveStructuredAgentSessionIntent(
    input: StructuredAgentSessionCreateIntentInput,
    resolveAccountHome:
      | ((
          context: {
            launchEnv: NodeJS.ProcessEnv
            location: {
              executionHostId: string
              wslDistro: string | null
              workspaceId: string
              workspaceKind: 'folder' | 'git-worktree'
            }
          },
          permissionMode?: string
        ) => AgentSessionAccountHome | Promise<AgentSessionAccountHome>)
      | null
  ): Promise<AgentSessionAttachParams & { hostLaunchDirectory?: string }> {
    const support = await this.getStructuredAgentSessionCreateSupport(input.worktree, input.agent, {
      resumesConversation: input.resumeFrom !== undefined
    })
    // Adopting a conversation reads the agent's own transcript, so only an agent registered with an
    // importer adopts.
    const transcriptImport = structuredAgentRuntimeMetadata(input.agent)?.transcriptImport
    if (!resolveAccountHome || !support.supported || (input.resumeFrom && !transcriptImport)) {
      throw agentSessionRefusalError('structured_agent_session_unsupported', {
        reason: 'hostUnsupported',
        ...(support.installation ? { agentInstallation: support.installation } : {})
      })
    }
    await this.accounts.prepareHostAgentLaunch(input.agent)
    await ensureRelayGatewayPort()
    const store = this.requireStore()
    const settings = store.getSettings()
    const seededOptions = structuredLaunchSeedOptions(
      input.resumeFrom ? { ...settings, agentLaunchChoices: undefined } : settings,
      input.agent,
      input.seedSource ?? 'configured'
    )
    const rawOptions = input.options ? { ...seededOptions, ...input.options } : seededOptions
    const { options: cleanOptions, rawSelectedModel } = resolveFixedRelaySeedOptions(
      'thirdPartyRelays' in settings ? settings.thirdPartyRelays : undefined,
      {
        agentId: input.agent,
        worktree: input.worktree,
        repos: store.getRepos?.(),
        seedOptions: rawOptions,
        explicitModel: input.options?.model
      }
    )
    const options = cleanOptions
    const launchEnv = this.structuredAgentLaunchEnv(
      input.agent,
      settings,
      input.worktree,
      rawSelectedModel,
      input.envelope.sessionId
    )
    const location = await this.resolveStructuredAgentSessionLocation(input.worktree)
    const definition = this.requireRegisteredStructuredAgent(input.agent)
    const host = getStructuredAgentSessionHost()
    const committedReplay = resolveCommittedStructuredAgentSessionAdoptionIntent({
      host,
      ...input,
      location,
      ...(options ? { options } : {})
    })
    if (committedReplay) {
      return committedReplay
    }
    const resumeFrom = input.resumeFrom
    if (resumeFrom) {
      await this.assertStructuredAdoptionTerminalWritersExited(
        input.agent,
        resumeFrom.providerSessionId
      )
    }
    const workspaceCwd = resumeFrom
      ? (await this.resolveRuntimeFileTarget(input.worktree)).worktree.path
      : ''
    const permissionMode = options?.[AGENT_CHAT_PERMISSION_MODE_OPTION_ID]
    const selectedAccountHome = await resolveAccountHome({ launchEnv, location }, permissionMode)
    // Adoption pins the transcript's actual account home; fresh-create defaults may open a blank conversation under the old name.
    const adoption =
      resumeFrom && transcriptImport
        ? await resolveStructuredAgentSessionAdoptionForCreate({
            settings,
            agent: input.agent,
            transcriptImport,
            providerSessionId: resumeFrom.providerSessionId,
            resolveTranscriptSource: () =>
              structuredAgentCliSourceFromEvidence({
                agent: input.agent,
                resumeFrom,
                workspaceId: location.workspaceId,
                evidence: input.structuredAgentCliSourceEvidence
              }),
            prepareCodexResume: this.prepareAiVaultSessionResumeFn ?? undefined,
            selectedAccountHome,
            launchEnv: await resolveHostStructuredAgentLaunchEnvironment(input.agent, settings),
            workspaceCwd: workspaceCwd
          })
        : null
    registerStructuredSessionRelayAttribution({
      sessionId: input.envelope.sessionId,
      agent: input.agent,
      thirdPartyRelays: 'thirdPartyRelays' in settings ? settings.thirdPartyRelays : undefined,
      workspaceId: location.workspaceId,
      selectedModel: rawSelectedModel
    })
    return {
      envelope: {
        sessionId: input.envelope.sessionId,
        clientOperationId: input.envelope.clientOperationId,
        expectedRuntimeFence: null,
        payloadFingerprint: ''
      },
      location,
      provider: input.agent,
      agent: input.agent,
      accountHome: adoption ? adoption.accountHome : selectedAccountHome,
      ...(cleanOptions ? { options: cleanOptions } : {}),
      ...buildCreateSupportAdoption({
        agent: input.agent,
        definition,
        transcriptImport,
        adoption,
        launchEnv,
        providerSessionId: input.resumeFrom?.providerSessionId,
        workspaceCwd
      }),
      runtimeKind: 'native'
    }
  }

  restoreStructuredAgentSessionTabs(): Promise<void> {
    this.structuredAgentSessionTabRestorePromise ??=
      this.restoreStructuredAgentSessionTabsOnce().then(
        () => {
          if (
            this.structuredAgentSessionInventoryUnverifiable ||
            !getStructuredAgentSessionHost()
          ) {
            this.structuredAgentSessionTabRestorePromise = null
          }
        },
        (error) => {
          this.structuredAgentSessionTabRestorePromise = null
          throw error
        }
      )
    return this.structuredAgentSessionTabRestorePromise
  }

  prepareStructuredAgentSessionStartupRestoration(): Promise<void> {
    this.structuredAgentSessionStartupRestorePromise ??= this.continueAfterStartupRestoration(
      this.prepareStructuredAgentSessionStartupRestorationOnce()
    ).catch((error) => {
      this.structuredAgentSessionStartupRestorePromise = null
      throw error
    })
    return this.structuredAgentSessionStartupRestorePromise
  }

  protected async prepareStructuredAgentSessionStartupRestorationOnce(): Promise<void> {
    const startup = this.structuredAgentSessionStartupOpen
    this.structuredAgentSessionStartupOpen = undefined
    if (!startup && !this.hasPersistedStructuredAgentSessionStore()) {
      return
    }
    // Load durable agent records before reconciling daemon inventory; refused hosts block only structured requests, not app startup.
    // This startup's refused open is its answer; a later chat request retries the install.
    const restored = await ensureStructuredAgentSessionHostUnlessRefused(() =>
      ensureStructuredAgentSessionHostAfterStartupOpen(startup?.opened, (request) =>
        this.ensureStructuredAgentSessionHost(request)
      )
    )
    if (restored !== false) {
      await this.refreshMobileSessionPtyRecords()
      await getStructuredAgentSessionHost()?.reconcileRestartLeases()
    }
  }

  protected hasPersistedStructuredAgentSessionStore(): boolean {
    return hasPersistedStructuredAgentSessionStore()
  }
}
