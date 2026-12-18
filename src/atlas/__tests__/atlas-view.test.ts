// @vitest-environment happy-dom
/**
 * The Atlas view with a type that has many references: long lists show their
 * first part and an expander that stays open while the type stays picked,
 * references are said in words (From, To, "references" aloud), and a
 * running read changes only its own status. Refresh is an icon whose card
 * says it leaves the code copy alone; the code copy has its own status,
 * panel and dated note under "Used in".
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mountAtlasView, SIDE_SHOWN, ROWS_SHOWN, type AtlasActions, type AtlasState } from '../atlas-view';
import type { CodeIndexStatus } from '../../lib/messages';
import { createCopyProgress } from '../../lib/copy-progress';
import type { AtlasEdge, AtlasModel } from '../../lib/atlas/model';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} };
});

const FOCUS = 'CeAssuranceActivity';
function bigModel(): AtlasModel {
  const edges: AtlasEdge[] = [];
  const types: AtlasModel['types'] = { [FOCUS]: { cls: FOCUS, name: 'Enterprise assurance activity with a very long name that never ends', count: 40, seen: 40 } };
  for (let i = 0; i < 30; i++) {
    const other = `CeOther${String(i).padStart(2, '0')}`;
    types[other] = { cls: other, name: `Other type ${i}`, count: i, seen: i };
    edges.push({ from: FOCUS, prop: `ref_${String(i).padStart(2, '0')}`, label: `Reference ${i}`, multi: true, to: [other], declared: true, filled: 30 - i });
    edges.push({ from: other, prop: `back_${i}`, label: `Back ${i}`, multi: false, to: [FOCUS], declared: true, filled: 1 });
  }
  return { types, edges, reverses: [], sample: 2000, unread: [] };
}

function state(over: Partial<AtlasState> = {}): AtlasState {
  return {
    view: 'type', server: 'bmp.example/Steadfast', model: bigModel(), fetchedAt: Date.now(), readMs: 6200, reading: false, readSince: null, progress: null,
    error: null, notice: null, cell: null, focus: FOCUS, prop: null, picked: null, ref: null, filter: { types: 'both', refs: 'both', unconnected: false },
    route: { from: null, to: null, routes: [], key: null, scope: 'all', tab: 'rows', rows: null, rowsFor: null, total: 0, loading: false, since: null, error: null, start: 'this.object' },
    home: null, usage: null, copy: null, copyPending: false, query: '', matches: [], ...over,
  };
}

const actions = new Proxy({}, { get: () => vi.fn() }) as unknown as AtlasActions;

describe('Atlas view, One type with long lists', () => {
  it('shows the first part of each list with "Show all", keeps it open for the type, and closes it for another', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const view = mountAtlasView(host, actions);
    view.render(state());
    const cols = host.querySelectorAll('.at-col');
    expect(cols[0].querySelectorAll('.at-card')).toHaveLength(SIDE_SHOWN);
    expect(host.querySelectorAll('.at-focus .at-row')).toHaveLength(ROWS_SHOWN);
    const more = cols[0].querySelector<HTMLButtonElement>('.at-more')!;
    expect(more.textContent).toBe('Show all 30');
    more.click();
    expect(host.querySelectorAll('.at-col')[0].querySelectorAll('.at-card')).toHaveLength(30);
    expect(host.querySelectorAll('.at-col')[0].querySelector('.at-more')!.textContent).toBe('Show fewer');
    // Drawn again for the same type (a reference picked): still open.
    view.render(state({ prop: 'ref_29' }));
    expect(host.querySelectorAll('.at-col')[0].querySelectorAll('.at-card')).toHaveLength(30);
    // The picked reference is shown though it is past the first part.
    expect([...host.querySelectorAll('.at-focus .at-row.on')].map(r => r.querySelector('.at-row-p')?.textContent)).toEqual(['ref_29']);
    // Another type: closed again.
    view.render(state({ focus: 'CeOther01' }));
    view.render(state());
    expect(host.querySelectorAll('.at-col')[0].querySelectorAll('.at-card')).toHaveLength(SIDE_SHOWN);
  });

  it('says a reference in words: From, To, and "references" read aloud', () => {
    const host = document.createElement('div');
    const view = mountAtlasView(host, actions);
    view.render(state({ prop: 'ref_00' }));
    // The arrow in the middle view; in the inspector, From and To in words.
    expect(host.querySelector('.at-row.on')).not.toBeNull();
    const trail = host.querySelector('.at-insp .at-trail')!;
    expect([...trail.querySelectorAll('.at-trail-k')].map(k => k.textContent)).toEqual(['From', ' references To']);
    expect(trail.querySelector('.sr-only')?.textContent).toBe(' references ');
    expect(trail.getAttribute('aria-label')).toBe('CE Assurance Activity With A Very Long Name That Never Ends references Other type 0');
    expect(trail.textContent).not.toMatch(/\u2192|->/);
  });

  it('says what a running read does, keeps the copy in use, and changes only the status while it runs', () => {
    const host = document.createElement('div');
    const view = mountAtlasView(host, actions);
    const s = state({ reading: true, readSince: Date.now() });
    view.render(s);
    const card = host.querySelector('.at-card');
    expect(host.querySelector<HTMLElement>('.at-progress')!.hidden).toBe(false);
    expect(host.querySelector('.at-ptext')!.textContent).toMatch(/^Reading the types again\. The types read \d+ \w{3} \d\d:\d\d stay in use until the read ends\.$/);
    s.progress = { step: 'held', done: 12, total: 140, startedAt: Date.now() };
    view.live(s);
    expect(host.querySelector('.at-pstep')!.textContent).toBe('Step 3 of 4: What the references hold, 12 of 140 types');
    expect(host.querySelector('.at-card')).toBe(card);
    view.render(state());
    expect(host.querySelector<HTMLElement>('.at-progress')!.hidden).toBe(true);
    // One date form on the page; how long the read took is on the refresh card.
    expect(host.querySelector('.at-read')!.textContent).toMatch(/^31 types \u00b7 60 references \u00b7 read \d+ \w{3} \d\d:\d\d$/);
  });
});

const T = new Date(2026, 11, 17, 14, 32).getTime();
const copy = (more: Partial<CodeIndexStatus>): CodeIndexStatus => ({ environment: 'e', state: 'ready', syncedAt: T, builtAt: T - 86_400_000, objects: 8412, bytes: 1, pending: 0, version: 1, ...more });

describe('Atlas view, Refresh and the code copy', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('Refresh is an icon with a name; its card says what it reads, when, and that the code copy stays as it is', () => {
    vi.useFakeTimers();
    const host = document.createElement('div');
    document.body.append(host);
    const view = mountAtlasView(host, actions);
    const fetchedAt = new Date(2026, 11, 17, 9, 5).getTime();
    view.render(state({ fetchedAt, copy: copy({}) }));
    const refresh = host.querySelector<HTMLButtonElement>('.at-refresh')!;
    expect(refresh.textContent).toBe('');
    expect(refresh.querySelector('use')!.getAttribute('href')).toBe('#i-retry');
    expect(refresh.getAttribute('aria-label')).toBe('Read the types again');
    expect(refresh.getAttribute('aria-description')).toBe('Read the types again (last 17 Dec 09:05). Does not update the code copy. Code copy: 17 Dec 14:32.');
    refresh.dispatchEvent(new Event('mouseenter'));
    vi.advanceTimersByTime(400);
    const card = host.querySelector<HTMLElement>('.at-tip')!;
    expect(card.hidden).toBe(false);
    expect(card.querySelector('.at-tip-p')!.textContent).toBe('Read the types again (last 17 Dec 09:05). Does not update the code copy.');
    // How long the read took is here, not in the header.
    expect(card.textContent).toContain('The read took6.2 s');
    expect(card.textContent).toContain('Code copy17 Dec 14:32');
    // Keyboard focus opens it too.
    refresh.dispatchEvent(new Event('blur'));
    expect(card.hidden).toBe(true);
    refresh.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(400);
    expect(card.hidden).toBe(false);
    document.body.removeChild(host);
  });

  it('while the types are read: the icon turns, Refresh does nothing, the card says so', () => {
    const refreshFn = vi.fn();
    const host = document.createElement('div');
    const view = mountAtlasView(host, { ...actions, refresh: refreshFn } as AtlasActions);
    view.render(state({ reading: true, readSince: Date.now(), copy: copy({ state: 'none', builtAt: null, syncedAt: null }) }));
    const refresh = host.querySelector<HTMLButtonElement>('.at-refresh')!;
    expect(refresh.classList.contains('turning')).toBe(true);
    expect(refresh.getAttribute('aria-disabled')).toBe('true');
    refresh.click();
    expect(refreshFn).not.toHaveBeenCalled();
    expect(refresh.getAttribute('aria-description')).toBe('Read the types again. Does not update the code copy. Code copy: None.');
    view.render(state({ copy: copy({}) }));
    expect(refresh.classList.contains('turning')).toBe(false);
    refresh.click();
    expect(refreshFn).toHaveBeenCalledOnce();
  });

  it('the code copy has one quiet status in the head, per state', () => {
    const host = document.createElement('div');
    const view = mountAtlasView(host, actions);
    const status = () => host.querySelector<HTMLButtonElement>('.at-cs')!;
    view.render(state());
    expect(status().hidden).toBe(true);
    const cases: Array<[Partial<CodeIndexStatus>, string, string]> = [
      [{ state: 'none', builtAt: null, syncedAt: null }, 'No code copy', 'none'],
      [{}, 'Code copy from 17 Dec 14:32', 'ready'],
      [{ state: 'building', builtAt: null, syncedAt: null, progress: { phase: 'reading', read: 42, toRead: 100 } }, 'Making the copy 42 %', 'busy'],
      [{ state: 'refreshing', progress: { phase: 'listing', read: 0, toRead: 0 } }, 'Updating the copy', 'busy'],
      [{ state: 'paused', builtAt: null, syncedAt: null }, 'Code copy not complete', 'problem'],
      [{ state: 'failed', builtAt: null, syncedAt: null, problem: { kind: 'busy' } }, 'A copy is already being made', 'problem'],
      [{ state: 'unavailable', builtAt: null, syncedAt: null }, 'No code copy possible', 'none'],
    ];
    for (const [more, text, tone] of cases) {
      view.live(state({ copy: copy(more) }));
      expect(status().hidden).toBe(false);
      expect(status().querySelector('.at-cs-t')!.textContent).toBe(text);
      expect(status().dataset.tone).toBe(tone);
    }
    // While it runs, a small spinner instead of the dot.
    view.live(state({ copy: copy({ state: 'building', builtAt: null }) }));
    expect(status().querySelector('.at-cs-m .at-spin')).not.toBeNull();
  });

  it('its panel says what the copy is and what Atlas uses it for, with the action the state allows', () => {
    const makeCopy = vi.fn(), updateCopy = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const progress = createCopyProgress({ now: () => T });
    const view = mountAtlasView(host, { ...actions, makeCopy, updateCopy } as AtlasActions, undefined, progress.el);
    const panel = () => host.querySelector<HTMLElement>('.at-cpanel')!;
    view.render(state({ copy: copy({}) }));
    expect(panel().hidden).toBe(true);
    host.querySelector<HTMLButtonElement>('.at-cs')!.click();
    expect(panel().hidden).toBe(false);
    expect(host.querySelector('.at-cs')!.getAttribute('aria-expanded')).toBe('true');
    // What it is, with a unit, and what Atlas uses it for; then its date in one short sentence.
    expect(panel().querySelector('.at-cp-state')!.textContent).toBe('Extended Code of 8,412 objects, kept in this browser. Used for Used in and for ranking routes.');
    expect(panel().querySelector('.at-cp-date')!.textContent).toBe('A snapshot of 17 Dec 14:32: it changes only when you update it.');
    expect(panel().textContent).not.toMatch(/\bindex/i);
    const act = () => panel().querySelector<HTMLButtonElement>('.at-cp-acts button');
    expect(act()!.textContent).toBe('Update copy');
    act()!.click();
    expect(updateCopy).toHaveBeenCalledOnce();
    // Pressed: the worker has not answered yet.
    view.render(state({ copy: copy({}), copyPending: true }));
    expect(act()!.disabled).toBe(true);
    // None: Make a copy. Paused: Resume, with how far it got.
    view.render(state({ copy: copy({ state: 'none', builtAt: null, syncedAt: null }) }));
    expect(act()!.textContent).toBe('Make a copy');
    act()!.click();
    expect(makeCopy).toHaveBeenCalledOnce();
    const paused = copy({ state: 'paused', builtAt: null, syncedAt: null, progress: { phase: 'reading', read: 976, toRead: 1632 } });
    progress.update(paused);
    view.render(state({ copy: paused }));
    expect(act()!.textContent).toBe('Resume');
    expect(panel().querySelector('.crev-cp')).not.toBeNull();
    // Running: its progress and Stop, no other action.
    const running = copy({ state: 'building', builtAt: null, syncedAt: null, progress: { phase: 'reading', read: 10, toRead: 100 } });
    progress.update(running);
    view.render(state({ copy: running }));
    expect(act()).toBeNull();
    expect(panel().querySelector<HTMLElement>('.crev-cp')!.hidden).toBe(false);
    // Escape closes it.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(panel().hidden).toBe(true);
    progress.destroy();
    document.body.removeChild(host);
  });

  it('"Used in" says which copy its list comes from, with Update one click away', () => {
    const updateCopy = vi.fn();
    const host = document.createElement('div');
    const view = mountAtlasView(host, { ...actions, updateCopy } as AtlasActions);
    const usage = { state: 'ready' as const, byProp: {}, objects: 8412, underOrgs: 0, at: T };
    view.render(state({ prop: 'ref_00', usage, copy: copy({}) }));
    const cover = host.querySelector('.at-cover')!;
    expect(cover.textContent).toBe('From the code copy of 17 Dec 14:32. Update copy');
    cover.querySelector<HTMLButtonElement>('button')!.click();
    expect(updateCopy).toHaveBeenCalledOnce();
    // While it is updated, the list stays and says so.
    view.render(state({ prop: 'ref_00', usage, copy: copy({ state: 'refreshing' }) }));
    expect(host.querySelector('.at-cover')!.textContent).toBe('From the code copy of 17 Dec 14:32. Updating it now.');
  });

  it('without a copy, "Used in" says why, offers to make one and opens the panel that explains it', () => {
    const host = document.createElement('div');
    const view = mountAtlasView(host, actions);
    view.render(state({ prop: 'ref_00', usage: { state: 'none', reason: 'No code copy of this server', canMake: true }, copy: copy({ state: 'none', builtAt: null, syncedAt: null }) }));
    const hint = host.querySelector('.at-hint')!;
    expect([...hint.querySelectorAll('button')].map(b => b.textContent)).toEqual(['Make a copy', 'About the code copy']);
    hint.querySelectorAll('button')[1].click();
    expect(host.querySelector<HTMLElement>('.at-cpanel')!.hidden).toBe(false);
  });

  it('closed with ×, the panel gives the focus back to the status button that opened it', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const view = mountAtlasView(host, actions);
    view.render(state({ copy: copy({}) }));
    const status = host.querySelector<HTMLButtonElement>('.at-cs')!;
    status.focus();
    status.click();
    const panel = host.querySelector<HTMLElement>('.at-cpanel')!;
    expect(panel.hidden).toBe(false);
    const close = panel.querySelector<HTMLButtonElement>('.at-cp-head button[aria-label="Close"], .at-cp-head button[title="Close"]')!;
    close.focus();
    close.click();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(status);
    document.body.removeChild(host);
  });
});

describe('Atlas view, the type card', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('counts "Referenced by" as the inspector counts "References in": a reference to itself is out only', () => {
    vi.useFakeTimers();
    const model = bigModel();
    model.edges.push({ from: FOCUS, prop: 'self_ref', label: 'Same type', multi: false, to: [FOCUS], declared: true, filled: 2 });
    const host = document.createElement('div');
    document.body.append(host);
    const view = mountAtlasView(host, actions);
    view.render(state({ model }));
    host.querySelector<HTMLElement>('.at-focus-n')!.closest('button, [tabindex]')!.dispatchEvent(new Event('mouseenter'));
    vi.advanceTimersByTime(400);
    const card = host.querySelector<HTMLElement>('.at-tip')!;
    expect(card.textContent).toContain('References31');
    expect(card.textContent).toContain('Referenced by30');
    expect(host.querySelector('.at-insp')!.textContent).toMatch(/References in\s*30/i);
    document.body.removeChild(host);
  });
});
