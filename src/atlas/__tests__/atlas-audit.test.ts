// @vitest-environment happy-dom
/**
 * The findings of the Atlas UX audit (round 21): one name per type, a Route
 * view that holds at 1024 px, counts that add up and carry a unit, one form
 * for "how full", the legend of the grid, the grid's marks for what is open,
 * a narrow page's drawer, and where a line of "Used in" was opened.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LABEL_MIN, mountAtlasView, type AtlasActions, type AtlasState } from '../atlas-view';
import { openedNotice, serverName } from '../atlas-layout';
import { fillWords, findRoutes, pluralTypeName, reachableTypes, type AtlasEdge, type AtlasModel } from '../../lib/atlas/model';
import { activeFilters, DEFAULT_FILTER, filterCounts } from '../../lib/atlas/filter';
import { readUsage } from '../../lib/atlas/usage';
import type { CodeIndexStatus } from '../../lib/messages';
import type { CodeIndexStore, IndexedObject } from '../../lib/code-index-store';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} };
  (globalThis as unknown as { Option: unknown }).Option = function Option(text: string, value: string) { const o = document.createElement('option'); o.textContent = text; o.value = value; return o; };
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const edge = (from: string, prop: string, to: string[], filled = 3, more: Partial<AtlasEdge> = {}): AtlasEdge => ({ from, prop, label: prop, multi: false, to, declared: true, filled, ...more });

/** Steadfast in small: a risk assessment references users and issues; an issue references users; an
 *  edit page and a list item are referenced only by enterprise types and reference nothing. */
function model(): AtlasModel {
  const t = (cls: string, name: string, count: number) => ({ cls, name, count, seen: count });
  return {
    types: {
      CeRiskAssessment: t('CeRiskAssessment', 'Enterprise risk assessment', 43),
      CeIssue: t('CeIssue', 'Enterprise issue', 18),
      User: t('User', 'User', 11),
      EditPage: t('EditPage', 'Edit page', 0),
    },
    edges: [
      edge('CeRiskAssessment', 'accountable_owner', ['User'], 39),
      edge('CeRiskAssessment', 'verifier', ['User'], 12),
      edge('CeRiskAssessment', 'issues', ['CeIssue'], 20),
      edge('CeIssue', 'owner', ['User'], 18),
      edge('CeRiskAssessment', 'page', ['EditPage'], 1),
    ],
    reverses: [], sample: 2000, unread: [],
  };
}

function state(over: Partial<AtlasState> = {}): AtlasState {
  return {
    view: 'all', server: 'dev.example/Steadfast-DEV', model: model(), fetchedAt: new Date(2026, 11, 17, 14, 35).getTime(), readMs: 30_000, reading: false, readSince: null, progress: null,
    error: null, notice: null, cell: null, focus: null, prop: null, picked: null, ref: null, filter: { ...DEFAULT_FILTER },
    route: { from: null, to: null, routes: [], key: null, scope: 'all', tab: 'rows', rows: null, rowsFor: null, total: 0, loading: false, since: null, error: null, start: 'this.object' },
    home: null, usage: null, copy: null, copyPending: false, query: '', matches: [], ...over,
  };
}

function mount(over: Partial<AtlasState> = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const fns: Record<string, ReturnType<typeof vi.fn>> = {};
  const actions = new Proxy({}, { get: (_t, k: string) => (fns[k] ??= vi.fn()) }) as unknown as AtlasActions;
  const view = mountAtlasView(host, actions);
  view.render(state(over));
  return { host, view, fns, insp: host.querySelector<HTMLElement>('.at-insp')! };
}

const css = () => readFileSync(join(__dirname, '..', 'atlas.css'), 'utf8');
const texts = (root: ParentNode, sel: string) => [...root.querySelectorAll(sel)].map(e => e.textContent);

