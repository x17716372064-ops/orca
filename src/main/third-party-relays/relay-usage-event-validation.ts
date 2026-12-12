import type { RelayUsageEvent } from '../../shared/third-party-relays/relay-usage-types'
import { isRecord } from '../../shared/third-party-relays/relay-json'

export type StoredTurnEvent = RelayUsageEvent & { turnKey: string }

export function isStoredTurnEvent(value: unknown): value is StoredTurnEvent {
  if (!isRecord(value)) {
    return false
  }
  const stringFields = ['turnKey', 'date', 'relayId', 'relayName', 'agent', 'model'] as const
  const numberFields = [
    'timestamp',
    'inputTokens',
    'outputTokens',
    'cachedReadTokens',
    'cachedWriteTokens',
    'thoughtTokens',
    'contextUsedTokens',
    'contextWindowTokens',
    'durationMs',
    'estimatedCostUsd',
    'cacheSavedUsd'
  ] as const
  return (
    stringFields.every((key) => typeof value[key] === 'string') &&
    numberFields.every((key) => typeof value[key] === 'number') &&
    (value.sourceType === 'official' || value.sourceType === 'relay') &&
    (value.sessionId === undefined || typeof value.sessionId === 'string') &&
    (value.turnId === undefined || typeof value.turnId === 'string') &&
    (value.failoverActive === undefined || typeof value.failoverActive === 'boolean') &&
    (value.ttftMs === undefined || typeof value.ttftMs === 'number')
  )
}
