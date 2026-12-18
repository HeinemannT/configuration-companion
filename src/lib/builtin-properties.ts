/**
 * Built-in properties: which of a type's fields are properties a configurator
 * edits, and whether the object window may write each one.
 *
 * The rule is Configuration Studio's own (measured on BMP 5.6.20, see
 * ConfigStudioEditService.findCommonFields): a field is shown when its
 * `locationsWhereVisible` contains CSPROP, CSDIALOG or EDITORS, its
 * `methodVisibility` is not NOTVISIBLE, it is not calculated, no visitor
 * computes it (`implVisitor`), and it is not `typeProxy`. Its "Advanced" tab
 * is exactly `expert.cs === true`. Every other field (fullPath, uuid,
 * typeKey, rid, model …) is plumbing: never shown in the property mask and
 * never written. The server does NOT refuse writes to plumbing (fullPath
 * was accepted in a preview), so this module is the authority, in the window
 * and again in the service worker's gate.
 *
 * Pure: no DOM, no chrome.*.
 */

import {
  kindOf, isReferenceKind, referenceMayBeEmpty, selectableTypes, VALID_TYPE_NAME,
  type AllowedSource, type FieldDescription, type PropertyModel, type ReadOnlyReason, type TypePropertySchema,
} from './property-schema';

const CS_LOCATIONS = new Set(['CSPROP', 'CSDIALOG', 'EDITORS']);

/** Configuration Studio's visibility rule (see the module comment). */
export function inConfigStudio(f: FieldDescription): boolean {
  if (!(f.locationsWhereVisible ?? []).some(l => CS_LOCATIONS.has(l))) return false;
  if (f.methodVisibility === 'NOTVISIBLE') return false;
  if (f.calculated || f.implVisitor) return false;
  return f.name !== 'typeProxy';
}

/** Whether the property mask lists the field at all: Configuration Studio
 *  shows it, it is not switched off by a feature toggle, and it is not one of
 *  the identity facts the window header holds (name, ID). Custom fields are
 *  listed by the same rule. */
export function inMask(f: FieldDescription): boolean {
  if (f.disabledByFeatureToggle) return false;
  if (!f.customField && IDENTITY.has(f.name)) return false;
  return inConfigStudio(f);
}

/** Name and ID: edited from the window header (their own save path). */
export const IDENTITY: ReadonlySet<string> = new Set(['name', 'id']);

/** The shape of a built-in field name (the key of a built-in property in
 *  the object read and the draft). Custom keys are definition RIDs (digits). */
export const BUILTIN_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;

/** The one rule for a built-in property key the property routes write (the
 *  window's save plan, the service worker's gate): a field name, never name
 *  or ID (the header's own route). */
export function isBuiltinKey(key: unknown): key is string {
  return typeof key === 'string' && BUILTIN_NAME.test(key) && !IDENTITY.has(key);
}

/** The key of a field in the object read and the draft: its definition RID
 *  (custom) or its name (built-in). */
export const fieldKey = (f: FieldDescription): string => (f.customField ? f.id : f.name);

/**
 * Rows hidden or disabled by the current values of enum and boolean
 * properties (`enumConditionals`, `booleanTrigger`), by accessor, as
 * Configuration Studio applies them. `value(field, kind)`: the value the
 * field holds now (an unsaved one first), canonical form. The reason of a
 * disabled row names the controlling field (`label`) and its value
 * (`optionText`). One rule for the mask and the gate.
 */
