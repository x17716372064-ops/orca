import type { ReactNode } from 'react'
import { CommandGroup } from '@/components/ui/command'
import { groupModelsByRelaySource } from '../../../../shared/third-party-relays/relay-model-groups'

export function AgentLaunchGroupedModels<T extends { id: string; label: string }>({
  rows,
  renderRow
}: {
  rows: readonly T[]
  renderRow: (row: T) => ReactNode
}): React.JSX.Element {
  return (
    <>
      {groupModelsByRelaySource(
        rows,
        (m) => m.id,
        (m) => m.label
      ).map((group) =>
        group.heading ? (
          <CommandGroup key={group.key} heading={group.heading}>
            {group.items.map(renderRow)}
          </CommandGroup>
        ) : (
          group.items.map(renderRow)
        )
      )}
    </>
  )
}
