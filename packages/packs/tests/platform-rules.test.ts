import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadPack } from '@kala/kernel/engine/pack-loader.js'
import { runRules } from '@kala/kernel/engine/runner.js'
import { extractReact } from '@kala/extractor-react'
import type { PredicateFn } from '@kala/kernel/engine/runner.js'
// @ts-expect-error plain .mjs data module
import { isAccessibleImport } from '../rules/predicates/lib/accessible-libraries.mjs'
// @ts-expect-error plain .mjs helper module
import { perDoc, nodesById } from '../rules/predicates/lib/overlay.mjs'
// @ts-expect-error plain .mjs predicate
import platformReplacesLibrary from '../rules/predicates/platform-replaces-library.mjs'

const RULES = join(import.meta.dirname, '..', 'rules')
const LOCK = { derived: {} }

const run = async (fixture: string) => {
  const { rules } = await loadPack(RULES)
  const rule = rules.filter(r => r.id === 'platform-replaces-library')
  const abs = join(RULES, 'fixtures', fixture)
  const doc = extractReact(await readFile(abs, 'utf8'), abs)
  const predicates = { 'platform-replaces-library': platformReplacesLibrary as PredicateFn }
  return runRules([doc], rule, LOCK, predicates).findings
}

describe('platform-replaces-library', () => {
  it('flags thin library imports on their first import line with the guide', async () => {
    const f = await run('platform-library-fail.tsx')
    expect(f.map(x => [x.line, x.guide])).toEqual([
      [1, 'dialog'],
      [2, 'dialog'],
      [3, 'prevent-page-scroll-under-modal-dialog']
    ])
    expect(f[0]!.sev).toBe('warn')
    expect(f[0]!.fix).toContain('Use <dialog> instead. Read platform guide `dialog` before changing it.')
  })

  it('reports a library once per file, on its first import line', async () => {
    const src = "import AOS from 'aos'\nimport 'aos/dist/aos.css'\nimport Modal from 'react-modal'\nimport { x } from 'aos'\nexport const A = () => null"
    const { rules } = await loadPack(RULES)
    const doc = extractReact(src, 'a.tsx')
    const f = runRules([doc], rules.filter(r => r.id === 'platform-replaces-library'), LOCK,
      { 'platform-replaces-library': platformReplacesLibrary as PredicateFn }).findings
    expect(f.map(x => [x.line, x.guide])).toEqual([[1, 'scroll-entry-exit-effects'], [3, 'dialog']])
  })

  it('stays silent for accessible libraries, type-only imports and unrelated packages', async () => {
    expect(await run('platform-library-pass.tsx')).toEqual([])
  })
})

describe('isAccessibleImport', () => {
  const doc = {
    imports: [
      { name: 'Dialog', from: '@radix-ui/react-dialog', line: 1 },
      { name: 'Modal', from: '@headlessui/react', line: 2 },
      { name: 'Aria', from: 'react-aria-components', line: 3 },
      { name: 'Legacy', from: 'react-modal', line: 4 }
    ]
  }
  it('matches the root identifier against allowlisted prefixes', () => {
    expect(isAccessibleImport(doc, 'Dialog.Content')).toBe(true)
    expect(isAccessibleImport(doc, 'Modal')).toBe(true)
    expect(isAccessibleImport(doc, 'Aria')).toBe(true)
  })
  it('anchors react-aria to its own packages, not lookalike names', () => {
    const imp = (from: string) => ({ imports: [{ name: 'X', from, line: 1 }] })
    for (const from of ['react-aria', 'react-aria/dialog', 'react-aria-components',
      'react-aria-components/x', '@react-aria/dialog']) {
      expect(isAccessibleImport(imp(from), 'X'), from).toBe(true)
    }
    for (const from of ['react-aria-modal', 'react-aria-menubutton', 'react-arial']) {
      expect(isAccessibleImport(imp(from), 'X'), from).toBe(false)
    }
  })
  it('is false for local or non-allowlisted components', () => {
    expect(isAccessibleImport(doc, 'MyDialog')).toBe(false)
    expect(isAccessibleImport(doc, 'Legacy')).toBe(false)
  })
})

describe('perDoc', () => {
  it('computes once per document, again for a new one', () => {
    let calls = 0
    const count = perDoc((d: { nodes: unknown[] }) => { calls++; return d.nodes.length })
    const a = { nodes: [1, 2] }, b = { nodes: [1] }
    expect([count(a), count(a), count(a), count(b), count(b)]).toEqual([2, 2, 2, 1, 1])
    expect(calls).toBe(2)
  })
  it('nodesById returns the same map for the same document', () => {
    const doc = { nodes: [{ id: 'n1' }, { id: 'n2' }] }
    expect(nodesById(doc)).toBe(nodesById(doc))
    expect(nodesById(doc).get('n2')).toBe(doc.nodes[1])
  })
})