describe('one name per type (1)', () => {
  it('the inspector, the route head and the cards use the grid\'s name; the class is the mono line', () => {
    const { insp } = mount({ picked: 'CeRiskAssessment' });
    expect(insp.querySelector('.at-ih-t')!.textContent).toBe('CE Risk Assessment');
    expect(insp.querySelector('.at-ih-sub .at-mono')!.textContent).toBe('CeRiskAssessment');
    expect(insp.textContent).not.toContain('Enterprise risk assessment');
    const routes = findRoutes(model(), 'CeRiskAssessment', 'CeIssue');
    const r = mount({ view: 'route', route: { ...state().route, from: 'CeRiskAssessment', to: 'CeIssue', routes } });
    expect(r.host.textContent).not.toMatch(/Enterprise (risk assessment|issue)/);
    expect([...r.host.querySelectorAll<HTMLSelectElement>('.at-sel')].map(s => s.selectedOptions[0]?.textContent)).toEqual(['CE Risk Assessment', 'CE Issue']);
  });
});

describe('the Route view at 1024 px (2)', () => {
  it('the inspector\'s title is two lines: the start, then the arrow and the end', () => {
    const routes = findRoutes(model(), 'CeRiskAssessment', 'CeIssue');
    const { insp } = mount({ view: 'route', route: { ...state().route, from: 'CeRiskAssessment', to: 'CeIssue', routes } });
    expect(insp.querySelector('.at-ih-l1')!.textContent).toBe('CE Risk Assessment');
    expect(insp.querySelector('.at-ih-l2')!.textContent).toBe(' to CE Issue');
    expect(insp.querySelector('.at-ih-l2 .at-arrow')).not.toBeNull();
    const ct = insp.querySelector<HTMLElement>('.at-ih-ct')!;
    expect([ct.textContent, ct.title]).toEqual([String(routes.length), `${routes.length} route${routes.length === 1 ? '' : 's'} in one or two steps`]);
    expect(css()).toMatch(/\.at-ih-l1, \.at-ih-l2 \{[^}]*text-overflow: ellipsis[^}]*white-space: nowrap/);
  });

  it('a node gives up its count before its name; the count says its unit on hover', () => {
    expect(css()).toMatch(/\.at-gcol \{[^}]*container-type: inline-size/);
    expect(css()).toMatch(/@container \(max-width: 210px\) \{ \.at-pill small \{ display: none; \}/);
    const routes = findRoutes(model(), 'CeRiskAssessment', 'User');
    const rows = [[{ rid: '1', id: '', name: 'A', cls: 'CeRiskAssessment' }, { rid: '2', id: '', name: 'U', cls: 'User' }]];
    const { host } = mount({ view: 'route', route: { ...state().route, from: 'CeRiskAssessment', to: 'User', routes, rows, rowsFor: 'x', total: 1 } });
    const small = host.querySelector<HTMLElement>('.at-gend .at-pill small')!;
    expect(small.textContent).toBe('1 of 43');
    expect(small.title).toBe('1 of 43 objects of CE Risk Assessment on this route');
  });

  it('a step label sits under the line inside the gap it names, never wider; a narrow gap gets none', () => {
    // A two-step route: CE Risk Assessment → CE Issue → User, drawn with measured boxes.
    const m = model();
    const routes = findRoutes(m, 'CeRiskAssessment', 'User');
    const key = routes.find(x => x.steps.length === 2)!;
    const boxes = (gap: number) => {
      const rect = (left: number, width: number, top = 180, height = 36) => ({ left, right: left + width, top, bottom: top + height, width, height, x: left, y: top, toJSON() {} }) as DOMRect;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('at-graph')) return rect(0, 1000, 0, 400);
        const col = this.closest('.at-gcol');
        if (!col || !this.classList.contains('at-pill')) return rect(0, 0, 0, 0);
        const i = [...col.parentElement!.querySelectorAll(':scope > .at-gcol')].indexOf(col);
        return rect(16 + i * (200 + gap), 200);
      });
    };
    boxes(120);
    const wide = mount({ view: 'route', route: { ...state().route, from: 'CeRiskAssessment', to: 'User', routes, key: `out:issues:CeIssue>out:owner:User` } });
    expect(key).toBeDefined();
    const labels = [...wide.host.querySelectorAll<HTMLElement>('.at-glabel:not(.quiet)')];
    expect(labels.map(l => l.textContent)).toEqual(['.issues', '.owner']);
    for (const [i, l] of labels.entries()) {
      // Centred in its gap (216..336, 536..656), as wide as the gap less 6 px a side at most, under the line (y 198).
      expect(Number.parseFloat(l.style.left)).toBe(i === 0 ? 276 : 596);
      expect(Number.parseFloat(l.style.maxWidth)).toBe(108);
      expect(Number.parseFloat(l.style.top)).toBeGreaterThan(198);
    }
    vi.restoreAllMocks();
    boxes(LABEL_MIN);
    const narrow = mount({ view: 'route', route: { ...state().route, from: 'CeRiskAssessment', to: 'User', routes, key: `out:issues:CeIssue>out:owner:User` } });
    expect(narrow.host.querySelectorAll('.at-glabel:not(.quiet)')).toHaveLength(0);
  });
});

