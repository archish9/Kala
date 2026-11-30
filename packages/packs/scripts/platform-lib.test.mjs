import { describe, it, expect } from 'vitest'
import * as L from './platform-lib.mjs'

const REF = (id) => `\`${id}\` (via \`npx -y modern-web-guidance@latest retrieve "${id}"\`)`

describe('rewriteGuideRefs', () => {
  it('points a known ref at platform_guide', () => {
    const out = L.rewriteGuideRefs(`See ${REF('dialog')}.`, new Set(['dialog']), new Map())
    expect(out).toBe('See `dialog` (see `platform_guide` id `dialog`).')
  })
  it('turns an excluded ref into its plain title', () => {
    const out = L.rewriteGuideRefs(`Use ${REF('passkeys')}.`, new Set(), new Map([['passkeys', 'Passkeys']]))
    expect(out).toBe('Use Passkeys.')
  })
  it('falls back to a humanised id when no title is known', () => {
    expect(L.rewriteGuideRefs(REF('sms-otp-form'), new Set(), new Map())).toBe('sms otp form')
  })
})

describe('stripMwgInstructions / findForbidden', () => {
  const md = 'keep\nRun `npx -y modern-web-guidance@latest search "x"`\nSet allowOriginTrials in .mwgrc\nkeep2'
  it('removes every line naming the MWG CLI or .mwgrc', () => {
    expect(L.stripMwgInstructions(md)).toBe('keep\nkeep2')
  })
  it('finds what survives', () => {
    expect(L.findForbidden(md)).toHaveLength(2)
    expect(L.findForbidden('clean')).toEqual([])
  })
})

describe('prepareGuideBody', () => {
  const known = new Set(['dialog'])
  const titles = new Map()
  it('rewrites recognised refs and reports the CLI lines it strips', () => {
    const raw = `# T\nSee ${REF('dialog')}.\nRun \`npx -y modern-web-guidance@latest search "x"\`\nkeep`
    const r = L.prepareGuideBody(raw, known, titles)
    expect(r.unresolved).toEqual([])
    expect(r.body).toBe('# T\nSee `dialog` (see `platform_guide` id `dialog`).\nkeep')
    expect(r.stripped).toEqual(['Run `npx -y modern-web-guidance@latest search "x"`'])
  })
  it('detects a guide reference in a format the rewrite does not recognise instead of stripping it silently', () => {
    const raw = '# T\nok\nSee `dialog` (via `npx modern-web-guidance@1.0.2 retrieve "dialog"`).'
    const r = L.prepareGuideBody(raw, known, titles)
    expect(r.unresolved).toEqual([
      { line: 3, text: 'See `dialog` (via `npx modern-web-guidance@1.0.2 retrieve "dialog"`).' }
    ])
  })
  it('findUnresolvedRefs ignores rewritten refs', () => {
    expect(L.findUnresolvedRefs('`dialog` (see `platform_guide` id `dialog`)')).toEqual([])
  })
})

describe('extractEssentials', () => {
  it('takes bold, inline and code-comment directives in order, cleaned', () => {
    const md = [
      '- **DO** name every dialog with `aria-labelledby`.',
      '1. **HTML Constraint**: DO use `required`.',
      '```html', '<!-- MANDATORY: no role="dialog" -->', '<div>ignored code</div>', '```',
      "- **DON'T** add a focus trap."
    ].join('\n')
    expect(L.extractEssentials(md, 'desc')).toEqual([
      'DO name every dialog with `aria-labelledby`.',
      'HTML Constraint: DO use `required`.',
      'MANDATORY: no role="dialog"',
      "DON'T add a focus trap."
    ])
  })
  it('caps at 6 and dedupes', () => {
    const md = Array.from({ length: 9 }, (_, i) => `- **DO** thing ${i % 7}`).join('\n')
    expect(L.extractEssentials(md, 'd')).toHaveLength(6)
  })
  it('falls back to the Overview paragraph when < 2 directives', () => {
    const md = '# T\n\n## Overview\n\nUse `color-scheme` and `light-dark()`.\nMore.\n\n## Next'
    expect(L.extractEssentials(md, 'd')).toEqual(['Use `color-scheme` and `light-dark()`. More.'])
  })
  it('falls back to the first paragraph under the H1, then the description', () => {
    expect(L.extractEssentials('# T\n\nFirst para.\n\n## X', 'd')).toEqual(['First para.'])
    expect(L.extractEssentials('# T\n\n## X\n\n```\ncode\n```', 'The description.')).toEqual(['The description.'])
  })
  it('skips table-of-contents / link-only lines', () => {
    const toc = '# T\n\n1. [1 Fundamentals](#1-fundamentals)\n   1. [Which?](#11-which)\n2. [2 Flexbox](#2-flexbox)\n\n## 1 Fundamentals\n\nLean on the layout engine.\n'
    expect(L.extractEssentials(toc, 'd')).toEqual(['Lean on the layout engine.'])
    const overview = '# T\n\n## Overview\n\n- [A](#a)\n- [B](#b)\nUse `dialog` for modals.\n'
    expect(L.extractEssentials(overview, 'd')).toEqual(['Use `dialog` for modals.'])
    const directives = '- **DO** [see here](#x)\n- **DO** a, see [§8](#8-grid-lanes).\n- **DO** b'
    expect(L.extractEssentials(directives, 'd')).toEqual(['DO a, see [§8](#8-grid-lanes).', 'DO b'])
  })
  it('truncates any line to 240 chars', () => {
    expect(L.extractEssentials(`- **DO** ${'x'.repeat(400)}\n- **DO** y`, 'd')[0].length).toBeLessThanOrEqual(240)
  })
})

describe('collapseBaseline', () => {
  it('returns the weakest status found', () => {
    expect(L.collapseBaseline('Baseline status for A: Widely. It\'s been…')).toBe('widely')
    expect(L.collapseBaseline('Baseline status for A: Widely.\nBaseline status for B: Newly.')).toBe('newly')
    expect(L.collapseBaseline('Baseline status for A: Newly.\nBrowser support for B: Limited availability.')).toBe('limited')
    expect(L.collapseBaseline('B is not natively supported by any major browser yet.')).toBe('limited')
    expect(L.collapseBaseline('nothing')).toBe('unknown')
  })
})

describe('misc', () => {
  it('relatedIds reads rewritten refs, unique, in order', () => {
    expect(L.relatedIds('`a` (see `platform_guide` id `a`) `b` (see `platform_guide` id `b`) again `a` (see `platform_guide` id `a`)'))
      .toEqual(['a', 'b'])
  })
  it('isHub', () => {
    expect(L.isHub('forms', 'forms')).toBe(true)
    expect(L.isHub('color', 'visual-design')).toBe(true)
    expect(L.isHub('dialog', 'ui-components')).toBe(false)
  })
  it('modificationNotice is a single HTML comment line naming the licence and the change', () => {
    const n = L.modificationNotice('dialog', '1.2.3')
    expect(n).toMatch(/^<!-- .*"dialog".*Apache-2\.0.*1\.2\.3.*Modified by kala.* -->$/)
    expect(n.includes('\n')).toBe(false)
  })
  it('h1Title', () => {
    expect(L.h1Title('x\n# Hello `World`\n')).toBe('Hello `World`')
    expect(L.h1Title('no heading')).toBeNull()
  })
})
