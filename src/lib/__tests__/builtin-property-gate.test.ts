import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILTIN_CODE_ROUTE, BUILTIN_UNREAD, checkCustomChanges, editableReferenceSource, referenceDefinitions } from '../custom-property-gate';
import { BUILTIN_REASON, classifyBuiltin, inConfigStudio } from '../builtin-properties';
import { findEvaluatingCodeReads } from '../ec-code-safety';
import { ABSENT, type AllowedObjects, type CustomChange, type EditKind } from '../property-schema';
import { buildMask } from '../../objectview/window/mask/mask-model';
import { csSchema } from './fixtures/cs-schema';
import { setCalendarZone } from '../calendar-date';

const change = (definition: string, kind: EditKind, value: string, accessor = definition): CustomChange => ({ definition, accessor, kind, value });
const verdict = (type: string, c: CustomChange, opts: Parameters<typeof checkCustomChanges>[2] = {}) => {
  const r = checkCustomChanges(csSchema(type), [c], opts);
  return r.ok ? r.lines : r.refused[0].reason;
};

describe('the gate: built-in properties', () => {
  it('writes what Configuration Studio edits, in the measured forms', () => {
    expect(verdict('InputView', change('description', 'rich', '<p>New <b>text</b></p>'))).toEqual(['_o.change(description := "<p>New <b>text</b></p>")']);
    expect(verdict('InputView', change('headerStyle', 'enum', 'OUTSIDE'))).toEqual(['_o.change(headerStyle := "OUTSIDE")']);
    expect(verdict('InputView', change('columnsLargeScreen', 'number', '6'))).toEqual(['_o.change(columnsLargeScreen := 6)']);
    expect(verdict('InputView', change('showToolMenu', 'boolean', 'false'))).toEqual(['_o.change(showToolMenu := FALSE)']);
    expect(verdict('InputView', change('widgetSubtitle', 'text', 'Sub'))).toEqual(['_o.change(widgetSubtitle := "Sub")']);
    expect(verdict('CeAsset', change('start', 'date', '2026-02-01'))).toEqual(['_o.change(start := date("2026-02-01"))']);
    expect(verdict('CeAsset', change('start', 'date', ABSENT))).toEqual(['_o.clear(start)']);
    expect(verdict('Label', change('textInputType', 'enum', 'RICH'))).toEqual(['_o.change(textInputType := "RICH")']);
  });

  it('refuses plumbing, identity, computed and read-only fields, whatever the server would take', () => {
    expect(verdict('InputView', change('fullPath', 'text', '/x'))).toBe(BUILTIN_REASON.plumbing);
    expect(verdict('InputView', change('uuid', 'text', 'x'))).toBe(BUILTIN_REASON.plumbing);
    expect(verdict('InputView', change('typeProxy', 'text', 'x'))).toBe(BUILTIN_REASON.plumbing);
    expect(verdict('InputView', change('name', 'text', 'x'))).toBe(BUILTIN_REASON.identity);
    expect(verdict('InputView', change('id', 'text', 'x'))).toBe(BUILTIN_REASON.identity);
    expect(verdict('InputView', change('lastModifiedDate', 'date', '2026-01-01'))).toBe('Set by the system');
    expect(verdict('InputView', change('container', 'reference', '1'))).toBe(BUILTIN_REASON.structure);
    expect(verdict('InputView', change('headerColor', 'reference', '1'))).toBe(BUILTIN_REASON.valueForm);
    expect(verdict('InputView', change('nope', 'text', 'x'))).toBe('Not a property of InputView.');
    // A feature toggle switched it off.
    expect(verdict('ExtendedTable', change('maxAge', 'number', '5'))).toBe(BUILTIN_REASON.plumbing);
  });

  it('refuses a wrong accessor, a wrong kind, a bad value', () => {
    expect(verdict('InputView', change('headerStyle', 'enum', 'OUTSIDE', 'fullPath'))).toBe('The accessor does not match the property.');
    expect(verdict('InputView', change('headerStyle', 'text', 'OUTSIDE'))).toBe('The value kind does not match the property.');
    expect(verdict('InputView', change('headerStyle', 'enum', 'SIDEWAYS'))).toBe('Not one of the allowed values');
    expect(verdict('InputView', change('columnsLargeScreen', 'number', '1.5'))).toBe('Not a whole number');
    expect(verdict('CeAsset', change('start', 'date', '2026-13-01'))).toBe('Not a date (YYYY-MM-DD)');
    expect(verdict('InputView', change('description', 'rich', '<p>x<script>1</script></p>'))).toBe('The formatted text holds markup that cannot be saved');
    // Without the enum constants the type is not known as an enum: not written.
    const noEnums = { ...csSchema('InputView'), enums: {} };
    const r = checkCustomChanges(noEnums, [change('headerStyle', 'enum', 'OUTSIDE')]);
    expect(r.ok ? '' : r.refused[0].reason).toBe(BUILTIN_REASON.valueForm);
  });

  it('code goes through the code route, never this gate', () => {
    expect(verdict('ButtonInput', change('expression', 'code', 'x := 1'))).toBe(BUILTIN_CODE_ROUTE);
    // Code of a form not measured (a token expression) is not written at all.
    expect(verdict('Label', change('propertyHint', 'code', 'x'))).toBe(BUILTIN_REASON.valueForm);
  });

  it('references by type: the allowed objects of the field\'s types; a list the read does not hold is refused', () => {
    const schema = csSchema('InputView');
    expect(editableReferenceSource(schema, 'inputSet')).toEqual({ mode: 'by-type', types: ['InputSet'], exactClass: expect.any(Boolean) });
    expect(referenceDefinitions(schema, [change('inputSet', 'reference', '5000000000000000001'), change('fullPath', 'reference', '1')])).toEqual(['inputSet']);
    const allowed = new Map<string, AllowedObjects | Error>([['inputSet', { items: [{ rid: '5000000000000000001', id: 'a', name: 'A' }] }]]);
    expect(verdict('InputView', change('inputSet', 'reference', '5000000000000000001'), { allowed })).toEqual(['_o.change(inputSet := lookup(5000000000000000001))']);
    expect(verdict('InputView', change('inputSet', 'reference', '5000000000000000009'), { allowed })).toBe('Not one of the objects this property allows');
    const users = new Map<string, AllowedObjects | Error>([['readAccessors', { items: [{ rid: '6000000000000000001', id: 'u', name: 'U' }] }]]);
    expect(verdict('InputView', change('readAccessors', 'referenceList', '6000000000000000001'), { allowed: users, readKeys: new Set(['name']) })).toBe(BUILTIN_UNREAD);
    expect(verdict('InputView', change('readAccessors', 'referenceList', '6000000000000000001'), { allowed: users, readKeys: new Set(['readAccessors']) }))
      .toEqual(['_o.change(readAccessors := LIST(lookup(6000000000000000001)))']);
  });

  it('a built-in and a custom change in one post', () => {
    const s = csSchema('CeAsset');
    const custom = s.fields.find(f => f.customField && f.type === 'String' && f.editable)!;
    s.definitions[custom.id] = { configClass: 'TextMethodConfig' };
    const r = checkCustomChanges(s, [change('advancedMode', 'boolean', 'true'), change(custom.id, 'text', 'x', custom.businessId)]);
    expect(r).toEqual({ ok: true, lines: ['_o.change(advancedMode := TRUE)', `_o.change(${custom.businessId} := "x")`] });
  });
});

