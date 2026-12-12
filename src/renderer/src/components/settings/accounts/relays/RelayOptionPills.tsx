import type {
  RelayEffortLevel,
  RelayFastMode
} from '../../../../../../shared/third-party-relays/relay-types'
import { useTranslate } from '@/i18n/use-translate'

const EFFORT_OPTIONS: readonly {
  value: RelayEffortLevel | null
  key: string
  fallback: string
}[] = [
  {
    value: null,
    key: 'auto.components.settings.accounts.relays.RelayOptionPills.bed4c62f00',
    fallback: '默认'
  },
  {
    value: 'low',
    key: 'auto.components.settings.accounts.relays.RelayOptionPills.80c09848cd',
    fallback: 'Low'
  },
  {
    value: 'medium',
    key: 'auto.components.settings.accounts.relays.RelayOptionPills.ceed5a78e2',
    fallback: 'Med'
  },
  {
    value: 'high',
    key: 'auto.components.settings.accounts.relays.RelayOptionPills.124ba89312',
    fallback: 'High'
  },
  {
    value: 'xhigh',
    key: 'auto.components.settings.accounts.relays.RelayOptionPills.a09aea60a0',
    fallback: 'XHigh'
  },
  {
    value: 'max',
    key: 'auto.components.settings.accounts.relays.RelayOptionPills.26c85db03b',
    fallback: 'Max'
  }
]

const FAST_OPTIONS: readonly {
  value: RelayFastMode | null
  key: string
  fallback: string
}[] = [
  {
    value: null,
    key: 'auto.components.settings.accounts.relays.RelayOptionPills.bed4c62f00',
    fallback: '默认'
  },
  {
    value: 'fast',
    key: 'auto.components.settings.accounts.relays.RelayOptionPills.3a5619e1c2',
    fallback: '⚡ Fast'
  },
  {
    value: 'standard',
    key: 'auto.components.settings.accounts.relays.RelayOptionPills.ad9ab5782e',
    fallback: '标准'
  }
]

export function RelayOptionPills({
  effort,
  fastMode,
  onChangeEffort,
  onChangeFastMode
}: {
  effort: RelayEffortLevel | null | undefined
  fastMode: RelayFastMode | null | undefined
  onChangeEffort: (next: RelayEffortLevel | null) => void
  onChangeFastMode: (next: RelayFastMode | null) => void
}): React.JSX.Element {
  const t = useTranslate()
  const effortOptions = EFFORT_OPTIONS.map((option) => ({
    ...option,
    label: t(option.key, option.fallback)
  }))
  const fastOptions = FAST_OPTIONS.map((option) => ({
    ...option,
    label: t(option.key, option.fallback)
  }))
  return (
    <div className="space-y-1.5 pt-0.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          {t('auto.components.settings.accounts.relays.RelayOptionPills.232ef8b2d5', '推理程度')}
        </span>
        <div className="inline-flex flex-wrap items-center gap-1">
          {effortOptions.map((opt) => {
            const active = (effort ?? null) === opt.value
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => onChangeEffort(opt.value)}
                className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                  active
                    ? 'border-primary bg-primary/15 font-medium text-foreground'
                    : 'border-border/60 bg-background/60 text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          {t('auto.components.settings.accounts.relays.RelayOptionPills.04f96d76ad', 'Fast 模式')}
        </span>
        <div className="inline-flex items-center gap-1">
          {fastOptions.map((opt) => {
            const active = (fastMode ?? null) === opt.value
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => onChangeFastMode(opt.value)}
                className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                  active
                    ? opt.value === 'fast'
                      ? 'border-status-warning-border bg-status-warning-background font-medium text-status-warning-text '
                      : 'border-primary bg-primary/15 font-medium text-foreground'
                    : 'border-border/60 bg-background/60 text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
