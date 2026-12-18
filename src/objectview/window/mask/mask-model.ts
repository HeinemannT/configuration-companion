/**
 * The property mask of one object: what it shows, and in which group and
 * order. Built from the type's field
 * descriptions (Configuration Studio's rule, builtin-properties.ts) and the
 * server's labels; the same for every type, configuration and data objects
 * alike.
 *
 *  - Rows: every field Configuration Studio shows (`inMask`), built-in and
 *    custom, except name and ID (the header holds them), fields switched off
 *    by a feature toggle, and deprecated fields that hold no value.
 *  - Order: Configuration Studio's. Rows: `sortIndex`, then the order of the
 *    description (a stable sort, like Configuration Studio's). Groups: the
 *    localised category; first the groups of its Properties tab, then those
 *    only on its Advanced tab (`expert.cs`), each in the order of its first
 *    row. In a group shared by both tabs the Advanced rows come last.
 *  - Nothing folds: every row shows in its group.
 *  - Read-only built-ins (Audit, "Linked to"): one last group, "Set by the
 *    system", closed.
 *  - Conditions: a row an enum or boolean property hides (`enumConditionals`,
 *    `booleanConditionalTrigger`) for the current values is left out unless
 *    it holds an unsaved change; a row it disables is read-only.
 *
 * Pure: no DOM, no chrome.*.
 */

import {
  ABSENT, classifyModel, storedValue, builtinNamesOf,
  type FieldDescription, type PropertyKind, type PropertyModel, type ReadShape, type TypePropertySchema,
} from '../../../lib/property-schema';
import { classifyBuiltin, fieldConditions, fieldKey, inMask, type BuiltinModel, type SpecialEditor } from '../../../lib/builtin-properties';
import { enumLabel, fieldCategory, fieldLabel, labelKey, resolveText } from '../../../lib/property-labels';

/** Kinds drawn on a line of their own (text, rich text, references, code). */
const WIDE: ReadonlySet<PropertyKind> = new Set<PropertyKind>(['text', 'multiline', 'rich', 'reference', 'principal', 'referenceList', 'code', 'file', 'other']);

export interface MaskRow {
  /** Key in the object read and the draft: field name (built-in) or definition RID (custom). */
  key: string;
  accessor: string;
  label: string;
  /** The label came from the server (else a tidy form of the accessor). */
  labelKnown: boolean;
  category: string;
  kind: PropertyKind;
  custom: boolean;
  /** Configuration Studio's Advanced tab. */
  expert: boolean;
  /** The model the window edits by (editability, options, blank). */
  model: PropertyModel & Partial<Pick<BuiltinModel, 'special' | 'secret' | 'deprecated'>>;
  /** Display names of the enum constants (`options`), by constant. */
  optionLabels?: Record<string, string>;
  /** Field help: its description and hint, resolved. */
  help?: string;
  /** Drawn on a line of its own. */
  wide: boolean;
  special?: SpecialEditor;
  /** Stored value in property-schema's canonical form. */
  stored: string;
}

export interface MaskGroup {
  key: string;
  title: string;
  /** In Configuration Studio's order: its Properties tab rows, then its Advanced tab rows. */
  rows: MaskRow[];
  /** The last group of read-only built-ins: closed by default. */
  readOnly?: boolean;
}

export interface MaskModel {
  groups: MaskGroup[];
  /** Some labels or categories were not in the label bundle. */
  missingLabels: boolean;
  /** Rows in all groups. */
  count: number;
  /** Keys the mask accounts for: its rows and the rows the current values
   *  hide (as in Configuration Studio). Nothing else repeats these. */
  covered: Set<string>;
}

export interface MaskInput {
  schema: TypePropertySchema;
  obj: ReadShape & { overridden?: readonly string[] };
  /** The value shown for `key` (an unsaved one first), canonical form. */
  current?: (key: string, kind: PropertyKind) => string;
  /** Keys with an unsaved change or a refusal, or a search landing: shown
   *  even where the current values hide them. */
  marked?: (key: string) => boolean;
}

export const READ_ONLY_GROUP = 'Set by the system';

