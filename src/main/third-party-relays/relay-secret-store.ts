import { readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { getSecretStore, hasSecretStore } from '../../shared/secure-storage/secret-store'
import { maskRelaySecret } from '../../shared/third-party-relays/relay-env-builder'
import type { RelaySecretMeta } from '../../shared/third-party-relays/relay-types'
import type { Store } from '../persistence/loading-store/store'

const ENVELOPE_PREFIX = 'orca-relay-v1:'

let activeStore: Store | null = null
let cachedSecretMap: Record<string, string> = {}
let cacheLoaded = false

export function setThirdPartyRelayStore(store: Store): void {
  activeStore = store
  void preloadRelaySecretsCache()
}

export async function preloadRelaySecretsCache(): Promise<void> {
  try {
    cachedSecretMap = await readSecretMap()
    cacheLoaded = true
  } catch {
    cachedSecretMap = {}
  }
}

export function getCachedRelaySecret(profileId: string): string | null {
  if (!cacheLoaded) {
    try {
      const raw = readFileSync(getSecretsFilePath(), 'utf8')
      cachedSecretMap = decodeSecretMap(raw)
      cacheLoaded = true
    } catch {
      cacheLoaded = true
    }
  }
  return cachedSecretMap[profileId] ?? null
}

export function getThirdPartyRelayStore(): Store | null {
  return activeStore
}

function getSecretsFilePath(): string {
  return join(homedir(), '.orca', 'third-party-relays-secrets.json')
}

function decodeSecretMap(raw: string): Record<string, string> {
  if (!raw.startsWith(ENVELOPE_PREFIX)) {
    return {}
  }

  const body = raw.slice(ENVELOPE_PREFIX.length)
  const sepIdx = body.indexOf(':')
  if (sepIdx === -1) {
    return {}
  }

  const kind = body.slice(0, sepIdx)
  const payloadBase64 = body.slice(sepIdx + 1)
  const payload = Buffer.from(payloadBase64, 'base64')

  let jsonText: string
  if (kind === 'encrypted') {
    if (!hasSecretStore()) {
      return {}
    }
    const secretStore = getSecretStore()
    if (!secretStore.isEncryptionAvailable()) {
      return {}
    }
    jsonText = secretStore.decryptString(payload)
  } else if (kind === 'plaintext') {
    jsonText = payload.toString('utf8')
  } else {
    return {}
  }

  try {
    const parsed = JSON.parse(jsonText) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === 'string' && typeof v === 'string') {
        out[k] = v
      }
    }
    return out
  } catch {
    return {}
  }
}

async function readSecretMap(): Promise<Record<string, string>> {
  const filePath = getSecretsFilePath()
  let raw: string
  try {
    raw = await readFile(filePath, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return {}
    }
    throw error
  }
  return decodeSecretMap(raw)
}

async function writeSecretMap(map: Record<string, string>): Promise<void> {
  const filePath = getSecretsFilePath()
  await mkdir(join(homedir(), '.orca'), { recursive: true })
  const jsonText = JSON.stringify(map)
  const secretStore = hasSecretStore() ? getSecretStore() : null
  let encoded: string
  if (secretStore && secretStore.isEncryptionAvailable()) {
    const encrypted = secretStore.encryptString(jsonText)
    encoded = `${ENVELOPE_PREFIX}encrypted:${encrypted.toString('base64')}`
  } else {
    encoded = `${ENVELOPE_PREFIX}plaintext:${Buffer.from(jsonText, 'utf8').toString('base64')}`
  }
  await writeFile(filePath, encoded, { encoding: 'utf8', mode: 0o600 })
}

export async function getRelaySecret(profileId: string): Promise<string | null> {
  const map = await readSecretMap()
  cachedSecretMap = map
  cacheLoaded = true
  return map[profileId] ?? null
}

export async function setRelaySecret(profileId: string, apiKey: string | null): Promise<void> {
  const map = await readSecretMap()
  if (!apiKey || !apiKey.trim()) {
    delete map[profileId]
  } else {
    map[profileId] = apiKey.trim()
  }
  cachedSecretMap = map
  cacheLoaded = true
  await writeSecretMap(map)
}

export async function getRelaySecretsMeta(
  profileIds: readonly string[]
): Promise<Record<string, RelaySecretMeta>> {
  const map = await readSecretMap()
  const out: Record<string, RelaySecretMeta> = {}
  for (const id of profileIds) {
    const key = map[id]
    const hasKey = Boolean(key && key.trim().length > 0)
    out[id] = hasKey ? { hasKey: true, keyHint: maskRelaySecret(key) } : { hasKey: false }
  }
  return out
}
