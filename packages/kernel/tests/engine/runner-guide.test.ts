import { describe, it, expect } from 'vitest'
import { runRules } from '../../src/engine/runner.js'
import { makeNode } from '../../src/ir/types.js'
import { known } from '../../src/ir/fact.js'
import type { IRDoc } from '../../src/ir/types.js'
import type { RuleDef } from '../../src/engine/rule-types.js'

const doc = (): IRDoc => ({
  file: 'src/a.html', framework: 'html', imports: [], dataSources: [],
  script: { styleWrites: [], listeners: [] },
  nodes: [
    makeNode({ id: 'n1', name: 'div', attrs: { role: known('dialog', { kind: 'attribute', raw: 'role="dialog"' }) } }),
    makeNode({ id: 'n2', name: 'div' })
  ]
})

const base = {
  severity: 'warn' as const, message: 'm',
  fixtures: { pass: 'p', fail: 'f' }
}

describe('attr selector and guide propagation', () => {
  it('selects only nodes carrying the attr and stamps the guide', () => {
    const rule: RuleDef = {
      ...base, id: 'r1', kind: 'node', guide: 'dialog',
      select: { attr: 'role' }, assert: { eq: [1, 2] }
    }
    const r = runRules([doc()], [rule], {})
    expect(r.findings).toHaveLength(1)
    expect(r.findings[0]!.guide).toBe('dialog')
  })

  it('does not match inherited object names like constructor', () => {
    const rule: RuleDef = {
      ...base, id: 'r0', kind: 'node',
      select: { attr: 'constructor' }, assert: { eq: [1, 2] }
    }
    expect(runRules([doc()], [rule], {}).findings).toHaveLength(0)
  })

  it('stamps the rule guide on a document hit without one', () => {
    const rule: RuleDef = {
      ...base, id: 'r2', kind: 'document', guide: 'dialog',
      select: {}, predicate: 'p'
    }
    const r = runRules([doc()], [rule], {}, {
      p: () => [{ rule: 'r2', sev: 'warn' as const, file: 'src/a.html', line: 1, msg: 'x' }]
    })
    expect(r.findings[0]!.guide).toBe('dialog')
  })

  it('keeps a guide the hit already set', () => {
    const rule: RuleDef = {
      ...base, id: 'r3', kind: 'document', guide: 'dialog',
      select: {}, predicate: 'p'
    }
    const r = runRules([doc()], [rule], {}, {
      p: () => [{ rule: 'r3', sev: 'warn' as const, file: 'f', line: 1, msg: 'x', guide: 'other' }]
    })
    expect(r.findings[0]!.guide).toBe('other')
  })

  it('stamps the guide on node-predicate hits', () => {
    const rule: RuleDef = {
      ...base, id: 'r5', kind: 'node', guide: 'dialog',
      select: { attr: 'role' }, predicate: 'p'
    }
    const r = runRules([doc()], [rule], {}, {
      p: () => ({ rule: 'r5', sev: 'warn' as const, file: 'f', line: 1, msg: 'x' })
    })
    expect(r.findings[0]!.guide).toBe('dialog')
  })

  it('omits the guide key when the rule has none', () => {
    const rule: RuleDef = {
      ...base, id: 'r4', kind: 'node', select: { attr: 'role' }, assert: { eq: [1, 2] }
    }
    const r = runRules([doc()], [rule], {})
    expect(r.findings).toHaveLength(1)
    expect('guide' in r.findings[0]!).toBe(false)
  })
})
