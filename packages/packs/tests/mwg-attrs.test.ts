import { describe, it, expect } from 'vitest'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { loadPack } from '@kala/kernel/engine/pack-loader.js'
import { runRules } from '@kala/kernel/engine/runner.js'
import type { PredicateFn } from '@kala/kernel/engine/runner.js'
import { extractReact } from '@kala/extractor-react'
import { extractHtml } from '@kala/extractor-html'

const RULES = join(import.meta.dirname, '..', 'rules')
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

const hits = async (id: string, src: string, file = 'a.tsx') => {
  const { rules } = await loadPack(RULES)
  const doc = file.endsWith('.html') ? extractHtml(src, file) : extractReact(src, file)
  return runRules([doc], rules.filter(r => r.id === id), LOCK, await loadPredicates()).findings
}
const jsx = (body: string) => `export const A = (p: any) => (<>${body}</>)`

const CASES: Record<string, { guide: string; fail: string[]; pass: string[] }> = {
  'role-switch-checkbox': {
    guide: 'switch',
    fail: ['<input type="checkbox" role="switch" />'],
    pass: ['<input type="checkbox" role="switch" switch />', '<input type="checkbox" {...p} role="switch" />',
      '<input type="checkbox" />', '<div role="switch" />']
  },
  'aria-progressbar': {
    guide: 'progress',
    fail: ['<div role="progressbar" aria-valuenow="40" />'],
    pass: ['<progress value="40" max="100" />', '<div role="progressbar" />',
      '<div role="progressbar" aria-valuenow="40" className="spinner" />',
      '<div role="progressbar" aria-valuenow="40"><svg><circle /></svg></div>']
  },
  'password-autocomplete': {
    guide: 'autofill-sign-in-form',
    fail: ['<input type="password" />', '<input type="password" autoComplete="off" />'],
    pass: ['<input type="password" autoComplete="current-password" />', '<input type="password" {...p} />',
      '<input type={p.t} />', '<input type="password" autoComplete={p.ac} />', '<input type="text" />',
      '<input type="password" name="apiKey" />', '<input type="password" disabled />']
  },
  'payment-autocomplete': {
    guide: 'autofill-payment-form',
    fail: ['<input name="cardNumber" />', '<input name="card" id="cc-number-field" type="number" />',
      '<input name="cardNumber" type="number" autoComplete="cc-number" />',
      '<input name="cvv" type="password" />', '<input name="cardNumber" autoComplete="off" />'],
    pass: ['<input name="cardNumber" autoComplete="cc-number" />', '<input name="quantity" type="number" />',
      '<input name="cardNumber" {...p} />', '<input name="cardNumber" autoComplete={p.ac} />',
      '<input name="giftCardNumber" />', '<input name="cardSearch" type="search" />',
      '<input name="cardNumber" readOnly />', '<input name="cardNumber" type={p.t} />']
  },
  'address-autocomplete': {
    guide: 'autofill-address-form',
    fail: ['<form><input name="postcode" /></form>', '<form><div><input name="zip_code" /></div></form>',
      '<form><textarea name="street_address" /></form>'],
    pass: ['<form><input name="postcode" autoComplete="postal-code" /></form>', '<input name="postcode" />',
      '<form><input name="search_address" /></form>', '<form><input name="email_address1" /></form>',
      '<form><input name="postcode" {...p} /></form>']
  },
  'ime-unsafe-enter': {
    guide: 'ime-safe-enter-submit',
    fail: [`<textarea onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); p.send() } }} />`],
    pass: [
      `<textarea onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); p.send() } }} />`,
      `<textarea onKeyDown={e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); p.send() } }} />`,
      `<textarea onKeyDown={e => { if (e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); p.send() } }} />`,
      `<input type="search" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); p.send() } }} />`,
      `<textarea onKeyDown={p.handler} />`,
      `<textarea onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} />`,
      `<textarea onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); p.send() } }} />`,
      `<textarea onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); p.send() } }} />`
    ]
  },
  'bootstrap-scrollspy': {
    guide: 'scrollspy',
    fail: ['<body data-spy="scroll" data-target="#nav" />', '<body data-bs-spy="scroll" />'],
    pass: ['<body data-foo="scroll" />', '<body data-spy={p.s} />', '<body data-bs-spy="other" />']
  }
}

