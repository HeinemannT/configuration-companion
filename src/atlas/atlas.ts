/**
 * Atlas (atlas/atlas.html): the types of one server, their references and
 * the ways between them, on a page of its own in a browser tab. Like Colors
 * and images it names its server in its URL and every request it sends goes
 * to that server; one tab is kept per server (handlers/atlas.ts).
 *
 * Everything is read-only. The types are a dated copy per server, read on the
 * first open and on Refresh. Where a property is used comes from the local
 * code copy, when there is one; the objects along a way are read when the way
 * is picked. The code copy is made and updated only when the user asks
 * (Make a copy, Update, Resume); Refresh never touches it.
 */
import { sendFireForget, sendRequestBounded, setRouteHint } from '../lib/messaging';
import { createCopyProgress } from '../lib/copy-progress';
import { copyWithFeedback } from '../lib/copy-feedback';
import { ICON_SPRITE } from '../lib/icon-sprite';
import { markSvg, setMarkMood } from '../lib/companion-mark';
import { codeIndexStore } from '../lib/code-index-store';
import type { CodeIndexStatus, InspectorMessage } from '../lib/types';
import { findRoutes, findTypes, routeKey, typeName, type AtlasModel } from '../lib/atlas/model';
import { cleanFilter, DEFAULT_FILTER, readFilter, shownModel, writeFilter } from '../lib/atlas/filter';
import { noUsage, readUsage, usageCounts } from '../lib/atlas/usage';
import type { AtlasReadProgress } from '../lib/atlas/progress';
import { mountAtlasView, pickedRoute, type AtlasMatch, type AtlasState } from './atlas-view';
import { latestRun } from './latest-run';
import { openedNotice, serverName } from './atlas-layout';

const MODEL_TIMEOUT_MS = 180_000;
const READ_TIMEOUT_MS = 45_000;
const COPY_POLL_MS = 2_000;
const NOTICE_MS = 6_000;

const url = new URL(location.href);
const environment = url.searchParams.get('environment') ?? '';
// Every request of this page goes to the server it was opened for.
if (environment.includes('@')) setRouteHint({ profileId: environment.slice(0, environment.indexOf('@')) });
const serverUrl = environment.slice(environment.indexOf('@') + 1);
/** The BMP tab Atlas was opened from: where objects and code are opened. */
let openerTab: number | undefined;

/** This page's storage, where the filter is kept per server (null where it is blocked). */
const pageStorage = ((): Storage | null => { try { return localStorage; } catch { return null; } })();

const state: AtlasState = {
  view: 'all', server: serverUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''), model: null, fetchedAt: null, readMs: null, reading: false, readSince: null, progress: null, error: null, notice: null,
  cell: null, focus: null, prop: null, picked: null, ref: null, filter: { ...DEFAULT_FILTER },
  route: { from: null, to: null, routes: [], key: null, scope: 'all', tab: 'rows', rows: null, rowsFor: null, total: 0, loading: false, since: null, error: null, start: 'this.object' },
  home: null, usage: null, copy: null, copyPending: false, query: '', matches: [],
};
/** The filter kept for this server (extension storage; an older choice in
 *  this page's localStorage is moved over). The types are shown only once
 *  it is known, so the grid never shows all types first and then the
 *  filtered set; a choice the user makes before it is known wins. */
let filterChosen = false;
const filterKnown: Promise<void> = readFilter(environment, undefined, pageStorage)
  .then(f => { if (!filterChosen) state.filter = f; })
  .catch(() => { /* the default stays */ });
let waiting = 0;
let rowsRequest = 0;
let copyTimer: ReturnType<typeof setTimeout> | null = null;

const host = document.getElementById('atlas-root')!;
const sprite = document.createElement('div');
sprite.innerHTML = ICON_SPRITE;
document.body.prepend(sprite.firstElementChild!);

async function work<T>(task: Promise<T>): Promise<T> {
  waiting += 1;
  setMarkMood(view.mark, true);
  try { return await task; } finally {
    waiting -= 1;
    if (waiting === 0) setMarkMood(view.mark, false);
  }
}

/** The progress of a code copy made from here (shared with the code search
 *  window): one in "Used in", one in the code copy panel. */
const progressOptions = {
  onStop: () => sendFireForget({ type: 'CODE_INDEX_CANCEL', environment }),
  refreshTitle: 'Updating the copy', refreshStopTitle: 'Stop the update. The copy stays usable.',
};
const copyProgress = createCopyProgress(progressOptions);
const panelProgress = createCopyProgress(progressOptions);

