import { describe, it, expect } from 'vitest'
import { extractHtml } from '../src/index.js'
import { isKnown } from '@kala/kernel/ir/fact.js'

const h = (s: string) => extractHtml(s, 'a.html')
const val = (f: any) => (isKnown(f) ? f.value : undefined)

describe('html attrs', () => {
  it('tells a bare boolean from an empty value', () => {
    const doc = h('<input type="PASSWORD" disabled><img alt="" src="a.png">')
    expect(val(doc.nodes[0]!.attrs.type)).toBe('PASSWORD')
    expect(val(doc.nodes[0]!.attrs.disabled)).toBe(true)
    expect(val(doc.nodes[1]!.attrs.alt)).toBe('')
    expect(doc.nodes[0]!.attrsOpen).toBe(false)
  })
  it('keeps <script src> and <link> as nodes with their attrs', () => {
    const doc = h('<link rel="stylesheet" href="https://cdn.example/x.css">\n<script src="https://cdn.example/x.js" defer></script>')
    expect(doc.nodes.map(n => n.name)).toEqual(['link', 'script'])
    expect(val(doc.nodes[0]!.attrs.href)).toBe('https://cdn.example/x.css')
    expect(val(doc.nodes[1]!.attrs.src)).toBe('https://cdn.example/x.js')
    expect(val(doc.nodes[1]!.attrs.defer)).toBe(true)
    expect(doc.nodes[1]!.text).toBeNull()
  })
})

describe('html handlers and scripts', () => {
  it('reads on* attributes as handlers, never attrs', () => {
    const n = h('<div onkeydown="if (event.key === \'Escape\') closeModal()" onclick="this.remove(); return false"></div>').nodes[0]!
    expect(n.attrs).toEqual({})
    expect(n.handlers[0]).toMatchObject({ event: 'keydown', keys: ['Escape'], calls: ['closeModal'] })
    expect(n.handlers[1]).toMatchObject({ event: 'click', calls: ['remove'] })
  })

  it('merges classic and module scripts on real lines; skips non-JS types', () => {
    const doc = h([
      '<script type="importmap">{ "imports": { "a": "./a.js" } }</script>', // 1
      '<script>',                                                             // 2
      "  var lock = require('body-scroll-lock')",                             // 3
      '</script>',                                                            // 4
      '<script type="module">',                                               // 5
      "  import { createFocusTrap } from 'focus-trap'",                       // 6
      "  document.documentElement.style.overflow = 'hidden'",                 // 7
      '</script>',                                                            // 8
      '<script type="text/template"><div>{{ x }}</div></script>'              // 9
    ].join('\n'))
    expect(doc.imports).toEqual([
      { name: '*', from: 'body-scroll-lock', line: 3 },
      { name: 'createFocusTrap', from: 'focus-trap', line: 6 }
    ])
    expect(doc.script.styleWrites).toEqual([
      { target: 'html', prop: 'overflow', value: 'hidden', line: 7 }
    ])
    expect(doc.degraded).toEqual([])
  })

  it('parses a classic script in sloppy mode without degrading', () => {
    const doc = h('<script>\n<!-- hide from old browsers\nwith (document) { body.className = "x" }\n</script>')
    expect(doc.degraded).toEqual([])
  })

  it('resolves inline handlers against functions in any inline script', () => {
    const doc = h([
      '<div onkeydown="onKey(event)" onkeyup="relay(event)"></div>',
      "<script>function onKey(e) { if (e.key === 'Escape') hide() }</script>",
      "<script type=\"module\">window.relay = relay\nfunction relay(e) { if (e.keyCode === 13) save() }</script>"
    ].join('\n'))
    const div = doc.nodes.find(n => n.name === 'div')!
    expect(div.handlers[0]).toMatchObject({ keys: ['Escape'], calls: ['onKey', 'hide'] })
    expect(div.handlers[1]).toMatchObject({ keys: ['Enter'], calls: ['relay', 'save'] })
  })
})

describe('html script scopes', () => {
  it('the same name imported in two module scripts is not a parse failure', () => {
    const doc = h([
      '<div>x</div>',                               // 1
      '<script type="module">',                     // 2
      "  import { x } from './a.js'",               // 3
      '</script>',                                  // 4
      '<script type="module">',                     // 5
      "  import { x } from './a.js'",               // 6
      "  document.body.style.overflow = 'hidden'",  // 7
      '</script>'
    ].join('\n'))
    expect(doc.degraded).toEqual([])
    expect(doc.imports).toEqual([
      { name: 'x', from: './a.js', line: 3 },
      { name: 'x', from: './a.js', line: 6 }
    ])
    expect(doc.script.styleWrites).toEqual([{ target: 'body', prop: 'overflow', value: 'hidden', line: 7 }])
  })

  it('a real error inside one module script still degrades', () => {
    const doc = h('<script type="module">\nimport { x } from "./a.js"\n</script>\n<script type="module">\nlet y = 1; let y = 2\n</script>')
    expect(doc.degraded?.map(d => d.code)).toEqual(['SCRIPT_PARSE_FAILED'])
  })
})
