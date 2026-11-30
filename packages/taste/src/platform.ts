import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Degraded } from '@kala/kernel/engine/rule-types.js'

export type PlatformIndexEntry = {
  id: string
  category: string
  title: string
  description: string
  features: string[]
  related: string[]
  baseline: 'widely' | 'newly' | 'limited' | 'unknown'
  hub: boolean
  essentials: string[]
  path: string
}

export type PlatformSnapshot = {
  source: string
  version: string
  sourceKind: 'npm' | 'git'
  date: string
  guideCount: number
  license: string
}

export type PlatformMap = {
  surfaces: Record<string, string[]>
  actions: Record<string, string[]>
}

export type PlatformData = {
  guides: PlatformIndexEntry[]
  byId: Map<string, PlatformIndexEntry>
  snapshot: PlatformSnapshot
  map: PlatformMap
  dir: string
}

export type PlatformHit = {
  id: string
  description: string
  baseline: PlatformIndexEntry['baseline']
}

export type PlatformSection = {
  guides: PlatformHit[]
  essentials: { guide: string; lines: string[] }[]
  source: string
}

export const PLATFORM_SOURCE = (version: string): string =>
  `Modern Web Guidance (Apache-2.0), snapshot ${version}. Mechanism only — every colour, size, space, radius, font, duration and easing comes from this project's tokens.`

const isIdTable = (v: unknown): v is Record<string, string[]> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) &&
  Object.values(v).every(
    a => Array.isArray(a) && a.every(x => typeof x === 'string')
  )

const loadMap = async (
  dir: string
): Promise<{ map: PlatformMap; degraded: Degraded[] }> => {
  const path = join(dir, 'map.json')
  try {
    const raw = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>
    const { surfaces, actions } = raw
    if (!isIdTable(surfaces) || !isIdTable(actions)) {
      throw new Error('map.json must hold "surfaces" and "actions" tables of id arrays')
    }
    return { map: { surfaces, actions }, degraded: [] }
  } catch (err) {
    return {
      map: { surfaces: {}, actions: {} },
      degraded: [{
        code: 'PLATFORM_MAP_INVALID', path,
        detail: (err as Error).message,
        impact: 'no surface/action platform guidance'
      }]
    }
  }
}

export const loadPlatform = async (
  dir: string
): Promise<{ data: PlatformData | null; degraded: Degraded[] }> => {
  try {
    const guides = JSON.parse(
      await readFile(join(dir, 'index.json'), 'utf8')
    ) as PlatformIndexEntry[]
    const snapshot = JSON.parse(
      await readFile(join(dir, 'SNAPSHOT.json'), 'utf8')
    ) as PlatformSnapshot
    const byId = new Map(guides.map(g => [g.id, g]))
    const { map, degraded } = await loadMap(dir)
    return { data: { guides, byId, snapshot, map, dir }, degraded }
  } catch (err) {
    return {
      data: null,
      degraded: [{
        code: 'PLATFORM_MISSING', path: dir,
        detail: (err as Error).message, impact: 'no platform guidance'
      }]
    }
  }
}

const STOP = new Set(
  'a an and the of to for in on with by or how use using build add make'.split(' ')
)

const tokenize = (s: string): string[] =>
  s.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length >= 2 && !STOP.has(t))

type Doc = { id: string; tf: Map<string, number>; len: number }
type Index = { docs: Doc[]; df: Map<string, number>; avgLen: number }

const cache = new WeakMap<PlatformData, Index>()

const buildIndex = (data: PlatformData): Index => {
  const docs: Doc[] = data.guides.map(g => {
    const idTokens = tokenize(g.id.replace(/-/g, ' '))
    const titleTokens = tokenize(g.title)
    const tokens = [
      ...idTokens, ...idTokens,
      ...titleTokens, ...titleTokens,
      ...tokenize(g.description),
      ...g.features.flatMap(tokenize)
    ]
    const tf = new Map<string, number>()
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1)
    return { id: g.id, tf, len: tokens.length }
  })
  const df = new Map<string, number>()
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1)
  const avgLen = docs.reduce((n, d) => n + d.len, 0) / (docs.length || 1)
  return { docs, df, avgLen }
}

const K1 = 1.2
const B = 0.75

export const searchPlatform = (
  query: string, data: PlatformData, limit = 5
): PlatformHit[] => {
  const terms = [...new Set(tokenize(query))]
  if (terms.length === 0) return []
  let idx = cache.get(data)
  if (!idx) { idx = buildIndex(data); cache.set(data, idx) }
  const N = idx.docs.length

  const scored: { id: string; score: number }[] = []
  for (const d of idx.docs) {
    let score = 0
    for (const t of terms) {
      const f = d.tf.get(t)
      if (!f) continue
      const n = idx.df.get(t) ?? 0
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5))
      score += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.len / idx.avgLen))
    }
    if (score > 0) scored.push({ id: d.id, score })
  }
  if (scored.length === 0) return []
  const top = Math.max(...scored.map(s => s.score))
  return scored
    .filter(s => s.score >= 0.25 * top)
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
    .slice(0, limit)
    .map(s => {
      const g = data.byId.get(s.id)!
      return { id: g.id, description: g.description, baseline: g.baseline }
    })
}

const MAX_GUIDES = 6
const MAX_LINES_EACH = 4
const MAX_LINES_TOTAL = 24

export const platformSection = (
  ids: string[], data: PlatformData
): PlatformSection => {
  const seen = new Set<string>()
  const known: PlatformIndexEntry[] = []
  for (const id of ids) {
    const g = data.byId.get(id)
    if (g && !seen.has(g.id)) { seen.add(g.id); known.push(g) }
  }
  const picked = known.slice(0, MAX_GUIDES)
  const ordered = [...picked.filter(g => !g.hub), ...picked.filter(g => g.hub)]

  const essentials: PlatformSection['essentials'] = []
  let total = 0
  for (const g of ordered) {
    const lines = g.essentials.slice(0, Math.min(MAX_LINES_EACH, MAX_LINES_TOTAL - total))
    if (lines.length === 0) continue
    essentials.push({ guide: g.id, lines })
    total += lines.length
  }
  return {
    guides: ordered.map(g => ({
      id: g.id, description: g.description, baseline: g.baseline
    })),
    essentials,
    source: PLATFORM_SOURCE(data.snapshot.version)
  }
}

/**
 * Full text of one guide. Null when no guide has that id; rejects when the id
 * is known but its file cannot be read, so callers can tell the two apart.
 */
export const readPlatformGuide = async (
  id: string, data: PlatformData
): Promise<{ id: string; text: string; related: string[] } | null> => {
  const want = id.toLowerCase()
  const g = data.guides.find(x => x.id.toLowerCase() === want)
  if (!g) return null
  const path = join(data.dir, g.path)
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (err) {
    throw new Error(`platform guide "${g.id}" is indexed but ${path} could not be read: ${(err as Error).message}`)
  }
  const nl = text.indexOf('\n')
  const first = nl === -1 ? text : text.slice(0, nl)
  if (first.startsWith('<!--')) text = nl === -1 ? '' : text.slice(nl + 1)
  return { id: g.id, text, related: g.related }
}
