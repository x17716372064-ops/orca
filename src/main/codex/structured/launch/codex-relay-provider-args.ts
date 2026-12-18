function readCaseInsensitiveEnv(env: NodeJS.ProcessEnv, targetKey: string): string | undefined {
  const upper = targetKey.toUpperCase()
  for (const [key, value] of Object.entries(env)) {
    if (key.toUpperCase() === upper && typeof value === 'string') {
      return value
    }
  }
  return undefined
}

/**
 * Forces Codex CLI onto a custom `orca_relay` provider when relay gateway env vars are active so
 * ambient ChatGPT OAuth credentials in `auth.json` cannot hijack `OPENAI_BASE_URL`.
 */
export function codexRelayProviderArgs(environment: NodeJS.ProcessEnv): string[] {
  const baseUrl = readCaseInsensitiveEnv(environment, 'OPENAI_BASE_URL')?.trim()
  const apiKey = readCaseInsensitiveEnv(environment, 'OPENAI_API_KEY')?.trim()
  if (!baseUrl || !apiKey) {
    return []
  }
  return [
    '-c',
    'model_provider="orca_relay"',
    '-c',
    'model_providers.orca_relay.name="Orca Relay"',
    '-c',
    `model_providers.orca_relay.base_url=${JSON.stringify(baseUrl)}`,
    '-c',
    'model_providers.orca_relay.env_key="OPENAI_API_KEY"',
    '-c',
    'model_providers.orca_relay.wire_api="responses"'
  ]
}
