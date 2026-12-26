import { join } from 'node:path'
import { BOT_IMPORT_REPLY_FILE } from '../../shared/bots/create/bot-import'
import { stampBotLinkOwners } from '../../shared/bot-link-owners'
import type { Bot } from '../../shared/bot-types'
import {
  applyBotUpdates,
  type BotCreateParams,
  type BotHostUpdates
} from '../../shared/rpc-contract/bots-params'
import { applyCreatedBotRelayOverrideToConfig } from '../../shared/third-party-relays/relay-bot-override'
import { getThirdPartyRelayStore } from '../third-party-relays/relay-secret-store'
import { findBotDeleteWorkspace, type BotStore } from './core/bot-controller-store'
import { type BotHomeFilesystem, botHomeFolder, writeBotHome } from './workspaces/bot-home'

export function applyBotRelaySelectionIfPresent(
  bot: Bot,
  relaySelection: BotCreateParams['relaySelection'] | undefined
): void {
  const relayStore = relaySelection ? getThirdPartyRelayStore() : null
  if (!relayStore || !relaySelection) {
    return
  }
  const nextRelays = applyCreatedBotRelayOverrideToConfig(
    relayStore.getSettings().thirdPartyRelays,
    bot,
    relaySelection
  )
  relayStore.updateSettings({ thirdPartyRelays: nextRelays }, { notifyListeners: true })
}

export async function teardownDeletedBotWorkspaceAndHome(args: {
  store: BotStore
  bot: Bot
  folderPath: string
  deleteFolder: boolean
  includePending: boolean
  deleteFolderWorkspace: (id: string) => Promise<unknown>
  removeTree: (path: string) => Promise<void>
  suspendSkillsSync: (botId: string, folderPath: string, fn: () => Promise<void>) => Promise<void>
}): Promise<void> {
  const workspace = findBotDeleteWorkspace(
    args.store,
    args.bot,
    args.folderPath,
    args.includePending
  )
  if (workspace) {
    await args.deleteFolderWorkspace(workspace.id)
  }
  await args.suspendSkillsSync(args.bot.id, args.folderPath, async () => {
    if (args.deleteFolder) {
      await args.removeTree(args.folderPath)
    }
    args.store.removeBot(args.bot)
  })
}

export async function writeImportedBotReply(args: {
  bot: Bot
  reply: string | undefined
  botsRoot: string
  filesystem: Pick<BotHomeFilesystem, 'makeDirectory' | 'writeText'>
}): Promise<void> {
  const reply = args.reply?.trim()
  if (!reply) {
    return
  }
  const home = botHomeFolder(args.bot, args.botsRoot)
  await args.filesystem.makeDirectory(join(home, 'import'))
  await args.filesystem.writeText(join(home, BOT_IMPORT_REPLY_FILE), `${reply}\n`)
}

export async function finalizeUpdatedBotSave(args: {
  store: BotStore
  bot: Bot
  updates: BotHostUpdates
  pictureChoice: boolean
  homeKnown: boolean
  accountUserId: string | null
  botsRoot: string
  filesystem: Pick<BotHomeFilesystem, 'makeDirectory' | 'writeText'>
  onWritten: (bot: Bot, next: Bot, renamed: boolean) => void
}): Promise<Bot> {
  const updated: Bot = { ...applyBotUpdates(args.bot, args.updates), updatedAt: Date.now() }
  if (args.pictureChoice) {
    delete updated.generatedOverMascot
    updated.avatarRevision = (args.bot.avatarRevision ?? 0) + 1
  }
  const next = stampBotLinkOwners(args.bot, updated, () => args.accountUserId)
  if (args.homeKnown || args.pictureChoice) {
    await writeBotHome(
      args.filesystem as BotHomeFilesystem,
      botHomeFolder(next, args.botsRoot),
      next
    )
  }
  if (next.name !== args.bot.name) {
    args.store.updateFolderWorkspace(args.bot.folderWorkspaceId, { name: next.name })
  }
  args.store.saveBot(next)
  args.onWritten(args.bot, next, next.name !== args.bot.name)
  return next
}
