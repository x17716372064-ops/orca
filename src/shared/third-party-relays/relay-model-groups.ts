import { parseRelayModelId } from './relay-resolver'

export type GroupedModelSection<T> = {
  key: string
  heading?: string
  items: T[]
}

function extractSourceHeading(id: string, label: string): { key: string; heading: string } {
  const parsed = parseRelayModelId(id)
  if (parsed) {
    const dotIndex = label.lastIndexOf(' · ')
    const relayName = dotIndex > 0 ? label.slice(dotIndex + 3).trim() : '第三方中转'
    return { key: `relay:${parsed.profileId}`, heading: `中转 · ${relayName}` }
  }
  if (id.startsWith('orca-relay/') || /^orca-relay-\d+\//.test(id)) {
    const providerKey = id.split('/')[0] ?? 'orca-relay'
    const dotIndex = label.lastIndexOf(' · ')
    const relayName = dotIndex > 0 ? label.slice(dotIndex + 3).trim() : 'DeepSeek 中转'
    return { key: `dsh:${providerKey}`, heading: `中转 · ${relayName}` }
  }
  return { key: 'official', heading: '官方模型' }
}

export function groupModelsByRelaySource<T>(
  items: readonly T[],
  getId: (item: T) => string,
  getLabel: (item: T) => string
): GroupedModelSection<T>[] {
  if (items.length === 0) {
    return []
  }
  const map = new Map<string, GroupedModelSection<T>>()
  for (const item of items) {
    const { key, heading } = extractSourceHeading(getId(item), getLabel(item))
    const existing = map.get(key)
    if (existing) {
      existing.items.push(item)
    } else {
      map.set(key, { key, heading, items: [item] })
    }
  }
  const groups = Array.from(map.values())
  if (groups.length <= 1) {
    return [{ key: 'all', items: [...items] }]
  }
  return groups
}
