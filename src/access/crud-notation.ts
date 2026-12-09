// One notation for Create / Read / Update / Delete, wherever a C R U D summary is shown
// (role page, statement list, matrix, context panes). Styles: crud-notation.css.
//
// API
//   crudNotationHtml(slots, options?) -> string        markup for template strings
//   crudNotation(slots, options?, doc?) -> HTMLElement  the same markup as an element
//   crudSlotLabel(action, shape, origin?) -> string    "Read: on all objects", "Update: granted, from this role"
//   crudSlots(actions, shape?) -> CrudSlots            every listed action in one shape, the rest 'none'
//   CRUD_LEGEND                                        the shapes in words, for a "?" legend
//
// slots: { Create?, Read?, Update?, Delete? }, each a shape or { shape, secondary?, origin? }.
// A missing action is 'none'. Shapes:
//   'condition'  plain dark letter: granted (the normal case: for the objects the statement
//                describes). What those objects are belongs in a detail pane, never in the slot.
//   'all'        filled chip: granted on all objects, with no condition (rare, so it stands out)
//   'none'       a quiet dash: not granted
//   'named'      plain muted letter: the statement names the action but grants nothing here
//                (Deny, disabled or invalid policy, a role only checked in a condition)
//   'unknown'    "?": Companion could not read or load what it needs to tell
// secondary: the grant adds nothing the reader should look at first (role page: it comes
//   from a parent role or every user (*); matrix: every user (*) has it too). A grey plain
//   letter, or a light chip for 'all'. Text colour, never opacity. options.secondary sets it
//   for all four slots.
// origin: words appended to the slot's label, e.g. "from every user (*)", "inherited from
//   Organisation Viewer"; options.origin sets it for all four slots.
// options.label: an aria-label for the whole group (role="group"); without it the group
//   has no role and each slot speaks for itself.
// options.className: extra classes on the wrapper.
//
// Markup: <span class="crud"> with four <span class="crud-slot" role="img" aria-label="..."
// data-op="Read" data-shape="all">R</span>, separated by single spaces. innerText and
// textContent read "– R U D"; each slot is one node in the accessibility tree with one
// label. No screen-reader-only duplicate text.
import { PBAC_ACTIONS } from './pbac-syntax';
import { escapeHtml as esc } from '../lib/escape';

export type CrudAction = 'Create' | 'Read' | 'Update' | 'Delete';
export type CrudShape = 'all' | 'condition' | 'none' | 'named' | 'unknown';
export interface CrudSlot { shape: CrudShape; secondary?: boolean; origin?: string }
export type CrudSlots = Partial<Record<CrudAction, CrudShape | CrudSlot>>;
export interface CrudOptions { label?: string; secondary?: boolean; origin?: string; className?: string }

const LETTER: Record<CrudAction, string> = { Create: 'C', Read: 'R', Update: 'U', Delete: 'D' };
const WORDS: Record<CrudShape, string> = {
  all: 'on all objects', condition: 'granted', none: 'not granted', named: 'named, grants nothing here', unknown: 'unknown',
};
/** The quiet dash of an empty slot (an en dash, never an em dash). */
export const CRUD_EMPTY = '–';

/** The shapes in words, for a legend behind a "?". */
export const CRUD_LEGEND = 'Letter: granted, for the objects its statement describes. Filled letter: on all objects, no condition. Grey: from a parent role or every user (*). Dash: not granted.';

/** "Read: on all objects", with the origin after a comma when given. */
export function crudSlotLabel(action: string, shape: CrudShape, origin?: string): string {
  return action + ': ' + WORDS[shape] + (origin && shape !== 'none' ? ', ' + origin : '');
}

/** Every action in `actions` in one shape, the others not granted. */
export function crudSlots(actions: Iterable<string>, shape: CrudShape = 'all'): CrudSlots {
  const on = new Set(actions);
  return Object.fromEntries(PBAC_ACTIONS.map(a => [a, on.has(a) ? shape : 'none'])) as CrudSlots;
}

const slotOf = (value: CrudShape | CrudSlot | undefined): CrudSlot => typeof value === 'string' ? { shape: value } : value ?? { shape: 'none' };

export function crudNotationHtml(slots: CrudSlots, options: CrudOptions = {}): string {
  const parts = (PBAC_ACTIONS as readonly CrudAction[]).map(action => {
    const slot = slotOf(slots[action]), secondary = slot.shape !== 'none' && (slot.secondary ?? options.secondary);
    const label = crudSlotLabel(action, slot.shape, slot.origin ?? options.origin);
    const glyph = slot.shape === 'none' ? CRUD_EMPTY : slot.shape === 'unknown' ? '?' : LETTER[action];
    return `<span class="crud-slot${secondary ? ' secondary' : ''}" role="img" data-op="${action}" data-shape="${slot.shape}" aria-label="${esc(label)}" title="${esc(label)}">${glyph}</span>`;
  });
  const group = options.label ? ` role="group" aria-label="${esc(options.label)}"` : '';
  return `<span class="crud${options.className ? ' ' + esc(options.className) : ''}"${group}>${parts.join(' ')}</span>`;
}

export function crudNotation(slots: CrudSlots, options: CrudOptions = {}, doc: Document = document): HTMLElement {
  const template = doc.createElement('template');
  template.innerHTML = crudNotationHtml(slots, options);
  return template.content.firstElementChild as HTMLElement;
}
