/**
 * Enum constants of BMP's built-in enum types (HeaderStyle → INSIDE,
 * OUTSIDE, NONE). A built-in field description names its enum class as its
 * type and carries no constants; the type catalogue (`LoadTypeConfigCommand`,
 * TypeDto `isEnum`, `enumConstants`) has them. Object reads give the
 * constant's name and writes accept it (measured on BMP 5.6.20).
 *
 * Pure.
 */

import { javaMapEntries } from './bmp-type-catalogue';

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
const items = (v: unknown): unknown[] => (Array.isArray(v) ? v : Array.isArray(record(v).$elements) ? record(v).$elements as unknown[] : []);
const nameOf = (v: unknown): string => {
  if (typeof v === 'string') return v;
  const o = record(v);
  for (const k of ['typeId', 'name', 'enum']) if (typeof o[k] === 'string') return o[k] as string;
  return '';
};

/** Enum type → constants, from a deserialised TypeConfig answer. Types
 *  without constants are left out. */
export function parseEnumCatalogue(value: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
  for (const [key, raw] of javaMapEntries(record(value).types)) {
    const type = record(raw);
    if (type.isEnum !== true) continue;
    const id = nameOf(key) || nameOf(type.key);
    const constants = items(type.enumConstants).map(nameOf).filter(c => /^[A-Za-z_][A-Za-z0-9_]*$/.test(c));
    if (id && constants.length) out[id] = constants;
  }
  return out;
}

/** The constants of the enum types `types` names (each once), from a catalogue. */
export function enumsFor(catalogue: Readonly<Record<string, readonly string[]>>, types: Iterable<string>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const t of types) if (Object.hasOwn(catalogue, t)) out[t] = [...catalogue[t]];
  return out;
}
