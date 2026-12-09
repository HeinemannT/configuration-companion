// Saved or draft, in the words the Access screens show where people look: the state
// mark in the top bar, the status bar sentence, the Test tab's name, the change dot on
// a statement's fields and the cap on long value lists. Pure: no DOM, no state.
import { unsavedCount } from './access-terms';

export type WorkspaceState = 'saved' | 'draft';

/** The top bar's state mark: always one, clean or not. */
export function stateMark(server: string, unsaved: number): { state: WorkspaceState; text: string } {
  return unsaved > 0 ? { state: 'draft', text: 'Draft: ' + unsavedCount(unsaved) } : { state: 'saved', text: 'Saved on ' + server };
}

/** The status bar's one sentence. `loaded` is the snapshot time as the screen shows it (HH:MM). */
export function statusSentence(server: string, loaded: string, unsaved: number): string {
  return unsaved > 0 ? 'Showing a draft (' + unsavedCount(unsaved) + '). Matrix and Test use saved policies.'
    : 'Showing saved policies on ' + server + ', loaded ' + loaded;
}

/** A long list shows `cap` items and a "+N more" control until it is opened. */
export const VALUE_CAP = 6;
export function capList(total: number, expanded = false, cap = VALUE_CAP): { shown: number; more: number } {
  if (expanded || total <= cap) return { shown: total, more: 0 };
  return { shown: cap, more: total - cap };
}
export const moreLabel = (more: number) => '+' + more + ' more';

/** A test tab is named after what it tests: the object, else the type it was opened for. */
export function testTabName({ action, objectName, type }: { action?: string; objectName?: string; type?: string }): string {
  if (action === 'Create') return type ? 'Test: Create ' + type : 'Test: Create';
  if (objectName) return 'Test: ' + objectName;
  if (type) return 'Test: ' + type;
  return 'Access test';
}

/** The stale note on a test result whose inputs or saved policies changed after it ran. */
export const STALE_TEST = 'Inputs or saved policies changed since this test ran. Run the test again.';

export type StatementField = 'effect' | 'who' | 'can' | 'on' | 'note';
const NOTE_KEYS = ['description', '_comment'];

/** The fields of one statement that differ from the saved copy, from the parts of
 *  policy-diff's statementParts (effect, actions, action-tokens, subjects, resource, other). */
export function changedFields(parts: { field: string; keys?: string[] }[] = []): Set<StatementField> {
  const fields = new Set<StatementField>();
  for (const part of parts) {
    if (part.field === 'effect') fields.add('effect');
    else if (part.field === 'actions' || part.field === 'action-tokens') fields.add('can');
    else if (part.field === 'subjects') fields.add('who');
    else if (part.field === 'resource') fields.add('on');
    else if (part.field === 'other' && part.keys?.some(key => NOTE_KEYS.includes(key))) fields.add('note');
  }
  return fields;
}
