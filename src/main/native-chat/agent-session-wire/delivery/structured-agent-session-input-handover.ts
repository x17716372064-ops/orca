import {
  accountSwitchRefreshDue,
  createFreshInputAdmission
} from './structured-agent-session-fresh-input-admission'
import { assertRestartKeptConversation } from './structured-agent-session-lost-conversation'
import { StructuredAgentSessionInputNotAdmitted } from './structured-agent-session-input-admission'
import { waitForPromiseWithSignal } from '../../../../shared/concurrency/abort-signal-reason'
import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import {
  assertHandoverEvictedBinding,
  continuingStructuredAgentSessionInput,
  handoverHostBaseCallbacks,
  handoverHostOptionalCallbacks,
  isHandoverPermissionTransitionNeeded,
  resolveHandoverCatchFailure,
  resolveHandoverUnreadyChildCause,
  shouldAcquireHandoverPermission
} from './structured-agent-session-handing-over'
import {
  awaitToolsRefresh,
  launchRefreshDue,
  type StructuredAgentSessionDeliveryLoopDeps
} from './structured-agent-session-delivery-loop-deps'
import type {
  StructuredAgentSessionHostSession,
  StructuredAgentSessionProviderChild
} from '../host/structured-agent-session-host-types'
import {
  beginSubmissionHandover,
  type StructuredAgentSessionPendingHandover
} from './structured-agent-session-handover'
import {
  assertStructuredAgentSessionInputReady,
  rejectUnreadyInput,
  settleRestartSelection
} from './structured-agent-session-input-readiness'
import { providerStartupFailureFact } from '../startup/structured-agent-session-failure-text'
import {
  refusedStructuredAgentSessionStart,
  failedStructuredAgentSessionInputContinuation,
  type startThatFailedWhileQueued
} from '../startup/structured-agent-session-start-failure-row'
import { structuredAgentSessionEndedChildFailure } from '../termination/structured-agent-session-ended-child-failure'
import { sameProviderChild } from '../host/structured-agent-session-provider-child'
import { previousExitUnverifiableRefusal } from '../termination/structured-agent-session-child-close'

const unreached = { failure: agentSessionFailureFact('restartFailed', { neverReachedAgent: true }) }

type StartFailure = NonNullable<Awaited<ReturnType<typeof startThatFailedWhileQueued>>>

