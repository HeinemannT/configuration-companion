import { describe, expect, it } from 'vitest';
import { buildMask, READ_ONLY_GROUP, rowHay, rowMatches, type MaskModel } from '../mask-model';
import { CS, csFields, csSchema } from '../../../../lib/__tests__/fixtures/cs-schema';
import type { ReadShape } from '../../../../lib/property-schema';

const EMPTY: ReadShape = { props: {}, references: {} };
const text = (t: string) => ({ kind: 'text', text: t });

/** The mask as Configuration Studio's tabs would list it: category → labels. */
const tabs = (m: MaskModel) => ({
  rows: m.groups.filter(g => !g.readOnly && g.rows.some(r => !r.expert)).map(g => ({ category: g.title, props: g.rows.filter(r => !r.expert).map(r => r.label) })),
  more: m.groups.filter(g => !g.readOnly && g.rows.some(r => r.expert)).map(g => ({ category: g.title, props: g.rows.filter(r => r.expert).map(r => r.label) })),
  fixed: m.groups.filter(g => g.readOnly).flatMap(g => g.rows.map(r => r.label)),
});

describe('the mask lists what Configuration Studio shows', () => {
  for (const type of Object.keys(CS.types)) {
    it(`${type}: same rows, groups and order; read-only rows last`, () => {
      const fields = csFields(type);
      // Left out on purpose: name and ID (the header), fields a feature toggle switches off.
      const toggled = new Set(fields.filter(f => f.disabledByFeatureToggle).map(f => f.name));
      const schema = csSchema(type);
      const toggledLabels = new Set(fields.filter(f => toggled.has(f.name)).map(f => schema.labels?.[f.displayName.slice(3)] ?? ''));
      const skip = (p: string) => p === 'Name' || p === 'ID' || toggledLabels.has(p);
      const clean = (p: string) => p.replace(/ \*$/, '');
      const exp = CS.expected[type];
      const want = {
        rows: exp.properties.map(t => ({ category: t.category, props: t.props.filter(p => !p.endsWith(' (ro)')).map(clean).filter(p => !skip(p)) })).filter(t => t.props.length),
        more: exp.advanced.map(t => ({ category: t.category, props: t.props.map(clean).filter(p => !skip(p)) })).filter(t => t.props.length),
        fixed: exp.properties.flatMap(t => t.props.filter(p => p.endsWith(' (ro)')).map(p => p.slice(0, -5))),
      };
      const got = tabs(buildMask({ schema, obj: EMPTY }));
      // Groups appear in the order of their first property, across both tabs.
      const order = (l: Array<{ category: string; props: string[] }>) => Object.fromEntries(l.map(t => [t.category, t.props]));
      expect(order(got.rows)).toEqual(order(want.rows));
      expect(order(got.more)).toEqual(order(want.more));
      expect(got.fixed).toEqual(want.fixed);
    });

    it(`${type}: groups in Studio's order, its Properties tab first, then its Advanced tab; Advanced rows last in a shared group`, () => {
      const schema = csSchema(type);
      const m = buildMask({ schema, obj: EMPTY });
      const titles = m.groups.filter(g => !g.readOnly).map(g => g.title);
      const exp = CS.expected[type];
      const props = exp.properties.map(t => t.category).filter(c => titles.includes(c));
      const adv = exp.advanced.map(t => t.category).filter(c => titles.includes(c) && !props.includes(c));
      expect(titles).toEqual([...props, ...adv]);
      for (const g of m.groups) {
        const firstExpert = g.rows.findIndex(r => r.expert);
        if (firstExpert >= 0) expect(g.rows.slice(firstExpert).every(r => r.expert)).toBe(true);
      }
    });
  }

  it('never lists plumbing: fullPath, uuid, typeKey, rid, model, computed fields', () => {
    for (const type of Object.keys(CS.types)) {
      const keys = buildMask({ schema: csSchema(type), obj: EMPTY }).groups.flatMap(g => g.rows).map(r => r.key);
      for (const p of ['fullPath', 'uuid', 'typeKey', 'rid', 'model', 'typeProxy', 'classname', 'simpleName', 'name', 'id']) expect(keys).not.toContain(p);
    }
  });

  it('orders by sortIndex, keeping the description order on a tie', () => {
    const rows = buildMask({ schema: csSchema('ButtonInput'), obj: EMPTY }).groups.find(g => g.title === 'Confirmation dialog')!.rows;
    expect(rows.map(r => r.key)).toEqual(['showConfigurationDialog', 'warningMessage', 'confirmButtonText', 'cancelButtonText']);
  });
});

