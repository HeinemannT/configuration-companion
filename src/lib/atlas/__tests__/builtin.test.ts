/**
 * Built-in types and references: which types are asked, which built-in
 * references stay (the plumbing rules), how they join the configured ones in
 * the model, and the read that brings them (one field description per type,
 * the held read shared with the configured references, counts a few classes
 * per script).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILT_IN_TYPES, builtInCandidates, builtInRefs, dropShared, fieldRule, SHARED_MIN } from '../builtin';
import {
  ATLAS_FIELD as F, ATLAS_ROW as R, assembleAtlasModel, atlasCountGroups, buildAtlasCountsEc, heldRequests, parseAtlasCounts, parseAtlasProperties,
} from '../atlas-ec';
import { SCRIPT_LIMITS } from '../../script-kinds';
import type { FieldDescription } from '../../property-schema';
import { typeKind, typeName } from '../model';

const field = (businessId: string, more: Partial<FieldDescription> = {}): FieldDescription =>
  ({ name: businessId, id: businessId, businessId, displayName: `#L#X.${businessId}`, category: '', sortIndex: 0, type: 'BusinessTreeObject', reference: true, ...more });

const isObjectType = (cls: string) => /^Ce[A-Z]/.test(cls) || BUILT_IN_TYPES.includes(cls);

describe('Built-in references: what stays', () => {
  it('leaves out what is not stored, the hierarchy, record keeping and access', () => {
    expect(fieldRule(field('children', { calculated: true }))).toBe('not-stored');
    expect(fieldRule(field('secret', { hidden: true }))).toBe('not-stored');
    for (const p of ['parent', 'model', 'template', 'templateExpression', 'container', 'view', 'card']) expect(fieldRule(field(p)), p).toBe('hierarchy');
    // Ancestor lookups on every scorecard type, and menu or page set-up (Steadfast DEV).
    for (const p of ['indicator', 'topIndicator', 'kpi', 'perspective', 'strategicObjective', 'restrictMenu', 'refresh']) expect(fieldRule(field(p)), p).toBe('hierarchy');
    for (const p of ['createdBy', 'lastModifiedBy', 'ownership', 'readAccessors', 'writeAccessors', 'deleteAccessors']) expect(fieldRule(field(p)), p).toBe('record');
    expect(fieldRule(field('responsible'))).toBeNull();
    expect(fieldRule(field('managers'))).toBeNull();
  });

  it('takes the field\'s allowed types, else its value class when that is an object type, else nothing (seen later)', () => {
    const refs = builtInRefs('Organisation', [
      field('managers', { type: 'List', multiselect: true, collectionType: 'User' }),
      field('responsible', { referenceConstraints: { allowedTypes: ['User', 'Group', 'not a class!'] } }),
      field('statusType', { type: 'StatusType' }),
      field('linkedObject'),
      field('parent'),
      field('vendor_ref', { customField: true }),
      field('name', { reference: undefined }),
      field('managers', { type: 'List', multiselect: true, collectionType: 'User' }),
    ], isObjectType);
    expect(refs).toEqual([
      { cls: 'Organisation', prop: 'managers', multi: true, types: ['User'] },
      { cls: 'Organisation', prop: 'responsible', multi: false, types: ['Group', 'User'] },
      { cls: 'Organisation', prop: 'statusType', multi: false, types: [] },
      { cls: 'Organisation', prop: 'linkedObject', multi: false, types: [] },
    ]);
  });

  it('leaves out a property every type read has (a base type\'s), once enough types were read', () => {
    const on = (cls: string, ...props: string[]) => props.map(prop => ({ cls, prop, multi: false, types: ['User'] }));
    const byType = { Indicator: on('Indicator', 'responsible', 'approver'), Risk: on('Risk', 'responsible', 'approver'), Issue: on('Issue', 'responsible', 'approver'), Organisation: on('Organisation', 'managers', 'approver') };
    expect(SHARED_MIN).toBe(4);
    const r = dropShared(byType, 4);
    expect(r.shared).toEqual(['approver']);
    expect(r.refs.map(x => `${x.cls}.${x.prop}`)).toEqual(['Indicator.responsible', 'Risk.responsible', 'Issue.responsible', 'Organisation.managers']);
    // Too few types to tell a base type's property from a common one.
    expect(dropShared({ Indicator: byType.Indicator, Risk: byType.Risk }, 2).shared).toEqual([]);
  });

  it('asks the business object types the server has and the built-in types configured references point at', () => {
    const concrete = new Set(['Organisation', 'Indicator', 'Incident', 'User', 'CeRiskAssessment', 'ListPropertySetItem']);
    expect(builtInCandidates(concrete, ['CeRiskAssessment', 'ListPropertySetItem', 'Unknown'])).toEqual(['Incident', 'Indicator', 'ListPropertySetItem', 'Organisation', 'User']);
    // Without the catalogue: the list as it is.
    expect(builtInCandidates(null, [])).toEqual([...BUILT_IN_TYPES].sort());
  });
});

describe('Built-in references in the model', () => {
  const link = (cls: string, name: string, label: string) => `com.corporater.bmp.model.model.enterprise.${cls}\u0003${name}\u0003${label}\u0004`;
  const properties = parseAtlasProperties([
    ['risk_owner', 'Risk owner', 'ReferenceMethodConfig', 'false', '[]', '', link('CeRiskAssessment', 'Enterprise risk assessment', 'Risk owner')],
  ].map(r => r.join(F)).join(R) + R);
  const builtIn = [
    { cls: 'Indicator', prop: 'responsible', multi: false, types: ['User'] },
    { cls: 'Indicator', prop: 'statusType', multi: false, types: [] },
    { cls: 'Incident', prop: 'linkedObject', multi: false, types: [] },
  ];

  it('reads the built-in references in the held read of their class, next to the configured ones', () => {
    expect(heldRequests(properties, builtIn)).toEqual([
      { cls: 'CeRiskAssessment', props: ['risk_owner'] },
      { cls: 'Incident', props: ['linkedObject'] },
      { cls: 'Indicator', props: ['responsible', 'statusType'] },
    ]);
  });

  it('marks them built-in, names them, and drops one that only points at configuration', () => {
    const m = assembleAtlasModel(properties,
      { CeRiskAssessment: { risk_owner: ['User'] }, Indicator: { responsible: ['User'], statusType: ['StatusType'] }, Incident: { linkedObject: ['CeRiskAssessment'] } }, [],
      { Indicator: { count: 40, seen: 40, filled: { responsible: 31 } }, Incident: { count: 3, seen: 3, filled: { linkedObject: 2 } }, Problem: { count: 5, seen: 5, filled: {} } },
      { refs: builtIn, names: { Indicator: 'Indicator', Incident: 'Incident', Problem: 'Problem' }, labels: { responsible: 'Responsible', linkedObject: 'Linked object' }, isObjectType });
    expect(m.edges.map(e => `${e.from}.${e.prop}>${e.to.join(',')}${e.builtIn ? ' built-in' : ''}`)).toEqual([
      'CeRiskAssessment.risk_owner>User', 'Incident.linkedObject>CeRiskAssessment built-in', 'Indicator.responsible>User built-in',
    ]);
    expect(m.edges.find(e => e.prop === 'responsible')).toMatchObject({ label: 'Responsible', declared: true, filled: 31 });
    expect(m.types.Indicator).toEqual({ cls: 'Indicator', name: 'Indicator', count: 40, seen: 40 });
    // A type read without a connection keeps its count and name, for "types without connections".
    expect(m.types.Problem).toEqual({ cls: 'Problem', name: 'Problem', count: 5, seen: 5 });
    expect(typeKind('Indicator')).toBe('builtin');
    expect(typeKind('CeRiskAssessment')).toBe('enterprise');
    // An enterprise class BMP gave no name reads like the named ones.
    expect(typeName(m, 'CeIncidentReport')).toBe('CE Incident Report');
  });

  it('adds no references for a built-in type with no objects on this server', () => {
    const refs = [{ cls: 'Audit', prop: 'responsible', multi: false, types: ['User'] }, { cls: 'Indicator', prop: 'responsible', multi: false, types: ['User'] }];
    const m = assembleAtlasModel([], { Audit: { responsible: [] }, Indicator: { responsible: ['User'] } }, [],
      { Audit: { count: 0, seen: 0, filled: {} }, Indicator: { count: 4, seen: 4, filled: { responsible: 2 } } },
      { refs, names: { Audit: 'Audit', Indicator: 'Indicator' }, labels: { responsible: 'Responsible' }, isObjectType });
    expect(m.edges.map(e => `${e.from}.${e.prop}`)).toEqual(['Indicator.responsible']);
    expect(m.types.Audit).toBeUndefined();
  });
});

describe('Counting a few classes per script', () => {
  it('groups the classes so that no script passes the limit of a varying script, and reads the answer', () => {
    const classes = Array.from({ length: 60 }, (_, i) => `CeAVeryLongEnterpriseClassName${i}`);
    const groups = atlasCountGroups(classes);
    expect(groups.length).toBeGreaterThan(1);
    expect(groups.flat().sort()).toEqual([...classes].sort());
    for (const g of groups) {
      const s = buildAtlasCountsEc(g);
      expect(s.length).toBeLessThanOrEqual(SCRIPT_LIMITS.varying);
      for (const c of g) expect(s).toContain(`SELECT ${c})`);
    }
    expect(() => atlasCountGroups(['Ce; delete'])).toThrow();
    expect(parseAtlasCounts(`log line\nUser${F}12${R}Group${F}0${R}Bad${F}NA${R}\n\nDuration : 4ms`)).toEqual({ User: 12, Group: 0 });
  });
});

describe('Reading the built-in types', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('../../handler-registry', () => ({ register: vi.fn() }));
  });

  it('reads the field descriptions of the types the server has, then holds and counts; steps in order', async () => {
    const { readAtlasModel } = await import('../../handlers/atlas');
    const fields: Record<string, FieldDescription[]> = {
      Indicator: [field('responsible', { referenceConstraints: { allowedTypes: ['User'] } }), field('parent'), field('createdBy'), field('statusType', { type: 'StatusType' })],
      Organisation: [field('managers', { type: 'List', multiselect: true, collectionType: 'User' }), field('parent')],
      User: [field('createdBy')],
    };
    const fetchTypeFieldDescriptions = vi.fn(async (type: string) => { if (!fields[type]) throw new Error('No such type'); return fields[type]; });
    const fetchTypeCatalogue = vi.fn(async () => ({ types: Object.fromEntries(['Indicator', 'Organisation', 'User', 'Group', 'CeLonely', 'CeEmpty', 'Identifiable'].map(t => [t, { parents: [], concrete: t !== 'Identifiable' }])), models: {} }));
    const scripts: string[] = [];
    const executeEc = vi.fn(async (code: string) => {
      scripts.push(code);
      if (code.includes('root.property.descendants()')) return { ok: true, log: '' };
      if (code.includes('SELECT Indicator')) return { ok: true, log: `#${F}40${F}40${R}responsible${F}User${F}30${R}statusType${F}StatusType${F}40${R}` };
      if (code.includes('SELECT Organisation')) return { ok: true, log: `#${F}6${F}6${R}managers${F}User${F}5${R}` };
      // The first batch holds a class the server cannot select: each class on its own.
      if (code.includes('SELECT Group)')) return { ok: false, error: 'Unknown class' };
      if (code.includes('SELECT User)') && !code.includes('SELECT CeLonely)')) return { ok: true, log: `User${F}25${R}` };
      if (code.includes('SELECT CeLonely)') && !code.includes('SELECT User)')) return { ok: true, log: `CeLonely${F}4${R}` };
      if (code.includes('SELECT CeEmpty)') && !code.includes('SELECT User)')) return { ok: true, log: `CeEmpty${F}0${R}` };
      return { ok: false, error: 'Unknown class' };
    });
    const steps: string[] = [];
    const model = await readAtlasModel({ executeEc, fetchTypeCatalogue, fetchTypeFieldDescriptions } as never, p => { if (steps.at(-1) !== p.step) steps.push(p.step); });
    expect(steps).toEqual(['properties', 'builtin', 'held', 'counts']);
    // Only the business object types the catalogue has; one request each.
    expect(fetchTypeFieldDescriptions.mock.calls.map(c => c[0]).sort()).toEqual(['Group', 'Indicator', 'Organisation', 'User']);
    expect(model.edges.map(e => `${e.from}.${e.prop}>${e.to.join(',')}`)).toEqual(['Indicator.responsible>User', 'Organisation.managers>User']);
    expect(model.edges.every(e => e.builtIn)).toBe(true);
    expect(model.edges[0]).toMatchObject({ label: 'Responsible', filled: 30 });
    expect(model.types.User).toMatchObject({ name: 'User', count: 25 });
    // An enterprise class with objects and no connection is there for the switch; one without objects is not.
    expect(model.types.CeLonely?.count).toBe(4);
    expect(model.types.CeEmpty).toBeUndefined();
    // Held reads name built-in accessors like configured ones.
    expect(scripts.some(s => s.includes('_x.responsible.whenMissing'))).toBe(true);
  });

  it('without the field descriptions (an older client), reads the configured references only', async () => {
    const { readAtlasModel } = await import('../../handlers/atlas');
    const executeEc = vi.fn(async () => ({ ok: true, log: '' }));
    const steps: string[] = [];
    const model = await readAtlasModel({ executeEc } as never, p => { if (steps.at(-1) !== p.step) steps.push(p.step); });
    expect(steps).toEqual(['properties', 'held']);
    expect(model.edges).toEqual([]);
  });
});
