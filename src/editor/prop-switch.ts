/**
 * The editor header's property switcher: "Expression ▾" names the code
 * property that is open and lists the object's code properties, the ones
 * with code marked. Choosing one opens it in the same window; the text of
 * every property stays as it is (each has its own slot in the CodeSurface),
 * so a change that is not saved is kept, never discarded, and is marked in
 * the list.
 */
import { propLabel, typeInfo } from '../lib/object-window-table'

export interface PropChoice {
  prop: string
  label: string
  /** The property holds code (in the instance or template being edited). */
  hasCode: boolean
  /** Its code was read (the launch reads the type's code properties when it
   *  knows the type); an unread one is read when chosen. */
  read: boolean
  /** It has a change that is not saved in this window. */
  unsaved: boolean
  /** The instance's code differs from its template's. */
  overridden: boolean
}

/** The code properties to list: the type's own code properties in its order,
 *  then any other loaded one (html, javascript, a custom code property). */
export function propChoices(
  type: string,
  code: Readonly<Record<string, string>>,
  opts: { unsaved?: (prop: string) => boolean; overrides?: Readonly<Record<string, boolean>> } = {},
): PropChoice[] {
  const props = [...new Set([...typeInfo(type).blocks, ...Object.keys(code)])]
  return props.map(prop => ({
    prop,
    label: propLabel(prop),
    hasCode: !!code[prop]?.trim(),
    read: Object.prototype.hasOwnProperty.call(code, prop),
    unsaved: !!opts.unsaved?.(prop),
    overridden: !!opts.overrides?.[prop],
  }))
}

/** The switcher's hover text. */
export function propSwitchTitle(prop: string, count: number): string {
  const name = `${propLabel(prop)} (${prop})`
  return count > 1 ? `Property: ${name}. Choose another code property.` : `Property: ${name}`
}

/** Build the switcher: a quiet button and its list, opened on click and
 *  closed by a choice, a press outside or Escape (native keys only). */
export function buildPropSwitch(
  active: string,
  choices: readonly PropChoice[],
  onChoose: (prop: string) => void,
): HTMLElement {
  const doc = document
  const wrap = doc.createElement('span')
  wrap.className = 'editor-prop-switch'
  const btn = doc.createElement('button')
  btn.type = 'button'
  btn.className = 'editor-prop-btn'
  btn.title = propSwitchTitle(active, choices.length)
  btn.setAttribute('aria-haspopup', 'menu')
  btn.setAttribute('aria-expanded', 'false')
  const label = doc.createElement('span')
  label.className = 'editor-prop-btn-label'
  label.textContent = propLabel(active)
  btn.append(label)
  if (choices.some(c => c.unsaved && c.prop !== active)) btn.classList.add('has-unsaved')
  if (choices.length > 1) {
    const caret = doc.createElement('span')
    caret.className = 'editor-prop-caret'
    caret.setAttribute('aria-hidden', 'true')
    caret.textContent = '▾'
    btn.append(caret)
  } else {
    btn.disabled = true
  }
  wrap.append(btn)

  let menu: HTMLElement | null = null
  const close = () => {
    menu?.remove()
    menu = null
    btn.setAttribute('aria-expanded', 'false')
    doc.removeEventListener('mousedown', outside, true)
    doc.removeEventListener('keydown', onKey, true)
  }
  const outside = (e: Event) => { if (!wrap.contains(e.target as Node)) close() }
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); btn.focus() } }
  btn.addEventListener('click', () => {
    if (menu) { close(); return }
    menu = doc.createElement('div')
    menu.className = 'editor-prop-menu'
    menu.setAttribute('role', 'menu')
    for (const c of choices) {
      const item = doc.createElement('button')
      item.type = 'button'
      item.className = `editor-prop-item${c.prop === active ? ' active' : ''}${c.hasCode ? '' : ' empty'}`
      item.setAttribute('role', 'menuitemradio')
      item.setAttribute('aria-checked', c.prop === active ? 'true' : 'false')
      item.dataset.prop = c.prop
      item.title = [
        `${c.label} (${c.prop})`,
        c.hasCode ? 'Has code' : c.read ? 'No code' : 'Not read yet',
        c.unsaved ? 'Change not saved' : '',
        c.overridden ? 'Instance differs from template' : '',
      ].filter(Boolean).join(' · ')
      const mark = doc.createElement('span')
      mark.className = `editor-prop-mark${c.hasCode ? ' on' : c.read ? '' : ' unread'}`
      mark.setAttribute('aria-label', c.hasCode ? 'has code' : c.read ? 'no code' : 'not read yet')
      const name = doc.createElement('span')
      name.className = 'editor-prop-item-name'
      name.textContent = c.label
      item.append(mark, name)
      if (c.unsaved) {
        const u = doc.createElement('span')
        u.className = 'editor-prop-item-note'
        u.textContent = 'not saved'
        item.append(u)
      }
      if (c.overridden) {
        const dot = doc.createElement('span')
        dot.className = 'editor-prop-tab-dot'
        dot.setAttribute('aria-label', 'overridden')
        item.append(dot)
      }
      item.addEventListener('click', () => { close(); if (c.prop !== active) onChoose(c.prop) })
      menu.append(item)
    }
    // Under the button, inside the window (the header clips its overflow).
    const r = btn.getBoundingClientRect()
    menu.style.top = `${Math.round(r.bottom + 4)}px`
    menu.style.left = `${Math.round(Math.max(4, Math.min(r.left, (doc.documentElement.clientWidth || r.left + 224) - 224)))}px`
    wrap.append(menu)
    btn.setAttribute('aria-expanded', 'true')
    doc.addEventListener('mousedown', outside, true)
    doc.addEventListener('keydown', onKey, true)
  })
  return wrap
}
