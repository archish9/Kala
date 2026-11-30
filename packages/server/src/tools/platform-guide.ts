import {
  loadPlatform, searchPlatform, readPlatformGuide, PLATFORM_SOURCE
} from '@kala/taste'
import type { PlatformHit } from '@kala/taste'
import { PLATFORM_DIR } from '@kala/packs'
import type { Degraded } from '@kala/kernel/engine/rule-types.js'

export type PlatformGuideResult = {
  results: PlatformHit[]
  guides: { id: string; text: string; related: string[] }[]
  source: string
  degraded: Degraded[]
}

export const platformGuide = async (
  args: { query?: string; id?: string },
  platformDir: string = PLATFORM_DIR
): Promise<PlatformGuideResult> => {
  const degraded: Degraded[] = []
  const { data, degraded: loadDegraded } = await loadPlatform(platformDir)
  degraded.push(...loadDegraded)
  const result: PlatformGuideResult = {
    results: [], guides: [], source: '', degraded
  }
  if (!data) return result
  result.source = PLATFORM_SOURCE(data.snapshot.version)

  const ids = (args.id ?? '').split(',').map(s => s.trim()).filter(Boolean)
  const query = args.query?.trim() ?? ''
  if (ids.length === 0 && query === '') {
    degraded.push({
      code: 'PLATFORM_ARGS_MISSING',
      detail: 'platform_guide needs a query or an id',
      impact: 'nothing was looked up'
    })
    return result
  }

  if (query !== '') result.results = searchPlatform(query, data)

  for (const id of ids) {
    const guide = await readPlatformGuide(id, data)
    if (guide) {
      result.guides.push(guide)
      continue
    }
    const suggestions = searchPlatform(id, data, 3).map(h => h.id)
    degraded.push({
      code: 'PLATFORM_GUIDE_UNKNOWN',
      detail: `No platform guide "${id}".` +
        (suggestions.length ? ` Did you mean: ${suggestions.join(', ')}?` : ''),
      impact: 'that guide was not returned'
    })
  }
  return result
}
