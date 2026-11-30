// Pure, dependency-free transforms used by the Modern Web Guidance snapshot refresh.

export const INCLUDED_CATEGORIES = [
  'ui-components',
  'ui-behaviors',
  'ui-atoms',
  'forms',
  'visual-design',
  'user-experience',
  'css',
  'html',
  'accessibility',
  'performance'
]

export const HUB_GUIDES = new Set([
  'accessibility',
  'css',
  'forms',
  'html',
  'performance',
  'browser-ui-theming',
  'color',
  'content-first-noise-reduction',
  'css-conditionals',
  'css-layout',
  'form-factor-adaptation',
  'guided-navigation',
  'motion',
  'natural-interactions',
  'preference-aware-ui',
  'responsive-design',
  'typography',
  'visual-effects',
  'web-components'
])

export function isHub(id, category) {
  return id === category || HUB_GUIDES.has(id)
}

// MWG's skills-cli GUIDE_REF output: `<id>` (via `npx -y modern-web-guidance@latest retrieve "<id>"`)
const GUIDE_REF_RE = /`([^`\s]+)` \(via `npx -y modern-web-guidance@latest retrieve "([^"`]+)"`\)/g

export function rewriteGuideRefs(md, known, titles) {
  return md.replace(GUIDE_REF_RE, (_m, id) => {
    if (known.has(id)) return `\`${id}\` (see \`platform_guide\` id \`${id}\`)`
    return titles.get(id) ?? id.replace(/-/g, ' ')
  })
}

const FORBIDDEN_RE =
  /modern-web-guidance@|(?:npx|pnpx)\s+(?:-y\s+)?modern-web-guidance|\.mwgrc|set-allow-(?:origin-trials|volatile-features)/

export function stripMwgInstructions(md) {
  return md.split('\n').filter((l) => !FORBIDDEN_RE.test(l)).join('\n')
}

export function findForbidden(md) {
  return md.split('\n').filter((l) => FORBIDDEN_RE.test(l))
}

const MAX_LINE = 240
const MAX_ESSENTIALS = 6

function clean(s) {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > MAX_LINE ? t.slice(0, MAX_LINE - 1) + '…' : t
}

function isDirective(s) {
  return /^(?:DO |DON'T |DO NOT |MANDATORY)/.test(s) || /: (?:DO |DON'T |DO NOT )/.test(s)
}

function unwrapComment(line) {
  const t = line.trim()
  let m = t.match(/^<!--\s*(.*?)\s*(?:-->)?$/)
  if (m) return m[1]
  m = t.match(/^\/\*+\s*(.*?)\s*(?:\*+\/)?$/)
  if (m) return m[1]
  m = t.match(/^\/\/\s*(.*)$/)
  if (m) return m[1]
  return null
}

function overviewParagraph(lines) {
  const i = lines.findIndex((l) => /^##\s+Overview\s*$/i.test(l))
  if (i < 0) return null
  const out = []
  for (let j = i + 1; j < lines.length; j++) {
    const l = lines[j]
    if (/^#{1,6}\s/.test(l)) break
    if (!l.trim()) {
      if (out.length) break
      continue
    }
    out.push(l.trim())
  }
  return out.length ? out.join(' ') : null
}

function firstParagraphUnderH1(lines) {
  const i = lines.findIndex((l) => /^#\s/.test(l))
  if (i < 0) return null
  const out = []
  let inCode = false
  for (let j = i + 1; j < lines.length; j++) {
    const l = lines[j]
    if (/^\s*```/.test(l)) {
      if (out.length) break
      inCode = !inCode
      continue
    }
    if (inCode) continue
    if (/^#{1,6}\s/.test(l)) {
      if (out.length) break
      continue
    }
    if (!l.trim()) {
      if (out.length) break
      continue
    }
    out.push(l.trim())
  }
  return out.length ? out.join(' ') : null
}

export function extractEssentials(md, description) {
  const lines = md.split('\n')
  const found = []
  let inCode = false
  for (const raw of lines) {
    if (/^\s*```/.test(raw)) {
      inCode = !inCode
      continue
    }
    let text
    if (inCode) {
      text = unwrapComment(raw)
      if (text == null) continue
    } else {
      text = raw
    }
    const stripped = text.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').replace(/\*\*/g, '')
    const line = clean(stripped)
    if (line && isDirective(line) && !found.includes(line)) found.push(line)
  }
  if (found.length >= 2) return found.slice(0, MAX_ESSENTIALS)
  const fallback = overviewParagraph(lines) ?? firstParagraphUnderH1(lines) ?? description
  return [clean(fallback)]
}

// Weakest status wins: limited < newly < widely.
export function collapseBaseline(md) {
  if (/Browser support for [^\n]*?: Limited availability|not natively supported by any major browser/.test(md)) {
    return 'limited'
  }
  if (/Baseline status for [^\n]*?: Newly\b/.test(md)) return 'newly'
  if (/Baseline status for [^\n]*?: Widely\b/.test(md)) return 'widely'
  return 'unknown'
}

export function relatedIds(md) {
  const ids = []
  for (const m of md.matchAll(/`([^`\s]+)` \(see `platform_guide` id `\1`\)/g)) {
    if (!ids.includes(m[1])) ids.push(m[1])
  }
  return ids
}

export function h1Title(md) {
  const m = md.match(/^#\s+(.+?)\s*$/m)
  return m ? m[1] : null
}

export function modificationNotice(id, version) {
  return `<!-- Guide "${id}" from Modern Web Guidance (Apache-2.0), snapshot ${version}. Modified by kala: guide references and CLI instructions rewritten for platform_guide. -->`
}
