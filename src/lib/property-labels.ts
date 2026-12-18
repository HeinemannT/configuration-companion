/**
 * Property labels: BMP's localisation keys (`#L#Nameable.name.displayName`)
 * resolved through the server's label bundle (`GET web/i18n?lang=en`, a flat
 * JSON of key → text, measured 100 % for built-in field labels and
 * categories on BMP 5.6.20), and the tidy fallbacks used when a key is not
 * in the bundle (no bundle yet, or a newer server than the stored copy).
 *
 * Enum labels: a bundle may hold `<EnumType>.<camelCaseConstant>`
 * (`StatusAlgorithm.firstStatus` for FIRSTSTATUS). The mapping is not
 * computable from the constant, so keys are matched without case and
 * underscores; a miss shows a tidy form of the constant.
 *
 * Pure.
 */

import type { FieldDescription, TypePropertySchema } from './property-schema';

/** The category custom properties without one get (`#L#defaultTypes.misc`). */
export const MISC_KEY = 'defaultTypes.misc';

/** The key of a localised text (`#L#…`), or null for a literal text. */
export function labelKey(raw: string | undefined): string | null {
  const t = (raw ?? '').trim();
  return t.startsWith('#L#') ? t.slice(3) : null;
}

/** A field text through the labels: a literal as it is, a key's text, or
 *  undefined when the key is not known. */
export function resolveText(raw: string | undefined, labels: Readonly<Record<string, string>> | undefined): string | undefined {
  const t = (raw ?? '').trim();
  if (!t) return undefined;
  const key = labelKey(t);
  if (key === null) return t;
  const hit = labels && Object.hasOwn(labels, key) ? labels[key] : undefined;
  return hit && hit !== 'undefined' ? hit : undefined;
}

/** `columnsLargeScreen` → "Columns large screen". */
export function tidyName(accessor: string): string {
  const spaced = accessor.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/_/g, ' ').trim().toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Words enum constants are made of. A constant written without separators
 * (`OBJECTSESSION`, `ADMINVISIBLEONLY`) is split into these words when it
 * can be read as them entirely; otherwise it is left one word. Short words
 * are few on purpose: they would split real words apart.
 */
const CONSTANT_WORDS = new Set(`
  as at by in no not of on or to up all any and add new old own per off out
  above absolute access action actions active admin after align all always
  amount and any append approval approved archive archived area ascending
  asset assessment attribute auto automatic average axis back background
  bar base before begin below best blank block bold both bottom box button
  calculated calendar card category cell center centre change changed chart
  check child children circle class clear close closed code collapse
  collapsed colour color column columns comment compact complete completed
  condition config content context control copy count create created
  current custom daily dashed data date day days decimal default delete
  deleted descending description detail details dialog direct directly
  disabled display document done dotted double down draft edit editable
  editor empty enabled end entry equal error event every expand expanded
  export expression extended external false field file filter first fixed
  flat form format forms full group grouped hidden hide high history home
  horizontal hour icon image import include inherit inherited initial
  inline inner input inside item items last layout left level line linear
  link list local locked log low main manual many max maximum medium menu
  merge middle min minimum minute mode model month monthly more move
  multi multiple name never next node none normal note number object
  objects once only open optional order organisation organization other
  outer outside owner page pages panel parent partial past pending period
  periods plain point popup position previous primary private process
  public quarter quarterly read ready real recent record reference
  references relative remove replace report required reset result right
  risk role root row rows rule same save scale score scorecard search
  second section select selected selection self send session set short
  show simple single size small solid sort source start state static status
  step stop strategy structure style sub sum summary system tab table
  tabs target task template text time title today top total tree true type
  under unit unknown up update user users value values version vertical
  view visible week weekly weight when widget width window with without
  word work workflow worst write year yearly yes zero
  backup checkbox dashboard deadline dropdown login logout lookup multiline
  offline online outline overview setup singleline textarea timeline username
`.split(/\s+/).filter(Boolean));

/** The words of a constant without separators, or null when it is not made
 *  of known words. The reading with the fewest words wins. */
function splitWords(lower: string): string[] | null {
  const best: Array<string[] | null> = new Array(lower.length + 1).fill(null);
  best[0] = [];
  for (let end = 1; end <= lower.length; end++) {
    for (let start = Math.max(0, end - 16); start < end; start++) {
      const before = best[start];
      const word = lower.slice(start, end);
      if (!before || !CONSTANT_WORDS.has(word)) continue;
      if (!best[end] || before.length + 1 < best[end]!.length) best[end] = [...before, word];
    }
  }
  return best[lower.length];
}

/** `SINGLE_LINE` → "Single line", `OBJECTSESSION` → "Object session",
 *  `ADMINVISIBLEONLY` → "Admin visible only"; a constant not made of known
 *  words stays one word (`BINOMIAL` → "Binomial"). */
