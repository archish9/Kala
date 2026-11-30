import { resolve } from 'node:path'
import {
  loadSurfaces, matchSurface, loadSystems, loadPlatform, platformSection, searchPlatform
} from '@kala/taste'
import type { RequiredState, PlatformSection } from '@kala/taste'
import { SURFACES_DIR, SYSTEMS_DIR, PLATFORM_DIR } from '@kala/packs'
import { deriveLock } from '@kala/kernel/lock/derive.js'
import type { Degraded } from '@kala/kernel/engine/rule-types.js'

export type SurfaceBriefResult = {
  surface: string | null
  purpose: string
  requiredStates: RequiredState[]
  requirements: string[]
  antiPatterns: string[]
  primaryAction: string | null
  system: { id: string; signature: string[]; banned: string[] } | null
  tokens: { space: number[]; typeSteps: number[]; components: string[] } | null
  platform: PlatformSection | null
  degraded: Degraded[]
}

// Words that name the scaffolding around a screen rather than what is on it.
// Left in, they match MWG's page-load and app-shell guides for any input.
const SCAFFOLDING = new Set(
  ('page pages screen view app src component components routes route ' +
    'tsx jsx ts js vue svelte html htm index up').split(' ')
)

const words = (s: string): string[] =>
  s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
    .split(/[^a-z0-9]+/).filter(w => w !== '' && !SCAFFOLDING.has(w))

/**
 * The query an unmatched surface name is searched with. A path is reduced to
 * its file stem, or to the nearest folder when the stem is scaffolding
 * (`src/app/billing/page.tsx` → `billing`); scaffolding words are dropped.
 * Null when nothing specific is left to search for.
 */
export const fallthroughQuery = (input: string): string | null => {
  const raw = input.trim()
  if (/[\\/]/.test(raw) || /\.[a-z]{2,6}$/i.test(raw)) {
    const segments = raw.split(/[\\/]+/).filter(Boolean)
    const last = segments.length - 1
    for (let i = last; i >= 0; i--) {
      const seg = i === last ? segments[i]!.replace(/\.[a-z0-9]+$/i, '') : segments[i]!
      if (/^[[(]/.test(seg)) continue // dynamic `[id]` / group `(auth)` segments
      const left = words(seg)
      if (left.length > 0) return left.join(' ')
    }
    return null
  }
  const left = words(raw)
  return left.length > 0 ? left.join(' ') : null
}

export const surfaceBrief = async (
  dir: string, surface: string, platformDir: string = PLATFORM_DIR
): Promise<SurfaceBriefResult> => {
  const root = resolve(dir)
  const degraded: Degraded[] = []

  const { surfaces, degraded: surfaceDegraded } = await loadSurfaces(SURFACES_DIR)
  degraded.push(...surfaceDegraded)

  const match = matchSurface(surface, surfaces)
  if (!match) {
    degraded.push({
      code: 'SURFACE_UNKNOWN',
      detail: `No surface matches "${surface}". Known surfaces: ` +
        surfaces.map(s => s.id).join(', ') + '.',
      impact: 'no surface requirements returned; platform guidance, if any, ' +
        'came from a search of the input, not from a surface mapping'
    })
  }

  const { data: platformData, degraded: platformDegraded } = await loadPlatform(platformDir)
  degraded.push(...platformDegraded)
  let platform: PlatformSection | null = null
  if (platformData) {
    let ids: string[] = []
    if (match) {
      ids = platformData.map.surfaces[match.id] ?? []
    } else {
      const query = fallthroughQuery(surface)
      if (query !== null) ids = searchPlatform(query, platformData).map(h => h.id)
    }
    if (ids.length > 0) platform = platformSection(ids, platformData)
  }

  // Ground the brief in this project rather than returning generic prose.
  const { lock, degraded: lockDegraded } = await deriveLock(root)
  degraded.push(...lockDegraded)

  let system: SurfaceBriefResult['system'] = null
  if (lock?.intent.system) {
    const { systems } = await loadSystems(SYSTEMS_DIR)
    const found = systems.find(s => s.id === lock.intent.system)
    if (found) {
      system = {
        id: found.id,
        signature: found.signature,
        banned: [...lock.intent.banned.patterns, ...lock.intent.banned.fonts]
      }
    }
  }

  const tokens = lock
    ? {
        space: lock.derived.space,
        typeSteps: lock.derived.type.steps,
        components: Object.keys(lock.derived.components)
      }
    : null

  return {
    surface: match?.id ?? null,
    purpose: match?.purpose ?? '',
    requiredStates: match?.requiredStates ?? [],
    requirements: match?.requirements ?? [],
    antiPatterns: match?.antiPatterns ?? [],
    primaryAction: match?.primaryAction ?? null,
    system,
    tokens,
    platform,
    degraded
  }
}
