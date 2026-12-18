/**
 * Field descriptions of six types as BMP 5.6 sends them (compacted), the
 * server's labels for them, and what Configuration Studio's property sheet
 * shows for each (Properties and Advanced tabs, "(ro)" for read-only rows).
 * Custom field ids are made up.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFieldDescription, type FieldDescription, type TypePropertySchema } from '../../property-schema';
import { schemaLabels } from '../../property-labels';

interface Tab { category: string; props: string[] }
interface Fixture {
  types: Record<string, unknown[]>;
  labels: Record<string, string>;
  expected: Record<string, { properties: Tab[]; advanced: Tab[] }>;
}

export const CS: Fixture = JSON.parse(readFileSync(join(__dirname, 'cs-fields.json'), 'utf8')) as Fixture;

/** Enum constants of the fixture's enum types, as the type catalogue gives them. */
export const ENUMS: Record<string, string[]> = {
  HeaderStyle: ['INSIDE', 'OUTSIDE', 'NONE'],
  ButtonInputType: ['ACTION', 'EXPRESSION', 'ADD'],
  TextType: ['SINGLE_LINE', 'MULTILINE', 'RICH'],
  StatusAlgorithm: ['FIRSTSTATUS', 'WORSTSTATUS', 'BESTSTATUS'],
  Persistence: ['TRANSIENT', 'PERSISTENT'],
};

export function csFields(type: string): FieldDescription[] {
  return (CS.types[type] ?? []).map(parseFieldDescription).filter((f): f is FieldDescription => !!f);
}

/** The schema of `type` as the worker hands it to the window; with or without the labels. */
export function csSchema(type: string, opts: { labels?: boolean } = {}): TypePropertySchema {
  const fields = csFields(type);
  const enums: Record<string, string[]> = {};
  for (const f of fields) if (Object.hasOwn(ENUMS, f.type)) enums[f.type] = ENUMS[f.type];
  const schema: TypePropertySchema = { type, fields, definitions: {}, listItems: {}, enums };
  if (opts.labels !== false) schema.labels = schemaLabels(schema, CS.labels);
  return schema;
}
