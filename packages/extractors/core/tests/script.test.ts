import { describe, it, expect } from 'vitest'
import { analyzeScript, analyzeScriptBlocks, emptyScriptContext } from '../src/script.js'

const at0 = { lineOffset: 0 }

describe('analyzeScript — imports', () => {
  it('records local binding names, skips type-only imports, records require/import()', () => {
    const code = [
      "import Modal from 'react-modal'",                          // 1
      "import { createFocusTrap as trap } from 'focus-trap'",     // 2
      "import * as Dialog from '@radix-ui/react-dialog'",         // 3
      "import type { Props } from './types'",                     // 4
      "import { type X, Y } from './y'",                          // 5
      "const lock = require('body-scroll-lock')",                 // 6
      "async function load() { await import('tippy.js') }"        // 7
    ].join('\n')
    const ctx = analyzeScript(code, { lineOffset: 10 })
    expect(ctx.imports).toEqual([
      { name: 'Modal', from: 'react-modal', line: 11 },
      { name: 'trap', from: 'focus-trap', line: 12 },
      { name: 'Dialog', from: '@radix-ui/react-dialog', line: 13 },
      { name: 'Y', from: './y', line: 15 },
      { name: '*', from: 'body-scroll-lock', line: 16 },
      { name: '*', from: 'tippy.js', line: 17 }
    ])
    expect(ctx.degraded).toEqual([])
  })
})

