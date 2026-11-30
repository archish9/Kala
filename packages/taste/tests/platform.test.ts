import { mkdtemp, copyFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { PLATFORM_DIR, SURFACES_DIR } from '@kala/packs'
import { loadSurfaces, GUIDE_ACTIONS } from '../src/index.js'
import {
  loadPlatform, searchPlatform, platformSection, readPlatformGuide, PLATFORM_SOURCE
} from '../src/platform.js'

const { data } = await loadPlatform(PLATFORM_DIR)

describe('platform', () => {
  it('loads', () => {
    expect(data!.guides.length).toBe(data!.snapshot.guideCount)
  })
  it('degrades on a missing dir', async () => {
    const r = await loadPlatform('/nonexistent/platform')
    expect(r.data).toBeNull()
    expect(r.degraded[0]!.code).toBe('PLATFORM_MISSING')
  })
  it.each([
    ['light dismiss dialog', ['dialog', 'light-dismiss-a-dialog']],
    ['confirmation modal dialog', ['dialog']],
    ['responsive data table', ['responsive-table', 'content-table']],
    ['tooltip', ['position-aware-tooltips', 'interest-triggered-tooltips']],
    ['dark mode', ['dark-mode', 'dark-mode-toggle']]
  ])('search %s hits one of %j in the top 3', (q, any) => {
    const top = searchPlatform(q, data!).slice(0, 3).map(h => h.id)
    expect(top.some(id => any.includes(id))).toBe(true)
  })
  it.each(['', '   ', 'the a of', '???', 'zxqv wormhole'])('search %j returns []', q => {
    expect(searchPlatform(q, data!)).toEqual([])
  })
  it('is deterministic', () => {
    expect(searchPlatform('animate dialog', data!)).toEqual(searchPlatform('animate dialog', data!))
  })
  it('respects limit', () => {
    expect(searchPlatform('dialog', data!, 2).length).toBeLessThanOrEqual(2)
  })
  it('section caps: <=6 guides, <=4 lines each, <=24 total, hubs last', () => {
    const s = platformSection(['forms', 'validate-input-after-interaction', 'required-field-feedback', 'dialog', 'switch', 'accessible-error-announcement', 'skeleton'], data!)
    expect(s.guides.length).toBeLessThanOrEqual(6)
    expect(s.essentials.flatMap(e => e.lines).length).toBeLessThanOrEqual(24)
    for (const e of s.essentials) expect(e.lines.length).toBeLessThanOrEqual(4)
    expect(s.essentials[0]!.guide).not.toBe('forms')
    expect(s.guides[s.guides.length - 1]!.id).toBe('forms')
    expect(s.source).toContain('Mechanism only')
    expect(s.source).toBe(PLATFORM_SOURCE(data!.snapshot.version))
  })
  it('section silently skips unknown ids', () => {
    expect(platformSection(['nope', 'dialog'], data!).guides.map(g => g.id)).toEqual(['dialog'])
  })
  it('readPlatformGuide returns full text without the notice line', async () => {
    const g = await readPlatformGuide('dialog', data!)
    expect(g!.text).toContain('<dialog')
    expect(g!.text.startsWith('<!--')).toBe(false)
    expect((await readPlatformGuide('DIALOG', data!))!.id).toBe('dialog')
    expect(await readPlatformGuide('nope', data!)).toBeNull()
  })
  it('readPlatformGuide rejects (not null) when a known guide file cannot be read', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'plat-'))
    for (const f of ['index.json', 'SNAPSHOT.json']) await copyFile(join(PLATFORM_DIR, f), join(dir, f))
    const { data: bare } = await loadPlatform(dir)
    await expect(readPlatformGuide('dialog', bare!)).rejects.toThrow(/dialog/)
    expect(await readPlatformGuide('nope', bare!)).toBeNull()
  })
  it('maps every surface and every guide action', async () => {
    const { surfaces } = await loadSurfaces(SURFACES_DIR)
    expect(Object.keys(data!.map.surfaces).sort()).toEqual(surfaces.map(s => s.id).sort())
    expect(Object.keys(data!.map.actions).sort()).toEqual([...GUIDE_ACTIONS].sort())
  })
  it('every mapped id exists, non-empty, <= 6 per entry, no duplicates', () => {
    for (const ids of [...Object.values(data!.map.surfaces), ...Object.values(data!.map.actions)]) {
      expect(ids.length).toBeGreaterThan(0)
      expect(ids.length).toBeLessThanOrEqual(6)
      expect(new Set(ids).size).toBe(ids.length)
      for (const id of ids) expect(data!.byId.has(id)).toBe(true)
    }
  })
  it('degrades with PLATFORM_MAP_INVALID on a missing or invalid map', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'plat-'))
    for (const f of ['index.json', 'SNAPSHOT.json']) await copyFile(join(PLATFORM_DIR, f), join(dir, f))
    const missing = await loadPlatform(dir)
    expect(missing.data!.map).toEqual({ surfaces: {}, actions: {} })
    expect(missing.degraded[0]!.code).toBe('PLATFORM_MAP_INVALID')
    await writeFile(join(dir, 'map.json'), '{"surfaces":[]}')
    const bad = await loadPlatform(dir)
    expect(bad.data!.map).toEqual({ surfaces: {}, actions: {} })
    expect(bad.degraded[0]!.code).toBe('PLATFORM_MAP_INVALID')
  })
})