describe('code is read only through the object read, never through Extended Code', () => {
  it('no line the gate writes for any editable built-in reads a code property', () => {
    const sample: Partial<Record<EditKind, string>> = { text: 'x', multiline: 'a\nb', rich: '<p>x</p>', number: '1', boolean: 'true', date: '2026-01-01' };
    const lines: string[] = [];
    for (const type of ['InputView', 'ButtonInput', 'Label', 'ExtendedTable', 'CeAsset', 'InputSet']) {
      const schema = csSchema(type);
      for (const f of schema.fields.filter(x => !x.customField && inConfigStudio(x))) {
        const m = classifyBuiltin(f, schema);
        const value = m.kind === 'enum' ? m.options?.[0] : sample[m.kind as EditKind];
        if (!m.editability.ok || value === undefined) continue;
        const r = checkCustomChanges(schema, [change(f.name, m.kind as EditKind, value, m.accessor)]);
        expect(r.ok, `${type}.${f.name}`).toBe(true);
        if (r.ok) lines.push(...r.lines);
      }
    }
    expect(lines.length).toBeGreaterThan(40);
    expect(findEvaluatingCodeReads(lines.join('\n'))).toEqual([]);
  });

  it('the mask, its labels and the property handler never run Extended Code', () => {
    const root = join(__dirname, '../..');
    const files = [
      ...readdirSync(join(root, 'objectview/window/mask')).filter(f => f.endsWith('.ts')).map(f => join(root, 'objectview/window/mask', f)),
      ...['builtin-properties', 'property-labels', 'label-bundle-store', 'enum-catalogue', 'calendar-date', 'rich-text', 'custom-property-gate', 'handlers/custom-properties']
        .map(f => join(root, 'lib', `${f}.ts`)),
    ];
    for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toMatch(/executeEc|buildReadEc|ec_preview|EC_EXECUTE/);
  });

  it('the mask shows code from the object read (its stored text), unchanged', () => {
    const code = 'IF x THEN\r\n  y\r\nENDIF';
    const m = buildMask({ schema: csSchema('ButtonInput'), obj: { props: { expression: { kind: 'code', text: code } }, references: {} } });
    expect(m.groups.flatMap(g => g.rows).find(r => r.key === 'expression')!.stored).toBe(code);
  });
});

