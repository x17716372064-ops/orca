export function maskRelaySecret(secret: string | null | undefined): string {
  if (!secret) {
    return ''
  }
  const trimmed = secret.trim()
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}****`
  }
  return `${trimmed.slice(0, 5)}****${trimmed.slice(-4)}`
}

export function normalizeRelayBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '')
}

export function parseRelayEnvText(text: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) {
      continue
    }
    const eqIdx = line.indexOf('=')
    if (eqIdx <= 0) {
      continue
    }
    const key = line.slice(0, eqIdx).trim()
    let val = line.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1)
    }
    if (key) {
      result[key] = val
    }
  }
  return result
}

export function formatRelayEnvText(env: Record<string, string> | undefined): string {
  if (!env) {
    return ''
  }
  return Object.entries(env)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')
}

export function appendRelayCliArgs(command: string, args: readonly string[]): string {
  if (args.length === 0) {
    return command
  }
  const quoted = args.map((arg) =>
    /^[a-zA-Z0-9_./:-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '\\"')}"`
  )
  return `${command} ${quoted.join(' ')}`.trim()
}