/** The copy's state, as the worker said it: the header, the panel and both progresses take it. */
function showCopy(st: CodeIndexStatus | null): void {
  if (st) state.copy = st;
  copyProgress.update(st);
  panelProgress.update(st);
}

const view = mountAtlasView(host, {
  setView(v) { state.view = v; state.ref = null; state.picked = null; closeFind(); if (v === 'route') void readRows(); render(); },
  search(text) {
    state.query = text;
    state.matches = state.model && text.trim() ? matchesOf(text) : [];
    render();
  },
  pickType(cls) { showType(cls, null); },
  pickProp(cls, prop) { showType(cls, prop); },
  pickCell(from, to) { state.cell = state.cell?.from === from && state.cell.to === to ? null : { from, to }; state.picked = null; state.ref = null; render(); },
  inspectType(cls) {
    if (state.view === 'type') { showType(cls, null); return; }
    state.picked = cls;
    state.ref = null;
    if (state.view === 'all') state.cell = null;
    render();
  },
  openRef(cls, prop) {
    // In One type view a reference of the type in the middle is its picked row.
    if (state.view === 'type' && state.focus === cls) { state.prop = prop; state.ref = null; }
    else state.ref = { cls, prop };
    render();
  },
  closeRef() { state.ref = null; render(); },
  closeInspector() {
    if (state.ref) state.ref = null;
    else if (state.picked) state.picked = null;
    else if (state.view === 'all') state.cell = null;
    else if (state.view === 'type') { state.prop = null; state.focus = null; }
    else setRoute(null, null);
    render();
  },
  showObjects(from, prop, to) {
    state.view = 'route';
    state.picked = null;
    state.ref = null;
    closeFind();
    state.route.tab = 'rows';
    setRoute(from, to, `out:${prop}:${to}`);
    render();
  },
  setFilter(f) {
    state.filter = cleanFilter(f);
    filterChosen = true;
    writeFilter(environment, state.filter).catch(() => { /* the choice lasts while the page is open */ });
    if (state.matches.length) state.matches = matchesOf(state.query);
    const before = pickedRoute(state.route);
    rank();
    if (before && !state.route.key && state.route.routes.some(x => routeKey(x) === routeKey(before))) state.route.key = routeKey(before);
    render();
    void readRows();
  },
  openHit(h, line) { void open({ rid: h.rid, codeProp: h.codeProp, ...(line ? { line } : {}), ...(h.name ? { name: h.name } : {}), ...(h.type ? { objectType: h.type } : {}), ...(h.businessId ? { businessId: h.businessId } : {}) }, openedNotice(serverName(serverUrl), line)); },
  routeBetween(from, to) { state.view = 'route'; state.ref = null; state.picked = null; closeFind(); setRoute(from, to); render(); },
  swapRoute() { setRoute(state.route.to, state.route.from); render(); },
  pickRoute(key) { state.route.key = key; state.route.rows = null; render(); void readRows(); },
  setScope(scope) { state.route.scope = scope; state.route.rows = null; render(); void readRows(); },
  setTab(tab) { state.route.tab = tab; render(); },
  setStart(start) { state.route.start = start; render(); },
  refresh() { void readModel(true); },
  makeCopy() { void makeCopy(false); },
  updateCopy() { void makeCopy(true); },
  dismissNotice() { state.notice = null; state.noticeOk = false; render(); },
  copy(code, target) { void copyWithFeedback(code, target, { textTarget: target.querySelector<HTMLElement>('.at-copy-t') ?? undefined }); },
  openCode(code, rid) { void open({ code, ...(rid ? { rid } : {}) }); },
  openObject(o) { void open({ rid: o.rid, ...(o.name ? { name: o.name } : {}), ...(o.cls ? { objectType: o.cls } : {}), ...(o.id ? { businessId: o.id } : {}) }); },
}, copyProgress.el, panelProgress.el);
view.mark.innerHTML = markSvg();

function render(): void { view.render(state); }
function closeFind(): void { state.query = ''; state.matches = []; }

/** The model as the filter shows it: what the views, the finder and the routes take. */
function shown(): AtlasModel | null {
  return state.model ? shownModel(state.model, state.filter) : null;
}

