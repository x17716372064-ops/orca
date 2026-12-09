import type {
  RelayEffortLevel,
  RelayFastMode
} from '../../../../../../shared/third-party-relays/relay-types'

const EFFORT_OPTIONS: readonly { value: RelayEffortLevel | null; label: string }[] = [
  { value: null, label: '默认' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Med' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'XHigh' },
  { value: 'max', label: 'Max' }
]

const FAST_OPTIONS: readonly { value: RelayFastMode | null; label: string }[] = [
  { value: null, label: '默认' },
  { value: 'fast', label: '⚡ Fast' },
  { value: 'standard', label: '标准' }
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
  return (
    <div className="space-y-1.5 pt-0.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">推理程度</span>
        <div className="inline-flex flex-wrap items-center gap-1">
          {EFFORT_OPTIONS.map((opt) => {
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
        <span className="text-[11px] text-muted-foreground">Fast 模式</span>
        <div className="inline-flex items-center gap-1">
          {FAST_OPTIONS.map((opt) => {
            const active = (fastMode ?? null) === opt.value
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => onChangeFastMode(opt.value)}
                className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                  active
                    ? opt.value === 'fast'
                      ? 'border-amber-500/60 bg-amber-500/15 font-medium text-amber-700 dark:text-amber-300'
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
