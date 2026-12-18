import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  encodeRelayModelId,
  parseRelayModelId,
  resolveRelayConfigForLaunch
} from '../../../../../../shared/third-party-relays/relay-resolver'
import { withThirdPartyRelaySessionChoices } from './apply-relay-model-catalog'

function normalizeRelayWorktreeId(workspaceId?: string | null): string | null {
  if (!workspaceId) {
    return null
  }
  return workspaceId.startsWith('id:') ? workspaceId.slice(3) : workspaceId
}

function resolveProjectId(workspaceId?: string | null): string | null {
  const state = useAppStore.getState()
  const normalized = normalizeRelayWorktreeId(workspaceId)
  const sepIndex = normalized ? normalized.indexOf('::') : -1
  const candidateRepoId = sepIndex > 0 && normalized ? normalized.slice(0, sepIndex) : null
  return candidateRepoId && state.repos.some((repo) => repo.id === candidateRepoId)
    ? candidateRepoId
    : null
}

export function useRelaySessionModelChoices(
  model: SessionOptionDescriptor,
  relayContext: { sessionId?: string; agent: string; worktree?: string | null } | undefined,
  onSetOption: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
) {
  const thirdPartyRelays = useAppStoreKey('settings', (settings) => settings?.thirdPartyRelays)
  const [pickedRelayModel, setPickedRelayModel] = useState<string | null>(null)
  useEffect(() => {
    const sessionId = relayContext?.sessionId
    const getRoute = window.api?.thirdPartyRelays?.getSessionRoute
    if (!sessionId || !getRoute) {
      setPickedRelayModel(null)
      return
    }
    let cancelled = false
    void getRoute(sessionId).then((route) => {
      if (cancelled) {
        return
      }
      setPickedRelayModel(
        route?.profileId && route.modelId
          ? encodeRelayModelId(route.profileId, route.modelId)
          : null
      )
    })
    return () => {
      cancelled = true
    }
  }, [relayContext?.sessionId, thirdPartyRelays])

  const choices = useMemo(
    () =>
      model.kind.type === 'select'
        ? withThirdPartyRelaySessionChoices(
            model.kind.choices,
            relayContext?.agent,
            relayContext?.worktree,
            thirdPartyRelays
          )
        : [],
    [model.kind, relayContext?.agent, relayContext?.worktree, thirdPartyRelays]
  )
  const rawModel =
    model.fallbackModel ?? (model.kind.type === 'select' ? model.kind.currentValue : undefined)
  const configuredRelayModel = useMemo(() => {
    if (!relayContext?.agent || !thirdPartyRelays) {
      return null
    }
    const normalizedWorktree = normalizeRelayWorktreeId(relayContext.worktree)
    const resolved = resolveRelayConfigForLaunch(thirdPartyRelays, {
      agentId: relayContext.agent,
      workspaceId: normalizedWorktree,
      projectId: resolveProjectId(normalizedWorktree)
    })
    if (!resolved.shouldInject || !resolved.profile || resolved.autoFallbackToRelay) {
      return null
    }
    if (resolved.coexistWithOfficial && rawModel && !parseRelayModelId(rawModel)) {
      return null
    }
    const targetModelId = (resolved.modelOverride || resolved.profile.defaultModel || '').trim()
    if (!targetModelId) {
      return null
    }
    const encoded =
      relayContext.agent === 'dsh'
        ? `orca-relay/${targetModelId}`
        : encodeRelayModelId(resolved.profile.id, targetModelId)
    return choices.some((c) => c.value === encoded) ? encoded : null
  }, [relayContext?.agent, relayContext?.worktree, thirdPartyRelays, choices, rawModel])

  const currentValue = useMemo(() => {
    if (pickedRelayModel && choices.some((c) => c.value === pickedRelayModel)) {
      return pickedRelayModel
    }
    if (configuredRelayModel) {
      return configuredRelayModel
    }
    return rawModel
  }, [rawModel, pickedRelayModel, configuredRelayModel, choices])

  const selectModel = (value: string) => {
    const parsed = parseRelayModelId(value)
    setPickedRelayModel(parsed ? value : null)
    if (relayContext?.sessionId && window.api?.thirdPartyRelays?.setSessionRoute) {
      void window.api.thirdPartyRelays.setSessionRoute({
        sessionId: relayContext.sessionId,
        profileId: parsed ? parsed.profileId : null,
        modelId: parsed ? parsed.modelId : value
      })
    }
    onSetOption(model, parsed ? parsed.modelId : value)
  }

  return { choices, currentValue, selectModel }
}
