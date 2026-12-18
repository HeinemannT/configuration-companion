/**
 * What Atlas shows: by default every type with a connection; by kind of type
 * and kind of reference; the counts next to the options; the choice kept per
 * server. And "Used in": the lines that read a property, grouped and counted.
 */
import { describe, expect, it } from 'vitest';
import {
  cleanFilter, DEFAULT_FILTER, filterCounts, filterModel, FILTER_KEY, FILTER_STORE_KEY, hasBothRefKinds, isDefaultFilter, loadFilter, readFilter, saveFilter, shownModel, writeFilter,
} from '../filter';
import type { AtlasEdge, AtlasModel } from '../model';
import { allTypes } from '../model';
import { addUsage, filterHits, groupHits, linesReading, usageSummary, USAGE_LINE_CHARS, USAGE_LINES_KEPT } from '../usage';
import type { IndexedObject } from '../../code-index-store';
import { storedKeyFor } from '../../local-data';

const edge = (from: string, prop: string, to: string[], builtIn = false): AtlasEdge => ({ from, prop, label: prop, multi: false, to, declared: true, ...(builtIn ? { builtIn: true } : {}) });

/** Two enterprise types and three built-in ones; CeLonely and Incident have no connection. */
function model(): AtlasModel {
  const t = (cls: string) => ({ cls, name: '', count: 3, seen: 3 });
  return {
    types: Object.fromEntries(['CeRisk', 'CeControl', 'CeLonely', 'Indicator', 'User', 'Incident'].map(c => [c, t(c)])),
    edges: [
      edge('CeRisk', 'controls', ['CeControl']),
      edge('CeRisk', 'risk_owner', ['User']),
      edge('Indicator', 'responsible', ['User'], true),
      edge('CeLonely', 'nothing_yet', []),
    ],
    reverses: [], sample: 2000, unread: [],
  };
}
const names = (m: AtlasModel) => allTypes(m).map(t => t.cls).sort();

describe('Atlas filter', () => {
  it('by default shows every type with a connection, of both kinds', () => {
    const m = filterModel(model(), DEFAULT_FILTER);
    expect(names(m)).toEqual(['CeControl', 'CeRisk', 'Indicator', 'User']);
    expect(m.edges.map(e => e.prop)).toEqual(['controls', 'risk_owner', 'responsible']);
  });

  it('shows the types without a connection when asked', () => {
    const m = filterModel(model(), { ...DEFAULT_FILTER, unconnected: true });
    expect(names(m)).toEqual(['CeControl', 'CeLonely', 'CeRisk', 'Incident', 'Indicator', 'User']);
    // The reference without a known target stays on its type.
    expect(m.edges.map(e => e.prop)).toContain('nothing_yet');
  });

  it('Enterprise objects only: references to built-in types go, and a type left without a connection with them', () => {
    const m = filterModel(model(), { ...DEFAULT_FILTER, types: 'enterprise' });
    expect(names(m)).toEqual(['CeControl', 'CeRisk']);
    expect(m.edges.map(e => e.prop)).toEqual(['controls']);
    expect(names(filterModel(model(), { ...DEFAULT_FILTER, types: 'builtin' }))).toEqual(['Indicator', 'User']);
  });

  it('by kind of reference: configured or built-in', () => {
    expect(filterModel(model(), { ...DEFAULT_FILTER, refs: 'builtin' }).edges.map(e => e.prop)).toEqual(['responsible']);
    expect(names(filterModel(model(), { ...DEFAULT_FILTER, refs: 'configured' }))).toEqual(['CeControl', 'CeRisk', 'User']);
    expect(hasBothRefKinds(model())).toBe(true);
    expect(hasBothRefKinds({ ...model(), edges: model().edges.filter(e => !e.builtIn) })).toBe(false);
  });

  it('counts what each option would show, under the other choices', () => {
    const c = filterCounts(model(), DEFAULT_FILTER);
    expect(c.types).toEqual({ both: 4, enterprise: 2, builtin: 2 });
    expect(c.refs).toEqual({ both: 3, configured: 2, builtin: 1 });
    expect(c.unconnected).toBe(2);
    expect(filterCounts(model(), { ...DEFAULT_FILTER, types: 'enterprise' }).unconnected).toBe(1);
  });

  it('keeps the choice per server and reads anything unknown as the default', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    expect(loadFilter(storage, 'p1@a')).toEqual(DEFAULT_FILTER);
    saveFilter(storage, 'p1@a', { types: 'enterprise', refs: 'builtin', unconnected: true });
    saveFilter(storage, 'p1@b', { types: 'builtin', refs: 'both', unconnected: false });
    expect(loadFilter(storage, 'p1@a')).toEqual({ types: 'enterprise', refs: 'builtin', unconnected: true });
    expect(loadFilter(storage, 'p1@b').types).toBe('builtin');
    store.set(FILTER_KEY, '{broken');
    expect(loadFilter(storage, 'p1@a')).toEqual(DEFAULT_FILTER);
    saveFilter(storage, 'p1@a', { types: 'builtin', refs: 'both', unconnected: false });
    expect(loadFilter(storage, 'p1@a').types).toBe('builtin');
    expect(loadFilter(null, 'p1@a')).toEqual(DEFAULT_FILTER);
    expect(cleanFilter({ types: 'everything', refs: 3, unconnected: 'yes' })).toEqual(DEFAULT_FILTER);
    expect(isDefaultFilter(cleanFilter(undefined))).toBe(true);
  });

  it('gives the same shown model while the model and the choice stay', () => {
    const m = model();
    expect(shownModel(m, DEFAULT_FILTER)).toBe(shownModel(m, { ...DEFAULT_FILTER }));
    expect(shownModel(m, { ...DEFAULT_FILTER, types: 'builtin' })).not.toBe(shownModel(m, DEFAULT_FILTER));
  });
});

