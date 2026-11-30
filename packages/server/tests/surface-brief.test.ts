import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { surfaceBrief, fallthroughQuery } from '../src/tools/surface-brief.js'
import { systemBootstrap } from '../src/tools/system-bootstrap.js'

let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'brief-')) })

describe('surface_brief', () => {
  it('returns the requirements for a known surface', async () => {
    const r = await surfaceBrief(dir, 'settings')
    expect(r.surface).toBe('settings')
    expect(r.requiredStates).toContain('error')
    expect(r.requirements.length).toBeGreaterThanOrEqual(3)
    expect(r.antiPatterns.length).toBeGreaterThanOrEqual(1)
  })

  it('resolves an alias to its surface', async () => {
    expect((await surfaceBrief(dir, 'sign-in')).surface).toBe('auth')
  })

  it('resolves a route path to its surface', async () => {
    expect((await surfaceBrief(dir, 'src/app/settings/page.tsx')).surface).toBe('settings')
  })

  it('degrades rather than throwing on an unknown surface', async () => {
    const r = await surfaceBrief(dir, 'wormhole')
    expect(r.surface).toBeNull()
    expect(r.degraded.some(d => d.code === 'SURFACE_UNKNOWN')).toBe(true)
    expect(r.requirements).toEqual([])
  })

  it('lists the known surfaces when it cannot match one', async () => {
    const r = await surfaceBrief(dir, 'wormhole')
    const detail = r.degraded.find(d => d.code === 'SURFACE_UNKNOWN')!.detail
    expect(detail).toContain('settings')
  })

  it('reports no system on a project with no design system', async () => {
    const r = await surfaceBrief(dir, 'settings')
    expect(r.system).toBeNull()
    expect(r.tokens).toBeNull()
    expect(r.degraded.some(d => d.code === 'NO_DESIGN_SOURCE')).toBe(true)
  })

  it('grounds the brief in the project system once bootstrapped', async () => {
    await systemBootstrap(dir, 'settings for a banking portal', { choice: 1 })
    const r = await surfaceBrief(dir, 'settings')
    expect(r.system).not.toBeNull()
    expect(r.system!.signature.length).toBeGreaterThanOrEqual(3)
    expect(r.system!.banned.length).toBeGreaterThanOrEqual(1)
    expect(r.tokens!.space.length).toBeGreaterThan(4)
    expect(r.tokens!.typeSteps.length).toBeGreaterThan(4)
  })

  it('is read-only', async () => {
    await surfaceBrief(dir, 'settings')
    expect(await readdir(dir)).toEqual([])
  })

  it('attaches platform guidance to a known surface', async () => {
    const r = await surfaceBrief(dir, 'settings')
    expect(r.platform!.guides.map(g => g.id)).toContain('dialog')
    expect(r.platform!.source).toContain('Modern Web Guidance')
  })

  it('keeps resolving route paths to their surface (no search fallthrough)', async () => {
    const r = await surfaceBrief(dir, 'src/app/settings/page.tsx')
    expect(r.surface).toBe('settings')
    expect(r.degraded.map(d => d.code)).not.toContain('SURFACE_UNKNOWN')
  })

  it('falls through to platform search for a component request', async () => {
    const r = await surfaceBrief(dir, 'delete confirmation modal')
    expect(r.surface).toBeNull()
    expect(r.degraded.map(d => d.code)).toContain('SURFACE_UNKNOWN')
    expect(r.platform!.guides.map(g => g.id)).toContain('dialog')
  })

  const ids = async (input: string): Promise<string[] | null> =>
    (await surfaceBrief(dir, input)).platform?.guides.map(g => g.id) ?? null
  const noise = (id: string): boolean => /page-load|foreground|visibility/.test(id)

  it.each(['profile page', 'pricing page'])(
    'does not answer "%s" with page-load / visibility guides', async input => {
      expect((await ids(input)) ?? []).not.toSatisfy((xs: string[]) => xs.some(noise))
    })

  it('reduces a route path to its folder name before searching', async () => {
    const got = (await ids('src/app/billing/page.tsx')) ?? []
    expect(got).not.toContain('persistent-app-tours')
    expect(got).not.toContain('app-menus')
  })

  it('reduces a component path to its file stem before searching', async () => {
    expect(await ids('src/components/Modal.tsx')).toContain('dialog')
  })

  it('still finds dialog for a component description', async () => {
    expect(await ids('delete confirmation modal')).toContain('dialog')
  })

  it('drops scaffolding words from a free-text request', async () => {
    const got = (await ids('settings page with delete account')) ?? []
    expect(got.some(id => id.includes('page-load-performance'))).toBe(false)
  })

  it('returns platform: null when only scaffolding words remain', async () => {
    expect(await ids('src/app/page.tsx')).toBeNull()
    expect(await ids('index page')).toBeNull()
  })

  it('fallthroughQuery reduces paths and drops scaffolding', () => {
    expect(fallthroughQuery('src/components/Modal.tsx')).toBe('modal')
    expect(fallthroughQuery('src/app/billing/page.tsx')).toBe('billing')
    expect(fallthroughQuery('src/app/(shop)/cart/[id]/page.tsx')).toBe('cart')
    expect(fallthroughQuery('src/components/DeleteDialog.vue')).toBe('delete dialog')
    expect(fallthroughQuery('profile page')).toBe('profile')
    expect(fallthroughQuery('sign up')).toBe('sign')
    expect(fallthroughQuery('src/app/page.tsx')).toBeNull()
  })

  it('says platform guidance came from a search when no surface matched', async () => {
    const r = await surfaceBrief(dir, 'delete confirmation modal')
    const impact = r.degraded.find(d => d.code === 'SURFACE_UNKNOWN')!.impact
    expect(impact).toMatch(/search/)
  })

  it('returns platform: null for nonsense', async () => {
    expect((await surfaceBrief(dir, 'wormhole')).platform).toBeNull()
  })

  it.each(['settings', 'auth', 'form', 'list', 'dashboard', 'landing'])(
    '%s brief stays <= 12000 bytes', async s => {
      const n = JSON.stringify(await surfaceBrief(dir, s)).length
      expect(n).toBeLessThanOrEqual(12000)
    })

  it('degrades with PLATFORM_MISSING when the snapshot is absent', async () => {
    const r = await surfaceBrief(dir, 'settings', join(dir, 'missing'))
    expect(r.platform).toBeNull()
    expect(r.degraded.map(d => d.code)).toContain('PLATFORM_MISSING')
  })
})
