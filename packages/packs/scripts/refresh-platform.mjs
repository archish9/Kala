#!/usr/bin/env node
// Refresh packages/packs/platform/ from a Modern Web Guidance skills-cli build.
//
//   node packages/packs/scripts/refresh-platform.mjs --from <dir> --version <label> --kind npm|git
//
// <dir> holds `guides/<category>/<id>.md` and `gen/guides.json`. Non-CI maintenance step.
import { readdir, readFile, writeFile, rm, mkdir, cp, access } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  INCLUDED_CATEGORIES,
  isHub,
  prepareGuideBody,
  extractEssentials,
  collapseBaseline,
  relatedIds,
  h1Title,
  modificationNotice
} from './platform-lib.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(here, '..', 'platform')

const fail = (msg) => {
  console.error(`refresh-platform: ${msg}`)
  process.exit(1)
}

const { values } = parseArgs({
  options: { from: { type: 'string' }, version: { type: 'string' }, kind: { type: 'string' } }
})
if (!values.from || !values.version || !['npm', 'git'].includes(values.kind ?? '')) {
  fail('usage: --from <dir> --version <label> --kind npm|git')
}
const from = resolve(values.from)
const exists = (p) => access(p).then(() => true, () => false)

const meta = JSON.parse(await readFile(join(from, 'gen', 'guides.json'), 'utf8'))

// Find MWG's LICENSE before anything is written: a snapshot without it can't ship.
const licenseSrc = [join(from, 'LICENSE'), join(from, '..', '..', 'LICENSE'), join(from, '..', 'LICENSE')]
let license = null
for (const l of licenseSrc) {
  if (await exists(l)) {
    license = l
    break
  }
}
if (!license) fail("could not find MWG's LICENSE near --from; platform/ was not changed")

// Read every built guide (excluded ones too: their titles are needed for rewriting).
const all = []
for (const m of meta) {
  const p = join(from, 'guides', m.category, `${m.id}.md`)
  if (!(await exists(p))) fail(`metadata lists ${m.category}/${m.id} but ${p} is missing`)
  all.push({ ...m, raw: await readFile(p, 'utf8') })
}

const isGated = (m) => (m.originTrials?.length ?? 0) > 0 || (m.volatileFeatures?.length ?? 0) > 0
const byCategory = all.filter((g) => !INCLUDED_CATEGORIES.includes(g.category))
const gated = all.filter((g) => INCLUDED_CATEGORIES.includes(g.category) && isGated(g))
const kept = all.filter((g) => INCLUDED_CATEGORIES.includes(g.category) && !isGated(g))

const known = new Set(kept.map((g) => g.id))
const titles = new Map(all.map((g) => [g.id, h1Title(g.raw) ?? g.id.replace(/-/g, ' ')]))

const entries = []
const files = new Map()
for (const g of kept) {
  const { body, stripped, unresolved } = prepareGuideBody(g.raw, known, titles)
  if (unresolved.length) {
    const u = unresolved[0]
    fail(`guide ${g.id} line ${u.line} has a guide reference the rewrite did not recognise: ${u.text.trim()}`)
  }
  for (const l of stripped) console.log(`stripped from ${g.id}: ${l.trim()}`)
  const fences = body.split('\n').filter((l) => l.startsWith('```')).length
  if (fences % 2 !== 0) fail(`guide ${g.id} has unbalanced code fences after stripping`)
  const md = `${modificationNotice(g.id, values.version)}\n${body}`
  const path = `guides/${g.category}/${g.id}.md`
  files.set(path, md)
  entries.push({
    id: g.id,
    category: g.category,
    title: titles.get(g.id),
    description: g.description ?? '',
    features: g.featuresUsed ?? [],
    related: relatedIds(body).filter((r) => r !== g.id),
    baseline: collapseBaseline(body),
    hub: isHub(g.id, g.category),
    essentials: extractEssentials(body, g.description ?? ''),
    path
  })
}
entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

// Validate map.json (every string leaf is a guide id), if present, before touching anything on disk.
const mapPath = join(OUT, 'map.json')
if (await exists(mapPath)) {
  const ids = new Set()
  const walk = (v) => {
    if (typeof v === 'string') ids.add(v)
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk(JSON.parse(await readFile(mapPath, 'utf8')))
  const missing = [...ids].filter((id) => !known.has(id))
  if (missing.length) fail(`map.json references guide ids not in the snapshot: ${missing.join(', ')}`)
}

// Previous state, for the added/removed/changed summary.
const prev = new Map()
if (await exists(join(OUT, 'index.json'))) {
  for (const e of JSON.parse(await readFile(join(OUT, 'index.json'), 'utf8'))) {
    prev.set(e.id, await readFile(join(OUT, e.path), 'utf8').catch(() => null))
  }
}

// Wipe everything except map.json, then rewrite.
await mkdir(OUT, { recursive: true })
for (const name of await readdir(OUT)) if (name !== 'map.json') await rm(join(OUT, name), { recursive: true, force: true })
for (const [path, md] of files) {
  await mkdir(dirname(join(OUT, path)), { recursive: true })
  await writeFile(join(OUT, path), md)
}
await writeFile(join(OUT, 'index.json'), JSON.stringify(entries, null, 2) + '\n')
const snapshot = {
  source: 'modern-web-guidance',
  version: values.version,
  sourceKind: values.kind,
  date: new Date().toISOString().slice(0, 10),
  guideCount: entries.length,
  license: 'Apache-2.0'
}
await writeFile(join(OUT, 'SNAPSHOT.json'), JSON.stringify(snapshot, null, 2) + '\n')

await cp(license, join(OUT, 'LICENSE'))

const added = entries.filter((e) => !prev.has(e.id)).length
const removed = [...prev.keys()].filter((id) => !known.has(id)).length
const changed = entries.filter((e) => prev.has(e.id) && prev.get(e.id) !== files.get(e.path)).length
console.log(`platform snapshot ${values.version} (${values.kind}): ${entries.length} guides`)
console.log(`excluded: ${byCategory.length} by category, ${gated.length} gated (origin trial / volatile)`)
console.log(`added ${added}, removed ${removed}, changed ${changed}`)
