import { allowedAgentPermission } from '../../../../shared/agent-launch/permissions/agent-full-access-policy'
import { withoutBlockedFullAccessWords } from '../../../../shared/agent-launch/permissions/agent-full-access-args'
import { checkNamedEnvironment } from '../../../codex-accounts/runtime-home/routing/named-codex-launch-home'
import type { TargetAccount } from '../../../runtime/agent-session/launch/structured-agent-account-route'

import { sharedCodexServerPool } from '../../app-server/shared-servers/codex-shared-server-pool'
import { pooledRelayRunOf as codexPooledRunOf } from '../../../provider-relay/provider-relay-pooled-runs'
import { withSessionMcpToolsEnv } from '../../../mcp-servers/session-mcp-tools'
import { pathEnvRelativeTo } from '../../../../shared/shell/command-resolution/node-cli-command-resolution'
import { overlayEnvironmentVariables } from '../../../../shared/shell/launch/environment-overlay'
import { codexRelayProviderArgs } from './codex-relay-provider-args'
import { waitForPromiseWithSignal } from '../../../../shared/concurrency/abort-signal-reason'
import {
  assertStructuredAgentResolutionCurrent,
  resolutionSignal,
  resolveAgainAfterRefreshOnMissingProgram,
  type StructuredAgentCommand,
  type StructuredAgentResolutionOperation
} from '../../../native-chat/agent-launch/structured-agent-command-resolution'
// How a durable session record becomes a Codex process launch.
//
// Every input except the account is read back from the record the store already made durable,
// not from the call that triggered spawn. A client that attaches twice must land in the same
// working directory, and a resume must name the thread this session actually proved — never one
// a caller asks for, which is how a resume becomes a fork wearing a resume's name. The account
// follows the selection, as Claude chats do.

import {
  requireLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  resolvePreparedAccount,
  wantedCodexTarget,
  type CodexPreparedLaunchAccount
} from './codex-structured-launch-account'
export {
  classifyPreparedCodexLaunchAccount,
  codexRunAccount,
  type CodexPreparedLaunchAccount
} from './codex-structured-launch-account'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionProviderHandleChainHead } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { resolveCodexCommandAsync } from '../../../codex-cli/command'
import type { StructuredAgentLaunchPartResolver } from '../../../runtime/agent-session/launch/structured-agent-launch-composition'
import type { CodexStructuredLaunch } from '../session-lifecycle/codex-structured-session-state'
import { codexStructuredPermissionPolicy } from '../../../../shared/agent-launch/permissions/codex-permission-policy'
import * as launchArgs from './codex-structured-launch-args'
import {
  LEGACY_NATIVE_CHAT_VISUALS_DIR_ENV,
  NATIVE_CHAT_SCRATCH_DIR_ENV,
  withNativeChatVisualsEnv
} from '../../../native-chat/conversation-files/native-chat-visuals-delivery'
import { linkedSkillsSection } from '../../../native-chat/native-chat-skill-roots'
import {
  nothingExchangedOn,
  type SavedProviderTurnReads
} from '../../../native-chat/agent-session-journal/chat-reads/journal-provider-turn-saved'
import { readWindowsDiscoveryPath } from '../../../pty/environment/windows-app-path'

export type CodexStructuredLaunchPartDeps = {
  resolveLaunchArgs: () => Promise<string[]> | string[]
  savedSession: SavedProviderTurnReads
  /** The selected account's home, prepared for this start in `launchDirectory`; null keeps the record's. */
  prepareLaunchAccountHome?: (
    record: AgentSessionRecord,
    launchDirectory: string,
    accountFence?: AgentSessionAccountHome,
    targetAccount?: TargetAccount
  ) => Promise<AgentSessionAccountHome | CodexPreparedLaunchAccount | null>
  resolveCommand?: (options?: {
    pathEnv?: string | null
    homePath?: string
    signal?: AbortSignal
  }) => Promise<StructuredAgentCommand> | StructuredAgentCommand
  /** Threads share pooled app-servers, which the terminal daemon doesn't run. */
  sharedServers?: () => boolean
  /** This host's opt-in to Codex async compaction, read at each thread start/resume. */
  backgroundCompaction?: () => boolean
}

export type CodexStructuredInvocationDeps = Pick<
  CodexStructuredLaunchPartDeps,
  'resolveCommand'
> & {
  signal?: AbortSignal
  operation?: StructuredAgentResolutionOperation
  /** Fresh spawn environment, never persisted in the session record. */
  resolveEnvironment?: () => Promise<NodeJS.ProcessEnv>
  /** Refresh after a missing binary; absence disables retry. */
  refreshEnvironmentAfterMiss?: (askedAt: number) => Promise<void>
  /** Resolve relative PATH entries from the spawn directory; defaults to Orca's cwd. */
  resolveWorkingDirectory?: () => Promise<string> | string
}

