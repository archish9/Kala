import LIBRARIES from './lib/libraries.mjs'
import { isAccessibleImport } from './lib/accessible-libraries.mjs'

/** Exact package name, or a subpath of it (react-modal/lib/x). Scoped names match exactly. */
const isPackage = (from, pkg) => from === pkg || from.startsWith(pkg + '/')

/**
 * One finding per library the platform now replaces, on the first line that
 * imports it: `import AOS from 'aos'` plus `import 'aos/dist/aos.css'` is one
 * library, so one finding.
 */
export default function platformReplacesLibrary(doc) {
  const out = []
  const seen = new Set()
  const imports = [...(doc.imports ?? [])].sort((a, b) => a.line - b.line)
  for (const imp of imports) {
    const row = LIBRARIES.find(r => r.packages.some(p => isPackage(imp.from, p)))
    if (!row || seen.has(row)) continue
    // Defensive: a replaced library is never also an allowlisted accessible one.
    if (isAccessibleImport({ imports: [imp] }, imp.name)) continue
    seen.add(row)
    out.push({
      rule: 'platform-replaces-library',
      sev: 'warn',
      file: doc.file,
      line: imp.line,
      msg: row.msg,
      fix: `Use ${row.feature} instead. Read platform guide \`${row.guide}\` before changing it. ` +
        `Leave it if the project must support browsers without ${row.feature}; the guide's fallback section says what to ship.`,
      guide: row.guide
    })
  }
  return out
}
