import { parseRelayModelId } from './relay-resolution'

const CODEX_PLUS_POLLUTED_PATTERN =
  /\s*[（(](?:自动|ChatGPT\s*Team|[^)）]*\*\s*\d+(?:\.\d+)?|[^)）]*[\u4e00-\u9fff][^）)]*)[)）]\s*$/i

const CODEX_PLUS_FAKE_SLUGS = new Set(['gpt-6-luna', 'gpt-5.1-terra', 'gpt-5.2-astra'])

export function isCodexPlusPollutedModel(model: {
  id?: string | null
  label?: string | null
  displayName?: string | null
}): boolean {
  const id = model.id?.trim() ?? ''
  if (id && parseRelayModelId(id)) {
    return false
  }
  if (id && CODEX_PLUS_FAKE_SLUGS.has(id.toLowerCase())) {
    return true
  }
  const candidates = [id, model.label?.trim() ?? '', model.displayName?.trim() ?? '']
  for (const text of candidates) {
    if (!text) {
      continue
    }
    if (CODEX_PLUS_POLLUTED_PATTERN.test(text)) {
      return true
    }
    if (/[\u4e00-\u9fff]/.test(text)) {
      return true
    }
  }
  return false
}

export function filterCodexPlusPollutedModels<
  T extends { id?: string | null; label?: string | null; displayName?: string | null }
>(models: readonly T[]): T[] {
  return models.filter((m) => !isCodexPlusPollutedModel(m))
}
