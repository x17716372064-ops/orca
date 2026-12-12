import { Globe, Trash2 } from 'lucide-react'
import { Badge } from '../../../ui/badge'
import { Button } from '../../../ui/button'
import { RELAY_PROTOCOL_PRESETS } from '../../../../../../shared/third-party-relays/relay-presets'
import type {
  RelayProfile,
  RelaySecretMeta
} from '../../../../../../shared/third-party-relays/relay-types'
import { useTranslate } from '@/i18n/use-translate'

export function RelayProfilesList({
  profiles,
  secretsMeta,
  onEdit,
  onDelete
}: {
  profiles: RelayProfile[]
  secretsMeta: Record<string, RelaySecretMeta>
  onEdit: (profile: RelayProfile) => void
  onDelete: (profile: RelayProfile) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="space-y-3">
      {profiles.length === 0 ? (
        <div className="rounded-md border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
          {t(
            'auto.components.settings.accounts.relays.ThirdPartyRelaysSection.0232eab7ba',
            '还没有中转站，点击上方「添加中转站」即可配置（支持 Anthropic / OpenAI / Gemini / DeepSeek）。'
          )}
        </div>
      ) : (
        profiles.map((profile) => {
          const meta = secretsMeta[profile.id]
          return (
            <div
              key={profile.id}
              className="flex items-center justify-between gap-3 rounded-lg border bg-card/50 p-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <Globe className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="text-sm font-medium truncate">{profile.name}</span>
                  <Badge variant="outline">{RELAY_PROTOCOL_PRESETS[profile.protocol].label}</Badge>
                  {profile.cachedModels.length > 0 ? (
                    <Badge variant="secondary">
                      {profile.cachedModels.length}{' '}
                      {t(
                        'auto.components.settings.accounts.relays.ThirdPartyRelaysSection.00ce084a69',
                        '个模型'
                      )}
                    </Badge>
                  ) : null}
                  {profile.lastTest ? (
                    <Badge variant={profile.lastTest.ok ? 'secondary' : 'destructive'}>
                      {profile.lastTest.ok
                        ? t(
                            'auto.components.settings.accounts.relays.ThirdPartyRelaysSection.cbd5c4bd4e',
                            '连通 {{value0}}ms',
                            { value0: profile.lastTest.latencyMs }
                          )
                        : t(
                            'auto.components.settings.accounts.relays.ThirdPartyRelaysSection.8b27f3e8ea',
                            '连接异常'
                          )}
                    </Badge>
                  ) : null}
                </div>
                <div className="text-xs text-muted-foreground truncate">
                  {profile.baseUrl} ·{' '}
                  {meta?.hasKey
                    ? t(
                        'auto.components.settings.accounts.relays.ThirdPartyRelaysSection.96c4ca9c67',
                        '密钥: {{value0}}',
                        { value0: meta.keyHint }
                      )
                    : t(
                        'auto.components.settings.accounts.relays.ThirdPartyRelaysSection.4f5da7fc30',
                        '未设置密钥'
                      )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button size="sm" variant="outline" onClick={() => onEdit(profile)}>
                  {t(
                    'auto.components.settings.accounts.relays.ThirdPartyRelaysSection.f04a3cc410',
                    '编辑 / 测试'
                  )}
                </Button>
                <Button size="icon" variant="ghost-destructive" onClick={() => onDelete(profile)}>
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}