describe('the code copy, one name and a true count (3, 15)', () => {
  it('names the copy\'s objects with a unit, and on hover where they are', () => {
    const st: CodeIndexStatus = { environment: 'e', state: 'ready', syncedAt: new Date(2026, 11, 17, 14, 46).getTime(), builtAt: 1, objects: 7238, bytes: 1, pending: 0, version: 1 };
    const usage = { state: 'ready' as const, byProp: {}, objects: 7238, underOrgs: 3600, at: st.syncedAt };
    const { host } = mount({ copy: st, usage });
    host.querySelector<HTMLButtonElement>('.at-cs')!.click();
    const line = host.querySelector<HTMLElement>('.at-cp-state')!;
    expect(line.textContent).toBe('Extended Code of 7,238 objects, kept in this browser. Used for Used in and for ranking routes.');
    expect(line.title).toBe('3,638 in the configuration, 3,600 under organisations. Code Search searches the configuration and leaves organisation instances out unless you include them.');
    expect(host.querySelector('.at-cp-date')!.textContent).toBe('A snapshot of 17 Dec 14:46: it changes only when you update it.');
    expect(host.querySelector('.at-cp-acts button')!.textContent).toBe('Update copy');
  });

  it('counts the objects under the organisation root while it reads the copy', async () => {
    const o = (rid: string, root?: string) => ({ env: 'e', rid, type: 'X', name: '', businessId: '', where: '', stamp: '', len: 0, code: {}, refs: [], ...(root ? { root } : {}) }) as IndexedObject;
    const store = { scan: async (_env: string, each: (b: IndexedObject[]) => void) => { each([o('1', 'portal'), o('2', 'organisation'), o('3')]); each([o('4', 'organisation')]); } } as unknown as CodeIndexStore;
    const st = { environment: 'e', state: 'ready', syncedAt: 1, builtAt: 1, objects: 4, bytes: 1, pending: 0, version: 1 } as CodeIndexStatus;
    expect(await readUsage(store, st, ['x'])).toMatchObject({ state: 'ready', objects: 4, underOrgs: 2 });
  });
});

describe('Route from here (4)', () => {
  it('lists the types the start reaches, with how many routes, the most first', () => {
    expect(reachableTypes(model(), 'CeRiskAssessment', 'from')).toEqual([
      { cls: 'CeIssue', routes: 3 }, { cls: 'User', routes: 3 }, { cls: 'EditPage', routes: 1 },
    ]);
    // To a type: the types it is reached from.
    expect(reachableTypes(model(), 'User', 'to').map(r => r.cls)).toEqual(['CeIssue', 'CeRiskAssessment', 'EditPage']);
  });

  it('with the end known, the canvas offers the starts', () => {
    const { host, fns } = mount({ view: 'route', route: { ...state().route, from: null, to: 'CeIssue' } });
    expect(host.querySelector('.at-reach-h')!.textContent).toBe('Routes to CE Issue');
    const b = host.querySelector<HTMLButtonElement>('.at-reach-b')!;
    b.click();
    expect(fns.routeBetween).toHaveBeenCalledWith('CeRiskAssessment', 'CeIssue');
  });
});

