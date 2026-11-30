import { describe, it, expect } from 'vitest'
import { extractReact } from '../src/index.js'
import { analyzeScript } from '@kala/extractor-core'
import { isKnown, isUnknown } from '@kala/kernel/ir/fact.js'

const ex = (s: string) => extractReact(s, 'a.tsx')
const val = (f: any) => (isKnown(f) ? f.value : undefined)

describe('react attrs', () => {
  it('reads role and aria-modal string forms', () => {
    const n = ex('const A = () => <div role="dialog" aria-modal="true" />').nodes[0]!
    expect(val(n.attrs.role)).toBe('dialog')
    expect(val(n.attrs['aria-modal'])).toBe('true')
  })
  it('stringifies boolean expressions and keeps case', () => {
    const n = ex('const A = () => <div role="Dialog" aria-modal={true} data-x={false} open={true} disabled={false} />').nodes[0]!
    expect(val(n.attrs['aria-modal'])).toBe('true')
    expect(val(n.attrs['data-x'])).toBe('false')
    expect(val(n.attrs.role)).toBe('Dialog')
    expect(val(n.attrs.open)).toBe(true)
    expect(n.attrs.disabled).toBeUndefined()
  })
  it('maps React DOM props to HTML names on elements and components', () => {
    const a = ex('const A = () => <input autoComplete="current-password" tabIndex="1" readOnly maxLength="3" />').nodes[0]!
    expect(val(a.attrs.autocomplete)).toBe('current-password')
    expect(val(a.attrs.tabindex)).toBe('1')
    expect(val(a.attrs.readonly)).toBe(true)
    expect(val(a.attrs.maxlength)).toBe('3')
    const c = ex('const A = () => <Input autoComplete="off" isOpen="x" />').nodes[0]!
    expect(val(c.attrs.autocomplete)).toBe('off')
    expect(val(c.attrs.isOpen)).toBe('x')
  })
  it('spread opens attrs; bound value is unknown', () => {
    const a = ex('const A = (p) => <input type="password" {...p} />').nodes[0]!
    expect(a.attrsOpen).toBe(true)
    const b = ex('const A = (t) => <input type={t} />').nodes[0]!
    expect(b.attrsOpen).toBe(false)
    expect(isUnknown(b.attrs.type!)).toBe(true)
  })
  it('normalises names and bare booleans', () => {
    const n = ex('const A = () => <input className="x" htmlFor="y" switch />').nodes[0]!
    expect(val(n.attrs.class)).toBe('x')
    expect(val(n.attrs.for)).toBe('y')
    expect(val(n.attrs.switch)).toBe(true)
    expect(n.attrs.className).toBeUndefined()
  })
  it('drops key and ref, which never reach the DOM', () => {
    const n = ex('const A = (r) => <li key="a" ref={r} role="option" />').nodes[0]!
    expect(Object.keys(n.attrs)).toEqual(['role'])
    expect(n.attrsOpen).toBe(false)
  })
  it('components get attrs too; namespaced names kept', () => {
    const n = ex('const A = () => <Input type="password" xlink:href="#a" />').nodes[0]!
    expect(n.kind).toBe('component')
    expect(val(n.attrs.type)).toBe('password')
    expect(val(n.attrs['xlink:href'])).toBe('#a')
  })
})

describe('react handlers and script', () => {
  it('inline key handler', () => {
    const n = ex("const A = () => <div onKeyDown={e => e.key === 'Escape' && setOpen(false)} />").nodes[0]!
    expect(n.handlers).toHaveLength(1)
    expect(n.handlers[0]).toMatchObject({ event: 'keydown', keys: ['Escape'], calls: ['setOpen'] })
    expect(n.attrs.onKeyDown).toBeUndefined()
  })
  it('resolves same-file handler; ignores string handlers', () => {
    const n = ex('function close(){ setOpen(false) }\nconst A = () => <div onClick={close} onLoad="x" />').nodes[0]!
    expect(n.handlers).toHaveLength(1)
    expect(n.handlers[0]!.resolved).toBe(true)
    expect(n.handlers[0]!.calls).toContain('setOpen')
  })
  it('imports and script match analyzeScript', () => {
    const src = "import { A as B } from '@headlessui/react'\nimport { useEffect } from 'react'\nuseEffect(() => { document.body.style.overflow = 'hidden' })\nconst C = () => <B />"
    const doc = ex(src)
    const ctx = analyzeScript(src, { lineOffset: 0 })
    expect(doc.imports).toEqual(ctx.imports)
    expect(doc.script).toEqual(ctx.script)
    expect(doc.script.styleWrites.length).toBeGreaterThan(0)
  })
})