describe('analyzeScript — handlerFromExpression', () => {
  it('analyses an inline arrow handler', () => {
    const ctx = analyzeScript('', at0)
    expect(ctx.handlerFromExpression(
      "e => { if (e.key === 'Escape') setOpen(false) }", 'keydown'
    )).toEqual({
      event: 'keydown', keys: ['Escape'], calls: ['setOpen'],
      reads: ['key'], writes: [], resolved: true
    })
  })

  it('normalises every key spelling to Escape / Enter', () => {
    const ctx = analyzeScript('', at0)
    const keysOf = (src: string) => ctx.handlerFromExpression(src, 'keydown').keys
    expect(keysOf("e => { if (e.code === 'Escape') close() }")).toEqual(['Escape'])
    expect(keysOf('e => { if (e.keyCode === 27) close() }')).toEqual(['Escape'])
    expect(keysOf('e => { if (e.which === 27) close() }')).toEqual(['Escape'])
    expect(keysOf("e => { if (e.key === 'Esc') close() }")).toEqual(['Escape'])
    expect(keysOf("e => { switch (e.key) { case 'Escape': close() } }")).toEqual(['Escape'])
    expect(keysOf("e => { if (e.key === 'Enter') submit() }")).toEqual(['Enter'])
    expect(keysOf('e => { if (e.keyCode === 13) submit() }')).toEqual(['Enter'])
  })

  it('records assignment targets as writes', () => {
    const ctx = analyzeScript('', at0)
    const writesOf = (src: string) => ctx.handlerFromExpression(src, 'click').writes
    expect(writesOf('() => { open = false }')).toEqual(['open'])
    expect(writesOf('() => { show.value = false }')).toEqual(['show'])
    expect(writesOf('function () { this.isOpen = false }')).toEqual(['isOpen'])
  })

  it('records the final callee name of member and optional calls', () => {
    const ctx = analyzeScript('', at0)
    const h = ctx.handlerFromExpression(
      'e => { dialog.close(); ref.current?.showModal(); e.preventDefault() }', 'click'
    )
    expect(h.calls).toEqual(expect.arrayContaining(['close', 'showModal', 'preventDefault']))
  })

  it('resolves an identifier to a same-file function', () => {
    const ctx = analyzeScript(
      "function onKey(e){ if (e.key==='Escape') close() }", at0
    )
    const h = ctx.handlerFromExpression('onKey', 'keydown')
    expect(h.resolved).toBe(true)
    expect(h.keys).toEqual(['Escape'])
  })

  it('follows delegation two levels', () => {
    const ctx = analyzeScript(
      "const onKey = e => handle(e); function handle(e){ if (e.key==='Escape') close() }",
      at0
    )
    const h = ctx.handlerFromExpression('e => onKey(e)', 'keydown')
    expect(h.keys).toEqual(['Escape'])
    expect(h.calls).toEqual(expect.arrayContaining(['close']))
  })

  it('does not follow a third level', () => {
    const ctx = analyzeScript([
      "function c(e){ if (e.key==='Escape') close() }",
      'function b(e){ c(e) }',
      'function a(e){ b(e) }'
    ].join('\n'), at0)
    const h = ctx.handlerFromExpression('e => a(e)', 'keydown')
    expect(h.resolved).toBe(true)
    expect(h.keys).toEqual([])
    expect(h.calls).not.toContain('close')
  })

  it('leaves an imported reference unresolved', () => {
    const ctx = analyzeScript("import { onKey } from './k'", at0)
    expect(ctx.handlerFromExpression('onKey', 'keydown')).toEqual({
      event: 'keydown', keys: [], calls: [], reads: [], writes: [], resolved: false
    })
  })

  it('resolves Vue Options-API methods', () => {
    const ctx = analyzeScript(
      "export default { methods: { onKey(e){ if (e.key==='Escape') this.open=false } } }",
      at0
    )
    const h = ctx.handlerFromExpression('onKey', 'keydown')
    expect(h.resolved).toBe(true)
    expect(h.keys).toEqual(['Escape'])
    expect(h.writes).toEqual(['open'])
  })

  it('terminates on recursion', () => {
    const ctx = analyzeScript('function onKey(e){ onKey(e) }', at0)
    const h = ctx.handlerFromExpression('onKey', 'keydown')
    expect(h.resolved).toBe(true)
    expect(h.calls).toEqual(['onKey'])
  })

  it('terminates on mutual recursion and merges both bodies', () => {
    const ctx = analyzeScript('function a(e){ b(e) } function b(e){ a(e); close() }', at0)
    const h = ctx.handlerFromExpression('a', 'keydown')
    expect(h.calls).toEqual(['b', 'a', 'close'])
  })

  it('follows e.key passed to a same-file function', () => {
    const ctx = analyzeScript(
      "function byKey(k){ if (k === 'Escape') hide() } function relay(e){ byKey(e.key) }", at0
    )
    expect(ctx.handlerFromExpression('relay', 'keydown').keys).toEqual(['Escape'])
  })

  it('reads nativeEvent members, unwraps useCallback, handles includes()', () => {
    const ctx = analyzeScript(
      "const onKey = useCallback((e: KeyboardEvent) => { if (e.nativeEvent.isComposing) return;"
        + " if (['Escape', 'Esc'].includes(e.key)) setOpen(false) }, [])",
      at0
    )
    const h = ctx.handlerFromExpression('onKey', 'keydown')
    expect(h.keys).toEqual(['Escape'])
    expect(h.reads).toEqual(['isComposing', 'key'])
  })

  it('analyses Vue inline handler expressions with $event', () => {
    const ctx = analyzeScript("function onKey(e){ if (e.key === 'Escape') close() }", at0)
    expect(ctx.handlerFromExpression("$event.key === 'Escape' && close()", 'keydown'))
      .toMatchObject({ keys: ['Escape'], calls: ['close'], resolved: true })
    expect(ctx.handlerFromExpression('onKey($event)', 'keydown'))
      .toMatchObject({ keys: ['Escape'], resolved: true })
    expect(ctx.handlerFromExpression('open = false', 'click').writes).toEqual(['open'])
  })

  it('tracks a key held in a local variable', () => {
    const ctx = analyzeScript('', at0)
    expect(ctx.handlerFromExpression(
      "e => { const { key } = e; if (key === 'Escape') close() }", 'keydown'
    )).toMatchObject({ keys: ['Escape'], reads: ['key'], calls: ['close'] })
    expect(ctx.handlerFromExpression(
      "e => { const k = e.key; if (k === 'Escape') close() }", 'keydown'
    )).toMatchObject({ keys: ['Escape'], reads: ['key'] })
    expect(ctx.handlerFromExpression(
      "e => { const { code: c } = e.nativeEvent; if (c === 'Escape') close() }", 'keydown'
    ).keys).toEqual(['Escape'])
  })

  it('treats a name declared more than once as ambiguous, never guessing', () => {
    const ctx = analyzeScript([
      "function A(){ const onKey = e => { if (e.key === 'Enter') submit() } }",
      "function B(){ const onKey = e => { if (e.key === 'Escape') close() } }",
      'function C(){ function relay(e){ onKey(e) } }'
    ].join('\n'), at0)
    expect(ctx.handlerFromExpression('onKey', 'keydown').resolved).toBe(false)
    // delegating the event to an ambiguous function leaves the handler unresolved
    expect(ctx.handlerFromExpression('e => onKey(e)', 'keydown').resolved).toBe(false)
    expect(ctx.handlerFromExpression('relay', 'keydown').resolved).toBe(false)
    // a call that does not receive the event is just a call
    expect(ctx.handlerFromExpression('() => onKey()', 'keydown'))
      .toMatchObject({ calls: ['onKey'], resolved: true })

    const shadowed = analyzeScript(
      "function onKey(e){ if (e.key === 'Escape') close() }\nfunction B(props){ const onKey = props.onKey }",
      at0
    )
    expect(shadowed.handlerFromExpression('onKey', 'keydown').resolved).toBe(false)

    const vue = analyzeScript(
      "function onKey(e){ if (e.key === 'Escape') close() }\nexport default { methods: { onKey } }",
      at0
    )
    expect(vue.handlerFromExpression('onKey', 'keydown').keys).toEqual(['Escape'])
  })

  it('leaves dynamic and unparseable references unresolved', () => {
    const ctx = analyzeScript('function close(){}', at0)
    expect(ctx.handlerFromExpression('props.onClose', 'click').resolved).toBe(false)
    expect(ctx.handlerFromExpression('open ? close : undefined', 'click').resolved).toBe(false)
    expect(ctx.handlerFromExpression('(e) => {', 'click').resolved).toBe(false)
  })
})