function matchesOf(text: string): AtlasMatch[] {
  const model = shown();
  if (!model || !text.trim()) return [];
  const types: AtlasMatch[] = findTypes(model, text, 8).map(t => ({ kind: 'type', cls: t.cls, name: t.name }));
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const props: AtlasMatch[] = model.edges
    .filter(e => { const hay = `${e.prop} ${e.label}`.toLowerCase(); return words.every(w => hay.includes(w)); })
    .slice(0, 8).map(e => ({ kind: 'prop', cls: e.from, prop: e.prop, name: typeName(model, e.from) }));
  return [...types, ...props];
}

function showType(cls: string, prop: string | null): void {
  state.view = 'type';
  state.ref = null;
  state.picked = null;
  state.focus = cls;
  state.prop = prop;
  closeFind();
  render();
}

/** The two ends of the route changed: its ways are found and ranked again. `key`: the way to pick, when it is one of them. */
function setRoute(from: string | null, to: string | null, key: string | null = null): void {
  const r = state.route;
  r.from = from;
  r.to = to;
  r.key = key;
  r.rows = null;
  r.error = null;
  if (r.scope === 'one' && state.home?.cls !== from) r.scope = 'all';
  rank();
  void readRows();
}

function rank(): void {
  const r = state.route;
  const model = shown();
  r.routes = model && r.from && r.to ? findRoutes(model, r.from, r.to, usageCounts(state.usage)) : [];
  if (r.key && !r.routes.some(x => routeKey(x) === r.key)) r.key = null;
  // Rows read for another route (the order changed with a new read) are not this route's.
  if (r.rows && r.rowsFor !== rowsKey()) r.rows = null;
}

/** What the rows on screen were read for: the scope and the picked route. */
function rowsKey(): string | null {
  const chosen = pickedRoute(state.route);
  return chosen ? `${state.route.scope}|${routeKey(chosen)}` : null;
}

async function request<R extends InspectorMessage>(msg: InspectorMessage, timeoutMs: number): Promise<R> {
  return work(sendRequestBounded<R>(msg, { timeoutMs }));
}

async function readModel(force: boolean): Promise<void> {
  if (state.reading) return;
  state.reading = true;
  state.readSince = Date.now();
  state.progress = null;
  render();
  try {
    const r = await request({ type: 'ATLAS_MODEL', environment, ...(force ? { force: true } : {}) }, MODEL_TIMEOUT_MS);
    if (r.type !== 'ATLAS_MODEL_DATA') throw new Error(r.type === 'REQUEST_FAILED' ? r.error : 'Unexpected answer from the extension.');
    if (r.environment !== environment) throw new Error('Another connection is active. Open Atlas again.');
    // The kept filter first, so the types are drawn once, already filtered.
    await filterKnown;
    if (r.ok && r.model) {
      state.model = r.model;
      state.fetchedAt = r.fetchedAt ?? null;
      state.readMs = r.readMs ?? null;
      state.error = r.error ?? null;
    } else state.error = r.error ?? 'The types could not be read';
  } catch (e) {
    state.error = e instanceof Error ? e.message : String(e);
  }
  state.reading = false;
  state.progress = null;
  state.readSince = null;
  rank();
  render();
  if (state.model && (!state.usage || force)) void loadUsage();
  if (state.view === 'route') void readRows();
}

/** The objects along the picked way. */
async function readRows(): Promise<void> {
  const r = state.route;
  const chosen = pickedRoute(r);
  const key = rowsKey();
  if (!chosen || !key || !r.from || state.view !== 'route') return;
  if (r.rows && r.rowsFor === key) return;
  const mine = ++rowsRequest;
  r.rows = null;
  r.loading = true;
  r.since = Date.now();
  r.error = null;
  render();
  try {
    const one = r.scope === 'one' && state.home?.cls === r.from ? state.home.rid : undefined;
    const res = await request({ type: 'ATLAS_ROUTE', key, environment, classes: chosen.classes, steps: chosen.steps, ...(one ? { rid: one } : {}) }, READ_TIMEOUT_MS);
    if (mine !== rowsRequest) return;
    if (res.type === 'ATLAS_ROUTE_DATA' && res.ok) { r.rows = res.rows ?? []; r.rowsFor = key; r.total = res.total ?? r.rows.length; }
    else r.error = res.type === 'ATLAS_ROUTE_DATA' ? (res.error ?? 'The objects could not be read') : res.type === 'REQUEST_FAILED' ? res.error : 'Unexpected answer from the extension.';
  } catch (e) {
    if (mine !== rowsRequest) return;
    r.error = e instanceof Error ? e.message : String(e);
  }
  r.loading = false;
  render();
}

