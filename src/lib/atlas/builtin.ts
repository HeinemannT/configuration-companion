/**
 * Built-in types and their built-in reference properties: what Atlas adds to
 * the configured references (atlas-ec.ts) so that indicators, incidents,
 * issues, organisations, users and the like are in the picture too.
 *
 * The source is BMP's own field description of each type
 * (GetTypeFieldsCommand, property-schema.ts): a field with `reference` that
 * is not a `customField` is a built-in reference. Its targets are the
 * field's `referenceConstraints.allowedTypes`, else its value class when
 * that is an object type, else what the property is seen to hold on a
 * sample of the type's objects (the same held read as a configured
 * reference).
 *
 * Which built-in types are asked: BMP's business object types below that
 * this server has (its type catalogue says which are concrete), plus every
 * built-in type a configured reference is linked to.
 *
 * Pure plumbing never becomes an edge. A built-in reference is left out when
 *  1. it is not stored or not shown: `calculated` or `hidden`;
 *  2. it is the hierarchy or the model: `parent`, `children`, `model`,
 *     `template`, `templateExpression`, `container`, `view`, `card`, `self`
 *     (organisations under organisations, indicators under lists, an object
 *     and its page are obvious and stay out);
 *  3. it is record keeping or access: `createdBy`, `lastModifiedBy`,
 *     `ownership`, `owner` and every `…Accessors`;
 *  4. every type read has it (at least SHARED_MIN types): it comes from a
 *     base type every object has;
 *  5. none of its targets is an object type (statusType, yearDef,
 *     periodStorage … point at configuration): decided when the targets are
 *     known (`objectTarget`, applied in assembleAtlasModel);
 *  6. its type has no objects on this server: every BMP has the built-in
 *     types, so an empty one says nothing about this server (applied in
 *     assembleAtlasModel; the type itself still shows when a configured
 *     reference points at it).
 *
 * Everything here is pure.
 */
import type { FieldDescription } from '../property-schema';

/**
 * BMP's business object types: the built-in types Atlas reads when the
 * server has them. Widgets, pages and lists of objects are not here: their
 * links are layout and hierarchy.
 */
export const BUILT_IN_TYPES: readonly string[] = [
  'Organisation', 'Strategy', 'Perspective', 'Theme', 'Objective', 'StrategicObjective',
  'Measure', 'Kpi', 'Indicator', 'Action', 'ActionPlan', 'Project', 'Program', 'Milestone', 'Task',
  'Risk', 'RiskEvent', 'RiskAssessment', 'Control', 'ControlMeasure', 'Issue', 'Incident',
  'Audit', 'Asset', 'Policy', 'Procedure', 'TreatmentActivity', 'Scenario', 'Consequence',
  'User', 'Group',
];

/** Rule 2: the hierarchy and the model. `indicator`, `kpi`, `perspective`,
 *  `strategicObjective` and `topIndicator` name the nearest ancestor of that
 *  type (seen on every scorecard type of Steadfast DEV, 2026-12-17);
 *  `restrictMenu` and `refresh` are menu and page set-up. */
export const HIERARCHY_PROPS: ReadonlySet<string> = new Set([
  'parent', 'children', 'model', 'template', 'templateExpression', 'container', 'view', 'card', 'self',
  'indicator', 'topIndicator', 'kpi', 'perspective', 'strategicObjective', 'restrictMenu', 'refresh',
]);
/** Rule 3: record keeping and access. */
export const RECORD_PROPS = /^(createdBy|lastModifiedBy|ownership|owner)$|Accessors$/;
/** Rule 4 needs this many types read before a property on all of them counts as a base type's. */
export const SHARED_MIN = 4;

const CLASS_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
const PROP_ID = /^[A-Za-z_][A-Za-z0-9_]{0,80}$/;

/** An Enterprise object type: BMP's class of a configured object type (CeRiskAssessment). */
export const isEnterpriseClass = (cls: string): boolean => /^Ce[A-Z]/.test(cls);

/** Why a built-in reference is left out (the rule's number above), or null when it stays. */
export type PlumbingRule = 'not-stored' | 'hierarchy' | 'record' | 'everywhere' | 'configuration';

export interface BuiltInRef {
  /** The type that has the property. */
  cls: string;
  /** The accessor (`businessId`). */
  prop: string;
  multi: boolean;
  /** Targets the field names; empty when it names only a general type. */
  types: string[];
}

/** The types to ask: the business object types the server has, and the built-in types configured references are linked to. */
export function builtInCandidates(concrete: ReadonlySet<string> | null, linked: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const t of BUILT_IN_TYPES) if (!concrete || concrete.has(t)) out.add(t);
  for (const t of linked) if (CLASS_NAME.test(t) && !isEnterpriseClass(t) && (!concrete || concrete.has(t))) out.add(t);
  return [...out].sort();
}

/** Rules 1 to 3 for one field; null when it is a built-in reference that may stay. */
export function fieldRule(f: Pick<FieldDescription, 'businessId' | 'reference' | 'customField' | 'calculated' | 'hidden'>): PlumbingRule | null {
  if (f.calculated || f.hidden) return 'not-stored';
  if (HIERARCHY_PROPS.has(f.businessId)) return 'hierarchy';
  if (RECORD_PROPS.test(f.businessId)) return 'record';
  return null;
}

/** The built-in references of one type that rules 1 to 3 leave in. `isObjectType` tells a value class that is an object type. */
export function builtInRefs(cls: string, fields: readonly FieldDescription[], isObjectType: (cls: string) => boolean): BuiltInRef[] {
  const out: BuiltInRef[] = [];
  for (const f of fields) {
    if (!f.reference || f.customField || !PROP_ID.test(f.businessId) || fieldRule(f)) continue;
    if (out.some(r => r.prop === f.businessId)) continue;
    const allowed = (f.referenceConstraints?.allowedTypes ?? []).filter(t => CLASS_NAME.test(t));
    const value = f.multiselect ? f.collectionType ?? '' : f.type;
    const types = allowed.length ? allowed : CLASS_NAME.test(value) && isObjectType(value) ? [value] : [];
    out.push({ cls, prop: f.businessId, multi: f.multiselect === true, types: [...new Set(types)].sort() });
  }
  return out;
}

/** Rule 4: drop the properties every type read has, when enough types were read to tell. */
export function dropShared(byType: Readonly<Record<string, readonly BuiltInRef[]>>, read: number): { refs: BuiltInRef[]; shared: string[] } {
  const all = Object.values(byType).flat();
  if (read < SHARED_MIN) return { refs: all, shared: [] };
  const on = new Map<string, Set<string>>();
  for (const r of all) on.set(r.prop, (on.get(r.prop) ?? new Set()).add(r.cls));
  const shared = [...on].filter(([, types]) => types.size >= read).map(([p]) => p).sort();
  return { refs: all.filter(r => !shared.includes(r.prop)), shared };
}

/** Rule 5: a reference stays when one of its targets is an object type. */
export const objectTarget = (to: readonly string[], isObjectType: (cls: string) => boolean): boolean => to.some(isObjectType);