describe('the gate keeps the mask\'s own rules', () => {
  it('refuses a change to a row an enum or boolean property disables, for the values after the post', () => {
    const schema = csSchema('ButtonInput');
    schema.fields.find(x => x.name === 'showConfigurationDialog')!.booleanTrigger = { hideWhenTrue: [], hideWhenFalse: [], disableWhenTrue: [], disableWhenFalse: ['warningMessage'] };
    const off = { props: { showConfigurationDialog: { kind: 'boolean', text: 'false', bool: false } }, references: {} };
    const r = checkCustomChanges(schema, [change('warningMessage', 'text', 'Sure?')], { object: off });
    expect(r.ok ? '' : r.refused[0].reason).toMatch(/^Not used while .* is off$/);
    // The same post switches it on: allowed.
    expect(checkCustomChanges(schema, [change('showConfigurationDialog', 'boolean', 'true'), change('warningMessage', 'text', 'Sure?')], { object: off }).ok).toBe(true);
  });

  it('refuses a calendar date over a value that holds a time of day', () => {
    setCalendarZone('Europe/Berlin');
    try {
      const timed = { props: { start: { kind: 'time', text: '2026-09-01 12:00:00 UTC' } }, references: {} };
      expect(verdict('CeAsset', change('start', 'date', '2026-02-01'), { object: timed })).toBe(BUILTIN_REASON.dateTime);
      expect(verdict('CeAsset', change('start', 'date', ABSENT), { object: timed })).toBe(BUILTIN_REASON.dateTime);
      const midnight = { props: { start: { kind: 'time', text: '2026-08-31 22:00:00 UTC' } }, references: {} };
      expect(verdict('CeAsset', change('start', 'date', '2026-02-01'), { object: midnight })).toEqual(['_o.change(start := date("2026-02-01"))']);
    } finally { setCalendarZone(undefined); }
  });
});