async function copyStatus(): Promise<CodeIndexStatus | null> {
  try {
    const r = await sendRequestBounded({ type: 'CODE_INDEX_GET_STATUS' }, { timeoutMs: 5_000 });
    return r.type === 'CODE_INDEX_STATUS' && r.status.environment === environment ? r.status : null;
  } catch { return null; }
}

/** Where the references are used, from the local code copy; while one is
 *  being made, look again. One scan at a time; a scan asked for meanwhile
 *  runs after it, and the older one's result is dropped. */
const usageRun = latestRun(scanUsage);
function loadUsage(): Promise<void> { return usageRun.request(); }

async function scanUsage(stale: () => boolean): Promise<void> {
  if (!state.model) return;
  if (copyTimer) { clearTimeout(copyTimer); copyTimer = null; }
  const st = await copyStatus();
  if (stale() || !state.model) return;
  showCopy(st);
  if (st && (st.state === 'ready' || st.state === 'refreshing')) {
    // A copy read before stays on screen while it is read again.
    if (state.usage?.state !== 'ready') { state.usage = { state: 'loading', read: 0, toRead: st.objects, since: Date.now() }; render(); }
    const onBatch = (read: number) => { if (!stale() && state.usage?.state === 'loading') { state.usage.read = read; view.live(state); } };
    let next: NonNullable<AtlasState['usage']>;
    try { next = await work(readUsage(codeIndexStore(), st, state.model.edges.map(e => e.prop), onBatch)); }
    catch (e) { next = { state: 'none', reason: e instanceof Error ? e.message : String(e), canMake: false }; }
    if (stale()) return;
    state.usage = next;
  } else {
    state.usage = noUsage(st);
    if (st?.state === 'building') copyTimer = setTimeout(() => { void loadUsage(); }, COPY_POLL_MS);
  }
  // The ranking takes the usage into account.
  const before = pickedRoute(state.route);
  rank();
  if (before && !state.route.key) state.route.key = routeKey(before);
  render();
}

/** Make a copy, or Resume one (`update` false); Update a complete one
 *  (`update` true: the server is asked what changed, as the code search
 *  window's Refresh). The worker starts nothing without `user`. */
async function makeCopy(update: boolean): Promise<void> {
  if (state.copyPending) return;
  // An update keeps the list on screen until it is read again; a new copy
  // replaces "Used in" with its progress.
  const keep = update && state.usage?.state === 'ready';
  if (!keep) {
    // A scan under way would put its older answer over this one.
    usageRun.drop();
    state.usage = { state: 'none', reason: 'Making the code copy', canMake: false, making: { read: 0, toRead: 0 } };
  }
  state.copyPending = true;
  render();
  try {
    const r = await sendRequestBounded({ type: 'CODE_INDEX_SYNC', user: true, ...(update ? { force: true } : {}) }, { timeoutMs: 10_000 });
    state.copyPending = false;
    if (r.type === 'CODE_INDEX_STATUS' && r.status.environment === environment) showCopy(r.status);
    if (r.type === 'CODE_INDEX_STATUS' && r.status.state !== 'building' && r.status.state !== 'refreshing') {
      if (!keep) state.usage = noUsage(r.status);
      render();
      return;
    }
  } catch (e) {
    state.copyPending = false;
    if (!keep) state.usage = { state: 'none', reason: e instanceof Error ? e.message : String(e), canMake: true };
    else state.notice = `The code copy could not be updated: ${e instanceof Error ? e.message : String(e)}`;
    render();
    return;
  }
  render();
  if (!keep) copyTimer = setTimeout(() => { void loadUsage(); }, COPY_POLL_MS);
}

let noticeTimer: ReturnType<typeof setTimeout> | null = null;

/** Open an object, or the Extended Code window, on a BMP page of this server. `done`: what to say
 *  once it is open (the page it opened on is another tab, so Atlas says where it went). */
