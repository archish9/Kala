import { describe, it, expect } from 'vitest'
import { extractVue } from '../src/index.js'
import { isKnown, isUnknown } from '@kala/kernel/ir/fact.js'

const sfc = (template: string, script = '') => extractVue(`${script}<template>\n${template}\n</template>\n`, 'a.vue')
const val = (f: any) => (isKnown(f) ? f.value : undefined)

describe('vue attrs', () => {
  it('reads static attrs, bare booleans and literal bindings like React', () => {
    const n = sfc('<div role="Dialog" aria-modal="true" :aria-hidden="false" :data-x="true" :open="true" :disabled="false" :title="\'hi\'" hidden />').nodes[0]!
    expect(val(n.attrs.role)).toBe('Dialog')
    expect(val(n.attrs['aria-modal'])).toBe('true')
    expect(val(n.attrs['aria-hidden'])).toBe('false')
    expect(val(n.attrs['data-x'])).toBe('true')
    expect(val(n.attrs.open)).toBe(true)
    expect(n.attrs.disabled).toBeUndefined()
    expect(val(n.attrs.title)).toBe('hi')
    expect(val(n.attrs.hidden)).toBe(true)
  })
  it('bound expressions are unknown; v-bind object and dynamic names open attrs', () => {
    const a = sfc('<input :type="t" />').nodes[0]!
    expect(isUnknown(a.attrs.type!)).toBe(true)
    expect(a.attrsOpen).toBe(false)
    expect(sfc('<input type="password" v-bind="$attrs" />').nodes[0]!.attrsOpen).toBe(true)
    expect(sfc('<input :[name]="v" />').nodes[0]!.attrsOpen).toBe(true)
    expect(sfc('<input v-bind:type="t" />').nodes[0]!.attrs.type!.state).toBe('unknown')
  })
  it('a bound class merges with a static one into unknown, in either order', () => {
    expect(sfc('<div class="a" :class="b" />').nodes[0]!.attrs.class!.state).toBe('unknown')
    expect(sfc('<div :class="b" class="a" />').nodes[0]!.attrs.class!.state).toBe('unknown')
  })
  it('drops key and ref; event bindings never become attrs', () => {
    const n = sfc('<li key="a" :key="i" ref="el" role="option" @click="pick" />').nodes[0]!
    expect(Object.keys(n.attrs)).toEqual(['role'])
  })
})

describe('vue handlers and script', () => {
  const script = [
    '<script>',
    "import { createFocusTrap } from 'focus-trap'",
    "export default { methods: { onKey(e) { if (e.key === 'Escape') this.open = false } } }",
    '</script>',
    '',
    '<script setup>',
    "import Modal from 'react-modal'",
    'function relay(e) { handle(e) }',
    "function handle(e) { if (e.key === 'Enter') submit() }",
    "document.body.style.overflow = 'hidden'",
    '</script>',
    ''
  ].join('\n')

  it('analyses both script blocks as one, on real file lines', () => {
    const doc = sfc('<div />', script)
    expect(doc.imports).toEqual([
      { name: 'createFocusTrap', from: 'focus-trap', line: 2 },
      { name: 'Modal', from: 'react-modal', line: 7 }
    ])
    expect(doc.script.styleWrites).toEqual([
      { target: 'body', prop: 'overflow', value: 'hidden', line: 10 }
    ])
    expect(doc.degraded).toEqual([])
  })

  it('resolves method names from either block and follows $event', () => {
    const n = sfc('<div @keydown="onKey" v-on:keyup="relay($event)" @keypress="e => relay(e)" />', script).nodes[0]!
    expect(n.handlers.map(h => h.event)).toEqual(['keydown', 'keyup', 'keypress'])
    expect(n.handlers[0]).toMatchObject({ keys: ['Escape'], writes: ['open'], resolved: true })
    expect(n.handlers[1]).toMatchObject({ keys: ['Enter'], calls: ['relay', 'handle', 'submit'] })
    expect(n.handlers[2]!.keys).toEqual(['Enter'])
  })

  it('merges key modifiers and analyses inline statements', () => {
    const n = sfc('<div @keydown.esc="show = false" @keyup.enter.prevent="save(); close()" @click.self="$event.target.close()" />').nodes[0]!
    expect(n.handlers[0]).toMatchObject({ event: 'keydown', keys: ['Escape'], writes: ['show'] })
    expect(n.handlers[1]).toMatchObject({ event: 'keyup', keys: ['Enter'], calls: ['save', 'close'] })
    expect(n.handlers[2]).toMatchObject({ reads: ['target', 'currentTarget'], calls: ['close'] })
  })

  it('.self reads target like a hand-written target check', () => {
    const n = sfc('<dialog ref="dlg" @click.self="dlg.close()" />').nodes[0]!
    expect(n.handlers[0]).toMatchObject({
      event: 'click', reads: ['target', 'currentTarget'], calls: ['close'], resolved: true
    })
  })

  it('parses a TS script with angle-bracket assertions', () => {
    const doc = sfc('<div />', "<script lang=\"ts\">\nimport x from 'y'\nconst el = <HTMLElement>document.body\n</script>\n")
    expect(doc.degraded).toEqual([])
    expect(doc.imports).toEqual([{ name: 'x', from: 'y', line: 2 }])
  })
})

describe('vue script scopes', () => {
  it('the same name imported in <script> and <script setup> is not a parse failure', () => {
    const doc = sfc('<div />', [
      '<script>',                                   // 1
      "import { ref } from 'vue'",                  // 2
      "export default { name: 'A' }",               // 3
      '</script>',                                  // 4
      '<script setup>',                             // 5
      "import { ref } from 'vue'",                  // 6
      "document.body.style.overflow = 'hidden'",    // 7
      '</script>',
      ''
    ].join('\n'))
    expect(doc.degraded).toEqual([])
    expect(doc.imports).toEqual([
      { name: 'ref', from: 'vue', line: 2 },
      { name: 'ref', from: 'vue', line: 6 }
    ])
    expect(doc.script.styleWrites).toEqual([{ target: 'body', prop: 'overflow', value: 'hidden', line: 7 }])
  })

  it('a real error inside one block still degrades', () => {
    const doc = sfc('<div />', "<script>\nimport { ref } from 'vue'\n</script>\n<script setup>\nlet x = 1; let x = 2\n</script>\n")
    expect(doc.degraded?.map(d => d.code)).toEqual(['SCRIPT_PARSE_FAILED'])
  })
})
