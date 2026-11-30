import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { systemStatus } from '../src/tools/system-status.js'
import { verify } from '../src/tools/verify.js'
import { explain } from '../src/tools/explain.js'

// The synthetic guided rule is injected only while `inject.on` is set (explain test).
const inject = vi.hoisted(() => ({ on: false }))

vi.mock('../src/context.js', async importOriginal => {
  const orig = await importOriginal<typeof import('../src/context.js')>()
  return {
    ...orig,
    getPack: async () => {
      const pack = await orig.getPack()
      if (!inject.on) return pack
      return {
        ...pack,
        rules: [...pack.rules, {
          id: 'test-guided-rule', kind: 'node' as const, severity: 'warn' as const,
          select: { attr: 'role' }, assert: false, guide: 'dialog',
          message: 'guided', fixtures: { pass: 'p', fail: 'f' }
        }]
      }
    }
  }
})

let dir: string

afterEach(() => { inject.on = false })

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'proj-'))
  await writeFile(join(dir, 'tailwind.config.mjs'), `export default {
    theme: { extend: {
      spacing: { 1: '4px', 2: '8px', 4: '16px', 6: '24px' },
      fontSize: { sm: '14px', base: '16px', xl: '24px' },
      colors: { gray: { 400: '#9ca3af', 900: '#111827' }, white: '#ffffff' }
    } }
  }`)
  await mkdir(join(dir, 'src'), { recursive: true })
})

describe('system_status', () => {
  it('reports a derived lock as fresh', async () => {
    const s = await systemStatus(dir)
    expect(s.hasLock).toBe(true)
    expect(s.stale).toBe(false)
    expect(s.space).toEqual([4, 8, 16, 24])
  })

  it('reports no lock on an empty project', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'empty-'))
    const s = await systemStatus(empty)
    expect(s.hasLock).toBe(false)
    expect(s.degraded.some(d => d.code === 'NO_DESIGN_SOURCE')).toBe(true)
  })

  it('picks up new values after the config changes', async () => {
    await systemStatus(dir)
    await writeFile(join(dir, 'tailwind.config.mjs'),
      `export default { theme: { extend: { spacing: { 1: '5px' } } } }`)
    const s = await systemStatus(dir)
    expect(s.space).toEqual([5])
  })
})

describe('verify', () => {
  it('finds an off-scale padding violation', async () => {
    await writeFile(join(dir, 'src/Bad.tsx'),
      'export default () => <div className="p-[13px]">x</div>')
    const r = await verify(dir, ['src/Bad.tsx'])
    expect(r.findings.map(f => f.rule)).toContain('space-off-scale')
  })

  it('finds nothing in compliant code', async () => {
    await writeFile(join(dir, 'src/Good.tsx'),
      'export default () => <div className="p-4">x</div>')
    expect((await verify(dir, ['src/Good.tsx'])).findings).toEqual([])
  })

  it('reports a parse failure as degraded and keeps going', async () => {
    await writeFile(join(dir, 'src/Broken.tsx'), 'export default () => <div')
    await writeFile(join(dir, 'src/Good.tsx'),
      'export default () => <div className="p-4">x</div>')
    const r = await verify(dir, ['src/Broken.tsx', 'src/Good.tsx'])
    expect(r.degraded.some(d => d.code === 'PARSE_FAILED')).toBe(true)
    expect(r.findings).toEqual([])
  })

  it('surfaces a broken <script> as degraded and still checks the template', async () => {
    await writeFile(join(dir, 'src/Broken.vue'),
      '<script setup>\nconst = = ;\n</script>\n<template><div class="p-[13px]">x</div></template>\n')
    const r = await verify(dir, ['src/Broken.vue'])
    expect(r.degraded).toContainEqual(expect.objectContaining({
      code: 'SCRIPT_PARSE_FAILED', path: 'src/Broken.vue'
    }))
    expect(r.degraded.some(d => d.code === 'PARSE_FAILED')).toBe(false)
    expect(r.findings.map(f => f.rule)).toContain('space-off-scale')
  })

  it('refuses a path outside the project root', async () => {
    await expect(verify(dir, ['../../etc/passwd'])).rejects.toThrow(/outside/i)
  })

  it('reports coverage including skipped nodes', async () => {
    await writeFile(join(dir, 'src/Dyn.tsx'),
      'export default ({t}: {t: string}) => <div className={`p-4 ${t}`}>x</div>')
    expect((await verify(dir, ['src/Dyn.tsx'])).coverage.skipped).toBeGreaterThan(0)
  })

  it('skips a non-React file with a clear degraded entry', async () => {
    await writeFile(join(dir, 'src/style.css'), '.a { padding: 13px }')
    const r = await verify(dir, ['src/style.css'])
    expect(r.degraded.some(d => d.code === 'UNSUPPORTED_FRAMEWORK')).toBe(true)
  })
})

describe('explain', () => {
  it('expands a finding from the last run', async () => {
    await writeFile(join(dir, 'src/Bad.tsx'),
      'export default () => <div className="p-[13px]">x</div>')
    const run = await verify(dir, ['src/Bad.tsx'])
    const e = await explain(run.findings[0]!.id, run)
    expect(e.found).toBe(true)
    expect(e.rule).toBe('space-off-scale')
    expect(e.severity).toBe('error')
  })

  it('returns the guide id for a rule that has one', async () => {
    inject.on = true
    const e = await explain('test-guided-rule', null)
    expect(e.found).toBe(true)
    expect(e.guide).toBe('dialog')
  })

  it("carries the finding's own guide and fix for a platform finding", async () => {
    await writeFile(join(dir, 'src/Modal.tsx'),
      "import Modal from 'react-modal'\nexport default () => <Modal isOpen>x</Modal>")
    const run = await verify(dir, ['src/Modal.tsx'])
    const hit = run.findings.find(f => f.rule === 'platform-replaces-library')!
    expect(hit.guide).toBe('dialog')
    const e = await explain(hit.id, run)
    expect(e.rule).toBe('platform-replaces-library')
    expect(e.guide).toBe('dialog')
    expect(e.fix).toBe(hit.fix)
    expect(e.fix).toContain('Read platform guide `dialog` before changing it.')
  })

  it('omits fix and guide when neither the finding nor the rule has one', async () => {
    const e = await explain('platform-replaces-library', null)
    expect(e.found).toBe(true)
    expect('fix' in e).toBe(false)
    expect('guide' in e).toBe(false)
  })

  it('returns a not-found result for an unknown id rather than throwing', async () => {
    expect((await explain('f999', null)).found).toBe(false)
  })
})