export function tidyConstant(constant: string): string {
  const parts = constant.trim().split(/_+/).filter(Boolean).map(p => p.toLowerCase());
  const words = parts.flatMap(p => (/^[a-z]+$/.test(p) && !CONSTANT_WORDS.has(p) ? splitWords(p) ?? [p] : [p])).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The label of a field: its display name through the labels, else the
 *  tidy accessor. `known`: whether the label came from the server. */
export function fieldLabel(f: FieldDescription, labels: Readonly<Record<string, string>> | undefined): { text: string; known: boolean } {
  const hit = resolveText(f.displayName, labels);
  if (hit) return { text: hit, known: true };
  return { text: tidyName(f.businessId || f.name), known: !labelKey(f.displayName) && !!f.displayName };
}

/** The category of a field through the labels ("General" for none or misc). */
export function fieldCategory(f: FieldDescription, labels: Readonly<Record<string, string>> | undefined): { text: string; known: boolean } {
  const raw = (f.category ?? '').trim();
  const key = labelKey(raw);
  if (!raw || key === MISC_KEY) return { text: resolveText(`#L#${MISC_KEY}`, labels) ?? 'General', known: true };
  const hit = resolveText(raw, labels);
  if (hit) return { text: hit, known: true };
  // `Nameable.name.category` → "Name"; never the raw key.
  const tail = key ? key.split('.').slice(-2, -1)[0] ?? key : raw;
  return { text: tidyName(tail), known: false };
}

/** The label of an enum constant: the bundle's text when one matched, else
 *  the tidy constant. */
export function enumLabel(enumType: string, constant: string, labels: Readonly<Record<string, string>> | undefined): string {
  const key = `${enumType}.${constant}`;
  return (labels && Object.hasOwn(labels, key) ? labels[key] : undefined) ?? tidyConstant(constant);
}

const squash = (s: string) => s.replace(/_/g, '').toLowerCase();

/**
 * The texts a type's schema needs from a bundle: every localisation key of
 * its fields (display name, category, description, hint), the misc
 * category, and the labels of its enum constants keyed `<EnumType>.<CONSTANT>`.
 * The window gets only these, never the whole bundle.
 */
export function schemaLabels(schema: Pick<TypePropertySchema, 'fields' | 'enums'>, bundle: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  const take = (raw: string | undefined) => {
    const key = labelKey(raw);
    if (key && Object.hasOwn(bundle, key) && typeof bundle[key] === 'string') out[key] = bundle[key];
  };
  take(`#L#${MISC_KEY}`);
  for (const f of schema.fields) {
    take(f.displayName);
    take(f.category);
    take(f.description);
    take(f.hintText);
  }
  const enumTypes = new Set(schema.fields.map(f => f.type).filter(t => schema.enums && Object.hasOwn(schema.enums, t)));
  if (enumTypes.size) {
    // One pass over the bundle: `<Prefix>.<suffix>` by squashed suffix, for
    // every prefix that starts like one of the enum types.
    const stems = new Set([...enumTypes].map(stemOf));
    const byPrefix = new Map<string, Map<string, string>>();
    for (const [k, v] of Object.entries(bundle)) {
      const dot = k.indexOf('.');
      if (dot < 0 || typeof v !== 'string') continue;
      const prefix = k.slice(0, dot);
      const suffix = k.slice(dot + 1);
      if (!suffix || suffix.includes('.') || !stems.has(stemOf(prefix))) continue;
      let m = byPrefix.get(prefix);
      if (!m) byPrefix.set(prefix, (m = new Map()));
      m.set(squash(suffix), v);
    }
    for (const t of enumTypes) {
      const constants = schema.enums![t];
      // The type's own name first; else the bundle may name the enum
      // otherwise (`PersistStrategy.objectsession` for Persistence,
      // `Visibillity.novisible` for VisibilityEnum): the prefix of the same
      // stem that holds the most of its constants, at least two (or all).
      const own = byPrefix.get(t);
      const other = enumPrefix(t, constants, byPrefix);
      for (const c of constants) {
        const hit = own?.get(squash(c)) ?? other?.get(squash(c));
        if (hit) out[`${t}.${c}`] = hit;
      }
    }
  }
  return out;
}

/** The first four letters, lower case: enum types and their bundle prefixes share them. */
const stemOf = (name: string) => name.slice(0, 4).toLowerCase();

/** The bundle prefix, other than `type` itself, whose labels cover the most
 *  of `constants` (at least two, or every constant of a shorter enum); ties
 *  go to the prefix sharing the longer start with `type`. */
function enumPrefix(type: string, constants: readonly string[], byPrefix: ReadonlyMap<string, ReadonlyMap<string, string>>): ReadonlyMap<string, string> | undefined {
  const need = Math.min(2, constants.length);
  const shared = (p: string) => { let i = 0; while (i < p.length && i < type.length && p[i].toLowerCase() === type[i].toLowerCase()) i++; return i; };
  let best: { m: ReadonlyMap<string, string>; n: number; s: number } | undefined;
  for (const [p, m] of byPrefix) {
    if (p === type || stemOf(p) !== stemOf(type)) continue;
    const n = constants.filter(c => m.has(squash(c))).length;
    const s = shared(p);
    if (n >= need && (!best || n > best.n || (n === best.n && s > best.s))) best = { m, n, s };
  }
  return best?.m;
}

/** A label bundle as the server sends it, flattened to key → text (a
 *  nested answer is joined with dots). Non-text values are dropped. */
export function flattenBundle(json: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (o: unknown, prefix: string, depth: number) => {
    if (!o || typeof o !== 'object' || Array.isArray(o) || depth > 8) return;
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'string') out[key] = v;
      else if (typeof v === 'number' || typeof v === 'boolean') out[key] = String(v);
      else walk(v, key, depth + 1);
    }
  };
  walk(json, '', 0);
  return out;
}
