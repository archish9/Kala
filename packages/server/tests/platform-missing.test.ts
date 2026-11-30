import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, mkdir, copyFile, realpath } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKS_INDEX = resolve(
  dirname(fileURLToPath(import.meta.url)), '..', '..', 'packs', 'src', 'index.ts'
)

// A copy of @kala/packs' entry point beside pack dirs of our choosing, so its
// directory lookup runs against a tree we control.
const packsWithout = async (missing: string): Promise<string> => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'packs-')))
  for (const d of ['rules', 'systems', 'surfaces', 'guides', 'catalog', 'platform']) {
    if (d !== missing) await mkdir(join(root, d))
  }
  await mkdir(join(root, 'src'))
  await copyFile(PACKS_INDEX, join(root, 'src', 'index.ts'))
  return root
}

afterEach(() => {
  vi.doUnmock('@kala/packs')
  vi.resetModules()
})

describe('a missing platform/ directory', () => {
  it('does not stop @kala/packs from loading; PLATFORM_DIR names where it should be', async () => {
    const root = await packsWithout('platform')
    const packs = await import(join(root, 'src', 'index.ts'))
    expect(packs.RULES_DIR).toBe(join(root, 'rules'))
    expect(packs.PLATFORM_DIR).toBe(join(root, 'platform'))
    expect(existsSync(packs.PLATFORM_DIR)).toBe(false)
  })

  it('still fails loudly for the other pack directories', async () => {
    const root = await packsWithout('rules')
    await expect(import(join(root, 'src', 'index.ts'))).rejects.toThrow(/rules directory/)
  })

  it('degrades surface_brief and platform_guide with PLATFORM_MISSING at their defaults', async () => {
    const root = await packsWithout('platform')
    const { PLATFORM_DIR } = await import(join(root, 'src', 'index.ts'))
    vi.doMock('@kala/packs', async (importOriginal) => ({
      ...(await importOriginal<typeof import('@kala/packs')>()),
      PLATFORM_DIR
    }))
    vi.resetModules()
    const { platformGuide } = await import('../src/tools/platform-guide.js')
    const { surfaceBrief } = await import('../src/tools/surface-brief.js')

    const g = await platformGuide({ query: 'dialog' })
    expect(g.degraded.map(d => d.code)).toContain('PLATFORM_MISSING')

    const project = await mkdtemp(join(tmpdir(), 'brief-'))
    const b = await surfaceBrief(project, 'settings')
    expect(b.surface).toBe('settings')
    expect(b.platform).toBeNull()
    expect(b.degraded.map(d => d.code)).toContain('PLATFORM_MISSING')
  })
})
