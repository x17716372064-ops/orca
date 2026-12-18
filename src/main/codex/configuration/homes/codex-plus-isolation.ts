import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  resolveOrcaManagedCodexHomePath,
  syncSystemCodexResourcesIntoManagedHome
} from './codex-home-paths'

const CODEX_PLUS_MARKERS = [
  'codex-plus-gateway',
  '127.0.0.1:57321',
  'codex++ 本地服务',
  'codex_plus_extensions',
  'cpx-gw-codex-'
]

function isTomlTableHeader(trimmedLine: string): boolean {
  return trimmedLine.startsWith('[') && !trimmedLine.startsWith('[[')
}

function isCodexPlusSectionHeader(trimmedLine: string): boolean {
  const lower = trimmedLine.toLowerCase()
  return lower === '[mcp_servers.codex_plus_extensions]'
}

function isCustomProviderSectionHeader(trimmedLine: string): boolean {
  return trimmedLine.toLowerCase() === '[model_providers.custom]'
}

function sectionContainsCodexPlus(lines: readonly string[], startIndex: number): boolean {
  for (let i = startIndex + 1; i < lines.length; i++) {
    const trimmed = lines[i]!.trim()
    if (isTomlTableHeader(trimmed)) {
      break
    }
    const lower = trimmed.toLowerCase()
    if (CODEX_PLUS_MARKERS.some((marker) => lower.includes(marker.toLowerCase()))) {
      return true
    }
  }
  return false
}

export function hasCodexPlusPollutionInToml(tomlContent: string): boolean {
  const lower = tomlContent.toLowerCase()
  return CODEX_PLUS_MARKERS.some((marker) => lower.includes(marker.toLowerCase()))
}

export function stripCodexPlusPollutionFromToml(tomlContent: string): string {
  if (!hasCodexPlusPollutionInToml(tomlContent)) {
    return tomlContent
  }
  const lines = tomlContent.split(/\r?\n/)
  const out: string[] = []
  let skippingSection = false

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const trimmed = line.trim()
    const lower = trimmed.toLowerCase()

    if (isTomlTableHeader(trimmed)) {
      if (
        isCodexPlusSectionHeader(trimmed) ||
        (isCustomProviderSectionHeader(trimmed) && sectionContainsCodexPlus(lines, i))
      ) {
        skippingSection = true
        continue
      }
      skippingSection = false
    }

    if (skippingSection) {
      continue
    }

    if (/^model_catalog_json\s*=/.test(lower) && lower.includes('codex-plus')) {
      continue
    }
    if (/^openai_base_url\s*=/.test(lower) && lower.includes('127.0.0.1:57321')) {
      continue
    }

    out.push(line)
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

export function stripCodexPlusAuthPollution(authJsonRaw: string): string {
  try {
    const parsed = JSON.parse(authJsonRaw) as Record<string, unknown>
    if (
      typeof parsed.OPENAI_API_KEY === 'string' &&
      parsed.OPENAI_API_KEY.startsWith('cpx-gw-codex-') &&
      (parsed.auth_mode === 'chatgpt' || Boolean(parsed.tokens))
    ) {
      return JSON.stringify({ ...parsed, OPENAI_API_KEY: null }, null, 2)
    }
  } catch {
    // Non-JSON or malformed auth; keep as-is.
  }
  return authJsonRaw
}

async function syncSanitizedAuthJson(srcPath: string, destPath: string): Promise<void> {
  try {
    const srcStat = await stat(srcPath)
    if (!srcStat.isFile()) {
      return
    }
    const raw = await readFile(srcPath, 'utf8')
    await writeTextIfChanged(destPath, stripCodexPlusAuthPollution(raw))
  } catch {
    // Source auth.json absent; ignore.
  }
}

async function removePollutedModelsCacheIfNeeded(sanitizedHome: string): Promise<void> {
  const cachePath = join(sanitizedHome, 'models_cache.json')
  try {
    const content = await readFile(cachePath, 'utf8')
    if (/(?:coco\*|ChatGPT Team|（自动）|\(自动\))/i.test(content)) {
      await rm(cachePath, { force: true })
    }
  } catch {
    // No models_cache.json; ignore.
  }
}

async function writeTextIfChanged(targetPath: string, content: string): Promise<void> {
  try {
    const existing = await readFile(targetPath, 'utf8')
    if (existing === content) {
      return
    }
  } catch {
    // File missing; write it.
  }
  await writeFile(targetPath, content, 'utf8')
}

export async function ensureSanitizedCodexHomeIfPolluted(
  sourceHomePath: string,
  targetHomePath?: string
): Promise<string> {
  const sourceConfigPath = join(sourceHomePath, 'config.toml')
  let sourceToml: string
  try {
    sourceToml = await readFile(sourceConfigPath, 'utf8')
  } catch {
    return sourceHomePath
  }

  if (!hasCodexPlusPollutionInToml(sourceToml)) {
    return sourceHomePath
  }

  const sanitizedHome =
    targetHomePath ?? join(dirname(resolveOrcaManagedCodexHomePath()), 'sanitized-home')
  await mkdir(sanitizedHome, { recursive: true })

  const cleanedToml = stripCodexPlusPollutionFromToml(sourceToml)
  await writeTextIfChanged(join(sanitizedHome, 'config.toml'), cleanedToml)
  await syncSanitizedAuthJson(join(sourceHomePath, 'auth.json'), join(sanitizedHome, 'auth.json'))
  await removePollutedModelsCacheIfNeeded(sanitizedHome)
  syncSystemCodexResourcesIntoManagedHome(sanitizedHome)
  return sanitizedHome
}
