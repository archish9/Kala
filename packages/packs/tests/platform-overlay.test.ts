import { describe, it, expect } from 'vitest'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { loadPack } from '@kala/kernel/engine/pack-loader.js'
import { runRules } from '@kala/kernel/engine/runner.js'
import type { PredicateFn } from '@kala/kernel/engine/runner.js'
import type { IRDoc } from '@kala/kernel/ir/types.js'
import { extractReact } from '@kala/extractor-react'
import { extractVue } from '@kala/extractor-vue'
import { extractSvelte } from '@kala/extractor-svelte'
import { extractHtml } from '@kala/extractor-html'

const RULES = join(import.meta.dirname, '..', 'rules')
const FIXTURES = join(import.meta.dirname, '..', '..', 'extractors', 'equivalence', 'tests', 'fixtures')
const LOCK = { derived: {} }

const loadPredicates = async (): Promise<Record<string, PredicateFn>> => {
  const dir = join(RULES, 'predicates')
  const out: Record<string, PredicateFn> = {}
  for (const f of await readdir(dir)) {
    if (!f.endsWith('.mjs')) continue
    out[f.replace(/\.mjs$/, '')] = (await import(join(dir, f))).default
  }
  return out
}

const EXTRACT: Record<string, (src: string, file: string) => IRDoc> = {
  tsx: extractReact, vue: extractVue, svelte: extractSvelte, html: extractHtml
}

const fired = async (file: string): Promise<Set<string>> => {
  const { rules } = await loadPack(RULES)
  const abs = join(FIXTURES, file)
  const doc = EXTRACT[file.split('.').pop()!]!(await readFile(abs, 'utf8'), file)
  const r = runRules([doc], rules, LOCK, await loadPredicates())
  return new Set(r.findings.map(f => f.rule))
}

const EXPECTED = [
  'platform-replaces-library', 'hand-made-dialog', 'manual-scroll-lock',
  'manual-escape-close', 'dialog-backdrop-click'
]

describe('overlay equivalence fixtures through the full rule pack', () => {
  for (const file of ['overlay.tsx', 'overlay.vue', 'overlay.svelte', 'overlay.html']) {
    it(`${file} fires the hand-made overlay rules`, async () => {
      const got = await fired(file)
      for (const id of EXPECTED) expect([...got], `${file} should fire ${id}`).toContain(id)
      // Nothing beyond the five, except the later password rule.
      expect([...got].filter(id => !EXPECTED.includes(id) && id !== 'password-autocomplete')).toEqual([])
    })
  }

  it('the new rules stay silent on the all-unknown fixture', async () => {
    const { rules } = await loadPack(RULES)
    const abs = join(RULES, 'fixtures', 'all-unknown.tsx')
    const doc = extractReact(await readFile(abs, 'utf8'), abs)
    const r = runRules([doc], rules, LOCK, await loadPredicates())
    expect(r.findings).toEqual([])
  })
})

describe('review fixes', () => {
  const run = async (doc: IRDoc, id: string) => {
    const { rules } = await loadPack(RULES)
    const r = runRules([doc], rules.filter(x => x.id === id), LOCK, await loadPredicates())
    return r.findings
  }

  it('manual-escape-close ignores addEventListener on a plain element (HTML search input)', async () => {
    const html = `<input id="q">
<ul role="listbox"></ul>
<script>
  const q = document.getElementById('q')
  q.addEventListener('keydown', e => { if (e.key === 'Escape') q.value = '' })
</script>`
    expect(await run(extractHtml(html, 'search.html'), 'manual-escape-close')).toEqual([])
  })

  it('imperative-dialog-control: bare close() needs a native dialog in the file', async () => {
    const withDialog = `declare function close(): void
export const A = () => <><button onClick={() => close()}>x</button><dialog /></>`
    const without = `declare function close(): void
export const A = () => <button onClick={() => close()}>x</button>`
    expect(await run(extractReact(withDialog, 'a.tsx'), 'imperative-dialog-control')).toHaveLength(1)
    expect(await run(extractReact(without, 'b.tsx'), 'imperative-dialog-control')).toEqual([])
  })

  it('manual-scroll-lock catches the conditional form (React useEffect, Svelte $:)', async () => {
    const tsx = `import { useEffect } from 'react'
export function Modal({ open }: { open: boolean }) {
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : ''
  }, [open])
  return null
}`
    const svelte = `<script>
  export let open = false
  $: document.body.style.overflow = open ? 'hidden' : 'auto'
</script>
<div>x</div>`
    expect((await run(extractReact(tsx, 'a.tsx'), 'manual-scroll-lock')).map(f => f.line)).toEqual([4])
    expect((await run(extractSvelte(svelte, 'a.svelte'), 'manual-scroll-lock')).map(f => f.line)).toEqual([3])
  })

  it('manual-scroll-lock fix names the CSS its guide prescribes', async () => {
    const [f] = await run(extractReact("document.body.style.overflow = 'hidden'", 'a.tsx'), 'manual-scroll-lock')
    expect(f!.fix).not.toMatch(/stops the page scrolling/)
    expect(f!.fix).toContain('overscroll-behavior: contain')
    expect(f!.fix).toContain('dialog::backdrop')
    expect(f!.fix).toMatch(/Read platform guide `prevent-page-scroll-under-modal-dialog` before changing it\.$/)
  })

  it('manual-escape-close: an Escape handler that only prevents default does not close', async () => {
    const src = `export const A = () => (
  <div role="dialog" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation() } }}>x</div>
)`
    const closing = `declare function close(): void
export const A = () => (
  <div role="dialog" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); close() } }}>x</div>
)`
    expect(await run(extractReact(src, 'a.tsx'), 'manual-escape-close')).toEqual([])
    expect(await run(extractReact(closing, 'b.tsx'), 'manual-escape-close')).toHaveLength(1)
  })

  it('manual-escape-close: an accessible-library listbox is not a hand-made overlay', async () => {
    const src = (from: string) => `import * as Select from '${from}'
declare function close(): void
document.addEventListener('keydown', e => { if (e.key === 'Escape') close() })
export const A = () => <Select.Content role="listbox">x</Select.Content>`
    expect(await run(extractReact(src('@radix-ui/react-select'), 'a.tsx'), 'manual-escape-close')).toEqual([])
    expect(await run(extractReact(src('./select'), 'b.tsx'), 'manual-escape-close')).toHaveLength(1)
  })
})
