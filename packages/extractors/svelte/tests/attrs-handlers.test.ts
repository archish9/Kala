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

  it('|self reads target like a hand-written target check', () => {
    const n = sv('<dialog bind:this={dlg} on:click|self={() => dlg.close()}></dialog>').nodes[0]!
    expect(n.handlers[0]).toMatchObject({
      event: 'click', reads: ['target', 'currentTarget'], calls: ['close'], resolved: true
    })
  })

  const windowKey = (markup: string) => sv([
    '<script>',
    "  function onkey(e) { if (e.key === 'Escape') onclose() }",
    '</script>',
    '',
    markup
  ].join('\n'))

  it('<svelte:window onkeydown> (Svelte 5) becomes a window listener', () => {
    const doc = windowKey('<svelte:window onkeydown={onkey} />')
    expect(doc.nodes).toEqual([])
    expect(doc.script.listeners).toEqual([{
      target: 'window', line: 5,
      handler: { event: 'keydown', keys: ['Escape'], calls: ['onclose'], reads: ['key'], writes: [], resolved: true }
    }])
  })

  it('<svelte:window on:keydown> (Svelte 4) and <svelte:document>/<svelte:body> map too', () => {
    const doc = windowKey('<svelte:window on:keydown={onkey} />\n<svelte:document onclick={() => close()} />\n<svelte:body on:keyup={onkey} />')
    expect(doc.script.listeners.map(l => [l.target, l.handler.event, l.line])).toEqual([
      ['window', 'keydown', 5], ['document', 'click', 6], ['other', 'keyup', 7]
    ])
    expect(doc.script.listeners[0]!.handler.keys).toEqual(['Escape'])
  })

  const generic = '<script lang="ts" generics="T extends Record<string, unknown>">'
  it('reads a script whose opening tag holds a > (generics)', () => {
    const doc = sv([
      generic,
      "  import { createFocusTrap } from 'focus-trap'",
      '  let { items }: { items: T[] } = $props()',
      "  document.body.style.overflow = 'hidden'",
      '</script>',
      '<ul>{#each items as item}<li>{String(item.label)}</li>{/each}</ul>'
    ].join('\n'))
    expect(doc.degraded).toEqual([])
    expect(doc.imports).toEqual([{ name: 'createFocusTrap', from: 'focus-trap', line: 2 }])
    expect(doc.script.styleWrites).toHaveLength(1)
    expect(doc.nodes.map(n => n.name)).toEqual(['ul', 'li'])
  })

  it('a broken script under a generics tag still yields the template, never a throw', () => {
    const doc = sv(`${generic}\n  import x from 'y'\n  const = = ;\n</script>\n<div role="dialog"></div>\n`)
    expect(doc.nodes.map(n => n.name)).toEqual(['div'])
    expect(doc.degraded?.map(d => d.code)).toContain('SCRIPT_PARSE_FAILED')
  })

  it('a template error still throws', () => {
    expect(() => sv('<script>const a = 1</script>\n<div {#if}></div>')).toThrow()
  })
})

describe('svelte script scopes', () => {
  it('the same name imported in the module and instance scripts is not a parse failure', () => {
    const doc = sv([
      '<script context="module">',                  // 1
      "  import { x } from './a'",                  // 2
      '</script>',                                  // 3
      '<script>',                                   // 4
      "  import { x } from './a'",                  // 5
      "  document.body.style.overflow = 'hidden'",  // 6
      '</script>',
      '<div>x</div>'
    ].join('\n'))
    expect(doc.degraded).toEqual([])
    expect(doc.imports).toEqual([
      { name: 'x', from: './a', line: 2 },
      { name: 'x', from: './a', line: 5 }
    ])
    expect(doc.script.styleWrites).toEqual([{ target: 'body', prop: 'overflow', value: 'hidden', line: 6 }])
  })
})