describe('the header and the empty inspector (5)', () => {
  it('the header counts and dates the types once; nothing picked, the inspector says how to read the grid', () => {
    const { host, insp } = mount();
    expect(host.querySelector('.at-read')!.textContent).toBe('4 types · 5 references · read 17 Dec 14:35');
    expect(insp.querySelector('.at-ih-t')!.textContent).toBe('How to read the grid');
    expect(insp.querySelectorAll('.at-lg-i')).toHaveLength(4);
    expect(insp.textContent).not.toMatch(/\d+ types|\d+ references/);
  });
});

describe('the filter (6)', () => {
  it('the kinds add up to both with the types that cross kinds named', () => {
    const c = filterCounts(model(), DEFAULT_FILTER);
    expect(c.types).toEqual({ both: 4, enterprise: 2, builtin: 0 });
    expect(c.acrossKinds).toEqual(['EditPage', 'User']);
    expect(c.types.enterprise + c.types.builtin + c.acrossKinds.length).toBe(c.types.both);
    expect(activeFilters(DEFAULT_FILTER)).toBe(0);
    expect(activeFilters({ types: 'builtin', refs: 'configured', unconnected: true })).toBe(3);
  });

  it('a row that references nothing is hidden by default; it stays a column, and the switch shows it', () => {
    const { host } = mount();
    expect(texts(host, '.at-row-hn')).toEqual(['CE Risk Assessment', 'CE Issue']);
    expect(texts(host, '.at-col-h span')).toContain('Edit page');
    const all = mount({ filter: { ...DEFAULT_FILTER, unconnected: true } });
    expect(texts(all.host, '.at-row-hn')).toContain('Edit page');
  });
});