/** The resolver's own shape, so a renamed field can't silently read as absent. */
export type CodexStructuredInvocation = StructuredAgentCommand & {
  environment: NodeJS.ProcessEnv | undefined
}

/** Keep session launches and catalog probes on the same binary/environment resolution path. */
export function resolveCodexStructuredInvocation(
  deps: CodexStructuredInvocationDeps
): Promise<CodexStructuredInvocation> {
  return resolveAgainAfterRefreshOnMissingProgram(
    () => readCodexStructuredInvocation(deps),
    deps.refreshEnvironmentAfterMiss,
    {
      env: ({ environment }) => environment,
      cwd: deps.resolveWorkingDirectory,
      signal: resolutionSignal(deps.signal, deps.operation)
    },
    deps.operation
  )
}

async function readCodexStructuredInvocation(
  deps: CodexStructuredInvocationDeps
): Promise<CodexStructuredInvocation> {
  const signal = resolutionSignal(deps.signal, deps.operation)
  assertStructuredAgentResolutionCurrent(deps.operation)
  const environment = await waitForPromiseWithSignal(
    Promise.resolve(deps.resolveEnvironment?.()),
    signal
  )
  assertStructuredAgentResolutionCurrent(deps.operation)
  const cwd = await waitForPromiseWithSignal(
    Promise.resolve(deps.resolveWorkingDirectory?.()),
    signal
  )
  assertStructuredAgentResolutionCurrent(deps.operation)
  signal?.throwIfAborted()
  const pathEnv = pathEnvRelativeTo(
    readWindowsDiscoveryPath(environment) ?? environment?.PATH ?? environment?.Path,
    cwd ?? process.cwd()
  )
  const homePath = environment?.HOME ?? environment?.USERPROFILE
  const options = {
    pathEnv,
    ...(homePath ? { homePath } : {}),
    ...(signal ? { signal } : {})
  }
  const invocation = deps.resolveCommand
    ? await waitForPromiseWithSignal(Promise.resolve(deps.resolveCommand(options)), signal)
    : { command: await resolveCodexCommandAsync(options), prefixArgs: [] }
  return { ...invocation, environment }
}

export function withLaunchModel(
  resolved: CodexStructuredLaunch,
  options: Readonly<Record<string, string>> | undefined
): CodexStructuredLaunch {
  if (options === undefined) {
    return resolved
  }
  const { model: _savedNextModel, ...settings } = resolved
  return { ...settings, ...(options.model ? { model: options.model } : {}) }
}

