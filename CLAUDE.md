# kala MCP — scope for this repo

kala is an MCP server that helps coding agents build production-grade frontend: it holds
a project's design system as data, checks code against it, bootstraps a coherent design
direction when none exists, and names the states a screen must handle before it's built.
Not a linter, not a component library — a design-system authority a coding agent can
query and be checked against. Works across React, Vue, Svelte, and plain HTML.

Full pitch: `README.md`. Docs are split by audience: `Documentation/users/` (install, first
project, prompts, tool reference, and the generated catalog/system/surface/action/rule
inventories) and `Documentation/contributors/` (architecture, writing rules, extending,
testing, design rationale, roadmap, provenance).

Four user docs contain marker-delimited generated regions. After changing any pack data, run
`node scripts/build-docs.mjs` — `packages/packs/tests/docs-sync.test.ts` fails if they drift,
and `docs-links.test.ts` fails on a broken internal link or anchor.

## Repo shape

pnpm monorepo, packages depend downward:

- `packages/kernel` — the IR, the lock (derived design-system state), the rule engine.
  `verify` also catches outdated platform patterns (hand-made dialogs, library imports the
  browser replaces): 14 `warn` rules in `packages/packs/rules/platform/`, fed by one shared
  script/attribute analyser in `packages/extractors/core/src/script.ts`.