export function fieldConditions(
  fields: readonly FieldDescription[],
  value: (f: FieldDescription, kind: 'enum' | 'boolean') => string,
  label: (f: FieldDescription) => string = f => f.businessId || f.name,
  optionText: (f: FieldDescription, v: string) => string = (_f, v) => v,
): { hidden: Set<string>; disabled: Map<string, string> } {
  const hidden = new Set<string>();
  const disabled = new Map<string, string>();
  for (const f of fields) {
    if (f.enumConditionals?.length) {
      const v = value(f, 'enum');
      for (const c of f.enumConditionals) {
        const shown = c.show.includes(v) ? true : c.hide.includes(v) ? false : c.defaultShown;
        const enabled = c.enable.includes(v) ? true : c.disable.includes(v) ? false : c.defaultEnabled;
        for (const p of c.properties) {
          if (!shown) hidden.add(p);
          if (!enabled && !disabled.has(p)) disabled.set(p, `Not used with ${label(f)} ${optionText(f, v)}`);
        }
      }
    }
    if (f.booleanTrigger) {
      const on = value(f, 'boolean') === 'true';
      const t = f.booleanTrigger;
      for (const p of on ? t.hideWhenTrue : t.hideWhenFalse) hidden.add(p);
      for (const p of on ? t.disableWhenTrue : t.disableWhenFalse) if (!disabled.has(p)) disabled.set(p, `Not used while ${label(f)} is ${on ? 'on' : 'off'}`);
    }
  }
  return { hidden, disabled };
}

/** References that place the object in a page's layout: changed in Blueprint. */
const STRUCTURE_REFERENCES = new Set(['container', 'tab', 'parent', 'location', 'webParent', 'columnWidths']);
/** Reference types whose value is a layout or style object rather than an
 *  object a configurator picks from a list. */
const NOT_PICKED_TYPES = new Set(['CorpoPaint', 'ResponsiveWidth', 'ColumnWidths', 'Tab']);
/** The code types written as a string (measured: CorpoExtendedExpression). */
const WRITABLE_CODE = new Set(['CorpoExtendedExpression']);

/** Built-in read-only reasons (in addition to property-schema's). */
export const BUILTIN_REASON = {
  plumbing: 'Not a property Configuration Studio edits',
  identity: 'Changed with the name or ID in the header',
  structure: 'Part of the page layout: changed in Blueprint',
  valueForm: 'Changed in Configuration Studio',
  secret: 'A secret value: not shown or changed here',
  enumUnread: 'Its values could not be read from the server',
  system: 'Set by the system',
  dateTime: 'Holds a time of day: changed in Configuration Studio',
} as const;

/** The special editors the window keeps for values the gate does not
 *  write: colour links and image files (their existing write path). */
export type SpecialEditor = 'color' | 'image';

export interface BuiltinModel extends PropertyModel {
  /** Folded behind "N more" (Configuration Studio's Advanced tab). */
  expert: boolean;
  special?: SpecialEditor;
  /** Constants of an enum property, in the server's order. */
  options?: string[];
  secret?: boolean;
  deprecated?: boolean;
}

/** The model of a built-in field: kind, options and whether the gate may
 *  write it. A field outside the mask (`inMask`) is never editable. */