describe('analyzeScript — styleWrites', () => {
  it('records body/html style writes in every form', () => {
    const code = [
      "document.body.style.overflow = 'hidden'",                   // 1
      "document.documentElement.style.overflow = ''",              // 2
      "Object.assign(document.body.style, { overflow: 'hidden' })", // 3
      "document.body.style.setProperty('overflow', 'hidden')",     // 4
      "document.body.classList.add('modal-open')",                 // 5
      'document.body.style.overflow = mode'                        // 6
    ].join('\n')
    const ctx = analyzeScript(code, at0)
    expect(ctx.script.styleWrites).toEqual([
      { target: 'body', prop: 'overflow', value: 'hidden', line: 1 },
      { target: 'html', prop: 'overflow', value: '', line: 2 },
      { target: 'body', prop: 'overflow', value: 'hidden', line: 3 },
      { target: 'body', prop: 'overflow', value: 'hidden', line: 4 },
      { target: 'body', prop: 'class', value: 'modal-open', line: 5 },
      { target: 'body', prop: 'overflow', value: null, line: 6 }
    ])
  })

  it('records one write per literal branch of a conditional or logical value', () => {
    const code = [
      "document.body.style.overflow = open ? 'hidden' : ''",                     // 1
      "document.body.style.overflow = (open ? ('hidden') : 'auto')",            // 2
      "document.documentElement.style.overflow = open && 'hidden'",             // 3
      "document.body.style.setProperty('overflow', a ? 'hidden' : b ? 'clip' : '')", // 4
      "Object.assign(document.body.style, { overflow: locked ? 'hidden' : prev })",  // 5
      "document.body.style.overflow = a ? 'hidden' : 'hidden'",                 // 6
      'document.body.style.overflow = a ? b : c'                                // 7
    ].join('\n')
    expect(analyzeScript(code, at0).script.styleWrites).toEqual([
      { target: 'body', prop: 'overflow', value: 'hidden', line: 1 },
      { target: 'body', prop: 'overflow', value: '', line: 1 },
      { target: 'body', prop: 'overflow', value: 'hidden', line: 2 },
      { target: 'body', prop: 'overflow', value: 'auto', line: 2 },
      { target: 'html', prop: 'overflow', value: 'hidden', line: 3 },
      { target: 'body', prop: 'overflow', value: 'hidden', line: 4 },
      { target: 'body', prop: 'overflow', value: 'clip', line: 4 },
      { target: 'body', prop: 'overflow', value: '', line: 4 },
      { target: 'body', prop: 'overflow', value: 'hidden', line: 5 },
      { target: 'body', prop: 'overflow', value: 'hidden', line: 6 },
      { target: 'body', prop: 'overflow', value: null, line: 7 }
    ])
  })
})

describe('analyzeScript — listeners', () => {
  it('records document/window/other listeners with resolved handlers', () => {
    const code = [
      "document.addEventListener('keydown', e => { if (e.key==='Escape') close() })", // 1
      "function onKey(e){ if (e.key==='Escape') close() }",                           // 2
      "window.addEventListener('keydown', onKey)",                                    // 3
      "el.addEventListener('click', () => toggle())"                                  // 4
    ].join('\n')
    const ctx = analyzeScript(code, { lineOffset: 5 })
    const ls = ctx.script.listeners
    expect(ls).toHaveLength(3)
    expect(ls[0]).toMatchObject({ target: 'document', line: 6 })
    expect(ls[0]!.handler).toMatchObject({ event: 'keydown', keys: ['Escape'], resolved: true })
    expect(ls[1]).toMatchObject({ target: 'window', line: 8 })
    expect(ls[1]!.handler).toMatchObject({ keys: ['Escape'], calls: ['close'], resolved: true })
    expect(ls[2]).toMatchObject({ target: 'other', line: 9 })
    expect(ls[2]!.handler).toMatchObject({ event: 'click', calls: ['toggle'] })
  })
})

