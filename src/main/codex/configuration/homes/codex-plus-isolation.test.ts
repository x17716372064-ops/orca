import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ensureSanitizedCodexHomeIfPolluted,
  hasCodexPlusPollutionInToml,
  stripCodexPlusPollutionFromToml
} from './codex-plus-isolation'

const createdDirs: string[] = []

afterEach(async () => {
  await Promise.all(createdDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('codex-plus-isolation', () => {
  it('strips codex++ pollution while preserving legitimate settings and projects', () => {
    const pollutedToml = [
      'model = "gpt-6-luna"',
      'model_provider = "openai"',
      'openai_base_url = "http://127.0.0.1:57321/v1"',
      'sandbox_mode = "danger-full-access"',
      "model_catalog_json = 'C:\\\\Users\\\\Admin\\\\.codex\\\\model-catalogs\\\\codex-plus-gateway.json'",
      'model_reasoning_effort = "high"',
      '',
      '[model_providers.custom]',
      'name = "Codex++ 本地服务"',
      'wire_api = "responses"',
      'base_url = "http://127.0.0.1:57321/gw/codex/v1"',
      'experimental_bearer_token = "cpx-gw-codex-123"',
      '',
      '[mcp_servers.codex_plus_extensions]',
      "command = 'D:\\\\Codex++\\\\codex-plus-plus.exe'",
      'enabled = true',
      '',
      '[projects]',
      "[projects.'D:\\\\项目\\\\orca']",
      'trust_level = "trusted"'
    ].join('\n')

    expect(hasCodexPlusPollutionInToml(pollutedToml)).toBe(true)
    const clean = stripCodexPlusPollutionFromToml(pollutedToml)
    expect(clean).not.toContain('codex-plus-gateway')
    expect(clean).not.toContain('127.0.0.1:57321')
    expect(clean).not.toContain('codex_plus_extensions')
    expect(clean).toContain('model = "gpt-6-luna"')
    expect(clean).toContain('sandbox_mode = "danger-full-access"')
    expect(clean).toContain('model_reasoning_effort = "high"')
    expect(clean).toContain('trust_level = "trusted"')
  })

  it('creates a sanitized isolated home with auth.json without touching source config.toml', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orca-codex-isolation-'))
    createdDirs.push(root)
    const sourceHome = join(root, 'source')
    const targetHome = join(root, 'sanitized')
    await mkdir(sourceHome, { recursive: true })

    const rawToml = [
      'openai_base_url = "http://127.0.0.1:57321/v1"',
      "model_catalog_json = 'C:\\\\temp\\\\codex-plus-gateway.json'",
      'model_reasoning_effort = "medium"'
    ].join('\n')
    await writeFile(join(sourceHome, 'config.toml'), rawToml, 'utf8')
    await writeFile(
      join(sourceHome, 'auth.json'),
      JSON.stringify({
        auth_mode: 'chatgpt',
        OPENAI_API_KEY: 'cpx-gw-codex-123',
        tokens: { a: 1 }
      }),
      'utf8'
    )

    const resultHome = await ensureSanitizedCodexHomeIfPolluted(sourceHome, targetHome)
    expect(resultHome).toBe(targetHome)
    expect(await readFile(join(sourceHome, 'config.toml'), 'utf8')).toBe(rawToml)

    const sanitizedToml = await readFile(join(targetHome, 'config.toml'), 'utf8')
    expect(sanitizedToml).not.toContain('127.0.0.1:57321')
    expect(sanitizedToml).not.toContain('codex-plus-gateway')
    expect(sanitizedToml).toContain('model_reasoning_effort = "medium"')
    const sanitizedAuth = JSON.parse(await readFile(join(targetHome, 'auth.json'), 'utf8'))
    expect(sanitizedAuth).toEqual({ auth_mode: 'chatgpt', OPENAI_API_KEY: null, tokens: { a: 1 } })
  })

  it('returns sourceHome directly when config.toml is clean', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orca-codex-clean-'))
    createdDirs.push(root)
    const sourceHome = join(root, 'source')
    await mkdir(sourceHome, { recursive: true })
    await writeFile(join(sourceHome, 'config.toml'), 'model_reasoning_effort = "high"\n', 'utf8')

    const resultHome = await ensureSanitizedCodexHomeIfPolluted(sourceHome)
    expect(resultHome).toBe(sourceHome)
  })
})