describe('the grid (7, 8, 11, 18)', () => {
  it('one corner label for both axes, "Objects" over the counts, a count says its unit on hover', () => {
    const { host } = mount();
    expect(texts(host, '.at-grid-corner span')).toEqual(['Rows reference columns', 'Objects']);
    const ct = host.querySelector<HTMLElement>('.at-row-h .at-ct')!;
    expect(ct.textContent).toBe('43');
    expect(ct.title).toBe('43 objects');
  });

  it('a cell\'s card is titled "A → B: 3 references"', () => {
    vi.useFakeTimers();
    const { host } = mount();
    const cell = [...host.querySelectorAll<HTMLButtonElement>('.at-cell:not(.none)')].find(c => c.textContent === '2')!;
    cell.dispatchEvent(new Event('mouseenter'));
    vi.advanceTimersByTime(400);
    expect(host.querySelector('.at-tip .at-tip-h b')!.textContent).toBe('CE Risk Assessment references User: 2 references');
    expect(cell.getAttribute('aria-label')).toBe('CE Risk Assessment references User: 2 references');
  });

  it('the reference open in the inspector marks its cell', () => {
    const { host } = mount({ picked: 'CeRiskAssessment', ref: { cls: 'CeRiskAssessment', prop: 'issues' } });
    const on = [...host.querySelectorAll<HTMLElement>('.at-cell.on')];
    expect(on).toHaveLength(1);
    expect(on[0].getAttribute('aria-label')).toBe('CE Risk Assessment references CE Issue: 1 reference');
    expect(css()).toMatch(/\.at-cell\.on \{ outline: 2px solid var\(--brand\)/);
  });

  it('the names of the rows stay while the grid scrolls sideways; a narrow page puts the inspector over the grid', () => {
    expect(css()).toMatch(/\.at-grid-corner, \.at-grid > \.at-row-h \{ position: sticky; left: 0;/);
    expect(css()).toMatch(/@media \(max-width: 1199px\) \{\s*\.at\[data-view="all"\] \.at-insp \{ position: absolute;[^}]*\}\s*\.at\[data-view="all"\]:not\(\.picked\) \.at-insp \{ display: none; \}/);
    const { host, view } = mount();
    const root = host.querySelector<HTMLElement>('.at')!;
    expect(root.dataset.view).toBe('all');
    expect(root.classList.contains('picked')).toBe(false);
    view.render(state({ cell: { from: 'CeIssue', to: 'User' } }));
    expect(root.classList.contains('picked')).toBe(true);
  });
});

describe('the inspector (9, 10, 12, 13)', () => {
  it('is 440 px wide from 1280 px up; a code line wraps to two lines', () => {
    expect(css()).toMatch(/@media \(min-width: 1280px\) \{ \.at \{ --insp-w: 440px; \} \}/);
    expect(css()).toMatch(/\.at-ul-t \{[^}]*white-space: pre-wrap;[^}]*-webkit-line-clamp: 2;/);
  });

  it('how full is one form everywhere: ratio and a small bar beside it, the unit on hover', () => {
    const m = model();
    expect(fillWords(m, m.edges[0])).toBe('Filled on 39 of 43 objects');
    const routes = findRoutes(m, 'CeRiskAssessment', 'User');
    const { insp } = mount({ view: 'route', route: { ...state().route, from: 'CeRiskAssessment', to: 'User', routes } });
    const meter = insp.querySelector<HTMLElement>('.at-rt .at-fm')!;
    expect(meter.querySelector('.at-fm-n')!.textContent).toBe('91 %');
    expect(meter.querySelector('.at-bar')).not.toBeNull();
    expect(meter.title).toBe('About 91 % filled: the share of objects filled at each step, multiplied');
    expect(insp.querySelector('.at-rr-bar')).toBeNull();
    expect(css()).toMatch(/\.at-bar \{ flex: none; width: 32px; height: 4px;/);
  });

  it('a reference whose types come from its objects says so plainly, with the details on hover; no badge for it', () => {
    const m = model();
    m.edges[0] = { ...m.edges[0], declared: false };
    const { insp } = mount({ model: m, picked: 'CeRiskAssessment', ref: { cls: 'CeRiskAssessment', prop: 'accountable_owner' } });
    expect(texts(insp, '.at-badge')).toEqual(['Configured', 'Single']);
    const note = insp.querySelector<HTMLElement>('.at-seen')!;
    expect(note.textContent).toBe('Found in what its objects hold.');
    expect(note.title).toBe('The property names no type. These are the types its objects hold, looked at on 43 objects of CE Risk Assessment.');
  });
});

describe('the route\'s sheet (14)', () => {
  it('tabs "Objects 45" and "Extended Code"; the choice says what the rows start from', () => {
    const routes = findRoutes(model(), 'CeRiskAssessment', 'User');
    const rows = [[{ rid: '1', id: '', name: 'A', cls: 'CeRiskAssessment' }, { rid: '2', id: '', name: 'U', cls: 'User' }]];
    const { host } = mount({ view: 'route', route: { ...state().route, from: 'CeRiskAssessment', to: 'User', routes, rows, rowsFor: 'x', total: 45 } });
    expect(texts(host, '.at-tab')).toEqual(['Objects45', 'Extended Code']);
    expect(host.querySelector('.at-startfrom-l')!.textContent).toBe('Start from');
    expect(texts(host, '.at-startfrom .at-seg-b')).toEqual(['All CE Risk Assessments', 'This object']);
    expect(pluralTypeName('CE Policy')).toBe('CE Policies');
    expect(pluralTypeName('CE Process')).toBe('CE Processes');
    expect(pluralTypeName('User')).toBe('Users');
  });
});

describe('where a line of "Used in" opened (17)', () => {
  it('says the tab by its server\'s name and the line', () => {
    expect(serverName('https://bmp.example.com/Steadfast-DEV/')).toBe('Steadfast-DEV');
    expect(serverName('https://bmp.example/')).toBe('bmp.example');
    expect(openedNotice('Steadfast-DEV', 7)).toBe('Opened in the Steadfast-DEV tab at line 7');
    expect(openedNotice('Steadfast-DEV')).toBe('Opened in the Steadfast-DEV tab');
    const { host } = mount({ notice: 'Opened in the Steadfast-DEV tab at line 7', noticeOk: true });
    const n = host.querySelector<HTMLElement>('.at-notice')!;
    expect(n.classList.contains('ok')).toBe(true);
    expect(n.getAttribute('role')).toBe('status');
    const src = readFileSync(join(__dirname, '..', 'atlas.ts'), 'utf8');
    expect(src).toMatch(/openHit\(h, line\) \{[^\n]*openedNotice\(serverName\(serverUrl\), line\)\)/);
  });
});
