import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { extractReact } from '@kala/extractor-react'
import { extractVue } from '@kala/extractor-vue'
import { extractSvelte } from '@kala/extractor-svelte'
import { extractHtml } from '@kala/extractor-html'
import type { IRDoc, IRNode, StyleFacts } from '@kala/kernel/ir/types.js'

const DIR = join(import.meta.dirname, 'fixtures')
const read = (name: string) => readFile(join(DIR, name), 'utf8')

/** Origins differ by framework by design; the resolved values must not. */
const comparable = (s: StyleFacts): unknown => JSON.parse(JSON.stringify({
  space: s.space, type: s.type, color: s.color, shape: s.shape, layout: s.layout
}, (key, value) => key === 'origin' ? undefined : value))

const load = async (): Promise<Record<string, IRDoc>> => ({
  react: extractReact(await read('card.tsx'), 'card.tsx'),
  vue: extractVue(await read('card.vue'), 'card.vue'),
  svelte: extractSvelte(await read('card.svelte'), 'card.svelte'),
  html: extractHtml(await read('card.html'), 'card.html')
})

describe('cross-framework equivalence', () => {
  it('finds the same three elements in every framework', async () => {
    for (const [name, doc] of Object.entries(await load())) {
      expect(doc.nodes.map(n => n.name), name).toEqual(['section', 'h2', 'p'])
    }
  })

  it('produces identical StyleFacts for the section in all four', async () => {
    const facts = Object.entries(await load()).map(
      ([name, d]) => [name, comparable(d.nodes[0]!.style)] as const
    )
    const [, reference] = facts[0]!
    for (const [name, f] of facts) expect(f, `${name} vs react`).toEqual(reference)
  })

  it('produces identical StyleFacts for the heading in all four', async () => {
    const facts = Object.entries(await load()).map(
      ([name, d]) => [name, comparable(d.nodes[1]!.style)] as const
    )
    const [, reference] = facts[0]!
    for (const [name, f] of facts) expect(f, `${name} vs react`).toEqual(reference)
  })

  it('produces identical StyleFacts for the paragraph in all four', async () => {
    const facts = Object.entries(await load()).map(
      ([name, d]) => [name, comparable(d.nodes[2]!.style)] as const
    )
    const [, reference] = facts[0]!
    for (const [name, f] of facts) expect(f, `${name} vs react`).toEqual(reference)
  })

  it('agrees on the actual resolved values, not merely on shape', async () => {
    for (const [name, doc] of Object.entries(await load())) {
      const section = doc.nodes[0]!.style
      if (section.space.padding.state !== 'known') {
        throw new Error(`${name}: padding should be known`)
      }
      expect(section.space.padding.value, name)
        .toEqual({ top: 24, right: 24, bottom: 24, left: 24 })
      if (section.shape.radius.state === 'known') {
        expect(section.shape.radius.value.px, name).toBe(12)
      }
      if (section.color.bg.state === 'known') {
        expect(section.color.bg.value.hex, name).toBe('#ffffff')
      }
    }
  })

  it('reports the right framework on every document', async () => {
    const docs = await load()
    expect(docs.react!.framework).toBe('react')
    expect(docs.vue!.framework).toBe('vue')
    expect(docs.svelte!.framework).toBe('svelte')
    expect(docs.html!.framework).toBe('html')
  })

  it('builds the same parent-child structure everywhere', async () => {
    for (const [name, doc] of Object.entries(await load())) {
      expect(doc.nodes[0]!.parent, name).toBeNull()
      expect(doc.nodes[1]!.parent, name).toBe(doc.nodes[0]!.id)
      expect(doc.nodes[2]!.parent, name).toBe(doc.nodes[0]!.id)
      expect(doc.nodes[0]!.children, name).toHaveLength(2)
    }
  })
})

// ---------------------------------------------------------------------------
// Overlay: attributes, handlers and script facts must agree across frameworks.

const loadOverlay = async (): Promise<Record<string, IRDoc>> => ({
  react: extractReact(await read('overlay.tsx'), 'overlay.tsx'),
  vue: extractVue(await read('overlay.vue'), 'overlay.vue'),
  svelte: extractSvelte(await read('overlay.svelte'), 'overlay.svelte'),
  html: extractHtml(await read('overlay.html'), 'overlay.html')
})

/** Each framework's own runtime import is idiom, not a fact about the UI. */
const FRAMEWORK_MODULES = /^(react|vue|svelte)(\/|$)/

const imports = (d: IRDoc) => d.imports
  .filter(i => !FRAMEWORK_MODULES.test(i.from))
  .map(({ name, from }) => ({ name, from }))

const styleWrites = (d: IRDoc) => d.script.styleWrites.map(({ line: _, ...w }) => w)

const attrs = (n: IRNode | undefined): unknown => {
  if (!n) throw new Error('node not found')
  return JSON.parse(JSON.stringify(n.attrs, (k, v) => k === 'origin' ? undefined : v))
}

const dialogDiv = (d: IRDoc) => d.nodes.find(n => n.name === 'div'
  && n.attrs.role?.state === 'known' && n.attrs.role.value === 'dialog')
const passwordInput = (d: IRDoc) => d.nodes.find(n => n.name === 'input')
const dialogEl = (d: IRDoc) => d.nodes.find(n => n.name === 'dialog')

