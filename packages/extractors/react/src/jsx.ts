import { parse } from '@babel/parser'
import _traverse from '@babel/traverse'
import type { NodePath } from '@babel/traverse'
import {
  makeNode, emptyStyleFacts, type AttrValue, type HandlerFact, type IRDoc,
  type IRNode, type StyleFacts
} from '@kala/kernel/ir/types.js'
import { analyzeScript } from '@kala/extractor-core'
import { known, unknown, type Fact, type UnknownReason } from '@kala/kernel/ir/fact.js'
import { resolveTailwindClasses } from './tailwind.js'
import { collectBranches, branchIdAt } from './branches.js'
import { collectDataSources } from './datasources.js'

// @babel/traverse ships CJS. Under ESM the callable sits on `.default`, but the
// types resolve the default import to the module namespace, so the callable type
// is pinned explicitly rather than derived from the import binding.
type TraverseFn = typeof import('@babel/traverse').default
const traverse = ((_traverse as unknown as { default?: TraverseFn }).default
  ?? _traverse) as unknown as TraverseFn

const allUnknown = (reason: UnknownReason): StyleFacts => {
  const s = emptyStyleFacts()
  const u = () => unknown(reason)
  s.space.padding = u(); s.space.margin = u(); s.space.gap = u()
  s.type.size = u(); s.type.weight = u(); s.type.leading = u()
  s.type.tracking = u(); s.type.family = u()
  s.color.fg = u(); s.color.bg = u(); s.color.border = u()
  s.shape.radius = u(); s.shape.borderWidth = u(); s.shape.shadow = u()
  return s
}

const ATTR_RENAME: Record<string, string> = {
  className: 'class', htmlFor: 'for',
  autoComplete: 'autocomplete', tabIndex: 'tabindex', readOnly: 'readonly',
  maxLength: 'maxlength', minLength: 'minlength', autoFocus: 'autofocus',
  contentEditable: 'contenteditable', crossOrigin: 'crossorigin',
  spellCheck: 'spellcheck', inputMode: 'inputmode', enterKeyHint: 'enterkeyhint',
  encType: 'enctype', noValidate: 'novalidate', formAction: 'formaction',
  srcSet: 'srcset', referrerPolicy: 'referrerpolicy',
  popoverTarget: 'popovertarget', popoverTargetAction: 'popovertargetaction'
}

const collectAttrs = (
  attributes: any[], source: string, handlerFrom: (src: string, event: string) => HandlerFact
) => {
  const attrs: Record<string, Fact<AttrValue>> = {}
  const handlers: HandlerFact[] = []
  let attrsOpen = false
  for (const a of attributes) {
    if (a.type !== 'JSXAttribute') { attrsOpen = true; continue }
    const raw: string = a.name.type === 'JSXNamespacedName'
      ? `${a.name.namespace.name}:${a.name.name.name}`
      : a.name.name
    // React consumes key and ref itself; neither reaches the DOM.
    if (raw === 'key' || raw === 'ref') continue
    const v = a.value
    if (/^on[A-Za-z]/.test(raw)) {
      if (v?.type === 'JSXExpressionContainer' && v.expression.type !== 'JSXEmptyExpression') {
        handlers.push(handlerFrom(
          source.slice(v.expression.start, v.expression.end), raw.slice(2).toLowerCase()
        ))
      }
      continue
    }
    const name = Object.hasOwn(ATTR_RENAME, raw) ? ATTR_RENAME[raw]! : raw
    const origin = { kind: 'attribute' as const, raw: source.slice(a.start, a.end) }
    let fact: Fact<AttrValue>
    if (v === null || v === undefined) fact = known(true, origin)
    else if (v.type === 'StringLiteral') fact = known(v.value, origin)
    else if (v.type === 'JSXExpressionContainer') {
      const e = v.expression
      if (e.type === 'StringLiteral') fact = known(e.value, origin)
      else if (e.type === 'BooleanLiteral') {
        if (/^(aria|data)-/.test(name)) fact = known(String(e.value), origin)
        else if (e.value) fact = known(true, origin)
        else continue // React omits a false boolean attribute from the DOM
      }
      else if (e.type === 'TemplateLiteral' && e.expressions.length === 0) {
        fact = known(e.quasis.map((q: any) => q.value.cooked ?? '').join(''), origin)
      } else fact = unknown('dynamic-expression')
    } else fact = unknown('dynamic-expression')
    attrs[name] = fact
  }
  return { attrs, handlers, attrsOpen }
}

export const extractReact = (source: string, file: string): IRDoc => {
  const ast = parse(source, {
    sourceType: 'module',
    plugins: ['jsx', 'typescript']
  })

  const scriptCtx = analyzeScript(source, { lineOffset: 0 })
  const branchRecords = collectBranches(ast, source)

  const nodes: IRNode[] = []
  const idOf = new Map<object, string>()
  let seq = 0

  traverse(ast, {
    JSXElement(path: NodePath<any>) {
      const opening = path.node.openingElement
      const nameNode = opening.name
      const name = nameNode.type === 'JSXIdentifier'
        ? nameNode.name
        : nameNode.type === 'JSXMemberExpression'
          ? `${nameNode.object.name}.${nameNode.property.name}`
          : 'unknown'

      const id = `n${++seq}`
      idOf.set(path.node, id)

      let style = emptyStyleFacts()
      const attr = opening.attributes.find(
        (a: any) => a.type === 'JSXAttribute' && a.name.name === 'className'
      )
      if (attr) {
        const v = attr.value
        if (v?.type === 'StringLiteral') {
          style = resolveTailwindClasses(v.value)
        } else if (v?.type === 'JSXExpressionContainer') {
          const e = v.expression
          if (e.type === 'StringLiteral') style = resolveTailwindClasses(e.value)
          else if (e.type === 'CallExpression') style = allUnknown('unresolved-call')
          else style = allUnknown('dynamic-expression')
        }
      }

      const textChild = path.node.children.find(
        (c: any) => c.type === 'JSXText' && c.value.trim().length > 0
      )

      const parentEl = path.findParent((p: NodePath<any>) => p.isJSXElement())
      const parentId = parentEl ? idOf.get(parentEl.node) ?? null : null

      const { attrs, handlers, attrsOpen } = collectAttrs(
        opening.attributes, source, scriptCtx.handlerFromExpression
      )

      nodes.push(makeNode({
        id,
        name,
        kind: /^[A-Z]/.test(name) ? 'component' : 'element',
        parent: parentId,
        style,
        attrs,
        attrsOpen,
        handlers,
        text: textChild ? textChild.value.trim() : null,
        branch: branchIdAt(branchRecords, path.node.start ?? 0),
        loc: {
          line: path.node.loc?.start.line ?? 1,
          col: path.node.loc?.start.column ?? 0
        }
      }))

      if (parentId) {
        const parent = nodes.find(n => n.id === parentId)
        if (parent) parent.children.push(id)
      }
    }
  })

  return {
    file,
    framework: 'react',
    nodes,
    imports: scriptCtx.imports,
    script: scriptCtx.script,
    degraded: scriptCtx.degraded,
    dataSources: collectDataSources(ast, source, branchRecords),
    branches: branchRecords.map(r => r.branch)
  }
}
