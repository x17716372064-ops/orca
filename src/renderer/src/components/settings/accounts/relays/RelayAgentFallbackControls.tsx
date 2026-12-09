import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import { Switch } from '../../../ui/switch'
import type {
  AgentRelayBinding,
  RelayProfile
} from '../../../../../../shared/third-party-relays/relay-types'

const AUTO_FIRST_VALUE = '__auto_first__'

export function RelayAgentFallbackControls({
  agentId,
  binding,
  selectedProfiles,
  onUpdateBinding
}: {
  agentId: string
  binding: AgentRelayBinding
  selectedProfiles: readonly RelayProfile[]
  onUpdateBinding: (agentId: string, patch: Partial<AgentRelayBinding>) => Promise<void>
}): React.JSX.Element {
  const enabledProfiles = selectedProfiles.filter((p) => p.enabled)
  const isFallbackOn = Boolean(binding.autoFallbackToRelay)

  return (
    <div className="space-y-1.5 rounded-md border border-border/50 bg-background/50 px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-foreground">官方优先 · 额度耗尽自动切中转</div>
          <div className="text-[11px] text-muted-foreground">
            开启后默认先消耗官方额度，遇
            429/限额自动切中转同模型续跑，恢复后自动切回官方；可随时关闭。
          </div>
        </div>
        <Switch
          checked={isFallbackOn}
          onCheckedChange={(checked) => {
            void onUpdateBinding(agentId, {
              autoFallbackToRelay: checked,
              ...(checked && !binding.enabled && enabledProfiles.length > 0
                ? { enabled: true }
                : {})
            })
          }}
        />
      </div>

      {isFallbackOn ? (
        enabledProfiles.length === 0 ? (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">
            请先在上方至少勾选一个已启用的中转站作为兜底备用通道。
          </p>
        ) : (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[11px] text-muted-foreground">优先兜底中转站</span>
            <Select
              value={binding.fallbackProfileId ?? AUTO_FIRST_VALUE}
              onValueChange={(value) => {
                void onUpdateBinding(agentId, {
                  fallbackProfileId: value === AUTO_FIRST_VALUE ? null : value
                })
              }}
            >
              <SelectTrigger className="h-7 w-52 text-xs">
                <SelectValue placeholder="默认取首个已选中转站" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO_FIRST_VALUE}>默认（首个已选中转站）</SelectItem>
                {enabledProfiles.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )
      ) : null}
    </div>
  )
}
