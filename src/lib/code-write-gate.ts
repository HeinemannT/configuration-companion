/**
 * The gate of the code save (SAVE_PROPERTY): which property a code write may
 * name. The server writes plumbing too (fullPath was accepted in a preview),
 * so this check is the authority.
 *
 * Allowed:
 *  - a property that holds code by its name (ec-code-safety `isCodeProperty`:
 *    `expression`, `…Expression…`, `html`, `javascript`, `text`, `longText`),
 *    except the boolean switches `useShowExpression` / `useEnableExpression`;
 *  - `css` of a Custom Visualization (the editor's CSS tab);
 *  - any other built-in field of the object's own type (read now, never the
 *    caller's word for it) that the property mask edits as code
 *    (builtin-properties `classifyBuiltin`: kind 'code', editable).
 *
 * Everything else (plumbing, identity, plain values, custom definitions) is
 * refused: those have their own gated routes.
 */

import { isCodeProperty } from './ec-code-safety';
import { builtinField, classifyBuiltin } from './builtin-properties';
import { GATE_SCHEMA_MAX_AGE_MS, typeSchema, type SchemaClient } from './custom-property-gate';
import { ownValue } from './property-schema';

/** Code bodies the editor writes that `isCodeProperty` does not name. */
const EDITOR_CODE_BODIES: ReadonlySet<string> = new Set(['css']);

/** Refusal texts. */
export const CODE_WRITE_REFUSED = {
  notCode: 'Only code is saved here',
  notOpened: 'This window did not read that object',
  typeUnread: 'The object could not be read to check the property',
} as const;

/** True when `property` is code by its name alone (no read needed). */
export function isCodeWriteByName(property: unknown): property is string {
  if (typeof property !== 'string') return false;
  if (EDITOR_CODE_BODIES.has(property)) return true;
  return isCodeProperty(property) && !/^use[A-Z]/.test(property);
}

/** Why `property` of object `rid` may not be written through the code save,
 *  or null when it may. Names outside `isCodeWriteByName` cost one object read
 *  (its type) and the type's schema (cached for the gate's age). */
export async function codeWriteRefusal(client: SchemaClient, rid: string, property: unknown): Promise<string | null> {
  if (isCodeWriteByName(property)) return null;
  if (typeof property !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(property)) return CODE_WRITE_REFUSED.notCode;
  let type: string | undefined;
  try {
    const { objects } = await client.readFullObjects([rid]);
    type = ownValue(objects, rid)?.type;
  } catch {
    return CODE_WRITE_REFUSED.typeUnread;
  }
  if (!type) return CODE_WRITE_REFUSED.typeUnread;
  let field;
  let model;
  try {
    const schema = await typeSchema(client, type, { maxAgeMs: GATE_SCHEMA_MAX_AGE_MS });
    field = builtinField(schema, property);
    model = field ? classifyBuiltin(field, schema) : undefined;
  } catch {
    return CODE_WRITE_REFUSED.typeUnread;
  }
  if (!model || model.kind !== 'code' || !model.editability.ok) return CODE_WRITE_REFUSED.notCode;
  return null;
}
