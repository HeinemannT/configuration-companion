// @vitest-environment happy-dom
/**
 * The inspector beside Atlas's views: one anatomy (header, a row of actions,
 * sections with counts, rows) for a type, a reference, a pair and a route;
 * "Used in" grouped by the type holding the code, with the lines that read
 * the property; and the filter in the bar with its counts.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mountAtlasView, REFS_FOLD, type AtlasActions, type AtlasState } from '../atlas-view';
import { findRoutes, type AtlasEdge, type AtlasModel } from '../../lib/atlas/model';
import { DEFAULT_FILTER } from '../../lib/atlas/filter';
import type { UsageHit } from '../../lib/atlas/usage';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} };
  // happy-dom has no Option constructor; the Route view's pickers use it.
  (globalThis as unknown as { Option: unknown }).Option = function Option(text: string, value: string) { const o = document.createElement('option'); o.textContent = text; o.value = value; return o; };
});

const FOCUS = 'CeAssuranceActivity';
function bigModel(): AtlasModel {
  const edges: AtlasEdge[] = [];
  const types: AtlasModel['types'] = { [FOCUS]: { cls: FOCUS, name: 'Enterprise assurance activity', count: 40, seen: 40 } };
  for (let i = 0; i < 30; i++) {
    const other = `CeOther${String(i).padStart(2, '0')}`;
    types[other] = { cls: other, name: `Other type ${i}`, count: 10, seen: 10 };
    edges.push({ from: FOCUS, prop: `ref_${String(i).padStart(2, '0')}`, label: `Reference ${i}`, multi: true, to: [other], declared: true, filled: 30 - i });
    edges.push({ from: other, prop: `back_${i}`, label: `Back ${i}`, multi: false, to: [FOCUS], declared: true, filled: 1 });
  }
  types.User = { cls: 'User', name: 'User', count: 25, seen: 25 };
  edges.push({ from: 'CeOther00', prop: 'responsible', label: 'Responsible', multi: false, to: ['User'], declared: true, filled: 4, builtIn: true });
  return { types, edges, reverses: [], sample: 2000, unread: [] };
}

function state(over: Partial<AtlasState> = {}): AtlasState {
  return {
    view: 'all', server: 'bmp.example/Steadfast', model: bigModel(), fetchedAt: Date.now(), readMs: 6200, reading: false, readSince: null, progress: null,
    error: null, notice: null, cell: null, focus: null, prop: null, picked: null, ref: null, filter: { ...DEFAULT_FILTER },
    route: { from: null, to: null, routes: [], key: null, scope: 'all', tab: 'rows', rows: null, rowsFor: null, total: 0, loading: false, since: null, error: null, start: 'this.object' },
    home: null, usage: null, copy: null, copyPending: false, query: '', matches: [], ...over,
  };
}

const spies = () => {
  const fns: Record<string, ReturnType<typeof vi.fn>> = {};
  const actions = new Proxy({}, { get: (_t, k: string) => (fns[k] ??= vi.fn()) }) as unknown as AtlasActions;
  return { actions, fns };
};

function mount(over: Partial<AtlasState> = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const { actions, fns } = spies();
  const view = mountAtlasView(host, actions);
  view.render(state(over));
  const insp = host.querySelector<HTMLElement>('.at-insp')!;
  return { host, view, insp, fns };
}

const texts = (root: ParentNode, sel: string) => [...root.querySelectorAll(sel)].map(e => e.textContent);

describe('Atlas inspector, type view', () => {
  it('has a header, one row of actions and the references out and in, folded after eight with "n more"', () => {
    const { insp, fns } = mount({ picked: FOCUS });
    const head = insp.querySelector('.at-ih')!;
    expect(head.querySelector('.at-ih-lead svg')).not.toBeNull();
    // The name the grid uses; the class on the mono line under it.
    expect(head.querySelector('.at-ih-t')!.textContent).toBe('CE Assurance Activity');
    expect(head.querySelector('.at-ih-ct')!.textContent).toBe('40');
    expect(head.querySelector('.at-ih-ct')!.getAttribute('aria-label')).toBe('40 objects');
    expect(head.querySelector('.at-ih-sub')!.textContent).toBe('CeAssuranceActivity · Enterprise object');
    expect(texts(insp, '.at-acts button')).toEqual(['Route from here', 'Show only this type']);
    expect(insp.querySelector('.at-acts button')!.classList.contains('primary')).toBe(true);
    expect(texts(insp, '.at-sec-h')).toEqual(['References out30', 'References in30']);
    const out = insp.querySelectorAll('.at-sec')[0];
    expect(out.querySelectorAll('.at-rr')).toHaveLength(REFS_FOLD);
    // The most filled first: its ratio on the right with a small bar beside it, the unit on hover.
    const first = out.querySelector('.at-rr')!;
    expect(first.querySelector('.at-rr-p')!.textContent).toBe('Reference 0');
    expect(first.querySelector('.at-chip-n')!.textContent).toBe('Other type 0');
    const meter = first.querySelector<HTMLElement>('.at-rr-l .at-fm')!;
    expect(meter.querySelector('.at-fm-n')!.textContent).toBe('30 / 40');
    expect(meter.querySelector('.at-bar')).not.toBeNull();
    expect(meter.title).toBe('Filled on 30 of 40 objects');
    expect(out.querySelector('.at-more')!.textContent).toBe('22 more');
    (first as HTMLButtonElement).click();
    expect(fns.openRef).toHaveBeenCalledWith(FOCUS, 'ref_00');
    insp.querySelector<HTMLButtonElement>('.at-ih-x')!.click();
    expect(fns.closeInspector).toHaveBeenCalledOnce();
    insp.querySelectorAll<HTMLButtonElement>('.at-acts button')[0].click();
    expect(fns.routeBetween).toHaveBeenCalledWith(FOCUS, null);
    insp.querySelectorAll<HTMLButtonElement>('.at-acts button')[1].click();
    expect(fns.pickType).toHaveBeenCalledWith(FOCUS);
  });

  it('the muted line under the title runs on under the count and close, not only in the title\'s column', () => {
    const { insp } = mount({ picked: FOCUS });
    const head = insp.querySelector('.at-ih')!;
    const sub = head.querySelector('.at-ih-sub')!;
    expect(sub.parentElement).toBe(head);
    expect(head.querySelector('.at-ih-main .at-ih-sub')).toBeNull();
    const css = readFileSync(join(__dirname, '..', 'atlas.css'), 'utf8');
    expect(/\.at-ih \{[^}]*display: grid/.test(css)).toBe(true);
    expect(/\.at-ih-sub \{[^}]*grid-column: 3 \/ -1/.test(css)).toBe(true);
  });

  it('a long list gets a filter field that keeps its focus while it narrows both lists', () => {
    const { insp } = mount({ picked: FOCUS });
    const input = insp.querySelector<HTMLInputElement>('.at-iq')!;
    input.focus();
    input.value = 'reference 29';
    input.dispatchEvent(new Event('input'));
    expect(insp.querySelector('.at-iq')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(texts(insp, '.at-sec-h')).toEqual(['References out1', 'References in0']);
    expect(texts(insp, '.at-none')).toEqual(['None']);
  });

  it('in One type view the type is already in the middle: only Route', () => {
    const { insp } = mount({ view: 'type', focus: FOCUS });
    expect(texts(insp, '.at-acts button')).toEqual(['Route from here']);
  });
});

describe('Atlas inspector, reference view', () => {
  it('says from which type to which, its settings, how full it is, and offers Route and List objects; Back goes to the type', () => {
    const { insp, fns } = mount({ view: 'type', focus: FOCUS, prop: 'ref_00' });
    const head = insp.querySelector('.at-ih')!;
    expect(head.querySelector('.at-ih-t')!.textContent).toBe('Reference 0');
    expect(head.querySelector('.at-ih-sub')!.textContent).toBe('ref_00');
    expect(texts(insp, '.at-trail .at-chip-n')).toEqual(['CE Assurance Activity', 'Other type 0']);
    expect(texts(insp, '.at-badge')).toEqual(['Configured', 'Multiselect']);
    expect(texts(insp, '.at-fig')).toEqual(['30Filled', '10Empty', '40Objects']);
    expect(texts(insp, '.at-acts button')).toEqual(['Route', 'List objects']);
    // The figures say their unit on hover.
    expect([...insp.querySelectorAll<HTMLElement>('.at-fig')].map(f => f.title)).toEqual(['30 objects hold something in it', '10 objects hold nothing in it', '40 objects of CE Assurance Activity']);
    insp.querySelectorAll<HTMLButtonElement>('.at-acts button')[1].click();
    expect(fns.showObjects).toHaveBeenCalledWith(FOCUS, 'ref_00', 'CeOther00');
    insp.querySelectorAll<HTMLButtonElement>('.at-trail .at-chip-b')[1].click();
    expect(fns.inspectType).toHaveBeenCalledWith('CeOther00');
    insp.querySelector<HTMLButtonElement>('.at-ih-back')!.click();
    expect(fns.pickProp).toHaveBeenCalledWith(FOCUS, null);
  });

  it('a reference opened from a list goes back to the list; a built-in one says so', () => {
    const { insp, fns } = mount({ picked: 'CeOther00', ref: { cls: 'CeOther00', prop: 'responsible' } });
    expect(insp.querySelector('.at-ih .at-kind.bi')).not.toBeNull();
    expect(texts(insp, '.at-badge')[0]).toBe('Built-in');
    insp.querySelector<HTMLButtonElement>('.at-ih-back')!.click();
    expect(fns.closeRef).toHaveBeenCalledOnce();
  });
});

const hit = (rid: string, type: string, name: string, codeProp: string, lines: number[]): UsageHit =>
  ({ rid, type, name, businessId: `id_${rid}`, where: 'Top › Parent', codeProp, lines: lines.map(n => ({ n, text: `_x${n}.ref_00` })), uses: lines.length });

describe('Atlas inspector, Used in', () => {
  const usage = (hits: UsageHit[]) => ({ state: 'ready' as const, byProp: { ref_00: hits }, objects: 900, underOrgs: 0, at: Date.now() });
  const hits = [
    hit('1', 'ActionButton', 'Approve', 'expression', [2, 4, 9, 12, 30]),
    hit('2', 'ActionButton', 'Reject', 'showExpression', [7]),
    hit('3', 'ExtendedTable', 'Controls', 'expression', [1]),
  ];

  it('sums the uses, groups them by the type holding the code, and shows the lines of each object', () => {
    const { insp } = mount({ view: 'type', focus: FOCUS, prop: 'ref_00', usage: usage(hits) });
    expect(insp.querySelector('.at-use-sum')!.textContent).toBe('7 uses in 3 objects');
    expect(texts(insp, '.at-ug .at-ug-n')).toEqual(['Action button', 'Extended table']);
    expect(texts(insp, '.at-ug .at-ug-ct')).toEqual(['2', '1']);
    // The group names the property most of its objects hold the code in; a row names it only when it differs.
    expect(texts(insp, '.at-ug .at-ug-p')).toEqual(['expression', 'expression']);
    const first = insp.querySelector('.at-uh')!;
    expect(first.querySelector('.at-uo-n')!.textContent).toBe('Approve');
    expect(first.querySelector('.at-uo-p')).toBeNull();
    expect(texts(insp, '.at-uo-p')).toEqual(['showExpression']);
    expect(texts(first, '.at-ul-n')).toEqual(['2', '4', '9']);
    expect(first.querySelector('.at-ul-t')!.textContent).toBe('_x2.ref_00');
    expect(first.querySelector('.at-ul-more')!.textContent).toBe('2 more lines');
    // Few objects: no filter field.
    expect(insp.querySelector('.at-ugs')!.parentElement!.querySelector('.at-iq')).toBeNull();
  });

  it('opens the code at the line clicked, and keeps that row marked', () => {
    const { view, insp, fns } = mount({ view: 'type', focus: FOCUS, prop: 'ref_00', usage: usage(hits) });
    const line = insp.querySelectorAll<HTMLButtonElement>('.at-uh .at-ul')[1];
    line.click();
    expect(fns.openHit).toHaveBeenCalledWith(hits[0], 4);
    expect(line.classList.contains('on')).toBe(true);
    view.render(state({ view: 'type', focus: FOCUS, prop: 'ref_00', usage: usage(hits) }));
    expect(texts(insp, '.at-ul.on .at-ul-n')).toEqual(['4']);
    expect(insp.querySelectorAll('.at-uo.on')).toHaveLength(1);
    // The object's name opens its first line.
    insp.querySelectorAll<HTMLButtonElement>('.at-uo')[2].click();
    expect(fns.openHit).toHaveBeenLastCalledWith(hits[2], 1);
  });

  it('a group closed stays closed when drawn again', () => {
    const { view, insp } = mount({ view: 'type', focus: FOCUS, prop: 'ref_00', usage: usage(hits) });
    const group = insp.querySelector<HTMLButtonElement>('.at-ug')!;
    expect(group.getAttribute('aria-expanded')).toBe('true');
    group.click();
    expect(insp.querySelector('.at-ug')!.getAttribute('aria-expanded')).toBe('false');
    expect(texts(insp, '.at-uo-n')).toEqual(['Controls']);
    view.render(state({ view: 'type', focus: FOCUS, prop: 'ref_00', usage: usage(hits) }));
    expect(texts(insp, '.at-uo-n')).toEqual(['Controls']);
    insp.querySelector<HTMLButtonElement>('.at-ug')!.click();
  });

  it('many objects get a filter field; no use says so', () => {
    const many = Array.from({ length: 9 }, (_, i) => hit(String(i), 'ActionButton', `Button ${i}`, 'expression', [i + 1]));
    const { insp } = mount({ view: 'type', focus: FOCUS, prop: 'ref_00', usage: usage(many) });
    const input = insp.querySelector<HTMLInputElement>('.at-sec .at-iq')!;
    input.value = 'id_3';
    input.dispatchEvent(new Event('input'));
    expect(insp.querySelector('.at-use-sum')!.textContent).toBe('1 use in 1 object of 9');
    expect(texts(insp, '.at-uo-n')).toEqual(['Button 3']);
    const empty = mount({ view: 'type', focus: FOCUS, prop: 'ref_01', usage: usage(hits) });
    expect(texts(empty.insp, '.at-none')).toContain('Not used in code');
  });
});

describe('Atlas inspector, pair and route', () => {
  it('a pair has the same anatomy: header, actions, references out and in', () => {
    const { insp, fns } = mount({ cell: { from: FOCUS, to: 'CeOther00' } });
    expect(insp.querySelector('.at-ih .at-ih-ct')!.textContent).toBe('2 references');
    expect(texts(insp, '.at-acts button')).toEqual(['One type', 'Route']);
    expect(texts(insp, '.at-sec-h')).toEqual(['References out1', 'References in1']);
    expect(insp.querySelectorAll('.at-sec')[1].querySelector('.at-rr-p')!.textContent).toBe('Back 0');
    insp.querySelectorAll<HTMLButtonElement>('.at-acts button')[0].click();
    expect(fns.pickType).toHaveBeenCalledWith(FOCUS);
  });

  it('a route lists its ways in sections: direct first, then per type passed', () => {
    const model = bigModel();
    const routes = findRoutes(model, 'CeOther00', 'User');
    const { insp } = mount({ view: 'route', route: { ...state().route, from: 'CeOther00', to: 'User', routes } });
    expect(insp.querySelector('.at-ih .at-ih-ct')!.textContent).toBe(String(routes.length));
    expect(texts(insp, '.at-sec-h')[0]).toBe('Direct1');
    expect(insp.querySelector('.at-rt.on')).not.toBeNull();
  });

  it('"Route from here" lists the types the start reaches with their routes; one click picks the end', () => {
    const { host, insp, view, fns } = mount({ picked: FOCUS });
    // The button pressed keeps the focus until the inspector is drawn again.
    const pressed = [...insp.querySelectorAll<HTMLButtonElement>('.at-acts button')].find(b => b.textContent === 'Route from here')!;
    pressed.focus();
    view.render(state({ view: 'route', route: { ...state().route, from: FOCUS, to: null } }));
    const from = host.querySelector<HTMLSelectElement>('select[aria-label="From"]')!;
    expect(from.value).toBe(FOCUS);
    expect(host.querySelector('.at-reach-h')!.textContent).toBe('Routes from CE Assurance Activity');
    const items = [...host.querySelectorAll<HTMLButtonElement>('.at-reach-b')];
    // 30 types and User (two steps, through Other type 0).
    expect(items).toHaveLength(31);
    const user = findRoutes(bigModel(), FOCUS, 'User').length;
    expect(items.find(b => b.querySelector('.at-reach-n')!.textContent === 'User')!.querySelector('.at-reach-c')!.textContent).toBe(`${user} routes`);
    // The most routes first, then by name.
    expect(items[0].querySelector('.at-reach-n')!.textContent).toBe('Other type 0');
    expect(items[0].querySelector('.at-reach-c')!.textContent).toBe('2 routes');
    expect(host.textContent).not.toContain('Pick two types');
    expect(document.activeElement).toBe(items[0]);
    items[0].click();
    expect(fns.routeBetween).toHaveBeenCalledWith(FOCUS, 'CeOther00');
    // The inspector sums up the start type; it does not repeat the canvas's question.
    expect(insp.querySelector('.at-ih-t')!.textContent).toBe('CE Assurance Activity');
    expect(insp.querySelector('.at-acts')).toBeNull();
    expect(insp.textContent).not.toMatch(/Pick the type/);
  });
});

describe('Atlas filter in the bar', () => {
  it('is "Filter" with the number of filters on, and offers the kinds of type and of reference with counts that add up', () => {
    const { host, fns } = mount();
    const b = host.querySelector<HTMLButtonElement>('.at-fbtn')!;
    expect(b.querySelector('.at-fbtn-t')!.textContent).toBe('Filter');
    expect(b.querySelector<HTMLElement>('.at-fbtn-n')!.hidden).toBe(true);
    b.click();
    const panel = host.querySelector<HTMLElement>('.at-fpanel')!;
    expect(panel.hidden).toBe(false);
    expect(texts(panel, '.at-fgrp-h')).toEqual(['Types', 'References']);
    // "Both kinds", not "All types" (the name of a view).
    expect(texts(panel, '.at-fopt')).toEqual(['Both kinds32', 'Enterprise objects31', 'Built-in objects0', 'Both kinds61', 'Configured60', 'Built-in1']);
    // 31 + 0 is not 32: the one missing is named.
    expect(panel.querySelector('.at-facross')!.textContent).toBe('User: its only references are to or from the other kind, so it shows under both kinds only.');
    expect(panel.querySelector('.at-fsw')!.textContent).toBe('Types without references0');
    expect(panel.textContent).not.toMatch(/connection/i);
    const enterprise = panel.querySelectorAll<HTMLInputElement>('input[name="at-ftypes"]')[1];
    enterprise.checked = true;
    enterprise.dispatchEvent(new Event('change'));
    expect(fns.setFilter).toHaveBeenCalledWith({ types: 'enterprise', refs: 'both', unconnected: false });
    panel.querySelector<HTMLButtonElement>('.ui-sw')!.click();
    expect(fns.setFilter).toHaveBeenLastCalledWith({ types: 'both', refs: 'both', unconnected: true });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(panel.hidden).toBe(true);
  });

  it('applies to the views: Enterprise objects only leave the built-in types out of the grid', () => {
    const { host } = mount({ filter: { types: 'enterprise', refs: 'both', unconnected: false } });
    const rows = texts(host, '.at-row-hn');
    expect(rows).not.toContain('User');
    expect(rows).toHaveLength(31);
    expect(host.querySelector('.at-fbtn')!.classList.contains('set')).toBe(true);
    expect(host.querySelector('.at-fbtn-n')!.textContent).toBe('1');
    expect(host.querySelector<HTMLElement>('.at-fbtn')!.title).toBe('1 filter on: Enterprise objects');
  });
});
