import LIBRARIES from './lib/libraries.mjs'
import { isAccessibleImport } from './lib/accessible-libraries.mjs'

/** Exact package name, or a subpath of it (react-modal/lib/x). Scoped names match exactly. */
const isPackage = (from, pkg) => from === pkg || from.startsWith(pkg + '/')

/** One finding per import of a library the platform now replaces, on the import line. */
export default function platformReplacesLibrary(doc) {
  const out = []
  const seen = new Set()
  for (const imp of doc.imports ?? []) {
    const row = LIBRARIES.find(r => r.packages.some(p => isPackage(imp.from, p)))
    if (!row) continue
    // One finding per import line and package, however many specifiers it binds.
    const key = `${imp.line}:${imp.from}`
    if (seen.has(key)) continue
    seen.add(key)
    // Defensive: a replaced library is never also an allowlisted accessible one.
    if (isAccessibleImport({ imports: [imp] }, imp.name)) continue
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