describe('analyzeScript — handlerFromStatements', () => {
  it('analyses inline HTML handler statements', () => {
    const ctx = analyzeScript('', at0)
    const h = ctx.handlerFromStatements('dialog.close(); return false', 'click')
    expect(h).toMatchObject({ event: 'click', calls: ['close'], resolved: true })
  })
})

describe('analyzeScript — failure', () => {
  it('degrades on a syntax error instead of throwing', () => {
    const ctx = analyzeScript("import Modal from 'react-modal'\nconst = = ;\n{{{", at0)
    expect(ctx.degraded[0]?.code).toBe('SCRIPT_PARSE_FAILED')
    expect(ctx.imports).toEqual([])
    expect(ctx.script).toEqual({ styleWrites: [], listeners: [] })
    expect(ctx.handlerFromExpression('e => close()', 'click').resolved).toBe(true)
  })

  it('keeps facts from a recovered parse but still reports it', () => {
    const ctx = analyzeScript(
      "import Modal from 'react-modal'\nlet x = 1; let x = 2\ndocument.body.style.overflow = 'hidden'",
      at0
    )
    expect(ctx.degraded[0]?.code).toBe('SCRIPT_PARSE_FAILED')
    expect(ctx.imports).toEqual([{ name: 'Modal', from: 'react-modal', line: 1 }])
    expect(ctx.script.styleWrites).toHaveLength(1)
  })

  it('parses a classic script in sloppy mode when asked', () => {
    const code = "<!-- legacy guard\nwith (opts) { x = 1 }\nvar n = 010\ndocument.body.style.overflow = 'hidden'"
    expect(analyzeScript(code, at0).degraded[0]?.code).toBe('SCRIPT_PARSE_FAILED')
    const ctx = analyzeScript(code, { lineOffset: 0, sourceType: 'script' })
    expect(ctx.degraded).toEqual([])
    expect(ctx.script.styleWrites).toEqual([
      { target: 'body', prop: 'overflow', value: 'hidden', line: 4 }
    ])
  })

  it('falls back for TS angle-bracket assertions', () => {
    const ctx = analyzeScript(
      "import { a } from 'b'\nconst el = <HTMLElement>document.querySelector('x')\ndocument.body.style.overflow = 'hidden'",
      at0
    )
    expect(ctx.degraded).toEqual([])
    expect(ctx.imports).toEqual([{ name: 'a', from: 'b', line: 1 }])
    expect(ctx.script.styleWrites).toHaveLength(1)
  })

  it('falls back for class-component decorators', () => {
    const ctx = analyzeScript([
      "import { Component, Vue } from 'vue-property-decorator'",
      '@Component',
      "export default class Modal extends Vue { mounted() { document.body.style.overflow = 'hidden' } }"
    ].join('\n'), at0)
    expect(ctx.degraded).toEqual([])
    expect(ctx.imports.map(i => i.name)).toEqual(['Component', 'Vue'])
    expect(ctx.script.styleWrites).toHaveLength(1)
  })

  it('names the implicit event parameter of inline statements', () => {
    const ctx = analyzeScript('', at0)
    expect(ctx.handlerFromStatements("if ($event.key === 'Escape') close(); log()", 'keydown', '$event'))
      .toMatchObject({ keys: ['Escape'], calls: ['close', 'log'], resolved: true })
  })

  it('emptyScriptContext has no facts', () => {
    const ctx = emptyScriptContext()
    expect(ctx.imports).toEqual([])
    expect(ctx.script).toEqual({ styleWrites: [], listeners: [] })
    expect(ctx.degraded).toEqual([])
    expect(ctx.handlerFromExpression('onKey', 'keydown').resolved).toBe(false)
  })
})

describe('analyzeScriptBlocks', () => {
  const a = { content: "import { x } from 'a'", line: 1 }
  const b = { content: "import { x } from 'a'\ndocument.body.style.overflow = 'hidden'", line: 3 }

  it('drops a redeclaration that only the join created, keeping the joined facts', () => {
    const ctx = analyzeScriptBlocks([a, b])
    expect(ctx.degraded).toEqual([])
    expect(ctx.imports.map(i => i.line)).toEqual([1, 3])
    expect(ctx.script.styleWrites).toEqual([{ target: 'body', prop: 'overflow', value: 'hidden', line: 4 }])
  })

  it('keeps the degradation when a block is broken on its own', () => {
    expect(analyzeScriptBlocks([a, { content: 'let y = 1; let y = 2', line: 3 }]).degraded).toHaveLength(1)
    expect(analyzeScriptBlocks([a, { content: 'const = = ;', line: 3 }]).degraded).toHaveLength(1)
  })

  it('matches analyzeScript for a single block', () => {
    expect(analyzeScriptBlocks([{ content: 'let y = 1; let y = 2', line: 1 }]).degraded).toHaveLength(1)
  })
})