describe('cross-framework equivalence — overlay', () => {
  it('records the same imports (framework runtime aside)', async () => {
    for (const [name, doc] of Object.entries(await loadOverlay())) {
      expect(imports(doc), name).toEqual([{ name: 'createFocusTrap', from: 'focus-trap' }])
      expect(doc.imports.every(i => i.line > 0), name).toBe(true)
    }
  })

  it('records the same body style writes', async () => {
    for (const [name, doc] of Object.entries(await loadOverlay())) {
      expect(styleWrites(doc), name)
        .toEqual([{ target: 'body', prop: 'overflow', value: 'hidden' }])
    }
  })

  it('reads identical attributes on the dialog div, password input and <dialog>', async () => {
    const docs = await loadOverlay()
    const ref = docs.react!
    expect(attrs(dialogDiv(ref))).toEqual({
      role: { state: 'known', value: 'dialog' },
      'aria-modal': { state: 'known', value: 'true' }
    })
    expect(attrs(passwordInput(ref))).toEqual({
      type: { state: 'known', value: 'password' },
      name: { state: 'known', value: 'password' }
    })
    expect(attrs(dialogEl(ref))).toEqual({})
    for (const [name, doc] of Object.entries(docs)) {
      expect(attrs(dialogDiv(doc)), `${name} div`).toEqual(attrs(dialogDiv(ref)))
      expect(attrs(passwordInput(doc)), `${name} input`).toEqual(attrs(passwordInput(ref)))
      expect(attrs(dialogEl(doc)), `${name} dialog`).toEqual(attrs(dialogEl(ref)))
      expect(dialogDiv(doc)!.attrsOpen, name).toBe(false)
    }
  })

  it('sees an Escape keydown handler that does something on the dialog div', async () => {
    for (const [name, doc] of Object.entries(await loadOverlay())) {
      const div = dialogDiv(doc)!
      const h = div.handlers.find(x => x.event === 'keydown')
      expect(h, name).toBeDefined()
      expect(h!.keys, name).toContain('Escape')
      expect(h!.calls.length + h!.writes.length, name).toBeGreaterThan(0)
      expect(div.attrs.onkeydown, name).toBeUndefined()
    }
  })

  it('sees a click handler on <dialog> that reads target and calls close', async () => {
    for (const [name, doc] of Object.entries(await loadOverlay())) {
      const h = dialogEl(doc)!.handlers.find(x => x.event === 'click')
      expect(h, name).toBeDefined()
      expect(h!.reads, name).toContain('target')
      expect(h!.calls, name).toContain('close')
    }
  })

  it('reports no degraded entries for well-formed sources', async () => {
    for (const [name, doc] of Object.entries(await loadOverlay())) {
      expect(doc.degraded ?? [], name).toEqual([])
    }
  })
})

describe('a broken script never hides the template', () => {
  const broken = 'import { createFocusTrap } from "focus-trap"\nconst = = ;\n'
  const cases: Array<[string, () => IRDoc]> = [
    ['vue', () => extractVue(
      `<script setup>\n${broken}</script>\n<template>\n  <div role="dialog"><input type="password"></div>\n</template>\n`,
      'broken.vue'
    )],
    ['svelte', () => extractSvelte(
      `<script>\n${broken}</script>\n\n<div role="dialog"><input type="password"></div>\n`,
      'broken.svelte'
    )],
    ['html', () => extractHtml(
      `<div role="dialog"><input type="password"></div>\n<script type="module">\n${broken}</script>\n`,
      'broken.html'
    )]
  ]

  for (const [name, extract] of cases) {
    it(`${name}: keeps template nodes and reports SCRIPT_PARSE_FAILED`, () => {
      const doc = extract()
      expect(doc.nodes.map(n => n.name)).toEqual(expect.arrayContaining(['div', 'input']))
      expect(dialogDiv(doc)).toBeDefined()
      expect(doc.degraded?.map(d => d.code)).toContain('SCRIPT_PARSE_FAILED')
      expect(doc.script).toEqual({ styleWrites: [], listeners: [] })
    })
  }
})

// ---------------------------------------------------------------------------
// Drawer: a generic component, a global Escape listener (window.addEventListener
// vs <svelte:window onkeydown>) and backdrop close (target check vs Vue .self).

const loadDrawer = async (): Promise<Record<string, IRDoc>> => ({
  react: extractReact(await read('drawer.tsx'), 'drawer.tsx'),
  vue: extractVue(await read('drawer.vue'), 'drawer.vue'),
  svelte: extractSvelte(await read('drawer.svelte'), 'drawer.svelte'),
  html: extractHtml(await read('drawer.html'), 'drawer.html')
})

describe('cross-framework equivalence — drawer', () => {
  it('parses every generic component without degrading', async () => {
    for (const [name, doc] of Object.entries(await loadDrawer())) {
      expect(doc.degraded ?? [], name).toEqual([])
      expect(imports(doc), name).toEqual([])
    }
  })

  it('records one window Escape keydown listener that does something', async () => {
    for (const [name, doc] of Object.entries(await loadDrawer())) {
      expect(doc.script.listeners.map(l => ({
        target: l.target, event: l.handler.event, keys: l.handler.keys, resolved: l.handler.resolved
      })), name).toEqual([{ target: 'window', event: 'keydown', keys: ['Escape'], resolved: true }])
      expect(doc.script.listeners[0]!.handler.calls.length, name).toBeGreaterThan(0)
    }
  })

  it('sees the same backdrop-close facts on <dialog>', async () => {
    for (const [name, doc] of Object.entries(await loadDrawer())) {
      const dialog = dialogEl(doc)!
      expect(attrs(dialog), name).toEqual({})
      const h = dialog.handlers.find(x => x.event === 'click')!
      // HTML compares with `this`, not event.currentTarget: `target` is the shared fact.
      expect(h.reads, name).toContain('target')
      expect(h.calls, name).toContain('close')
    }
  })
})