describe('labels', () => {
  it('with the label bundle: display names, categories and enum value names', () => {
    const m = buildMask({ schema: csSchema('InputView'), obj: EMPTY });
    const header = m.groups.flatMap(g => g.rows).find(r => r.key === 'headerStyle')!;
    expect(header).toMatchObject({ label: 'Header style', labelKnown: true, category: 'Layout', kind: 'enum', expert: true });
    expect(header.model.options).toEqual(['INSIDE', 'OUTSIDE', 'NONE']);
    expect(header.optionLabels).toEqual({ INSIDE: 'Inside', OUTSIDE: 'Outside', NONE: 'None' });
    const label = buildMask({ schema: csSchema('Label'), obj: EMPTY }).groups.flatMap(g => g.rows).find(r => r.key === 'textInputType')!;
    expect(label.optionLabels).toEqual({ SINGLE_LINE: 'Single line', MULTILINE: 'Multiline', RICH: 'Rich' });
    expect(m.missingLabels).toBe(false);
  });

  it('without it: a tidy form of the accessor, General for the misc category, and the gap is reported', () => {
    const m = buildMask({ schema: csSchema('InputView', { labels: false }), obj: EMPTY });
    const rows = m.groups.flatMap(g => g.rows);
    expect(rows.find(r => r.key === 'columnsLargeScreen')).toMatchObject({ label: 'Columns large screen', labelKnown: false });
    const header = rows.find(r => r.key === 'headerStyle')!;
    expect(header.optionLabels).toEqual({ INSIDE: 'Inside', OUTSIDE: 'Outside', NONE: 'None' });
    expect(m.missingLabels).toBe(true);
    // Same rows as with the bundle.
    const withLabels = buildMask({ schema: csSchema('InputView'), obj: EMPTY }).groups.flatMap(g => g.rows);
    expect(rows.map(r => r.key).sort()).toEqual(withLabels.map(r => r.key).sort());
  });
});

