# Tool reference

> **You probably do not need this page.** Your agent calls these tools for you — see
> [What to say](03-prompts.md) for how to drive them in plain language. This reference is
> for people scripting kala directly or debugging what an agent sent.

All nine MCP tools: parameters, responses, worked examples, and failure behaviour.

| Tool | Purpose | Writes? |
|---|---|---|
| [`system_status`](#system_status) | What design system does this project have? | no |
| [`system_bootstrap`](#system_bootstrap) | Create one for a project that has none | **yes** |
| [`surface_brief`](#surface_brief) | Requirements before building a screen | no |
| [`guide`](#guide) | A playbook for a design action, grounded in the project | no |
| [`platform_guide`](#platform_guide) | Native browser guidance for a feature or component | no |
| [`verify`](#verify) | Check code against the project's design system | no |
| [`inspect`](#inspect) | Render a running page and report what only pixels reveal | no |
| [`critique`](#critique) | Turn findings into a grouped review, optionally as HTML | no |
| [`explain`](#explain) | Expand one finding | no |

**`system_bootstrap` is the only tool that writes into your project.** Everything else is
safe to call freely and repeatedly. `inspect` and `critique` can produce screenshots and
reports, but those go to the OS temp directory and their paths are returned.

---

## Two rules that apply to every tool

**Degrade, never throw.** Failures come back as a valid response with a `degraded[]` array
explaining what was not done. There are exactly three hard errors:

1. A path outside the project root
2. An unwritable bootstrap target
3. An existing `design.lock.json` without `force`

**`dir` is always an absolute path** to the project root.

---

## `system_status`

Ask what design system a project has. Call this before building any UI.

**Parameters**

| Name | Type | Required | Description |
|---|---|---|---|
| `dir` | string | yes | Absolute path to the project root |

**Response**

```json
{
  "hasLock": true,
  "stale": false,
  "changed": [],
  "space": [0, 4, 8, 12, 16, 24, 32, 48, 64],
  "typeSteps": [12, 13, 16, 20, 25, 31, 39],
  "palette": ["accent-50", "accent-500", "neutral-900", "bg", "fg", "primary"],
  "components": ["Button"],
  "degraded": []
}
```

**How to read it**

| Field | Meaning |
|---|---|
| `hasLock: false` | No design system. Do not invent one — call `system_bootstrap`. |
| `stale: true` | Config changed since the lock was derived. The returned values are **already refreshed**; just use them. |
| `space`, `typeSteps`, `palette` | Hard constraints. Never introduce a value outside these. |
| `components` | Components that already exist. Use them instead of writing new ones. |

`stale` is computed by rehashing the source files listed in the lock, so it is a fact
rather than a guess.

---

## `system_bootstrap`

Create a design system for a project that has none. **This is a two-step tool.**

**Parameters**

| Name | Type | Required | Description |
|---|---|---|---|
| `dir` | string | yes | Absolute path to the project root |
| `brief` | string | yes | What the product is, who it is for, how it should feel |
| `choice` | integer 1–3 | no | Which proposal to apply. **Omit to see proposals first.** |
| `accent` | string | no | Accent colour as hex, e.g. `#1F4B3F` |
| `force` | boolean | no | Replace an existing system. Rewrites palette, type, and scales. |

### Step one — propose

Call **without** `choice`. Writes nothing.

```json
{ "dir": "/path/to/project", "brief": "calm invoicing tool for freelancers" }
```

```json
{
  "mode": "proposed",
  "proposals": [
    {
      "id": "warm-utility",
      "fit": 1,
      "rationale": "warm sand neutral with a friendly saturated accent; built for invoicing",
      "signature": [
        "Rounded corners and warm neutrals; nothing clinical.",
        "Empty states speak in plain sentences, never in icons alone."
      ],
      "palettePreview": ["#b0704a", "#f7f4f3", "#4c433d"]
    }
  ]
}
```

Three options, always. **Show them to the user and let them choose.** A silent single
answer is exactly what makes lookup-table tools return the same design for every brief.

### Step two — apply

Same call plus `choice`.

```json
{
  "mode": "applied",
  "system": "warm-utility",
  "files": ["…/tailwind.config.mjs", "…/src/styles/globals.css", "…/design.lock.json"],
  "contrastReport": [
    { "pair": "fg on bg", "ratio": 8.81, "target": 7, "meets": true },
    { "pair": "muted on bg", "ratio": 6.23, "target": 4.5, "meets": true },
    { "pair": "dark onPrimary on primary", "ratio": 15.07, "target": 4.5, "meets": true }
  ]
}
```

**Properties worth knowing**

- **Idempotent.** Running twice with the same input produces byte-identical files.
- **Marker-delimited.** Generated blocks are fenced by `kala:*:start` / `:end`
  comments, so hand edits outside them survive regeneration.
- **Refuses to overwrite.** An existing `design.lock.json` without `force` is a hard error.
- **Contrast is solved, not hoped for.** Every pair meets its target by construction.
- **Proposals can come from two tiers.** The 12 curated systems are scored first; only when
  none fits well does a proposal come from the larger catalog fallback tier instead. A
  catalog-sourced proposal's `signature` and `banned`/`antiDefaults` come back **empty** —
  it has no hand-authored opinions, unlike a curated one. See
  [Design systems § the catalog fallback tier](06-design-systems.md#the-catalog-fallback-tier).

Details of what gets written: [Design systems](06-design-systems.md#what-kala-writes-into-your-project).

---

## `surface_brief`

Get the requirements for a screen **before** building it.

**Parameters**

| Name | Type | Required | Description |
|---|---|---|---|
| `dir` | string | yes | Absolute path to the project root |
| `surface` | string | yes | Name, alias, or route path |

`surface` accepts any of: `"settings"`, `"sign-in"` (alias), or
`"src/app/settings/page.tsx"` (route path).

**Response**

```json
{
  "surface": "settings",
  "purpose": "A user changes something about their account and trusts that it saved.",
  "requiredStates": ["loading", "error", "success", "permission"],
  "requirements": [
    "Saving shows a pending state and then a confirmed state; silence is not confirmation.",
    "Destructive actions are separated from ordinary ones and require confirmation."
  ],
  "antiPatterns": ["A single Save button at the bottom of forty fields."],
  "primaryAction": "Save, made available only when something actually changed",
  "system": {
    "id": "warm-utility",
    "signature": ["Rounded corners and warm neutrals; nothing clinical."],
    "banned": ["pure-gray-neutrals", "all-caps-labels", "Inter", "Roboto"]
  },
  "tokens": {
    "space": [0, 4, 8, 12, 16, 24, 32, 48, 64],
    "typeSteps": [12, 13, 16, 20, 25, 31, 39],
    "components": ["Button"]
  },
  "degraded": []
}
```

`requiredStates` is the machine-checkable half — the same vocabulary the state rules use,
so what the brief asks for is what `verify` later checks. `requirements` and `antiPatterns`
are judgement no rule can verify.

An unknown surface degrades with `SURFACE_UNKNOWN` and lists the known ones. It then also
searches the platform guides for the name you gave, so `surface_brief` for `"modal"` still
returns the `platform` field below. Before searching, a path is reduced to its file name
(`src/components/Modal.tsx` searches for `modal`), or to its folder when the file name is
generic (`src/app/billing/page.tsx` searches for `billing`), and words that describe
scaffolding rather than content (`page`, `screen`, `view`, `app`, `component`, `route`,
`index`, file extensions and similar) are dropped. If nothing is left, `platform` is `null`.
A known surface returns the guides mapped to it.

**`platform`** is `null` when the platform guidance is not installed, or when no guide matched. Otherwise:

```json
"platform": {
  "guides": [
    { "id": "dialog", "description": "Build a modal or non-modal dialog component that is accessible…", "baseline": "limited" }
  ],
  "essentials": [{ "guide": "dialog", "lines": ["MANDATORY: no role=\"dialog\" or aria-modal; the native modal already provides them"] }],
  "source": "Modern Web Guidance (Apache-2.0), snapshot 1.0.2. Mechanism only — every colour, size, space, radius, font, duration and easing comes from this project's tokens."
}
```

`guides` are the guides mapped to this surface (at most six), `essentials` are the key lines
pulled from each, and `source` is a string naming where they came from. `baseline` is one of
`widely`, `newly`, `limited`, or `unknown`: the support level of the least-supported feature
the guide mentions. A guide marked `limited` can still be safe to follow; the guide's own
fallback section says what to ship. Read a whole guide with
[`platform_guide`](#platform_guide).

The six surfaces and their aliases: [Surfaces and actions](07-surfaces-and-actions.md).

---

## `guide`

A playbook for a design action, grounded in this project.

**Parameters**

| Name | Type | Required | Description |
|---|---|---|---|
| `dir` | string | yes | Absolute path to the project root |
| `action` | enum | yes | One of the 13 actions |
| `target` | string | no | File or surface the action applies to |

The 13 actions, each with its intent and the token groups it draws on:
[Actions](07-surfaces-and-actions.md#actions-13). That table is generated from the pack
data, so it is the one place the list is maintained.

**Response**

```json
{
  "action": "bolder",
  "intent": "Amplify a design that reads as safe or timid, without abandoning the system.",
  "moves": [
    "Raise the primary heading two steps on the type scale, not one — one step reads as a mistake.",
    "Commit the accent colour to one element instead of spreading it across several."
  ],
  "avoid": ["Adding gradients, glows, or shadows to manufacture emphasis."],
  "system": "warm-utility",
  "signature": ["Rounded corners and warm neutrals; nothing clinical."],
  "banned": ["pure-gray-neutrals", "all-caps-labels", "Inter"],
  "available": { "type": [12, 13, 16, 20, 25, 31, 39], "color": { … }, "space": [0, 4, 8, …] }
}
```

**`available` is the point.** Each playbook declares which token groups it works in, and
the tool returns this project's real values for exactly those groups — `animate` returns
only `motion`, `layout` returns only `space`. Two different projects asking for `bolder`
get different answers. Prior tools returned identical prose to everyone; this one cannot,
because it reads the lock.

The response also carries the same `platform` field as `surface_brief`, holding the guides
mapped to this action. It is `null` when the platform guidance is not installed or nothing is
mapped to the action.

---

## `platform_guide`

Look up native browser guidance: which built-in feature to use for a component or behaviour,
and how. The guides come from Google's Modern Web Guidance, vendored into the packs.

**Parameters**

| Name | Type | Required | Description |
|---|---|---|---|
| `query` | string | one of | Free text, such as `"modal dialog"` or `"table sorting"` |
| `id` | string | one of | Guide id, such as `"dialog"`, or a comma-separated list of up to three such as `"dialog, popover"`; returns the full text of each. Case, surrounding whitespace and repeated ids are ignored |

Give either or both. With `query`, `results` is filled by a ranked search. With `id`, `guides`
is filled with full texts. With both, you get both. With neither, the call degrades with
`PLATFORM_ARGS_MISSING`.

**Response**

```json
{
  "results": [{ "id": "dialog", "description": "Build a modal or non-modal dialog component…", "baseline": "limited" }],
  "guides": [{ "id": "dialog", "text": "# Dialog\n…", "related": ["animate-to-from-top-layer"] }],
  "source": "Modern Web Guidance (Apache-2.0), snapshot 1.0.2. Mechanism only — every colour, size, space, radius, font, duration and easing comes from this project's tokens.",
  "degraded": []
}
```

`results` holds up to five ranked matches for a `query`. `guides` holds the full text of the
guides you asked for by `id`, at most three per call, and `related` names other guide ids
to read next. `baseline` is one of `widely`, `newly`, `limited`, or `unknown`: the support
level of the least-supported feature the guide mentions; the guide's own fallback section
says what to ship. `source` is empty when the platform guidance is not installed.

| Code | Meaning |
|---|---|
| `PLATFORM_MISSING` | The platform guidance is missing or unreadable; nothing is returned |
| `PLATFORM_ARGS_MISSING` | Neither `query` nor `id` was given |
| `PLATFORM_GUIDE_UNKNOWN` | No guide has that `id`; the message suggests close matches. Other ids in a list still return |
| `PLATFORM_GUIDE_UNREADABLE` | A guide with that `id` is listed, but its file could not be read; the installed guidance is damaged. Other ids in a list still return |
| `PLATFORM_GUIDE_LIMIT` | More than three ids were given; the first three are returned and the message lists the rest to ask for in another call |
| `PLATFORM_MAP_INVALID` | `map.json` is missing, malformed, or lacks its `surfaces` and `actions` tables of id arrays. Search and `id` lookups still work, but surfaces and actions get no platform guidance |

The guides are written in plain HTML, CSS, and JavaScript. Adapt them to your framework.
Your design system still decides how things look; see
[Platform guidance](07-surfaces-and-actions.md#platform-guidance).

---

## `verify`

Check frontend source against the project's design system.

**Parameters**

| Name | Type | Required | Description |
|---|---|---|---|
| `dir` | string | yes | Absolute path to the project root |
| `paths` | string[] | yes | Project-relative file paths |

**Supported extensions:** `.tsx` `.jsx` `.vue` `.svelte` `.html` `.htm`

**Response**

```json
{
  "findings": [
    {
      "id": "f1",
      "rule": "space-off-scale",
      "sev": "error",
      "file": "src/Settings.tsx",
      "line": 4,
      "msg": "Padding {\"top\":13,…} is not on the project spacing scale.",
      "fix": "Use the nearest value from derived.space in design.lock.json."
    }
  ],
  "coverage": { "analyzed": 61, "skipped": 9, "reason": "facts that could not be resolved statically" },
  "degraded": []
}
```

**How to read it**

- Fix every `error`. Fix `warn` unless it conflicts with an explicit instruction.
- `coverage.skipped` is **information, not failure**. It counts nodes whose styles could
  not be resolved statically — dynamic class expressions, or CSS reached through selectors
  that depend on ancestors. Those were skipped rather than guessed.
- `degraded[]` lists files that could not be analysed and why.
- A finding from a platform rule (outdated patterns such as a hand-made dialog) also has a
  `guide`: an id to pass to [`platform_guide`](#platform_guide). Read it before changing the
  code. These rules are `warn`; keep the pattern only when the guide says it is fine, and say
  so in your summary.

`verify` is read-only and fast. Call it after every UI change.

**Common degraded codes**

| Code | Meaning |
|---|---|
| `UNSUPPORTED_FRAMEWORK` | No extractor for that extension |
| `PARSE_FAILED` | The file did not parse; the rest were still analysed |
| `FILE_TOO_LARGE` | Over 2MB; treated as a bundle, not source |
| `NO_DESIGN_SOURCE` | No lock; only system-independent rules ran |

---

## `inspect`

Render a running page in a browser and report what source analysis structurally cannot.

**Parameters**

| Name | Type | Required | Description |
|---|---|---|---|
| `url` | string | yes | URL of the running page |
| `viewports` | number[] | no | Viewport widths in px. Defaults to 375, 768, 1440. |
| `screenshot` | boolean | no | Capture a PNG per viewport and return its path |

**Response**

```json
{
  "url": "http://localhost:5173/settings",
  "viewports": ["375x812"],
  "findings": [
    {
      "rule": "computed-contrast",
      "sev": "error",
      "selector": "p#faint",
      "viewport": "375x812",
      "msg": "Rendered contrast is 2.54:1 against rgb(255, 255, 255), below the 4.5:1 minimum.",
      "fix": "Darken the text or lighten the background until it reaches 4.5:1."
    },
    {
      "rule": "horizontal-overflow",
      "sev": "error",
      "selector": "nav#wide",
      "viewport": "375x812",
      "msg": "The page scrolls sideways by 549px at 375x812; nav#wide extends to 924px."
    },
    {
      "rule": "small-touch-target",
      "sev": "warn",
      "selector": "button#tiny",
      "viewport": "375x812",
      "msg": "button#tiny renders at 20x20px, below the 44px touch minimum."
    }
  ],
  "screenshots": [],
  "degraded": []
}
```

### The three checks

**`computed-contrast`** — the reason this tool exists. `getComputedStyle` returns
`rgba(0, 0, 0, 0)` for an element with no background of its own, so judging contrast
requires walking ancestors to the first opaque colour. No amount of source analysis can do
this.

Large text takes the relaxed WCAG target of 3.0:1 (24px, or 18.66px bold) rather than 4.5,
so a large heading in a soft grey does not produce a finding a designer would rightly
ignore.

**`contrast-unresolved`** — reported at `info` when no opaque background is reachable, for
example over an image. Reporting a ratio there would invent a number, so it says so
instead. Same discipline as the `unknown` contract in the source rules.

**`horizontal-overflow`** — one finding per page, naming the widest offending element.
"The page scrolls sideways" is not actionable without a culprit.

**`small-touch-target`** — interactive elements under 44px, at viewports of 1024px or less.
Zero-sized controls are hidden rather than small, so they are skipped.

### Requirements

Needs a running page and the browser pack:

```bash
npx playwright install chromium
```

Without it, `inspect` returns install instructions in `degraded[]` and every other tool is
completely unaffected.

---

## `critique`

Turn findings into a grouped review rather than a flat list.

**Parameters**

| Name | Type | Required | Description |
|---|---|---|---|
| `dir` | string | yes | Absolute path to the project root |
| `paths` | string[] | yes | Project-relative files to review |
| `url` | string | no | Running URL, to fold in rendered findings |
| `html` | boolean | no | Write a self-contained HTML report and return its path |

**Response**

```json
{
  "review": {
    "surface": "settings",
    "system": "warm-utility",
    "counts": { "error": 8, "warn": 4, "info": 0 },
    "sections": [
      { "title": "Accessibility",     "items": [ … ] },
      { "title": "Consistency",       "items": [ … ] },
      { "title": "Craft",             "items": [ … ] },
      { "title": "Real-world states", "items": [ … ] }
    ],
    "coverage": { "analyzed": 61, "skipped": 9 },
    "degraded": []
  },
  "reportPath": "/tmp/kala-review-L4voKV/settings.html"
}
```

**Why grouping matters.** Twenty findings in a flat list read as noise. The same twenty
across Accessibility, Consistency, Craft, and Real-world states read as a review, and the
group names tell a reader what kind of problem each one is.

Sections are ordered by their worst severity, and each item is labelled `static` or
`rendered` so it is clear where it came from. An unrecognised rule lands in an `Other`
section rather than vanishing.

### The HTML report

With `html: true`, a self-contained report is written to the OS temp directory:

- No external requests — no CDN scripts, fonts, or stylesheets
- All finding text escaped
- Readable in both light and dark schemes
- Coverage stated in the footer, including what was skipped

Open it directly from the returned path; it needs no server.

---

## `explain`

Expand one finding or rule from the most recent `verify` run.

**Parameters**

| Name | Type | Required | Description |
|---|---|---|---|
| `id` | string | yes | A finding id such as `"f7"`, or a rule id |

**Response**

```json
{
  "found": true,
  "rule": "space-off-scale",
  "severity": "error",
  "detail": "Padding {value} is not on the project spacing scale.\nKind: node\nAdapted from: impeccable@0.x/cramped-padding",
  "fix": "Use the nearest value from derived.space in design.lock.json.",
  "source": "impeccable@0.x/cramped-padding"
}
```

When `id` names a finding, `fix` and `guide` are the ones that finding carries, falling
back to the rule's: a platform finding's fix and guide are specific to what it found
(`platform-replaces-library` names the guide for the library it matched). Given a rule id
instead, they are the rule's own, and each key is omitted when there is none.

`explain` exists so `verify` can stay lean. `verify` runs many times per session, so it
returns compact findings; depth is fetched only when needed.

An unknown id returns `{ "found": false, … }` rather than throwing.

---

## The intended sequence

```
system_status ──▶ hasLock false? ──▶ system_bootstrap (propose ▸ choose ▸ apply)
      │
      ▼
surface_brief ──▶ …agent writes code… ──▶ verify ──▶ explain (as needed)
      │                                      │
      │                                      ▼
      │                        inspect (page running) ──▶ critique
      │
      └────────── guide, when changing character of the design
```

---

**Next:** [What kala checks](08-what-kala-checks.md) documents every rule `verify` runs.