/** Derive resume identity from the durable record and the account from the selection. */
export function codexStructuredLaunchPart(
  deps: CodexStructuredLaunchPartDeps
): StructuredAgentLaunchPartResolver<CodexStructuredLaunch> {
  return async (basis) => {
    const { record } = basis
    const recordHome = requireLegacyAgentSessionAccountHome(record.accountHome)
    const effectiveEnvironment = async (): Promise<Record<string, string>> =>
      overlayEnvironmentVariables<string>(
        await basis.baseEnvironment(),
        basis.launchEnv(),
        process.platform
      )
    const {
      command,
      prefixArgs: resolvedPrefixArgs,
      configuredProgram
    } = await resolveCodexStructuredInvocation({
      ...(deps.resolveCommand ? { resolveCommand: deps.resolveCommand } : {}),
      refreshEnvironmentAfterMiss: basis.refreshAfterMissingProgram,
      resolveWorkingDirectory: basis.launchDirectory,
      resolveEnvironment: effectiveEnvironment
    })
    const environment = await effectiveEnvironment()
    if (basis.targetAccount) {
      await checkNamedEnvironment(basis, environment)
    }
    const args = launchArgs.codexStructuredLaunchArgs(await deps.resolveLaunchArgs())
    const head = agentSessionProviderHandleChainHead(record.providerHandleChain)
    const resumeThreadId = head?.handle.nativeId ?? null
    // Match the first turn's model to avoid duplicate prompt injection on a model switch.
    const model = record.options?.model
    const visuals = await basis.visuals()
    const launchDirectory = await basis.launchDirectory()
    const selection = await deps.prepareLaunchAccountHome?.(
      record,
      launchDirectory,
      basis.accountFence,
      wantedCodexTarget(basis)
    )
    const {
      accountHome,
      codexHome: rawCodexHome,
      launchAccount,
      checkNamed
    } = await resolvePreparedAccount(basis, selection, environment)
    const { codexHome, effectiveAccountHomePath } = await launchArgs.sanitizeCodexAccountHome(
      rawCodexHome,
      accountHome.path
    )
    const current = () =>
      basis.start?.current() !== false && basis.targetAccount?.current() !== false
    const placed = codexPooledRunOf(record.sessionId)
    const kept =
      placed !== null &&
      (basis.start
        ? await sharedCodexServerPool().preparePlacedRun(
            record.sessionId,
            { launchAccount, launch: { env: { CODEX_HOME: codexHome } } },
            basis.start,
            resumeThreadId
          )
        : true)
    if (!current()) {
      throw new Error('Codex launch superseded')
    }
    await launchArgs.moveCodexThreadIfAccountChanged({
      kept,
      passive: basis.start?.passive,
      resumeThreadId,
      accountHome,
      recordHome,
      sessionId: record.sessionId,
      current,
      checkNamed
    })
    const linkedSkills = await basis.linkedSkills()
    const developerInstructions = await basis.instructions(linkedSkillsSection(linkedSkills, []))
    const tools = await launchArgs.resolveCodexHostTools({
      basis,
      sessionId: record.sessionId,
      relays: !configuredProgram && !kept,
      environment,
      codexHome,
      launchDirectory,
      userArgs: args
    })
    const threadConfig = await launchArgs.resolveCodexThreadConfig(
      basis.readOnly,
      tools,
      codexHome,
      record.sessionId
    )
    // Codex saves a thread at its first turn; one that exchanged a turn lost its history, not nothing.
    // Turns written since this thread's creation fence ran on it, even before Codex echoed the send.
    // Ephemeral read-only threads are never saved to disk, so a cold retry always replaces them.
    const supersedeIfUnsaved =
      resumeThreadId !== null &&
      head?.origin === 'created' &&
      (basis.readOnly !== null ||
        (await nothingExchangedOn(
          deps.savedSession,
          record.sessionId,
          resumeThreadId,
          head.mintedAtFence
        )))
    // Again after the waits: a team rule can arrive while the launch resolves.
    const prefixArgs = withoutBlockedFullAccessWords('codex', resolvedPrefixArgs, configuredProgram)
    return {
      launch: {
        command,
        prefixArgs,
        // A custom command may be a wrapper that depends on its folder; it never shares a server.
        ...(configuredProgram ? { customCommand: true } : {}),
        // A token this app's tool relay issued for this run ends with it, so the agent does too.
        ...(tools.appBound ? { appBoundGrants: true as const } : {}),
        args: launchArgs.codexAppServerArgs(
          prefixArgs,
          codexHome,
          [...args, ...codexRelayProviderArgs(environment)],
          Boolean(basis.readOnly)
        ),
        codexHome: effectiveAccountHomePath,
        launchAccount,
        ...(checkNamed ? { checkNamed } : {}),
        resumeThreadId,
        ...(supersedeIfUnsaved ? { supersedeIfUnsaved } : {}),
        // Own settings leaves a new thread to config and a resumed thread to its saved policy.
        ...(basis.permissionMode === 'own'
          ? {}
          : {
              permissionPolicy: codexStructuredPermissionPolicy(
                allowedAgentPermission(basis.permissionMode ?? 'ask')
              )
            }),
        ...(model ? { model } : {}),
        ...(developerInstructions ? { developerInstructions } : {}),
        ...(visuals ? { visuals } : {}),
        // Refused even empty: a project linked later must then reach it as a list with paths.
        ...(linkedSkills.root
          ? {
              linkedSkillsRoot: linkedSkills.root.skillsRoot,
              linkedSkillsRefused: () =>
                basis.linkedSkillsRefused(linkedSkillsSection(linkedSkills, linkedSkills.projects))
            }
          : {}),
        ...(threadConfig ? { threadConfig } : {}),
        ...(basis.readOnly && threadConfig ? { readOnly: basis.readOnly } : {}),
        ...(basis.readOnly ? { ephemeral: true as const } : {}),
        ...(!basis.readOnly && deps.backgroundCompaction?.() === true
          ? { backgroundCompaction: true as const }
          : {})
      },
      env: withNativeChatVisualsEnv(
        withSessionMcpToolsEnv(
          {
            ...environment,
            ...(effectiveAccountHomePath ? { CODEX_HOME: effectiveAccountHomePath } : {})
          },
          tools
        ),
        visuals
      ),
      commandEnv: tools.commandEnv,
      // Clear inherited scratch paths that may belong to another chat.
      inheritedEnvToDelete: [
        ...(visuals ? [] : [NATIVE_CHAT_SCRATCH_DIR_ENV]),
        LEGACY_NATIVE_CHAT_VISUALS_DIR_ENV
      ],
      cliRuntimeCommand: command
    }
  }
}
