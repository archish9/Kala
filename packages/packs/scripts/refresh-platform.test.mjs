import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtemp, mkdir, copyFile, writeFile, readFile, access } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const exists = (p) => access(p).then(() => true, () => false)
const REF = (id) => `\`${id}\` (via \`npx -y modern-web-guidance@latest retrieve "${id}"\`)`

// The script writes to `<its dir>/../platform`, so it runs from a copy inside a
// temp tree: the real packages/packs/platform/ is never touched.
let root, from, out
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'refresh-'))
  await mkdir(join(root, 'scripts'))
  for (const f of ['refresh-platform.mjs', 'platform-lib.mjs']) {
    await copyFile(join(here, f), join(root, 'scripts', f))
  }
  from = join(root, 'mwg', 'skills', 'modern-web-guidance')
  await mkdir(join(from, 'gen'), { recursive: true })
  await mkdir(join(from, 'guides', 'ui-components'), { recursive: true })
  await writeFile(join(from, 'gen', 'guides.json'), JSON.stringify([
    { id: 'dialog', category: 'ui-components', description: 'Dialogs.', featuresUsed: ['dialog'] },
    { id: 'tabs', category: 'ui-components', description: 'Tabs.', featuresUsed: [] }
  ]))
  await writeFile(join(from, 'guides', 'ui-components', 'tabs.md'), '# Tabs\n\n- **DO** a.\n- **DO** b.\n')
  out = join(root, 'platform')
  await mkdir(out)
  await writeFile(join(out, 'index.json'), '[]\n')
  await writeFile(join(out, 'sentinel.txt'), 'previous snapshot')
})

const dialog = (extra) => writeFile(
  join(from, 'guides', 'ui-components', 'dialog.md'),
  `# Dialog\n\n- **DO** use it. See ${REF('tabs')}.\n- **DO** name it.\n${extra}\n`
)

const run = () => new Promise((res) => {
  execFile(process.execPath, [
    join(root, 'scripts', 'refresh-platform.mjs'),
    '--from', from, '--version', '9.9.9', '--kind', 'npm'
  ], (err, stdout, stderr) => res({ code: err ? err.code : 0, stdout, stderr }))
})

const untouched = async () => {
  expect(await readFile(join(out, 'sentinel.txt'), 'utf8')).toBe('previous snapshot')
  expect(await readFile(join(out, 'index.json'), 'utf8')).toBe('[]\n')
}

describe('refresh-platform.mjs', () => {
  it('fails before wiping platform/ when MWG\'s LICENSE cannot be found', async () => {
    await dialog('')
    const r = await run()
    expect(r.code).toBe(1)
    expect(r.stderr).toMatch(/LICENSE/)
    await untouched()
  })

  it('fails, naming guide and line, on a guide reference it does not recognise', async () => {
    await writeFile(join(root, 'mwg', 'LICENSE'), 'Apache-2.0')
    await dialog('Also `tabs` (via `npx modern-web-guidance@1.0.2 retrieve "tabs"`).')
    const r = await run()
    expect(r.code).toBe(1)
    expect(r.stderr).toMatch(/dialog/)
    expect(r.stderr).toMatch(/line 5/)
    expect(r.stderr).toContain('retrieve "tabs"')
    await untouched()
  })

  it('writes the snapshot and prints every line it strips', async () => {
    await writeFile(join(root, 'mwg', 'LICENSE'), 'Apache-2.0')
    await dialog('Run `npx -y modern-web-guidance@latest search "x"` for more.')
    const r = await run()
    expect(r.stderr).toBe('')
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('stripped from dialog: Run `npx -y modern-web-guidance@latest search "x"` for more.')
    expect(await exists(join(out, 'sentinel.txt'))).toBe(false)
    expect(await readFile(join(out, 'LICENSE'), 'utf8')).toBe('Apache-2.0')
    const md = await readFile(join(out, 'guides', 'ui-components', 'dialog.md'), 'utf8')
    expect(md).toContain('`tabs` (see `platform_guide` id `tabs`)')
    expect(md).not.toContain('modern-web-guidance@')
    const index = JSON.parse(await readFile(join(out, 'index.json'), 'utf8'))
    expect(index.map((e) => e.id)).toEqual(['dialog', 'tabs'])
  })
})