/** The scheduler's selected input keeps one handover while its exact child binding changes. */
export async function beginStructuredAgentSessionInputHandover(
  deps: StructuredAgentSessionDeliveryLoopDeps,
  sessionId: string,
  session: StructuredAgentSessionHostSession,
  awaitedChild: StructuredAgentSessionProviderChild,
  next: AgentJournalSubmission & { liveTurnId?: string },
  isDisposed: () => boolean
): Promise<StructuredAgentSessionPendingHandover | null> {
  let binding = awaitedChild
  let recorder = deps.recordRanOptions?.(sessionId, binding.fence, next)
  const ownsInput = () => deps.sessions.get(sessionId) === session
  const isBound = () => deps.sessions.get(sessionId) === session && session.child === binding
  const isCurrent = () => isBound() && !binding.close
  const toolsRefresh = () => launchRefreshDue(deps, sessionId, next.clientMessageId)
  const toolsDue = async () => (await toolsRefresh()) === 'due'
  const accountDue = (signal?: AbortSignal) =>
    accountSwitchRefreshDue(deps, sessionId, next.clientMessageId, signal)
  const validate = (signal?: AbortSignal) =>
    assertStructuredAgentSessionInputReady({
      deps,
      sessionId,
      session,
      binding,
      next,
      disposed: isDisposed(),
      signal
    })
  try {
    await validate()
  } catch (error) {
    if (!(error instanceof StructuredAgentSessionInputNotAdmitted) || !error.outcome) {
      throw error
    }
    await rejectUnreadyInput(session, next.clientMessageId, binding.fence, error.outcome)
    return null
  }
  const failureTextContext = await deps.failureTextContext(sessionId)
  return beginSubmissionHandover(
    {
      sessionId,
      journal: session.journal,
      fence: awaitedChild.fence,
      adapter: deps.adapter,
      agents: deps.agents,
      failureTextContext,
      record: () => deps.record(sessionId),
      turnContext: deps.turnContext,
      ...handoverHostOptionalCallbacks(deps, sessionId, accountDue),
      admitFreshInput: createFreshInputAdmission(
        deps,
        sessionId,
        next,
        () => binding,
        validate,
        toolsRefresh
      ),
      continueInput: async (signal, rebind, reason = 'auto') => {
        const failed = (
          cause: StartFailure['cause'],
          fence: number,
          startKey = next.clientMessageId
        ) =>
          failedStructuredAgentSessionInputContinuation(
            session.journal,
            failureTextContext,
            cause,
            fence,
            startKey
          )
        // Never reached a child; a kept child lacking the launch's tools gets nothing, so a retry works.
        const restartFailed = () =>
          deps.serialize(sessionId, () => failed(unreached, binding.fence))
        const run = <T>(fn: () => Promise<T>) =>
          waitForPromiseWithSignal(deps.serialize(sessionId, fn), signal)
        try {
          const mode = await run(async () => {
            await validate(signal)
            return reason === 'tools' || reason === 'replaced' || reason === 'account'
              ? null
              : deps.immediatePermission?.(sessionId)
          })
          const transitionNeeded = isHandoverPermissionTransitionNeeded(
            mode,
            reason,
            binding.permissionMode,
            Boolean(
              mode &&
              deps.adapter.permissionModeRequiresAcquisition?.(sessionId, mode) !== undefined
            )
          )
          if (
            transitionNeeded &&
            mode &&
            deps.adapter.settlePermissionTransition &&
            !(await waitForPromiseWithSignal(
              deps.adapter.settlePermissionTransition({
                sessionId,
                fence: binding.fence,
                mode,
                signal
              }),
              signal
            ))
          ) {
            deps.logger.warn('input handover permission transition failed', {
              scope: 'input-handover',
              sessionId,
              reason,
              fence: binding.fence,
              mode,
              bindingPermissionMode: binding.permissionMode
            })
            // oxlint-disable-next-line typescript/return-await -- this already records the failure; the catch must not record a second one
            return restartFailed()
          }
          // Outside the chat's lane, bounded: the kept child's replay acks on its own meanwhile.
          if (reason === 'tools' && (await awaitToolsRefresh(toolsRefresh, signal)) === 'pending') {
            deps.logger.warn('input handover tools refresh stayed pending', {
              scope: 'input-handover',
              sessionId,
              reason,
              fence: binding.fence
            })
            // oxlint-disable-next-line typescript/return-await -- this already records the failure; the catch must not record a second one
            return restartFailed()
          }
          const claim = await run(async () => {
            await validate(signal)
            if (
              !ownsInput() ||
              !continuingStructuredAgentSessionInput(session.journal, next.clientMessageId)
            ) {
              throw new Error('input continuation no longer owns its submission')
            }
            const latest = deps.immediatePermission?.(sessionId)
            const permissionAcquire = shouldAcquireHandoverPermission(
              reason,
              latest,
              binding.permissionMode,
              latest
                ? deps.adapter.permissionModeRequiresAcquisition?.(sessionId, latest)
                : undefined
            )
            // Past the hold a replay stays acked, so only 'due' (never 'pending') replaces a child.
            const acquire =
              reason === 'tools'
                ? await toolsDue()
                : reason === 'account'
                  ? await accountDue(signal)
                  : reason === 'replaced' || permissionAcquire
            if (!acquire) {
              return null
            }
            await (deps.stopPermissionTransitionChild
              ? deps.stopPermissionTransitionChild(sessionId, `input-${reason}`)
              : deps.retireOutgrownChild(sessionId, next.clientMessageId))
            signal?.throwIfAborted()
            const ended = session.lastEndedChild
            assertHandoverEvictedBinding({
              ownsInput: ownsInput(),
              hasChild: Boolean(session.child),
              ended,
              isSameBinding: Boolean(ended && sameProviderChild(ended, binding))
            })
            return deps.startProviderChild(sessionId, next)
          })
          if (!claim) {
            return { kind: 'ready', isCurrent }
          }
          const started = await waitForPromiseWithSignal(claim.outcome, signal)
          if (!started.ok) {
            // oxlint-disable-next-line typescript/return-await -- this already records the failure; the catch must not record a second one
            return deps.serialize(sessionId, () => {
              const cause = started.aborted
                ? { failure: agentSessionFailureFact('cancelled') }
                : refusedStructuredAgentSessionStart(deps.record(sessionId), started).cause
              return failed(cause, deps.conversationFence(sessionId))
            })
          }
          const child = deps.sessions.get(sessionId)?.child
          const rebound = await run(async () => {
            signal?.throwIfAborted()
            const current = deps.sessions.get(sessionId)?.child
            if (
              !ownsInput() ||
              !current ||
              current !== child ||
              current.close ||
              current.phase !== 'ready'
            ) {
              const cause = resolveHandoverUnreadyChildCause({
                ended: session.lastEndedChild,
                child: child ?? undefined,
                sameChild: (a, b) => sameProviderChild(a, b as NonNullable<typeof child>),
                endedFailure: structuredAgentSessionEndedChildFailure,
                startFailedFact: { failure: agentSessionFailureFact('startFailed') }
              }) as StartFailure['cause']
              return failed(
                cause,
                child?.fence ?? deps.conversationFence(sessionId),
                child?.generation ?? next.clientMessageId
              )
            }
            binding = current
            await assertRestartKeptConversation(reason, next, sessionId, session, deps)
            recorder = deps.recordRanOptions?.(sessionId, binding.fence, next)
            await rebind(current.fence)
            await validate(signal)
            return null
          })
          return rebound ?? { kind: 'ready', isCurrent }
        } catch (error) {
          if (error instanceof StructuredAgentSessionInputNotAdmitted && error.outcome) {
            return { kind: 'failed', fence: binding.fence, outcome: error.outcome }
          }
          if (!signal?.aborted) {
            deps.logger.warn('input handover failed before restart completed', {
              scope: 'input-handover',
              sessionId,
              reason,
              fence: binding.fence,
              bindingClose: binding.close,
              isBound: isBound(),
              error: error instanceof Error ? error.message : String(error)
            })
          }
          const failureCause = resolveHandoverCatchFailure({
            aborted: Boolean(signal?.aborted),
            lastEndedChild: session.lastEndedChild,
            bindingClosedAndBound: Boolean(binding.close && isBound()),
            error,
            cancelledFact: { failure: agentSessionFailureFact('cancelled') },
            unverifiableRefusal: { refusal: previousExitUnverifiableRefusal() },
            startupFailureFact: (err) => ({ failure: providerStartupFailureFact(err) }),
            endedFailure: structuredAgentSessionEndedChildFailure
          }) as StartFailure['cause']
          return deps.serialize(sessionId, () =>
            failed(failureCause, deps.conversationFence(sessionId))
          )
        }
      },

      ...handoverHostBaseCallbacks(deps, sessionId),
      settled: (id) => settleRestartSelection(session, id),
      settleEndedInput: async (owner) => {
        if (session.lastEndedChild && sameProviderChild(session.lastEndedChild, binding)) {
          await deps.settleLeftovers?.(sessionId, owner)
        }
      },
      get recordRanOptions() {
        return recorder
      }
    },
    next,
    // Re-read right before the provider call, which runs outside the serialize.
    isCurrent,
    isBound
  )
}
