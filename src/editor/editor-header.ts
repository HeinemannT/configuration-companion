import { typeLabel } from '../lib/object-window-table';

/** The hover text of the editor's context chip: where the code runs
 *  ("Runs in: Home (Scorecard)"), the object of the page, which is `this`
 *  in the code. */
export function contextChipTitle(exec: { name?: string; businessId?: string; rid: string; type?: string }): string {
  const kind = exec.type ? typeLabel(exec.type) : '';
  return `Runs in: ${exec.name || exec.businessId || exec.rid}${kind ? ` (${kind})` : ''}. The object of the page: this in the code.`;
}