- `packages/extractors/{core,react,vue,svelte,html,equivalence}` — parse source into IR.
- `packages/packs` — the actual data: `rules/` (27 rules), `guides/` (13 playbooks incl. `animate`),
  `systems/` (12 curated design systems, each a `motion`/`type`/`space`/`color`/`shape`
  token set), `surfaces/`, `catalog/` (84 styles / 192 palettes / 74 typography pairings —
  the fallback tier `system_bootstrap` falls through to below a 0.55 curated fit; see
  `Documentation/users/06-design-systems.md`'s "catalog fallback tier" section),
  `platform/` (vendored Modern Web Guidance: 169 guides, `SNAPSHOT.json`, hand-kept
  `map.json` from surfaces/actions to guide ids; refresh with
  `node packages/packs/scripts/refresh-platform.mjs --from <dir> --version <v> --kind npm|git`,
  see `Documentation/contributors/03-extending.md`).
- `packages/taste` — loads/validates/composes packs; token derivation and CSS/lock emit.
- `packages/browser` — Playwright-backed `inspect` (pixel-level checks; opt-in Chromium).
- `packages/report` — HTML report generation for `critique`.
- `packages/server` — the MCP server itself (`packages/server/src/index.ts`), 9 tools:
  `system_status`, `system_bootstrap`, `surface_brief`, `guide`, `platform_guide`, `verify`,
  `explain`, `inspect`, `critique`. Only `system_bootstrap` writes files — everything else is
  read-only by design (see "One writing tool" in `Documentation/contributors/05-design-rationale.md`).

`dist/` is gitignored everywhere; the server runs from compiled JS, so
`pnpm --filter @kala/server build` is required after every fresh clone before the MCP
server can start (tests run fine against source, no build needed for `pnpm test`).

## Commands

```bash
pnpm install
pnpm test                          # vitest, whole workspace
pnpm typecheck                     # tsc -b, no output = success
pnpm --filter @kala/server build   # required before running the server
```

Refreshing the catalog data (rare — only if upstream ui-ux-pro-max data changes) is a
separate, non-CI maintenance step: `Documentation/contributors/03-extending.md`'s "Refresh the catalog
data" section.

## Provenance (why some code looks familiar)

Three prior projects were harvested from, vendored locally for reference under
`/impeccable-main`, `/ui-ux-pro-max-skill-main`, `/design-motion-principles-main` (all
gitignored, upstream copies only — not our source):

| Project | License | What was taken |
|---|---|---|
| impeccable | Apache-2.0 | Detector heuristics/thresholds for 5 rules; inline-waiver design (harvested design note only — kala has no waiver mechanism today) |
| ui-ux-pro-max-skill | MIT | Surface/guidance material; the persisted-design-system pattern; 350 rows (`styles.csv`/`colors.csv`/`typography.csv`) reshaped into `packages/packs/catalog/` — see `docs/superpowers/specs/2026-08-14-catalog-search-infra-design.md` |
| Modern Web Guidance (GoogleChrome) | Apache-2.0 | 169 UI-category guides vendored into `packages/packs/platform/`, macro-resolved, cross-references rewritten to `platform_guide`, each file carrying a modification notice; `map.json` is ours |
| design-motion-principles | MIT | The frequency gate + the motion guidance in the `animate` guide |

Rules carrying a `source` field also carry `modified: true` — a test enforces that
pairing. Detection logic was re-expressed as declarative assertions over the IR, not
copied as regex. The three designer names from design-motion-principles were
deliberately dropped (see `ATTRIBUTION.md`) — that project states its subjects neither
authored nor endorsed it, so carrying the names here would imply an endorsement that
doesn't exist. The principles themselves live on in the `motion` token field.

## Distribution artifacts (these ship to end users, not just contributors)

- `plugin/` + `.claude-plugin/marketplace.json` — the Claude Code plugin and the
  self-hosted marketplace that makes it installable
  (`/plugin marketplace add archish9/kala-plugin` → `/plugin install kala@kala-marketplace`;
  the directory is served from the separate `archish9/kala-plugin` repo, see below).
  The marketplace manifest stays at the repo root; its one plugin entry has
  `source: "./plugin"`, so the plugin is the self-contained `plugin/` subtree
  (`plugin/.claude-plugin/plugin.json` + the agent, command, skill, and icon beside it),
  **not** the repo root. The `plugin/` subtree is self-contained so it can be copied
  verbatim into the dedicated distribution repo (below); the command, skill, and icon
  under it are byte-for-byte copies of the canonical root files, and `plugin-agent.test.ts`
  fails if any copy drifts.

  **The public Claude plugin directory cannot be served from this monorepo.** The
  directory review fetches the *entire* pinned commit and scans every file — `source` does
  not scope the scan — and it reads `pnpm-workspace.yaml`'s `packages:` index as a
  registry/index redirect in the launcher's shipped config (`LAUNCHER_REGISTRY_REDIRECT`),
  a hard block. There is no in-repo escape: `pnpm-workspace.yaml` must sit at the repo root
  for pnpm, and the review explicitly **refuses any `.gitattributes export-ignore` rule**
  (`gitattributes_export_rule`) precisely so the archive cannot differ from a clone. So the
  directory listing is served from a **separate, monorepo-free plugin repo** that contains
  only the `plugin/` contents flattened to its root plus README/LICENSE; the directory
  watches that repo. `/plugin marketplace add archish9/Kala` still works for self-hosted
  installs straight from here (a clone does not care about the workspace file) and is what
  the docs point non-directory users at. The plugin ships the `plugin/` subtree plus the
  MCP server, declared as
  `npx -y -p kala-mcp@<version> -p playwright@<version> kala-mcp` — the second `-p` puts
  Playwright in the same npx cache the bundle resolves from, since an optional peer is
  never installed on its own. Both are pinned exactly because the Claude plugin directory
  blocks a floating launcher; `plugin-agent.test.ts` fails if the `kala-mcp` pin, the
  plugin `version`, and `packages/server/package.json` drift apart, so bump all three per
  release. This is the primary install path; the manual copies below are for
  everyone else. Every component is a real file — no symlinks, since a Windows clone
  without symlink support turns those into text files containing a path.
- `skills/kala/SKILL.md` — companion skill; tool descriptions alone activate weakly, this
  tells an agent when to call what. Non-plugin users copy it to
  `.claude/skills/kala/SKILL.md` in their own project (or globally).
- `.claude/agents/kala.md` + `.claude/commands/kala.md` — a `/kala` command that
  hard-restricts the subagent's tools to kala + core file/bash tools, so it works even
  when another FE-design MCP is also installed and would otherwise compete for the same
  request. Non-plugin users copy both into their own project's `.claude/agents` and
  `.claude/commands`. The plugin manifest points at the command directly but at its own
  copy of the agent, `plugin/agents/kala.md`, which lists only the plugin-scoped tool names
  (`mcp__plugin_kala_kala__*`) — the Claude plugin directory rejects the plain
  `mcp__kala__*` names the hand-copied file also needs. `plugin-agent.test.ts` fails if
  the two files differ anywhere but the `tools:` line, so edit both together. Same pattern is
  portable to LangChain `deepagents` via its `SubAgent(tools=[...])` — see the "LangChain
  deepagents" section in `Documentation/users/01-install.md`.
- `kala-mcp` on npm — the published server, built by `packages/server/scripts/bundle.mjs`
  into the staging directory `packages/server/dist/npm` and published from there, so the
  workspace package keeps the name `@kala/server` that every `pnpm --filter` uses. Only
  `@kala/*` is bundled; registry dependencies stay external and pack data ships beside the
  bundle, because `@kala/packs` reads it from disk at runtime.
- kala itself is a plain stdio MCP server (`@modelcontextprotocol/sdk`) — works
  unmodified with any MCP client (Claude Code, deepagents/`dcode`, others). No
  kala-side changes needed for cross-agent compatibility; the one known gap is the
  hosted managed-deep-agents cloud service, which requires HTTP/SSE transport instead
  of stdio (not yet built).

## Git remote

`git@github.com:archish9/Kala.git` (project renamed from `DesignMCP`/`fe-design`).