describe('groups, values and conditions', () => {
  it('nothing folds: every Advanced row is in its group, whatever its state', () => {
    const layout = buildMask({ schema: csSchema('InputView'), obj: EMPTY }).groups.find(g => g.title === 'Layout')!;
    expect(layout.rows.map(r => r.key)).toContain('headerStyle');
    expect(Object.keys(layout)).not.toContain('more');
  });

  it('kinds: rich description, enum, number, boolean, code, colour and image keep their own editors', () => {
    const rows = (type: string) => buildMask({ schema: csSchema(type), obj: EMPTY }).groups.flatMap(g => g.rows);
    const iv = rows('InputView');
    expect(iv.find(r => r.key === 'description')).toMatchObject({ kind: 'rich', wide: true, model: { editability: { ok: true } } });
    expect(iv.find(r => r.key === 'columnsLargeScreen')).toMatchObject({ kind: 'number', wide: false, model: { integer: true, editability: { ok: true } } });
    expect(iv.find(r => r.key === 'headerColor')).toMatchObject({ special: 'color', wide: false, model: { editability: { ok: false } } });
    // Layout placement is changed in Blueprint.
    expect(iv.find(r => r.key === 'container')!.model.editability.ok).toBe(false);
    const bi = rows('ButtonInput');
    expect(bi.find(r => r.key === 'expression')).toMatchObject({ kind: 'code', wide: true, model: { editability: { ok: true } } });
    expect(bi.find(r => r.key === 'image')).toMatchObject({ special: 'image' });
    expect(bi.find(r => r.key === 'requireDismissal')).toMatchObject({ kind: 'boolean', model: { editability: { ok: true } } });
    expect(bi.find(r => r.key === 'buttonType')).toMatchObject({ kind: 'enum', model: { options: ['ACTION', 'EXPRESSION', 'ADD'] } });
    // Access lists read as readAccessors …: held by the read, so editable when the read holds them.
    expect(bi.find(r => r.key === 'readAccessors')!.model.editability.ok).toBe(false);
    const held = buildMask({ schema: csSchema('ButtonInput'), obj: { props: {}, references: { readAccessors: [] } } }).groups.flatMap(g => g.rows);
    expect(held.find(r => r.key === 'readAccessors')!.model.editability.ok).toBe(true);
  });

  it('an enum without its constants is read-only', () => {
    const schema = { ...csSchema('InputView'), enums: {} };
    const header = buildMask({ schema, obj: EMPTY }).groups.flatMap(g => g.rows).find(r => r.key === 'headerStyle')!;
    expect(header.model.editability).toMatchObject({ ok: false });
  });

  it('a deprecated field shows only while it holds a value; a secret one never shows its value', () => {
    const schema = csSchema('ButtonInput');
    const f = schema.fields.find(x => x.name === 'enableHint')!;
    f.deprecatedFeature = true;
    const keys = (obj: ReadShape) => buildMask({ schema, obj }).groups.flatMap(g => g.rows).map(r => r.key);
    expect(keys(EMPTY)).not.toContain('enableHint');
    expect(keys({ props: { enableHint: text('Old hint') }, references: {} })).toContain('enableHint');
    f.deprecatedFeature = undefined;
    f.secret = true;
    const row = buildMask({ schema, obj: { props: { enableHint: text('pw') }, references: {} } }).groups.flatMap(g => g.rows).find(r => r.key === 'enableHint')!;
    expect(row.model).toMatchObject({ secret: true, editability: { ok: false } });
    expect(rowHay(row, 'pw')).not.toContain('pw');
  });

  it('enum and boolean conditions hide and disable rows for the current values', () => {
    const schema = csSchema('ButtonInput');
    const type = schema.fields.find(x => x.name === 'buttonType')!;
    type.enumConditionals = [
      { properties: ['actionObject'], show: ['ACTION'], hide: [], defaultShown: false, enable: [], disable: [], defaultEnabled: true },
      { properties: ['expression'], show: ['EXPRESSION'], hide: [], defaultShown: false, enable: [], disable: [], defaultEnabled: true },
      { properties: ['showConfigurationDialog'], show: [], hide: ['ADD'], defaultShown: true, enable: [], disable: [], defaultEnabled: true },
    ];
    schema.fields.find(x => x.name === 'showConfigurationDialog')!.booleanTrigger = { hideWhenTrue: [], hideWhenFalse: [], disableWhenTrue: [], disableWhenFalse: ['warningMessage'] };
    const rows = (props: ReadShape['props'], marked?: (k: string) => boolean) => buildMask({ schema, obj: { props, references: {} }, ...(marked ? { marked } : {}) }).groups.flatMap(g => g.rows);
    const action = rows({ buttonType: text('ACTION'), showConfigurationDialog: { kind: 'boolean', text: 'true', bool: true } });
    expect(action.map(r => r.key)).toContain('actionObject');
    expect(action.map(r => r.key)).not.toContain('expression');
    expect(action.find(r => r.key === 'warningMessage')!.model.editability.ok).toBe(true);
    const add = rows({ buttonType: text('ADD'), showConfigurationDialog: { kind: 'boolean', text: 'false', bool: false } });
    expect(add.map(r => r.key)).not.toContain('showConfigurationDialog');
    expect(add.map(r => r.key)).not.toContain('actionObject');
    expect(add.find(r => r.key === 'warningMessage')!.model.editability).toMatchObject({ ok: false, text: 'Not used while Show configuration dialog is off' });
    // A hidden row with an unsaved change stays.
    expect(rows({ buttonType: text('ADD') }, k => k === 'expression').map(r => r.key)).toContain('expression');
    // The unsaved value decides, not the stored one.
    const unsaved = buildMask({ schema, obj: { props: { buttonType: text('ACTION') }, references: {} }, current: (k, kind) => (k === 'buttonType' ? 'EXPRESSION' : kind === 'boolean' ? 'true' : '') });
    expect(unsaved.groups.flatMap(g => g.rows).map(r => r.key)).toContain('expression');
    // A row the values hide is still the mask's: no block elsewhere repeats it
    // (an Init expression on an Expression button stays out of sight, as in Studio).
    const hiddenCovered = buildMask({ schema, obj: { props: { buttonType: text('ADD') }, references: {} } });
    expect(hiddenCovered.groups.flatMap(g => g.rows).map(r => r.key)).not.toContain('expression');
    expect(hiddenCovered.covered.has('expression')).toBe(true);
    expect(hiddenCovered.covered.has('fullPath')).toBe(false);
  });

  it('the read-only group is last, titled plainly, and holds Audit and Linked to', () => {
    const m = buildMask({ schema: csSchema('InputView'), obj: EMPTY });
    const last = m.groups[m.groups.length - 1];
    expect(last).toMatchObject({ title: READ_ONLY_GROUP, readOnly: true });
    expect(last.rows.map(r => r.key)).toEqual(['linkedTo', 'lastModifiedBy', 'lastModifiedDate', 'createdBy', 'createdTime']);
  });

  it('custom properties take their place by sortIndex in their category', () => {
    const rows = buildMask({ schema: csSchema('CeAsset'), obj: EMPTY }).groups.find(g => g.title === 'General')!.rows;
    expect(rows.filter(r => r.custom).length).toBeGreaterThan(30);
    expect(rows[0].key).toBe('description');
  });
});

describe('find', () => {
  it('matches label, technical name, category and value, every word', () => {
    const row = buildMask({ schema: csSchema('InputView'), obj: EMPTY }).groups.flatMap(g => g.rows).find(r => r.key === 'headerStyle')!;
    const hay = rowHay(row, 'Outside');
    expect(rowMatches(hay, 'header')).toBe(true);
    expect(rowMatches(hay, 'headerstyle')).toBe(true);
    expect(rowMatches(hay, 'layout outside')).toBe(true);
    expect(rowMatches(hay, 'layout inside')).toBe(false);
    expect(rowMatches(hay, '  ')).toBe(true);
  });
});
