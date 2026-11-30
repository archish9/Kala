import { describe, it, expect } from 'vitest'
import { readFile, access } from 'node:fs/promises'
import { join } from 'node:path'
import { PLATFORM_DIR } from '@kala/packs'

const index = JSON.parse(await readFile(join(PLATFORM_DIR, 'index.json'), 'utf8'))
const snap = JSON.parse(await readFile(join(PLATFORM_DIR, 'SNAPSHOT.json'), 'utf8'))
const INCLUDED = ['ui-components','ui-behaviors','ui-atoms','forms','visual-design','user-experience','css','html','accessibility','performance']
const FORBIDDEN = /modern-web-guidance@|(?:npx|pnpx)\s+(?:-y\s+)?modern-web-guidance|\.mwgrc|set-allow-(?:origin-trials|volatile-features)/

describe('platform snapshot', () => {
  it('has a snapshot record matching the index', () => {
    expect(snap.license).toBe('Apache-2.0')
    expect(snap.guideCount).toBe(index.length)
    expect(index.length).toBeGreaterThan(150)
  })
  it('only holds included categories, and holds the anchors we map to', () => {
    for (const g of index) expect(INCLUDED).toContain(g.category)
    const ids = new Set(index.map((g: { id: string }) => g.id))
    for (const id of ['dialog', 'forms', 'dark-mode', 'responsive-table']) expect(ids.has(id)).toBe(true)
    for (const id of ['passkeys', 'translator', 'webmcp']) expect(ids.has(id)).toBe(false)
  })
  it('every guide file exists, starts with the notice, has no macros or MWG instructions', async () => {
    for (const g of index) {
      const md = await readFile(join(PLATFORM_DIR, g.path), 'utf8')
      expect(md.split('\n')[0]).toMatch(/^<!-- .*Modified by kala.* -->$/)
      expect(md).not.toMatch(/\{\{\s*[A-Z_]+/)
      expect(md).not.toMatch(FORBIDDEN)
    }
  })
  it('every related id exists', () => {
    const ids = new Set(index.map((g: { id: string }) => g.id))
    for (const g of index) for (const r of g.related) expect(ids.has(r)).toBe(true)
  })
  it('every guide has 1-6 essentials of <= 240 chars', () => {
    for (const g of index) {
      expect(g.essentials.length).toBeGreaterThanOrEqual(1)
      expect(g.essentials.length).toBeLessThanOrEqual(6)
      for (const l of g.essentials) expect(l.length).toBeLessThanOrEqual(240)
    }
  })
  it("ships MWG's licence text", async () => {
    await access(join(PLATFORM_DIR, 'LICENSE'))
  })
})