const obj = (rid: string, type: string, name: string, code: Record<string, string>): IndexedObject =>
  ({ env: 'e', rid, type, name, businessId: `id_${rid}`, where: 'Top › Parent', stamp: '', len: 0, code, refs: [] });

describe('Atlas "Used in": lines', () => {
  it('finds the lines that read each property, numbered from 1, trimmed and cut', () => {
    const code = ['_a := this.object', '   _b := _a.controls.first()', '_c := rref(controls)', '_d := _a.controls_extra', `_e := _a.controls + "${'x'.repeat(300)}"`].join('\n');
    const r = linesReading(code, ['controls']).get('controls')!;
    expect(r.uses).toBe(3);
    expect(r.lines.map(l => l.n)).toEqual([2, 3, 5]);
    expect(r.lines[0].text).toBe('_b := _a.controls.first()');
    expect(r.lines[2].text.length).toBe(USAGE_LINE_CHARS);
    expect(r.lines[2].text.endsWith('…')).toBe(true);
    // A read over two lines is found in the whole text only: one use, no line.
    expect(linesReading('rref(\n controls)', ['controls']).get('controls')).toEqual({ lines: [], uses: 1 });
    // Many lines: the first are kept, every one is counted.
    const many = linesReading(Array.from({ length: 50 }, () => '_x.controls').join('\n'), ['controls']).get('controls')!;
    expect(many.lines).toHaveLength(USAGE_LINES_KEPT);
    expect(many.uses).toBe(50);
  });

  it('groups the hits by the type that holds the code and counts uses and objects', () => {
    const byProp = {};
    addUsage(byProp, [
      obj('1', 'ActionButton', 'Approve', { expression: '_a.controls\n_b.controls', showExpression: 'this.object.controls' }),
      obj('2', 'ActionButton', 'Reject', { expression: 'rref(controls)' }),
      obj('3', 'ExtendedTable', 'Controls table', { expression: 'x.controls' }),
      obj('4', 'ExtendedTable', 'Other', { expression: 'x.owner' }),
    ], new Set(['controls']));
    const hits = (byProp as Record<string, ReturnType<typeof filterHits>>).controls;
    expect(usageSummary(hits)).toEqual({ uses: 5, objects: 3 });
    expect(groupHits(hits).map(g => [g.type, g.hits.length, g.uses])).toEqual([['ActionButton', 3, 4], ['ExtendedTable', 1, 1]]);
    expect(hits[0]).toMatchObject({ rid: '1', codeProp: 'expression', uses: 2, lines: [{ n: 1, text: '_a.controls' }, { n: 2, text: '_b.controls' }] });
    // The filter looks at the object, its type (in words too), the property and the lines.
    expect(filterHits(hits, 'reject').map(h => h.rid)).toEqual(['2']);
    expect(filterHits(hits, 'table', t => (t === 'ExtendedTable' ? 'Extended table' : t)).map(h => h.rid)).toEqual(['3']);
    expect(filterHits(hits, 'showexpression').map(h => h.codeProp)).toEqual(['showExpression']);
    expect(filterHits(hits, '_b.controls').map(h => h.rid)).toEqual(['1']);
    expect(filterHits(hits, '  ')).toHaveLength(4);
  });
});

describe('readFilter / writeFilter: extension storage, in the local-data inventory', () => {
  function fakeStore() {
    const data: Record<string, unknown> = {};
    return {
      data,
      get: async (key: string) => (Object.hasOwn(data, key) ? { [key]: structuredClone(data[key]) } : {}),
      set: async (items: Record<string, unknown>) => { Object.assign(data, structuredClone(items)); },
    };
  }
  function fakeLocal(initial: Record<string, string> = {}) {
    const data = { ...initial };
    return {
      data,
      getItem: (k: string) => (Object.hasOwn(data, k) ? data[k] : null),
      setItem: (k: string, v: string) => { data[k] = v; },
      removeItem: (k: string) => { delete data[k]; },
    };
  }

  it('keeps one choice per environment under a registered key with a profile purge rule', async () => {
    const store = fakeStore();
    expect(await readFilter('p1@a', store)).toEqual(DEFAULT_FILTER);
    await writeFilter('p1@a', { types: 'enterprise', refs: 'builtin', unconnected: true }, store);
    await writeFilter('p2@b', { types: 'builtin', refs: 'both', unconnected: false }, store);
    expect(await readFilter('p1@a', store)).toEqual({ types: 'enterprise', refs: 'builtin', unconnected: true });
    expect(Object.keys(store.data[FILTER_STORE_KEY] as object)).toEqual(['p1@a', 'p2@b']);
    const entry = storedKeyFor('local', FILTER_STORE_KEY);
    expect(entry).toMatchObject({ onProfile: 'entries', onReset: 'remove' });
  });

  it('moves a choice left in the page localStorage once, and removes it there', async () => {
    const store = fakeStore();
    const legacy = fakeLocal({ [FILTER_KEY]: JSON.stringify({ 'p1@a': { types: 'builtin' }, 'p1@b': { types: 'enterprise' } }) });
    expect((await readFilter('p1@a', store, legacy)).types).toBe('builtin');
    expect(JSON.parse(legacy.data[FILTER_KEY])).toEqual({ 'p1@b': { types: 'enterprise' } });
    expect((await readFilter('p1@b', store, legacy)).types).toBe('enterprise');
    expect(legacy.data[FILTER_KEY]).toBeUndefined();
    expect(storedKeyFor('extension-page', FILTER_KEY)).toBeDefined();
  });
});
