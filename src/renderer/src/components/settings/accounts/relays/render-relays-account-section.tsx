import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { ThirdPartyRelaysSection } from './ThirdPartyRelaysSection'

export function renderThirdPartyRelaysAccountSection({
  settings,
  updateSettings,
  matches,
  t
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
  matches: (
    entries: { title: string; description: string; keywords: string[] }[]
  ) => boolean
  t: (key: string, fallback: string) => string
}): React.JSX.Element | null {
  const matched = matches([
    {
      title: t(
        'auto.components.settings.accounts.AccountsPane.466d64a3e6',
        '第三方 API 中转 Third-Party Relays'
      ),
      description: t(
        'auto.components.settings.accounts.AccountsPane.a9e5b0466b',
        'Anthropic OpenAI Gemini DeepSeek Base URL API Key'
      ),
      keywords: [
        t('auto.components.settings.accounts.AccountsPane.665e191656', 'relay'),
        t('auto.components.settings.accounts.AccountsPane.fed96eb1f6', 'proxy'),
        t('auto.components.settings.accounts.AccountsPane.fdd87d0b2a', 'deepseek'),
        t('auto.components.settings.accounts.AccountsPane.bd0e179cb1', 'base url'),
        t('auto.components.settings.accounts.AccountsPane.ec76a78a6c', '中转')
      ]
    }
  ])
  if (!matched) {
    return null
  }
  return (
    <ThirdPartyRelaysSection
      key="third-party-relays"
      settings={settings}
      updateSettings={updateSettings}
    />
  )
}
