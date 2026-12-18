import { botTarget } from '@/lib/bot-hosts'
import { useAppStore } from '@/store'
import { forgetHostModelCatalogSnapshots } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import type { Bot } from '../../../../shared/bot-types'
import {
  applyCreatedBotRelayOverrideToConfig,
  type CreatedBotRelaySelection
} from '../../../../shared/third-party-relays/relay-bot-override'
import { parseRelayModelId } from '../../../../shared/third-party-relays/relay-resolution'
import type {
  RelayEffortLevel,
  RelayFastMode
} from '../../../../shared/third-party-relays/relay-types'

export type { CreatedBotRelaySelection }

type LaunchPayload = {
  model?: string
  options?: Record<string, string>
}

function toRelayEffort(raw: string | undefined): RelayEffortLevel | null {
  if (!raw) {
    return null
  }
  const normalized = raw.trim().toLowerCase()
  if (
    normalized === 'low' ||
    normalized === 'medium' ||
    normalized === 'high' ||
    normalized === 'xhigh' ||
    normalized === 'max'
  ) {
    return normalized
  }
  return null
}

function toRelayFastMode(options: Record<string, string> | undefined): RelayFastMode | null {
  if (!options) {
    return null
  }
  if (
    options.fastMode === 'true' ||
    options.serviceTier === 'fast' ||
    options.serviceTier === 'priority'
  ) {
    return 'fast'
  }
  if (options.fastMode === 'false' || options.serviceTier === 'default') {
    return 'standard'
  }
  return null
}

/**
 * Separates a relay-encoded model pick from `bot.launch` so `thirdPartyRelays.overrides` acts as
 * the single source of truth for relay routing and `bot.launch.model` stays clean for official use.
 */
export function splitBotCreateLaunch<T extends LaunchPayload>(
  launch: T | undefined
): {
  launchForCreate: T | undefined
  relaySelection: CreatedBotRelaySelection | null
} {
  if (!launch?.model) {
    return { launchForCreate: launch, relaySelection: null }
  }
  const parsed = parseRelayModelId(launch.model)
  if (!parsed) {
    return { launchForCreate: launch, relaySelection: null }
  }
  const { model: _omitted, ...rest } = launch
  const hasOtherFields =
    Object.keys(rest).length > 0 && (rest.options ? Object.keys(rest.options).length > 0 : true)
  return {
    launchForCreate: hasOtherFields ? (rest as T) : undefined,
    relaySelection: {
      profileId: parsed.profileId,
      modelId: parsed.modelId,
      effort: toRelayEffort(launch.options?.effort),
      fastMode: toRelayFastMode(launch.options)
    }
  }
}

export async function syncCreatedBotRelayOverride(
  bot: Bot,
  relaySelection: CreatedBotRelaySelection | null
): Promise<void> {
  if (!relaySelection) {
    return
  }
  const store = useAppStore.getState()
  const nextConfig = applyCreatedBotRelayOverrideToConfig(
    store.settings?.thirdPartyRelays,
    bot,
    relaySelection
  )
  await store.updateSettingsOrThrow({ thirdPartyRelays: nextConfig })
  forgetHostModelCatalogSnapshots(botTarget(bot))
}
