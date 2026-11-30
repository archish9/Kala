import { describe, it, expect } from 'vitest'
import { extractSvelte } from '../src/index.js'
import { isKnown, isUnknown } from '@kala/kernel/ir/fact.js'

const sv = (s: string) => extractSvelte(s, 'a.svelte')
const val = (f: any) => (isKnown(f) ? f.value : undefined)

describe('svelte attrs', () => {
  it('reads static attrs, bare booleans and literal expressions like React', () => {
    const n = sv('<div role="Dialog" aria-modal={true} data-x={false} open={true} disabled={false} title={\'hi\'} hidden></div>').nodes[0]!
    expect(val(n.attrs.role)).toBe('Dialog')
    expect(val(n.attrs['aria-modal'])).toBe('true')
    expect(val(n.attrs['data-x'])).toBe('false')
    expect(val(n.attrs.open)).toBe(true)
    expect(n.attrs.disabled).toBeUndefined()
    expect(val(n.attrs.title)).toBe('hi')
    expect(val(n.attrs.hidden)).toBe(true)
  })
  it('expressions, shorthands, interpolation and bind: are unknown; spread opens', () => {
    const n = sv('<input type={t} {value} class="a {b}" bind:checked />').nodes[0]!
    expect(isUnknown(n.attrs.type!)).toBe(true)
    expect(isUnknown(n.attrs.value!)).toBe(true)
    expect(isUnknown(n.attrs.class!)).toBe(true)
    expect(isUnknown(n.attrs.checked!)).toBe(true)
    expect(n.attrsOpen).toBe(false)
    expect(sv('<input type="password" {...rest} />').nodes[0]!.attrsOpen).toBe(true)
    expect(sv('<div bind:this={el}></div>').nodes[0]!.attrs).toEqual({})
  })
})

describe('svelte handlers and script', () => {
  const src = [
    '<script module>',
    "  import Modal from 'react-modal'",
    '</script>',
    '<script lang="ts">',
    "  import { createFocusTrap } from 'focus-trap'",
    "  function onKey(e: KeyboardEvent) { if (e.key === 'Escape') open = false }",
    "  document.body.style.overflow = 'hidden'",
    '</script>',
    '',
    '{#if open}',
    '  <div onkeydown={onKey} on:keyup={(e) => e.key === \'Enter\' && save()} on:click></div>',
    '{:else}',
    '  {#each items as item}<span>{item}</span>{/each}',
    '{/if}'
  ].join('\n')

  it('analyses instance and module scripts on real file lines', () => {
    const doc = sv(src)
    expect(doc.imports).toEqual([
      { name: 'Modal', from: 'react-modal', line: 2 },
      { name: 'createFocusTrap', from: 'focus-trap', line: 5 }
    ])
    expect(doc.script.styleWrites).toEqual([
      { target: 'body', prop: 'overflow', value: 'hidden', line: 7 }
    ])
    expect(doc.degraded).toEqual([])
  })

  it('reads Svelte 5 and Svelte 4 handlers; a forwarding on:click has none', () => {
    const div = sv(src).nodes.find(n => n.name === 'div')!
    expect(div.handlers).toHaveLength(2)
    expect(div.handlers[0]).toMatchObject({ event: 'keydown', keys: ['Escape'], writes: ['open'], resolved: true })
    expect(div.handlers[1]).toMatchObject({ event: 'keyup', keys: ['Enter'], calls: ['save'] })
    expect(div.attrs).toEqual({})
  })

  it('finds elements inside {#if}/{:else}/{#each} blocks with real line numbers', () => {
    const doc = sv(src)
    expect(doc.nodes.map(n => n.name)).toEqual(['div', 'span'])
    expect(doc.nodes[0]!.loc).toEqual({ line: 11, col: 2 })
    expect(doc.nodes[1]!.loc.line).toBe(13)
  })

  it('a template error still throws', () => {
    expect(() => sv('<script>const a = 1</script>\n<div {#if}></div>')).toThrow()
  })
})