export function classifyBuiltin(f: FieldDescription, schema: Pick<TypePropertySchema, 'enums'>): BuiltinModel {
  const { kind, integer } = kindOf(f, schema.enums);
  const accessor = f.businessId || f.name;
  const no = (reason: ReadOnlyReason, text: string) => ({ ok: false as const, reason, text });
  const enumConstants = kind === 'enum' ? (Object.hasOwn(schema.enums ?? {}, f.type) ? schema.enums![f.type] : f.enumConstants) : undefined;
  const special: SpecialEditor | undefined = f.type === 'CorpoPaint' ? 'color' : f.type === 'FileContent' ? 'image' : undefined;
  let editability: PropertyModel['editability'];
  if (f.customField) editability = no('read-only', BUILTIN_REASON.plumbing);
  else if (!inConfigStudio(f) || f.disabledByFeatureToggle) editability = no('read-only', BUILTIN_REASON.plumbing);
  else if (IDENTITY.has(f.name)) editability = no('read-only', BUILTIN_REASON.identity);
  else if (f.hidden) editability = no('hidden', 'Hidden for this type');
  else if (f.readOnly || f.editable !== true) editability = no('read-only', BUILTIN_REASON.system);
  else if (f.secret) editability = no('read-only', BUILTIN_REASON.secret);
  else if (STRUCTURE_REFERENCES.has(f.name) || (f.reference && NOT_PICKED_TYPES.has(f.type))) {
    editability = no('not-stored', special === 'color' ? BUILTIN_REASON.valueForm : BUILTIN_REASON.structure);
  } else if (kind === 'enum' && !enumConstants?.length) editability = no('no-options', BUILTIN_REASON.enumUnread);
  else if (kind === 'code' && !WRITABLE_CODE.has(f.type)) editability = no('not-stored', BUILTIN_REASON.valueForm);
  else if (isReferenceKind(kind) && !builtinReferenceSource(f)) {
    const unlisted = (f.referenceConstraints?.allowedTypes ?? []).some(t => UNSELECTABLE_TYPES.has(t));
    editability = no('by-type', unlisted ? UNSELECTABLE_REASON : 'Its allowed objects could not be determined');
  }
  else if (!['text', 'multiline', 'rich', 'number', 'boolean', 'enum', 'date', 'code', 'reference', 'principal', 'referenceList'].includes(kind)) {
    editability = no('not-stored', BUILTIN_REASON.valueForm);
  } else editability = { ok: true };
  return {
    key: f.name,
    accessor,
    label: f.displayName && !f.displayName.startsWith('#L#') ? f.displayName : accessor,
    custom: false,
    category: '',
    order: f.sortIndex,
    kind,
    ...(integer ? { integer: true } : {}),
    historical: false,
    ...(enumConstants?.length ? { options: [...enumConstants] } : {}),
    ...(isReferenceKind(kind) && referenceMayBeEmpty(kind, undefined, f, false) ? { allowBlank: true } : {}),
    ...(kind === 'date' ? { allowBlank: true } : {}),
    editability,
    expert: f.expert?.cs === true,
    ...(special ? { special } : {}),
    ...(f.secret ? { secret: true } : {}),
    ...(f.deprecatedFeature ? { deprecated: true } : {}),
  };
}

/** Allowed types that Extended Code cannot `SELECT` and that no list of
 *  classes stands for (measured: abstract base types). A row that allows
 *  one is changed in Configuration Studio. */
export const UNSELECTABLE_TYPES: ReadonlySet<string> = new Set(['BusinessTreeObject', 'NotificationTransport', 'Input', 'WebChild']);
export const UNSELECTABLE_REASON = 'BMP cannot list the objects this property allows: changed in Configuration Studio';

/** The allowed objects of an editable built-in reference: every object of
 *  the field's allowed types (by type), when they are named, valid and
 *  each one can be listed (an interface by the classes in SELECT_AS). */
export function builtinReferenceSource(f: FieldDescription): AllowedSource | undefined {
  const types = f.referenceConstraints?.allowedTypes ?? [];
  if (!f.reference || !types.length || !types.every(t => VALID_TYPE_NAME.test(t))) return undefined;
  if (types.some(t => UNSELECTABLE_TYPES.has(t))) return undefined;
  if ((f.referenceConstraints?.selectionRoots ?? '').trim() || (f.referenceConstraints?.filter ?? '').trim()) return undefined;
  if (f.referenceConstraints?.advanced || (f.referenceConstraints?.sourceExpression ?? '').trim()) return undefined;
  return { mode: 'by-type', types: selectableTypes(types), exactClass: f.referenceConstraints?.allowOnlyExactClass === true };
}

/** The built-in field of `schema` named `accessor` (its `name`), if any. */
export function builtinField(schema: Pick<TypePropertySchema, 'fields'>, accessor: unknown): FieldDescription | undefined {
  if (typeof accessor !== 'string' || !BUILTIN_NAME.test(accessor)) return undefined;
  return schema.fields.find(f => !f.customField && f.name === accessor);
}