/** The mask rows of `schema` for `obj`, grouped and ordered. */
export function buildMask(input: MaskInput): MaskModel {
  const { schema, obj } = input;
  const labels = schema.labels;
  const marked = input.marked ?? (() => false);
  const builtinNames = builtinNamesOf(schema);
  const indexed = schema.fields.map((f, i) => ({ f, i })).filter(({ f }) => inMask(f) && (!f.customField || /^\d+$/.test(f.id)));
  indexed.sort((a, b) => a.f.sortIndex - b.f.sortIndex || a.i - b.i);
  let missingLabels = false;
  const rows: Array<{ row: MaskRow; f: FieldDescription }> = [];
  for (const { f } of indexed) {
    const model = f.customField ? classifyModel(schema, f, { builtinNames }) : classifyBuiltin(f, schema);
    const label = fieldLabel(f, labels);
    const category = fieldCategory(f, labels);
    if (!label.known || !category.known) missingLabels = true;
    const stored = storedValue(obj, model.key, model.kind);
    const special = (model as BuiltinModel).special;
    // A deprecated field shows only while it holds a value.
    if ((model as BuiltinModel).deprecated && (stored === ABSENT || stored === '') && !marked(model.key)) continue;
    const help = [resolveText(f.description, labels), resolveText(f.hintText, labels)].filter((t): t is string => !!t && !labelKey(t)).join('\n\n');
    const row: MaskRow = {
      key: model.key,
      accessor: model.accessor,
      label: label.text,
      labelKnown: label.known,
      category: category.text,
      kind: model.kind,
      custom: f.customField === true,
      expert: f.expert?.cs === true,
      model: { ...model, label: label.text, category: category.text },
      ...(model.kind === 'enum' && model.options ? { optionLabels: Object.fromEntries(model.options.map(o => [o, enumLabel(f.type, o, labels)])) } : {}),
      ...(help ? { help } : {}),
      wide: WIDE.has(model.kind) && !special,
      ...(special ? { special } : {}),
      stored,
    };
    // A built-in list the object read does not hold cannot be read back.
    if (!row.custom && row.model.editability.ok && row.kind === 'referenceList' && !Object.hasOwn(obj.references, row.key)) {
      row.model = { ...row.model, editability: { ok: false, reason: 'read-only', text: 'Its value is not in the object read: edited in Configuration Studio' } };
    }
    rows.push({ row, f });
  }

  // Conditions: rows hidden or disabled by the current enum and boolean values.
  const value = (f: FieldDescription, kind: PropertyKind) => {
    const key = fieldKey(f);
    return input.current ? input.current(key, kind) : storedValue(obj, key, kind);
  };
  const byField = new Map(rows.map(({ row, f }) => [f, row]));
  const { hidden, disabled } = fieldConditions(rows.map(({ f }) => f), value,
    f => byField.get(f)?.label ?? f.name, (f, v) => byField.get(f)?.optionLabels?.[v] ?? v);

  const groups = new Map<string, { basic: MaskRow[]; expert: MaskRow[] }>();
  const fixed: MaskRow[] = [];
  const covered = new Set(rows.map(({ row }) => row.key));
  for (const { row, f } of rows) {
    if (hidden.has(row.accessor) && !marked(row.key)) continue;
    const why = disabled.get(row.accessor);
    if (why && row.model.editability.ok) row.model = { ...row.model, editability: { ok: false, reason: 'read-only', text: why } };
    // Read-only built-ins Configuration Studio shows (Audit, "Linked to"): last, closed.
    if (!row.custom && (f.readOnly || f.editable !== true)) { fixed.push(row); continue; }
    let g = groups.get(row.category);
    if (!g) { g = { basic: [], expert: [] }; groups.set(row.category, g); }
    (row.expert ? g.expert : g.basic).push(row);
  }
  // Properties tab groups (any basic row) first, then Advanced-only groups;
  // a Map keeps each in the order of its first row.
  const entries = [...groups.entries()];
  const ordered = [...entries.filter(([, g]) => g.basic.length), ...entries.filter(([, g]) => !g.basic.length)];
  const out: MaskGroup[] = ordered.map(([title, g]) => ({ key: `m:${title}`, title, rows: [...g.basic, ...g.expert] }));
  if (fixed.length) out.push({ key: 'm:read-only', title: READ_ONLY_GROUP, rows: fixed, readOnly: true });
  return { groups: out, missingLabels, count: out.reduce((n, g) => n + g.rows.length, 0), covered };
}

/** Text a "Find property" query matches: label, technical name, category,
 *  value (lower case). */
export function rowHay(row: MaskRow, valueText: string): string {
  return `${row.label} ${row.accessor} ${row.custom ? '' : row.key} ${row.category} ${row.model.secret ? '' : valueText}`.toLowerCase();
}

/** Whether a row matches a query: every word somewhere in its hay. */
export function rowMatches(hay: string, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words.every(w => hay.includes(w));
}
