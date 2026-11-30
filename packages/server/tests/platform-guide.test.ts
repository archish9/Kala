import { describe, it, expect } from 'vitest'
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
  it('degrades when given nothing', async () => {
    expect((await platformGuide({})).degraded[0]!.code).toBe('PLATFORM_ARGS_MISSING')
  })
  it('degrades when the snapshot is missing', async () => {
    const r = await platformGuide({ query: 'dialog' }, '/nonexistent')
    expect(r.results).toEqual([])
    expect(r.degraded[0]!.code).toBe('PLATFORM_MISSING')
  })
})
