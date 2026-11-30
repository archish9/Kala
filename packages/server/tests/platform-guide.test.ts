import { describe, it, expect } from 'vitest'
import { mkdtemp, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PLATFORM_DIR } from '@kala/packs'
import { platformGuide } from '../src/tools/platform-guide.js'

describe('platform_guide', () => {
  it('searches', async () => {
    const r = await platformGuide({ query: 'light dismiss dialog' })
    expect(r.results.length).toBeGreaterThan(0)
    expect(r.guides).toEqual([])
  })
  it('reads several ids, normalising case and spaces', async () => {
    const r = await platformGuide({ id: ' DIALOG , tabs' })
    expect(r.guides.map(g => g.id)).toEqual(['dialog', 'tabs'])
  })
  it('keeps known ids and degrades unknown/excluded ones with suggestions', async () => {
    const r = await platformGuide({ id: 'dialog,passkeys' })
    expect(r.guides.map(g => g.id)).toEqual(['dialog'])
    expect(r.degraded.find(d => d.code === 'PLATFORM_GUIDE_UNKNOWN')!.detail).toContain('passkeys')
  })
  it('dedupes ids, case-insensitively', async () => {
    const r = await platformGuide({ id: 'dialog, DIALOG ,tabs,dialog' })
    expect(r.guides.map(g => g.id)).toEqual(['dialog', 'tabs'])
    expect(r.degraded).toEqual([])
  })
  it('returns at most 3 guides per call and names the rest in PLATFORM_GUIDE_LIMIT', async () => {
    const r = await platformGuide({ id: 'dialog,tabs,menu,tooltip,popover' })
    expect(r.guides.map(g => g.id)).toEqual(['dialog', 'tabs', 'menu'])
    const limit = r.degraded.find(d => d.code === 'PLATFORM_GUIDE_LIMIT')!
    expect(limit.detail).toContain('tooltip')
    expect(limit.detail).toContain('popover')
    expect(limit.detail).not.toContain('dialog')
  })
  it('reports a known id whose file cannot be read as PLATFORM_GUIDE_UNREADABLE', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'plat-'))
    for (const f of ['index.json', 'SNAPSHOT.json']) await copyFile(join(PLATFORM_DIR, f), join(dir, f))
    const r = await platformGuide({ id: 'dialog,nope' }, dir)
    expect(r.guides).toEqual([])
    const codes = r.degraded.map(d => d.code)
    expect(codes).toContain('PLATFORM_GUIDE_UNREADABLE')
    expect(r.degraded.find(d => d.code === 'PLATFORM_GUIDE_UNREADABLE')!.detail).toContain('dialog')
    expect(r.degraded.find(d => d.code === 'PLATFORM_GUIDE_UNKNOWN')!.detail).toContain('nope')
  })
  it('degrades when given nothing', async () => {
    expect((await platformGuide({})).degraded[0]!.code).toBe('PLATFORM_ARGS_MISSING')
  })
  it('degrades when the snapshot is missing', async () => {
    const r = await platformGuide({ query: 'dialog' }, '/nonexistent')
    expect(r.results).toEqual([])
    expect(r.degraded[0]!.code).toBe('PLATFORM_MISSING')
  })
})