describe('MWG attribute rules', () => {
  for (const [id, c] of Object.entries(CASES)) {
    describe(id, () => {
      it('is in the pack with source, modified and an existing guide', async () => {
        const { rules } = await loadPack(RULES)
        const r = rules.find(x => x.id === id)!
        expect(r.guide).toBe(c.guide)
        expect(r.modified).toBe(true)
        expect(r.source).toMatch(/^modern-web-guidance legacy-scan /)
      })
      c.fail.forEach((s, i) => it(`fires on fail case ${i}`, async () => {
        const f = await hits(id, jsx(s))
        expect(f.length).toBeGreaterThan(0)
        expect(f[0]!.guide).toBe(c.guide)
      }))
      c.pass.forEach((s, i) => it(`stays silent on pass case ${i}`, async () => {
        expect(await hits(id, jsx(s))).toEqual([])
      }))
    })
  }

  it('every platform rule is warn, and its hits carry sev warn', async () => {
    const { rules } = await loadPack(RULES)
    const platform = rules.filter(r => r.source?.startsWith('modern-web-guidance') || r.guide)
    for (const r of platform) expect(r.severity, r.id).toBe('warn')
    for (const [id, c] of Object.entries(CASES)) {
      const f = await hits(id, jsx(c.fail[0]!))
      expect(f[0]!.sev, id).toBe('warn')
    }
  })

  it('does not carry cdn-without-integrity (guide not in the snapshot)', async () => {
    const { rules } = await loadPack(RULES)
    expect(rules.find(r => r.id === 'cdn-without-integrity')).toBeUndefined()
  })

  describe('component nodes (attribute values only)', () => {
    const shadcn = (body: string) =>
      `import { Input } from '@/components/ui/input'\nimport { Switch } from './switch'\n` +
      `import { Bar } from './bar'\nexport const A = (p: any) => (<form>${body}</form>)`
    const mui = (body: string) =>
      `import { TextField, Switch, LinearProgress } from '@mui/material'\nexport const A = (p: any) => (<form>${body}</form>)`

    it('a shadcn-style <Input type="password" /> fires password-autocomplete', async () => {
      const f = await hits('password-autocomplete', shadcn('<Input type="password" />'))
      expect(f.map(x => x.line)).toEqual([4])
    })
    it('a MUI <TextField type="password" /> does not', async () => {
      expect(await hits('password-autocomplete', mui('<TextField type="password" />'))).toEqual([])
    })
    it('a spread on the component never fires', async () => {
      expect(await hits('password-autocomplete', shadcn('<Input type="password" {...p.field} />'))).toEqual([])
    })
    it('unknown values never fire', async () => {
      expect(await hits('password-autocomplete', shadcn('<Input type={p.t} />'))).toEqual([])
      expect(await hits('password-autocomplete', shadcn('<Input type="password" autoComplete={p.ac} />'))).toEqual([])
    })
    it('payment, address, switch and progressbar match components on values too', async () => {
      expect(await hits('payment-autocomplete', shadcn('<Input name="cardNumber" />'))).toHaveLength(1)
      expect(await hits('payment-autocomplete', mui('<TextField name="cardNumber" />'))).toEqual([])
      expect(await hits('address-autocomplete', shadcn('<Input name="postcode" />'))).toHaveLength(1)
      expect(await hits('address-autocomplete', mui('<TextField name="postcode" />'))).toEqual([])
      expect(await hits('role-switch-checkbox', shadcn('<Switch type="checkbox" role="switch" />'))).toHaveLength(1)
      expect(await hits('role-switch-checkbox', mui('<Switch type="checkbox" role="switch" />'))).toEqual([])
      expect(await hits('aria-progressbar', shadcn('<Bar role="progressbar" aria-valuenow="4" />'))).toHaveLength(1)
      expect(await hits('aria-progressbar', mui('<LinearProgress role="progressbar" aria-valuenow="4" />'))).toEqual([])
    })
    it('a component named like the native element is not exempt by name', async () => {
      const src = `import { Progress } from './progress'\nexport const A = () => <Progress role="progressbar" aria-valuenow="4" />`
      expect(await hits('aria-progressbar', src)).toHaveLength(1)
    })
  })

  it('works on plain HTML too', async () => {
    expect(await hits('password-autocomplete', '<form><input type="password"></form>', 'a.html')).toHaveLength(1)
    expect(await hits('bootstrap-scrollspy', '<body data-bs-spy="scroll"></body>', 'a.html')).toHaveLength(1)
    expect(await hits('ime-unsafe-enter', '<textarea id="t"></textarea>', 'a.html')).toEqual([])
  })
})