async function open(what: { rid?: string; name?: string; objectType?: string; businessId?: string; code?: string; codeProp?: string; line?: number }, done: string | null = null): Promise<void> {
  let error: string | null = null;
  try {
    const r = await request({ type: 'ATLAS_OPEN', environment, ...(openerTab != null ? { tab: openerTab } : {}), ...what }, 20_000);
    if (r.type !== 'ATLAS_OPEN_RESULT') error = r.type === 'REQUEST_FAILED' ? r.error : 'Unexpected answer from the extension.';
    else if (!r.ok) error = r.error ?? 'It could not be opened';
  } catch (e) { error = e instanceof Error ? e.message : String(e); }
  if (noticeTimer) { clearTimeout(noticeTimer); noticeTimer = null; }
  const next = error ?? done;
  state.noticeOk = !error && !!done;
  if (next !== state.notice || state.noticeOk) { state.notice = next; render(); }
  // Where it opened is said for a while; an error stays until closed.
  if (state.noticeOk) noticeTimer = setTimeout(() => { if (state.noticeOk) { state.notice = null; state.noticeOk = false; render(); } }, NOTICE_MS);
}

/** The object's own name and class, where the opener only knew its RID. */
async function readHome(rid: string): Promise<void> {
  try {
    const r = await request({ type: 'ATLAS_OBJECT', rid, environment }, READ_TIMEOUT_MS);
    if (r.type !== 'ATLAS_OBJECT_DATA' || !r.ok || !r.object || state.home?.rid !== rid) return;
    const first = !state.home.cls;
    state.home = r.object;
    if (first) showType(r.object.cls, null);
    else render();
  } catch { /* the page works without the object's name */ }
}

/** Opened, or sent somewhere, on an object or a type. */
function go(where: { rid?: string | null; name?: string | null; objectType?: string | null; tab?: number }): void {
  if (where.tab != null) openerTab = where.tab;
  if (where.rid) {
    state.home = { rid: where.rid, id: '', name: where.name ?? '', cls: where.objectType ?? '' };
    if (where.objectType) showType(where.objectType, null);
    void readHome(where.rid);
  } else if (where.objectType) showType(where.objectType, null);
  else render();
}

function fromHash(): void {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  const tab = Number(p.get('tab'));
  go({ rid: /^-?\d{1,20}$/.test(p.get('rid') ?? '') ? p.get('rid') : null, name: p.get('name'), objectType: /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(p.get('type') ?? '') ? p.get('type') : null, ...(Number.isInteger(tab) && tab > 0 ? { tab } : {}) });
}

chrome.runtime.onMessage.addListener((raw: unknown, _sender, respond) => {
  const m = raw as { type?: string; environment?: string; rid?: string; name?: string; objectType?: string; progress?: AtlasReadProgress } | undefined;
  // How far the read of the types is: only the parts that show it are drawn again.
  if (m?.type === 'ATLAS_PROGRESS' && m.environment === environment && m.progress) {
    if (state.reading) { state.progress = m.progress; view.live(state); }
    return undefined;
  }
  // The code copy's state, as the worker tells every page: the progress takes each one;
  // the page is drawn again only when the copy starts or ends.
  if (m?.type === 'CODE_INDEX_STATUS') {
    const st = (raw as { status?: CodeIndexStatus }).status;
    if (!st || st.environment !== environment) return undefined;
    const was = state.copy?.state;
    showCopy(st);
    // A new state (an update starts or ends) changes "Used in" too; otherwise only the status moves.
    if (was !== st.state) render(); else view.live(state);
    const making = state.usage?.state === 'none' && !!state.usage.making;
    // A list read from a copy that was removed (or is being made again) goes with it.
    const shown = state.usage?.state === 'ready' && st.state !== 'refreshing';
    if (st.state === 'building' ? !making : making || shown || st.state === 'ready') void loadUsage();
    return undefined;
  }
  if (m?.type !== 'ATLAS_NAVIGATE' || m.environment !== environment) return undefined;
  go({ rid: m.rid, name: m.name, objectType: m.objectType });
  respond({ ok: true });
  return undefined;
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && state.matches.length) { closeFind(); render(); }
});
document.addEventListener('mousedown', e => {
  if (state.matches.length && !(e.target as HTMLElement).closest('.at-find')) { state.matches = []; render(); }
});
window.addEventListener('hashchange', fromHash);

fromHash();
void readModel(false);
// The copy's state for the header, before the types are read (local, nothing goes to the server).
void copyStatus().then(st => { if (st && !state.copy) { showCopy(st); view.live(state); } });
