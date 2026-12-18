/**
 * Atlas's view. Three views of the same model:
 *
 *  - All types: a grid, a row references a column, the number is how many
 *    references. It needs no layout, so it cannot tangle.
 *  - One type: the type in the middle, who references it on the left, what
 *    it references on the right. Lines only run to the middle.
 *  - Route: the ways from one type to another, only the types between them
 *    drawn, the chosen way lit, its objects below.
 *
 * The right side shows what is picked. What Atlas knows beyond that (class
 * names, labels, how a target is known, counts per step) sits in a card that
 * opens when the pointer rests on a thing. A long list shows its first part
 * and "Show all"; it stays open while the view shows the same thing. The view
 * only draws `AtlasState` and reports what the user did; atlas.ts holds the
 * state and talks to the service worker. `live` redraws only what a running
 * read changes (its step, its count, its time), so a read never replaces what
 * the user is working with.
 *
 * The header has two dated things, kept apart: the types (read from the
 * server; the refresh icon reads them again, its card says when and that it
 * leaves the code copy as it is) and the code copy (a quiet status that opens
 * a panel saying what the copy is, what Atlas uses it for, and how to make,
 * update, stop or resume it). The copy changes only when the user asks.
 */
import { attrs, btn, el, icon } from '../lib/dom';
import { typeGlyphSvg } from '../lib/object-glyphs';
import { typeLabel } from '../lib/object-window-table';
import { readDate } from '../lib/read-date';
import {
  edgesBetween, fillFigure, fillText, fillWords, gridOrder, pluralTypeName, reachableTypes, routeEc, routeKey, stepLabel, typeKind, typeName,
  type AtlasEdge, type AtlasModel, type AtlasObjectRef, type AtlasRoute, type AtlasStart,
} from '../lib/atlas/model';
import { copyAction, copyHeadline, filterHits, groupHits, noUsage, usageSummary, type AtlasUsage, type UsageHit } from '../lib/atlas/usage';
import { activeFilters, filterCounts, hasBothRefKinds, isDefaultFilter, shownModel, type AtlasFilter, type AtlasKindChoice, type AtlasRefChoice } from '../lib/atlas/filter';
import { copyProblemView } from '../lib/copy-status-text';
import { timeOfDay } from '../lib/coverage-line';
import type { CodeIndexStatus } from '../lib/messages';
import { elapsedText, progressLine, progressShare, readSummary, type AtlasReadProgress } from '../lib/atlas/progress';
import { foldPart, ListMemory, listPart, nameList, placeCard } from './atlas-layout';
import { ATLAS_ROUTE_START } from '../lib/atlas/atlas-ec';

export type AtlasViewName = 'all' | 'type' | 'route';

export type AtlasMatch =
  | { kind: 'type'; cls: string; name: string }
  | { kind: 'prop'; cls: string; prop: string; name: string };

export interface AtlasRouteState {
  from: string | null;
  to: string | null;
  /** The ways between the two, ranked (model.rankRoutes). */
  routes: AtlasRoute[];
  /** The chosen way (`routeKey`); null: the first. */
  key: string | null;
  /** Objects of every object of the start type, or of the object Atlas was opened on. */
  scope: 'all' | 'one';
  tab: 'rows' | 'code';
  rows: AtlasObjectRef[][] | null;
  /** What `rows` were read for (scope and route). */
  rowsFor: string | null;
  /** Rows read on the server; `rows` holds the first of them. */
  total: number;
  loading: boolean;
  /** When the rows being read were asked for. */
  since: number | null;
  error: string | null;
  /** What the code starts from. */
  start: AtlasStart;
}

export interface AtlasState {
  view: AtlasViewName;
  /** The server the page was opened for, as its address. */
  server: string;
  model: AtlasModel | null;
  fetchedAt: number | null;
  /** How long the read of `model` took. */
  readMs: number | null;
  /** The model is being read. */
  reading: boolean;
  /** When the page asked for the read that runs. */
  readSince: number | null;
  /** How far the running read is, as the service worker reports it. */
  progress: AtlasReadProgress | null;
  error: string | null;
  /** Something could not be opened on a BMP page, or (`noticeOk`) where it was opened. */
  notice: string | null;
  noticeOk?: boolean;
  /** All types: the picked pair. */
  cell: { from: string; to: string } | null;
  /** All types and Route: a type picked into the inspector. */
  picked: string | null;
  /** A reference opened in the inspector (from a list of references), over what the view shows. */
  ref: { cls: string; prop: string } | null;
  /** What of the model is shown (kept per server). */
  filter: AtlasFilter;
  /** One type: the type in the middle and its picked reference. */
  focus: string | null;
  prop: string | null;
  route: AtlasRouteState;
  /** The object Atlas was opened on. */
  home: AtlasObjectRef | null;
  usage: AtlasUsage | null;
  /** The local code copy of this server, as the worker last said (null: not known yet). */
  copy: CodeIndexStatus | null;
  /** Make a copy, Update or Resume was pressed and the worker has not answered yet. */
  copyPending: boolean;
  query: string;
  matches: AtlasMatch[];
}

export interface AtlasActions {
  setView(view: AtlasViewName): void;
  search(text: string): void;
  pickType(cls: string): void;
  pickProp(cls: string, prop: string | null): void;
  pickCell(from: string, to: string): void;
  /** Show a type in the inspector: in One type view the type in the middle, elsewhere beside the view. */
  inspectType(cls: string): void;
  /** Open a reference in the inspector; `closeRef` goes back. */
  openRef(cls: string, prop: string): void;
  closeRef(): void;
  /** Close what the inspector shows: the pick of the view. */
  closeInspector(): void;
  /** Route view with the one step along `prop`, its objects read. */
  showObjects(from: string, prop: string, to: string): void;
  setFilter(filter: AtlasFilter): void;
  /** Open the code of a hit of "Used in", at `line` when given. */
  openHit(hit: UsageHit, line?: number): void;
  routeBetween(from: string | null, to: string | null): void;
  swapRoute(): void;
  pickRoute(key: string): void;
  setScope(scope: 'all' | 'one'): void;
  setTab(tab: 'rows' | 'code'): void;
  setStart(start: AtlasStart): void;
  refresh(): void;
  /** Make a copy, or Resume one that was stopped. */
  makeCopy(): void;
  /** Bring a complete copy up to date: the server is asked what changed. */
  updateCopy(): void;
  dismissNotice(): void;
  copy(code: string, target: HTMLElement): void;
  openCode(code: string, rid?: string): void;
  openObject(object: AtlasObjectRef): void;
}

export interface AtlasView {
  render(state: AtlasState): void;
  /** Redraw only what a running read changes: its step, counts and time. */
  live(state: AtlasState): void;
  focusSearch(): void;
  /** The mark in the header, whose eyes read while the page waits. */
  mark: HTMLElement;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** The first part of a long list. */
export const ROUTES_SHOWN = 12;
export const SIDE_SHOWN = 10;
export const ROWS_SHOWN = 14;
export const MIDS_SHOWN = 8;
/** References shown before "12 more", and the length of a list that gets a filter field. */
export const REFS_FOLD = 8;
export const REFS_FILTER_AT = 12;
/** "Used in": objects per type before "n more", lines per object before "n more lines", objects that get a filter field. */
export const HITS_SHOWN = 6;
export const HIT_LINES = 3;
export const USE_FILTER_AT = 6;
/** Route labels: the least room a label is drawn in, the space kept to each node, the drop under the line. */
export const LABEL_MIN = 56;
const LABEL_INSET = 6;
const LABEL_BELOW = 5;
const TIP_DELAY_MS = 280;
const TICK_MS = 200;

const glyph = (cls: string, size = 16): HTMLElement => {
  const g = el('span', 'at-g');
  g.innerHTML = typeGlyphSvg(cls, size);
  return g;
};

const num = (n: number) => n.toLocaleString('en-US');
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** The picked way of a route state. */
export function pickedRoute(route: AtlasRouteState): AtlasRoute | null {
  return route.routes.find(r => routeKey(r) === route.key) ?? route.routes[0] ?? null;
}

function bar(share: number | null, cls = ''): HTMLElement {
  const fill = el('i');
  fill.style.width = `${Math.round(Math.max(0, Math.min(1, share ?? 0)) * 100)}%`;
  return el('span', `at-bar${cls ? ` ${cls}` : ''}${share == null ? ' unknown' : ''}`, fill);
}

const shareOf = (model: AtlasModel, e: AtlasEdge): number | null => {
  const seen = model.types[e.from]?.seen;
  return e.filled != null && seen ? e.filled / seen : e.filled != null ? 0 : null;
};

function path(svg: SVGSVGElement, d: string, cls: string, width?: number): void {
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', d);
  p.setAttribute('class', cls);
  if (width != null) p.setAttribute('stroke-width', String(width));
  svg.append(p);
}

/** A line from the right edge of `a` to the left edge of `b`, in the coordinates of `box`. */
function link(svg: SVGSVGElement, box: DOMRect, a: DOMRect, b: DOMRect, cls: string, width?: number, ay?: number): void {
  const x1 = a.right - box.left, y1 = (ay ?? a.top + a.height / 2) - box.top;
  const x2 = b.left - box.left, y2 = b.top + b.height / 2 - box.top;
  const mid = (x1 + x2) / 2;
  path(svg, `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`, cls, width);
}

/** The arrow of a reference, drawn: it points from the type that has the reference to the type it holds. */
const arrowIcon = (cls = '') => icon('i-arrow', `at-arrow${cls ? ` ${cls}` : ''}`);
const srText = (text: string) => el('span', 'sr-only', text);

/** "A [arrow] B", read aloud as "A references B". */
function refLine(a: string, b: string): HTMLElement {
  return el('span', 'at-ref', el('span', 'at-ref-n', a), arrowIcon(), srText(' references '), el('span', 'at-ref-n', b));
}

/** The types a route passes: "A [arrow] B [arrow] C", read aloud with "then". */
function typeTrail(names: readonly string[]): HTMLElement {
  const out = el('span', 'at-ref');
  names.forEach((n, i) => {
    if (i > 0) out.append(arrowIcon(), srText(' then '));
    out.append(el('span', 'at-ref-n', n));
  });
  return out;
}

/** The steps of a route: "controls [arrow] execution_performer". */
function stepTrail(route: Pick<AtlasRoute, 'steps'>, cls = 'at-rt-l'): HTMLElement {
  const out = el('span', cls);
  route.steps.forEach((s, i) => {
    if (i > 0) out.append(arrowIcon('sm'), srText(' then '));
    // A step never breaks inside its name: a long one ends in an ellipsis (the card on hover has it whole).
    out.append(el('span', 'at-st', stepLabel(s).replace(/^\./, '')));
  });
  return out;
}

/** One line of text that ends in an ellipsis; the full text on hover. */
function line(cls: string, text: string): HTMLElement {
  const s = el('span', cls, text);
  s.title = text;
  return s;
}

/** The words of the copy's action button. */
export const COPY_ACTION_LABEL = { make: 'Make a copy', resume: 'Resume', update: 'Update copy' } as const;

/** The code copy in a few words, for the refresh card: its date, or what happens to it. */
export function copyDateWords(st: CodeIndexStatus | null): string {
  const date = st ? st.syncedAt ?? st.builtAt : null;
  switch (st?.state) {
    case 'ready': return readDate(date);
    case 'refreshing': return `${readDate(date)}, being updated`;
    case 'failed': return st.builtAt ? readDate(date) : 'None';
    case 'building': return 'Being made';
    case 'paused': return 'Not complete';
    case 'none': return 'None';
    case 'unavailable': return 'Not possible on this server';
    default: return '';
  }
}

/**
 * `copyProgress`: the shared progress of a copy being made, shown in "Used in";
 * `panelProgress`: a second one for the code copy panel (one element cannot
 * be in two places).
 */
export function mountAtlasView(host: HTMLElement, actions: AtlasActions, copyProgress?: HTMLElement, panelProgress?: HTMLElement): AtlasView {
  const root = el('div', 'at');
  const mark = el('span', 'at-mark crev-mark');
  mark.setAttribute('aria-hidden', 'true');
  const server = el('span', 'at-server ui-id');
  const input = el('input', 'at-q') as HTMLInputElement;
  input.type = 'search';
  input.placeholder = 'Find a type or property';
  input.setAttribute('aria-label', 'Find a type or property');
  input.addEventListener('input', () => actions.search(input.value));
  const menu = el('div', 'at-menu ui-menu');
  const find = el('div', 'at-find', el('span', 'at-qf ui-search', icon('i-search'), input), menu);
  const views: Array<[AtlasViewName, string]> = [['all', 'All types'], ['type', 'One type'], ['route', 'Route']];
  const seg = el('div', 'at-seg');
  const read = el('span', 'at-read');
  read.setAttribute('aria-live', 'polite');
  // Reads the types again. Disabled while a read runs (aria-disabled, so its card still opens).
  const refresh = btn('ui-ibtn at-refresh', undefined, () => { if (!lastState?.reading) actions.refresh(); }, icon('i-retry'));
  refresh.setAttribute('aria-label', 'Read the types again');
  // The code copy: its state in a few words; opens the panel.
  const copyMark = el('span', 'at-cs-m');
  copyMark.setAttribute('aria-hidden', 'true');
  const copyText = el('span', 'at-cs-t');
  const copyBtn = btn('at-cs', undefined, () => setPanel(copyBtn.getAttribute('aria-expanded') !== 'true'), copyMark, copyText, icon('i-chev', 'at-cs-chev'));
  copyBtn.setAttribute('aria-haspopup', 'dialog');
  copyBtn.setAttribute('aria-expanded', 'false');
  copyBtn.setAttribute('aria-controls', 'at-cpanel');
  copyBtn.hidden = true;
  const head = el('div', 'at-head', mark, el('span', 'at-title', 'Atlas'), server, el('span', 'at-grow'), copyBtn, read, refresh);
  const panel = el('div', 'at-cpanel');
  panel.id = 'at-cpanel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Code copy');
  panel.hidden = true;
  // What of the model is shown: a compact button and its panel.
  const filterText = el('span', 'at-fbtn-t');
  const filterCount = el('span', 'at-fbtn-n');
  const filterBtn = btn('at-fbtn', undefined, () => setFilterPanel(filterBtn.getAttribute('aria-expanded') !== 'true'), icon('o-filter', 'at-fbtn-i'), filterText, filterCount, icon('i-chev', 'at-cs-chev'));
  filterBtn.setAttribute('aria-haspopup', 'dialog');
  filterBtn.setAttribute('aria-expanded', 'false');
  filterBtn.setAttribute('aria-controls', 'at-fpanel');
  const fpanel = el('div', 'at-fpanel');
  fpanel.id = 'at-fpanel';
  fpanel.setAttribute('role', 'dialog');
  fpanel.setAttribute('aria-label', 'Show');
  fpanel.hidden = true;
  const filterWrap = el('div', 'at-fwrap', filterBtn, fpanel);
  const top = el('div', 'at-top', find, seg, el('span', 'at-grow'), filterWrap);
  // While the types are read again: what runs, and that the copy on screen stays in use.
  const strip = el('div', 'at-progress');
  strip.setAttribute('role', 'status');
  const notice = el('div', 'at-notice');
  const main = el('div', 'at-main');
  const insp = el('div', 'at-insp');
  const tipEl = el('div', 'at-tip');
  tipEl.hidden = true;
  root.append(head, top, strip, notice, el('div', 'at-body', main, insp), panel, tipEl);
  host.replaceChildren(root);

  const lists = new ListMemory();
  let redraw: (() => void) | null = null;
  let lastState: AtlasState | null = null;
  new ResizeObserver(() => redraw?.()).observe(main);
  const again = () => { if (lastState) render(lastState); };

  /** The first part of `items` and, when the list is long, its expander. */
  function part<T>(items: readonly T[], limit: number, where: [view: string, context: string, list: string], keep?: (item: T) => boolean) {
    const p = listPart(items, limit, lists.isOpen(...where), keep);
    const toggle = p.toggle ? btn('at-more', undefined, () => { lists.toggle(...where); again(); }, p.toggle) : null;
    return { shown: p.shown, toggle };
  }

  // ── Time that runs: elapsed text of every running read ──────────

  let ticker: ReturnType<typeof setInterval> | null = null;
  function tick(): void {
    const now = Date.now();
    const running = root.querySelectorAll<HTMLElement>('[data-since]');
    for (const e of running) e.textContent = elapsedText(now - Number(e.dataset.since));
    if (running.length === 0 && ticker) { clearInterval(ticker); ticker = null; }
    else if (running.length && !ticker) ticker = setInterval(tick, TICK_MS);
  }
  const since = (at: number | null) => {
    const s = el('span', 'at-el');
    if (at != null) { s.dataset.since = String(at); s.textContent = elapsedText(Date.now() - at); }
    return s;
  };
  const spinner = () => { const s = el('span', 'at-spin'); s.setAttribute('aria-hidden', 'true'); return s; };
  /** A quiet note that something is read: what, a count when one is known, and the time it runs. */
  const loadingNote = (cls: string, what: string, detail: HTMLElement | string | null, at: number | null) =>
    el('div', `at-loading ${cls}`, spinner(), el('span', 'at-loading-t', what), detail ? el('span', 'at-loading-d', detail) : null, since(at));

  // ── The card that opens when the pointer rests on a thing ───────

  let tipTimer: ReturnType<typeof setTimeout> | null = null;
  let tipFor: HTMLElement | null = null;
  const hideTip = () => { if (tipTimer) clearTimeout(tipTimer); tipTimer = null; tipFor = null; tipEl.hidden = true; };
  /** Fill the card, measure it where it cannot be seen, then place it once and show it. */
  function showTip(target: HTMLElement, kids: HTMLElement[]): void {
    tipEl.replaceChildren(...kids);
    tipEl.style.visibility = 'hidden';
    tipEl.style.maxHeight = '';
    // Measured at the top left corner, so the room left of a previous place does not narrow it.
    tipEl.style.left = '0px';
    tipEl.style.top = '0px';
    tipEl.hidden = false;
    const size = { width: tipEl.offsetWidth, height: tipEl.offsetHeight };
    const viewport = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
    const p = placeCard(target.getBoundingClientRect(), size, viewport);
    tipEl.style.left = `${p.left}px`;
    tipEl.style.top = `${p.top}px`;
    if (p.maxHeight != null) tipEl.style.maxHeight = `${p.maxHeight}px`;
    tipEl.dataset.side = p.side;
    tipEl.style.visibility = '';
    tipFor = target;
  }
  /** `build` is called when the card opens: nothing is built for things nobody rests on.
   *  `focus`: the card opens on keyboard focus too. */
  function tip<T extends HTMLElement>(target: T, build: () => Array<HTMLElement | null>, focus = false): T {
    const open = () => {
      // Already open for this thing: it stays where it is.
      if (tipFor === target && !tipEl.hidden) return;
      if (tipTimer) clearTimeout(tipTimer);
      tipTimer = setTimeout(() => {
        tipTimer = null;
        const kids = build().filter((k): k is HTMLElement => k != null);
        if (kids.length === 0 || !target.isConnected) return;
        showTip(target, kids);
      }, TIP_DELAY_MS);
    };
    target.addEventListener('mouseenter', open);
    target.addEventListener('mouseleave', hideTip);
    target.addEventListener('mousedown', hideTip);
    if (focus) { target.addEventListener('focus', open); target.addEventListener('blur', hideTip); }
    return target;
  }
  const tipTitle = (text: string | HTMLElement, sub = '') => el('div', 'at-tip-h', el('b', '', text), sub ? el('span', 'at-mono', sub) : null);
  const tipLine = (label: string, value: string) => (value ? el('div', 'at-tip-l', el('span', '', label), el('span', '', value)) : null);
  const more = (n: number) => (n > 0 ? el('p', 'at-tip-n', `${num(n)} more`) : null);
  const yes = (v: boolean | undefined) => (v ? 'Yes' : 'No');
  const tipText = (text: string) => el('p', 'at-tip-p', text);

  // ── Refresh: what it reads again, and what it leaves alone ──────

  /** The refresh card's words; also the button's description for screen readers. */
  function refreshFacts(state: AtlasState): { lastRead: string; took: string; copy: string } {
    return {
      lastRead: state.reading ? 'Reading now' : state.fetchedAt ? readDate(state.fetchedAt) : 'Not read yet',
      took: !state.reading && state.fetchedAt && state.readMs != null ? elapsedText(state.readMs) : '',
      copy: copyDateWords(state.copy),
    };
  }
  /** "Read the types again (last 17 Dec 14:35). Does not update the code copy.": one sentence, the details under it. */
  const refreshSentence = (f: { lastRead: string }) =>
    `Read the types again${f.lastRead && f.lastRead !== 'Reading now' && f.lastRead !== 'Not read yet' ? ` (last ${f.lastRead})` : ''}. Does not update the code copy.`;
  tip(refresh, () => {
    if (!lastState) return [];
    const f = refreshFacts(lastState);
    return [tipText(refreshSentence(f)),
      tipLine('The read took', f.took),
      tipLine('Code copy', f.copy)];
  }, true);

  // ── The code copy: status in the header, panel under it ─────────

  /** What the panel was last drawn for: it is drawn again only when that changes. */
  let panelKey = '';
  /** What opened the panel (the status button, or "About the code copy"): the focus goes back there on close. */
  let panelOpener: HTMLElement | null = null;
  function setPanel(open: boolean): void {
    if (open && panel.hidden) panelOpener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    panel.hidden = !open;
    copyBtn.setAttribute('aria-expanded', String(open));
    copyBtn.classList.toggle('on', open);
    if (open && lastState) { panelKey = ''; drawCopy(lastState); }
  }
  /** Closed by × or Escape: the focus goes back to what opened the panel, else to the status button. */
  function closePanel(): void {
    setPanel(false);
    (panelOpener?.isConnected ? panelOpener : copyBtn).focus();
    panelOpener = null;
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!panel.hidden) closePanel();
    if (!fpanel.hidden) { setFilterPanel(false); filterBtn.focus(); }
  });
  document.addEventListener('mousedown', e => {
    const t = e.target as Node;
    if (!panel.hidden && !panel.contains(t) && !copyBtn.contains(t)) setPanel(false);
    if (!fpanel.hidden && !filterWrap.contains(t)) setFilterPanel(false);
  });

  // ── What is shown: types by kind, references by kind, types without connections ──

  function setFilterPanel(open: boolean): void {
    fpanel.hidden = !open;
    filterBtn.setAttribute('aria-expanded', String(open));
    filterBtn.classList.toggle('on', open);
    if (open && lastState) drawFilter(lastState);
  }

  // "Both kinds", not "All types": that is the name of a view.
  const KIND_TEXT: Record<AtlasKindChoice, string> = { both: 'Both kinds', enterprise: 'Enterprise objects', builtin: 'Built-in objects' };
  const REF_TEXT: Record<AtlasRefChoice, string> = { both: 'Both kinds', configured: 'Configured', builtin: 'Built-in' };

  /** The button (every draw) and the panel (when open). */
  function drawFilter(state: AtlasState): void {
    const full = state.model;
    filterWrap.hidden = !full;
    if (!full) { if (!fpanel.hidden) setFilterPanel(false); return; }
    const f = state.filter;
    const c = filterCounts(full, f);
    const on = activeFilters(f);
    filterText.textContent = 'Filter';
    filterCount.textContent = on ? String(on) : '';
    filterCount.hidden = !on;
    filterBtn.classList.toggle('set', !isDefaultFilter(f));
    const what = [f.types !== 'both' ? KIND_TEXT[f.types] : '', f.refs !== 'both' ? `${REF_TEXT[f.refs]} references` : '', f.unconnected ? 'Types without references shown' : ''].filter(Boolean);
    filterBtn.title = on ? `${plural(on, 'filter')} on: ${what.join(', ')}` : 'Types with references, of both kinds. Choose what to show.';
    if (fpanel.hidden) return;
    const focused = document.activeElement instanceof HTMLElement && fpanel.contains(document.activeElement) ? document.activeElement.dataset.key ?? '' : '';
    const radios = <T extends string>(name: string, title: string, items: Record<T, string>, on: T, counts: Record<T, number>, pick: (v: T) => void) => {
      const fs = el('fieldset', 'at-fgrp', el('legend', 'at-fgrp-h', title));
      for (const [v, text] of Object.entries(items) as Array<[T, string]>) {
        const r = el('input') as HTMLInputElement;
        r.type = 'radio';
        r.name = name;
        r.value = v;
        r.checked = v === on;
        r.dataset.key = `${name}:${v}`;
        r.addEventListener('change', () => { if (r.checked) pick(v); });
        fs.append(el('label', `at-fopt${v === on ? ' on' : ''}`, r, el('span', 'at-fopt-t', text), el('span', 'at-fopt-n', num(counts[v]))));
      }
      return fs;
    };
    const sw = btn('ui-sw', undefined, () => actions.setFilter({ ...f, unconnected: !f.unconnected }));
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(f.unconnected));
    sw.setAttribute('aria-labelledby', 'at-fsw-t');
    sw.dataset.key = 'switch';
    const swText = el('span', 'at-fopt-t', 'Types without references');
    swText.id = 'at-fsw-t';
    // The kinds add up to both: the types whose only references cross to the other kind are named here.
    const across = c.acrossKinds.length
      ? el('p', 'at-fnote at-facross', `${nameList(c.acrossKinds.map(t => typeName(full, t)), 3)}: ${c.acrossKinds.length === 1 ? 'its' : 'their'} only references are to or from the other kind, so ${c.acrossKinds.length === 1 ? 'it shows' : 'they show'} under both kinds only.`)
      : null;
    const types = radios('at-ftypes', 'Types', KIND_TEXT, f.types, c.types, v => actions.setFilter({ ...f, types: v }));
    if (across) types.append(across);
    const kids: Array<HTMLElement | null> = [
      types,
      hasBothRefKinds(full) ? radios('at-frefs', 'References', REF_TEXT, f.refs, c.refs, v => actions.setFilter({ ...f, refs: v })) : null,
      el('div', 'at-fsw', sw, swText, el('span', 'at-fopt-n', num(c.unconnected))),
      el('p', 'at-fnote', 'Only reference properties count. Organisations under organisations and other parts of the tree are not references. Types without references are hidden, and so are rows that reference nothing.')];
    fpanel.replaceChildren(...kids.filter((k): k is HTMLElement => k != null));
    if (focused) fpanel.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus();
  }

  /** The action button for the copy's state (null: none fits now). */
  function copyActionButton(state: AtlasState, cls: string): HTMLButtonElement | null {
    const st = state.copy;
    const what = copyAction(st);
    if (!what) return null;
    const label = COPY_ACTION_LABEL[what];
    const later = st?.problem ? copyProblemView(st.problem).retryAt : undefined;
    const wait = later != null && later > Date.now();
    const hint = what === 'update' ? 'Ask the server what changed since this copy and read only that' : what === 'resume' ? 'Continue making the copy' : 'Read the Extended Code of this server once and keep it in this browser';
    const b = btn(cls, undefined, () => (what === 'update' ? actions.updateCopy() : actions.makeCopy()),
      state.copyPending ? 'Asking\u2026' : wait ? `${label} after ${timeOfDay(later!, Date.now())}` : label);
    b.title = wait ? 'Companion sends this server no background work until then' : hint;
    b.disabled = state.copyPending || wait;
    return b;
  }

  /** The panel's line about the copy itself: its date and size, or why there is none. */
  function copyStateLine(st: CodeIndexStatus): string {
    const has = st.state === 'ready' || st.state === 'refreshing' || (st.state === 'failed' && !!st.builtAt);
    if (has) return `${copyObjectsWords(st.objects)}, kept in this browser. Used for Used in and for ranking routes.`;
    switch (st.state) {
      case 'none': return 'There is no copy of this server yet. A copy keeps the Extended Code of every object in this browser, for Used in and for ranking routes.';
      case 'unavailable': return copyProblemView({ kind: 'unavailable' }).sentence;
      // The progress says how far it got; without one, the reason.
      case 'paused': return st.progress?.toRead && panelProgress ? '' : noUsage(st).reason;
      case 'failed': return noUsage(st).reason;
      default: return 'A copy keeps the Extended Code of every object in this browser, for Used in and for ranking routes.';
    }
  }

  /** The copy's date as one short sentence: a dated snapshot that changes only when updated. */
  function copyDateLine(st: CodeIndexStatus): string {
    const date = st.syncedAt ?? st.builtAt;
    return date ? `A snapshot of ${readDate(date)}: it changes only when you update it.` : '';
  }

  /** "Extended Code of 7,238 objects": every object with code in the copy, organisation instances included. */
  const copyObjectsWords = (n: number) => `Extended Code of ${plural(n, 'object')}`;

  /** Where the copy's objects are, when Atlas has read it: the code search window searches the configuration and leaves organisation instances out unless asked. */
  const copySplit = (u: AtlasUsage | null): string =>
    u?.state === 'ready' && u.underOrgs > 0 ? `${num(u.objects - u.underOrgs)} in the configuration, ${num(u.underOrgs)} under organisations` : '';

  /** The header status (every call) and the panel (when what it shows changed). */
  function drawCopy(state: AtlasState): void {
    const st = state.copy;
    const h = copyHeadline(st);
    copyBtn.hidden = !h;
    if (!h || !st) { if (!panel.hidden) setPanel(false); return; }
    if (copyText.textContent !== h.text) copyText.textContent = h.text;
    copyBtn.dataset.tone = h.tone;
    copyBtn.title = h.tone === 'busy' ? 'Code copy: see how far it is' : 'Code copy: what it is and how to update it';
    copyMark.replaceChildren(...(h.tone === 'busy' ? [spinner()] : []));
    if (panel.hidden) return;
    const split = copySplit(state.usage);
    const key = [st.state, st.syncedAt, st.builtAt, st.objects, st.problem?.kind, st.last?.at, state.copyPending, split].join('|');
    if (key === panelKey) return;
    panelKey = key;
    const running = st.state === 'building' || st.state === 'refreshing';
    const problem = st.problem && !running && st.state !== 'failed' ? copyProblemView(st.problem).sentence : '';
    const line = copyStateLine(st);
    const dated = st.state === 'ready' || st.state === 'refreshing' || (st.state === 'failed' && !!st.builtAt) ? copyDateLine(st) : '';
    const action = copyActionButton(state, 'ui-btn primary');
    const state1 = line ? el('p', 'at-cp-state', line) : null;
    // Where the objects are, on hover of the sentence that counts them.
    if (state1 && split) state1.title = `${split}. Code Search searches the configuration and leaves organisation instances out unless you include them.`;
    const kids: Array<HTMLElement | null> = [
      el('div', 'at-cp-head', el('h2', 'at-cp-t', 'Code copy'), el('span', 'at-grow'), btn('ui-ibtn ui-ibtn-sm', 'Close', () => closePanel(), icon('i-x'))),
      state1,
      dated ? el('p', 'at-cp-date', dated) : null,
      running || st.state === 'paused' ? panelProgress ?? null : null,
      problem ? el('p', 'at-cp-problem', problem) : null,
      action ? el('div', 'at-cp-acts', action) : null,
    ];
    panel.replaceChildren(...kids.filter((k): k is HTMLElement => k != null));
  }

  function typeTip(model: AtlasModel, cls: string): Array<HTMLElement | null> {
    const t = model.types[cls];
    const own = model.edges.filter(e => e.from === cls);
    // As the inspector counts "References in": a type's references to itself are out only.
    const inn = model.edges.filter(e => e.to.includes(cls) && e.from !== cls);
    return [tipTitle(typeName(model, cls), cls),
      tipLine('Objects', t?.count != null ? num(t.count) : model.unread.includes(cls) ? 'not read' : ''),
      tipLine('References', num(own.length)),
      tipLine('Referenced by', num(inn.length))];
  }

  /** "43 objects" on hover of a bare count. */
  const objectsTitle = <T extends HTMLElement>(e: T, n: number | null | undefined): T => { if (n != null) { e.title = plural(n, 'object'); e.setAttribute('aria-label', plural(n, 'object')); } return e; };

  /** A reference in the words of its property: name, ID, and its settings. */
  function edgeTip(state: AtlasState, model: AtlasModel, e: AtlasEdge): Array<HTMLElement | null> {
    const used = state.usage?.state === 'ready' ? state.usage.byProp[e.prop]?.length ?? 0 : null;
    return [tipTitle(e.label || e.prop, e.prop),
      tipLine('Property', e.historical ? 'Historical reference' : 'Reference'),
      tipLine('Linked to', typeName(model, e.from)),
      tipLine('Multiselect', yes(e.multi)),
      tipLine('Advanced', yes(e.advanced)),
      tipLine(e.declared ? 'Types' : 'Objects', e.to.length ? nameList(e.to.map(c => typeName(model, c)), 6) : 'none'),
      tipLine('Filled', filledOf(model, e)),
      tipLine('Used in code', used != null ? plural(used, 'object') : '')];
  }

  /** "39 of 43 objects": how many objects fill a reference, with its unit. */
  const filledOf = (model: AtlasModel, e: AtlasEdge) => { const t = fillText(model, e); return t ? `${t} objects` : ''; };

  function edgeList(model: AtlasModel, title: string | HTMLElement | null, edges: AtlasEdge[]): Array<HTMLElement | null> {
    if (edges.length === 0) return [];
    return [title ? el('div', 'at-tip-c', title) : null, ...edges.slice(0, 8).map(e => el('div', 'at-tip-l', el('span', 'at-mono', e.prop), el('span', '', fillText(model, e)))),
      more(edges.length - 8)];
  }

  const segment = <T extends string>(cls: string, items: Array<[T, string]>, on: T, pick: (v: T) => void, disabled: T[] = []): HTMLElement =>
    el('div', `at-seg ${cls}`, ...items.map(([v, label]) => {
      const b = btn(`at-seg-b${v === on ? ' on' : ''}`, undefined, () => pick(v), label);
      b.disabled = disabled.includes(v);
      return b;
    }));

  const empty = (title: string, text = '', ...extra: HTMLElement[]) =>
    el('div', 'ui-empty', el('p', 'ui-empty-title', title), text ? el('p', 'ui-empty-text', text) : null, ...extra);

  /** A heading of the right side: at most two lines, the whole text on hover. */
  const heading = (content: string | HTMLElement, full: string, cls = '') => {
    const h = el('h2', `at-h${cls ? ` ${cls}` : ''}`, content);
    h.title = full;
    return h;
  };

  // ── All types ───────────────────────────────────────────────────

  /** References per pair of types, `from>to`. */
  function cellCounts(model: AtlasModel): Map<string, number> {
    const count = new Map<string, number>();
    for (const e of model.edges) for (const t of e.to) count.set(`${e.from}>${t}`, (count.get(`${e.from}>${t}`) ?? 0) + 1);
    return count;
  }

  /** "CE Risk Assessment → User: 3 references", the arrow read aloud. */
  const cellTitle = (a: string, b: string, n: number) => el('span', 'at-ref', el('span', 'at-ref-n', a), arrowIcon(), srText(' references '), el('span', 'at-ref-n', `${b}: ${plural(n, 'reference')}`));

  function renderAll(state: AtlasState, model: AtlasModel): void {
    redraw = null;
    const order = gridOrder(model);
    if (order.length === 0) { main.replaceChildren(empty(isDefaultFilter(state.filter) ? 'No reference properties' : 'No type fits the filter')); return; }
    const count = cellCounts(model);
    // A row that references nothing is left out (its type stays a column); "Types without references" shows every row.
    const rows = state.filter.unconnected ? order : order.filter(r => order.some(c => count.has(`${r}>${c}`)));
    // The reference open in the inspector: its cells are marked.
    const refEdge = state.ref ? model.edges.find(e => e.from === state.ref!.cls && e.prop === state.ref!.prop) : undefined;
    const grid = el('div', 'at-grid');
    // The names' column is as wide as its longest name (300px at most, atlas.css), so the grid takes no more room than it needs.
    grid.style.gridTemplateColumns = `minmax(200px, max-content) repeat(${order.length}, 30px)`;
    // One label for both axes, and the head of the count column.
    grid.append(el('div', 'at-grid-corner', el('span', 'at-grid-axes', 'Rows reference columns'), el('span', 'at-grid-objs', 'Objects')));
    for (const c of order) {
      grid.append(tip(btn(`at-col-h${state.cell?.to === c || state.picked === c ? ' on' : ''}`, undefined, () => actions.inspectType(c), el('span', '', typeName(model, c))), () => typeTip(model, c)));
    }
    for (const r of rows) {
      const t = model.types[r];
      grid.append(tip(btn(`at-row-h${state.cell?.from === r || state.picked === r ? ' on' : ''}`, undefined, () => actions.inspectType(r),
        glyph(r, 14), el('span', 'at-row-hn', typeName(model, r)), t?.count != null ? objectsTitle(el('span', 'at-ct', num(t.count)), t.count) : null), () => typeTip(model, r)));
      for (const c of order) {
        const n = count.get(`${r}>${c}`) ?? 0;
        const band = state.cell && (state.cell.from === r || state.cell.to === c) ? ' band' : '';
        if (!n) { grid.append(el('span', `at-cell none${band}`)); continue; }
        const on = (state.cell?.from === r && state.cell.to === c) || (refEdge?.from === r && refEdge.to.includes(c));
        const b = tip(btn(`at-cell${on ? ' on' : ''}${n >= 4 ? ' dark' : ''}`, undefined, () => actions.pickCell(r, c), String(n)), () => [
          tipTitle(cellTitle(typeName(model, r), typeName(model, c), n)),
          ...edgeList(model, null, edgesBetween(model, r, c)),
          ...(r === c ? [] : edgeList(model, refLine(typeName(model, c), typeName(model, r)), edgesBetween(model, c, r))),
        ]);
        b.setAttribute('aria-label', `${typeName(model, r)} references ${typeName(model, c)}: ${plural(n, 'reference')}`);
        b.style.setProperty('--a', String(Math.min(1, 0.12 + 0.2 * Math.log2(n + 1))));
        grid.append(b);
      }
    }
    main.replaceChildren(el('div', 'at-grid-wrap', grid));
  }

  // ── The inspector: one anatomy for a type, a reference, a pair and a route ──
  // Header (back, lead icon, title and a muted line, a count, close), one row
  // of actions, then sections with small headings and counts, then rows.

  /** What the inspector's filter fields hold, per thing shown: kept while the page lives. */
  const refQuery = new Map<string, string>();
  const useQuery = new Map<string, string>();
  /** Groups of "Used in" the user closed, by type: kept while the page lives. */
  const closedGroups = new Set<string>();
  /** The hit last opened (`rid|codeProp|line`): its row stays marked. */
  let lastHit = '';

  function inspHead(o: { back?: () => void; lead?: Node | null; title: string | HTMLElement; full: string; count?: string; countTitle?: string; sub?: string | HTMLElement | null; mono?: boolean; close?: boolean }): HTMLElement {
    const sub = o.sub ? el('div', `at-ih-sub${o.mono ? ' at-mono' : ''}`, o.sub) : null;
    if (sub) sub.title = sub.textContent ?? '';
    return el('div', 'at-ih',
      o.back ? btn('ui-ibtn at-ih-back', 'Back', o.back, icon('i-back')) : null,
      o.lead ? el('span', 'at-ih-lead', o.lead) : null,
      el('div', 'at-ih-main', heading(o.title, o.full, 'at-ih-t')),
      o.count ? attrs(el('span', 'at-ct at-ih-ct', o.count), { title: o.countTitle ?? null, 'aria-label': o.countTitle ?? null }) : null,
      o.close === false ? null : btn('ui-ibtn at-ih-x', 'Close', () => actions.closeInspector(), icon('i-x')),
      // Under the title, on to the right edge (atlas.css .at-ih).
      sub);
  }

  const actsRow = (...kids: Array<HTMLElement | null>) => {
    const shown = kids.filter((k): k is HTMLElement => k != null);
    return shown.length ? el('div', 'at-acts', ...shown) : null;
  };

  const section = (title: string | HTMLElement, count: number | null, ...kids: Array<HTMLElement | null>) =>
    el('section', 'at-sec', el('h3', 'at-sec-h', el('span', 'at-sec-t', title), count != null ? el('span', 'at-sec-n', num(count)) : null), ...kids);

  const noneLine = (text: string) => el('p', 'at-none', text);

  /** The kind of a reference, drawn: a configured reference property or a built-in reference of BMP. */
  const kindIcon = (e: AtlasEdge) => {
    const s = el('span', `at-kind${e.builtIn ? ' bi' : ''}`, icon(e.builtIn ? 'o-link' : 'o-ref'));
    s.title = e.builtIn ? 'Built-in reference' : 'Configured reference property';
    return s;
  };

  /** A type in a row: its glyph and name. */
  const chip = (model: AtlasModel, cls: string) => { const c = el('span', 'at-chip', glyph(cls, 12), el('span', 'at-chip-n', typeName(model, cls))); c.title = `${typeName(model, cls)} (${cls})`; return c; };
  /** A type that opens in the inspector (or in One type view, there). */
  const chipBtn = (model: AtlasModel, cls: string) => tip(btn('at-chip at-chip-b', undefined, () => actions.inspectType(cls), glyph(cls, 12), el('span', 'at-chip-n', typeName(model, cls))), () => typeTip(model, cls));
  const badge = (text: string, title = '') => { const b = el('span', 'at-badge', text); if (title) b.title = title; return b; };

  const byFill = (a: AtlasEdge, b: AtlasEdge) => (b.filled ?? -1) - (a.filled ?? -1) || (a.label || a.prop).localeCompare(b.label || b.prop) || a.from.localeCompare(b.from);

  /** A reference: kind, property name and the fill on the right; under it the arrow and the types at its other end; a thin bar under the row. */
  function refRow(state: AtlasState, model: AtlasModel, e: AtlasEdge, side: 'out' | 'in', on: boolean): HTMLElement {
    const types = side === 'out' ? e.to : [e.from];
    // Up to three types; more: two and "+n".
    const shownTypes = types.length > 3 ? types.slice(0, 2) : types;
    const row = btn(`at-rr${on ? ' on' : ''}${e.filled === 0 ? ' zero' : ''}`, undefined, () => actions.openRef(e.from, e.prop),
      el('span', 'at-rr-l', kindIcon(e), el('span', 'at-rr-p', e.label || e.prop), fillMeter(model, e)),
      el('span', 'at-rr-to',
        arrowIcon(side === 'out' ? 'sm' : 'sm back'),
        srText(side === 'out' ? ' references ' : ' is on '),
        ...(types.length ? shownTypes.map(c => chip(model, c)) : [el('span', 'at-rr-none', 'none seen')]), types.length > shownTypes.length ? el('span', 'at-rr-more', `+${types.length - shownTypes.length}`) : null));
    return tip(row, () => edgeTip(state, model, e));
  }

  /**
   * How full a reference is, one form everywhere in a list: the ratio, then a
   * small bar of fixed width beside it (light track, dark fill). The ratio's
   * unit is said on hover and read aloud ("Filled on 39 of 43 objects").
   */
  function fillMeter(model: AtlasModel, e: AtlasEdge): HTMLElement {
    const words = fillWords(model, e);
    const m = el('span', 'at-fm', el('span', 'at-fm-n', fillFigure(model, e)), bar(shareOf(model, e)));
    if (words) { m.title = words; m.setAttribute('aria-label', words); }
    return m;
  }

  /** A route's fill in the same form: "46 %" and the bar; what the share is on hover. */
  function routeMeter(x: AtlasRoute): HTMLElement {
    const text = x.empty ? 'empty' : x.fill != null ? `${Math.round(x.fill * 100)} %` : '';
    const m = el('span', 'at-fm', el('span', 'at-fm-n', text), bar(x.empty ? 0 : x.fill));
    const words = x.empty ? 'No object fills one of its steps: the route gives nothing today'
      : x.fill != null ? `About ${Math.round(x.fill * 100)} % filled: the share of objects filled at each step, multiplied` : '';
    if (words) { m.title = words; m.setAttribute('aria-label', words); }
    return m;
  }

  /** A list of references with its fold ("12 more"). */
  function refList(state: AtlasState, model: AtlasModel, edges: readonly AtlasEdge[], side: 'out' | 'in', context: string, list: string, picked: (e: AtlasEdge) => boolean): HTMLElement[] {
    if (edges.length === 0) return [noneLine('None')];
    const f = foldPart(edges, REFS_FOLD, lists.isOpen('insp', context, list), picked);
    const out = f.shown.map(e => refRow(state, model, e, side, picked(e)));
    if (f.toggle) out.push(btn('at-more', undefined, () => { lists.toggle('insp', context, list); again(); }, f.toggle));
    return out;
  }

  /** A filter field whose input redraws only `fill`, so it keeps the focus. */
  function filterField(label: string, value: string, set: (text: string) => void, fill: () => void): HTMLElement {
    const input = el('input', 'at-iq') as HTMLInputElement;
    input.type = 'search';
    input.placeholder = label;
    input.setAttribute('aria-label', label);
    input.value = value;
    input.addEventListener('input', () => { set(input.value); fill(); });
    return el('span', 'at-iqf ui-search', icon('i-search'), input);
  }

  const refWords = (model: AtlasModel, e: AtlasEdge) => `${e.prop} ${e.label} ${typeName(model, e.from)} ${e.to.map(c => typeName(model, c)).join(' ')}`.toLowerCase();
  const matchWords = (hay: string, text: string) => text.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));

  /** References out of and into a pair or a type, with a filter field when the lists are long. */
  function refSections(state: AtlasState, model: AtlasModel, context: string, out: AtlasEdge[], inn: AtlasEdge[], picked: (e: AtlasEdge) => boolean): HTMLElement[] {
    const box = el('div', 'at-lists');
    const fill = () => {
      const q = refQuery.get(context) ?? '';
      const o = q ? out.filter(e => matchWords(refWords(model, e), q)) : out;
      const i = q ? inn.filter(e => matchWords(refWords(model, e), q)) : inn;
      box.replaceChildren(
        section('References out', o.length, ...refList(state, model, o, 'out', context, 'out', picked)),
        section('References in', i.length, ...refList(state, model, i, 'in', context, 'in', picked)));
    };
    fill();
    return out.length + inn.length > REFS_FILTER_AT
      ? [el('div', 'at-ifind', filterField('Filter references', refQuery.get(context) ?? '', t => refQuery.set(context, t), fill)), box]
      : [box];
  }

  /** The type view: what it is, its actions, the references out of it and into it. */
  /** The type view: its name as the grid has it (the class under it), its actions, the references out of it and into it.
   *  `acts` false: the view is the summary of a route's known end, whose canvas asks for the other end. */
  function typeView(state: AtlasState, model: AtlasModel, cls: string, acts = true): HTMLElement[] {
    const t = model.types[cls];
    const name = typeName(model, cls);
    const out = model.edges.filter(e => e.from === cls).sort(byFill);
    const inn = model.edges.filter(e => e.to.includes(cls) && e.from !== cls).sort(byFill);
    const count = t?.count != null ? num(t.count) : model.unread.includes(cls) ? 'not read' : '';
    const here = state.view === 'type' && state.focus === cls;
    return [
      inspHead({ lead: glyph(cls, 18), title: name, full: name, count, countTitle: t?.count != null ? plural(t.count, 'object') : undefined, sub: el('span', '', el('span', 'at-mono', cls), ` · ${typeKind(cls) === 'enterprise' ? 'Enterprise object' : 'Built-in object'}`) }),
      acts ? actsRow(
        btn('ui-btn primary', undefined, () => actions.routeBetween(cls, null), 'Route from here'),
        here ? null : btn('ui-btn', undefined, () => actions.pickType(cls), 'Show only this type')) : null,
      ...refSections(state, model, `type:${cls}`, out, inn, e => here && e.from === cls && e.prop === state.prop),
    ].filter((k): k is HTMLElement => k != null);
  }

  /** The reference view: from which type to which, its settings, how full it is, its actions, and where the code uses it. */
  function refView(state: AtlasState, model: AtlasModel, e: AtlasEdge, back: () => void): HTMLElement[] {
    const t = model.types[e.from];
    const seen = t?.seen, filled = e.filled;
    const sampled = t?.count != null && seen != null && t.count > seen;
    const toNames = e.to.map(c => typeName(model, c));
    // From the type that has it to the types it holds: two rows, so that several targets wrap under each other.
    const trail = el('div', 'at-trail',
      el('span', 'at-trail-k', 'From'), el('div', 'at-trail-v', chipBtn(model, e.from)),
      el('span', 'at-trail-k', srText(' references '), 'To'),
      el('div', 'at-trail-v', ...(e.to.length ? e.to.map(c => chipBtn(model, c)) : [el('span', 'at-rr-none', 'No target seen yet')])));
    trail.setAttribute('aria-label', `${typeName(model, e.from)} references ${toNames.length ? toNames.join(', ') : 'nothing seen yet'}`);
    const badges = el('div', 'at-badges',
      badge(e.builtIn ? 'Built-in' : 'Configured', e.builtIn ? 'A reference BMP has on every object of this type' : 'A reference property configured on this server'),
      badge(e.multi ? 'Multiselect' : 'Single'),
      e.historical ? badge('Historical') : null,
      e.advanced ? badge('Advanced', 'Its objects come from an expression') : null);
    // Where the types at the other end come from, said plainly; the details on hover.
    const seenNote = e.to.length && !e.declared
      ? attrs(el('p', 'at-note at-seen', 'Found in what its objects hold.'), { title: `The property names no type. These are the types its objects hold, looked at on ${seen != null ? plural(seen, 'object') : 'its objects'} of ${typeName(model, e.from)}.` })
      : null;
    const fig = (label: string, value: string, title: string) => attrs(el('div', 'at-fig', el('span', 'at-fig-v', value), el('span', 'at-fig-l', label)), { title });
    const figures = filled != null && seen != null
      ? el('div', 'at-figs',
        el('div', 'at-figs-row',
          fig('Filled', num(filled), `${plural(filled, 'object')} hold something in it`),
          fig('Empty', num(Math.max(0, seen - filled)), `${plural(Math.max(0, seen - filled), 'object')} hold nothing in it`),
          fig(sampled ? 'Looked at' : 'Objects', num(seen), sampled ? `The first ${plural(seen, 'object')} of ${num(t!.count!)}` : `${plural(seen, 'object')} of ${typeName(model, e.from)}`)),
        bar(seen ? filled / seen : 0, 'at-figs-bar'),
        sampled ? el('p', 'at-note', `The first ${num(seen)} of ${plural(t!.count!, 'object')}.`) : null)
      : el('p', 'at-note', 'Not counted');
    const target = e.to[0];
    const route = target ? btn('ui-btn primary', undefined, () => actions.routeBetween(e.from, target), 'Route') : null;
    if (route && e.to.length > 1) route.title = `From ${typeName(model, e.from)} to ${typeName(model, target)}`;
    const objects = target ? btn('ui-btn', undefined, () => actions.showObjects(e.from, e.prop, target), 'List objects') : null;
    if (objects) objects.title = `The objects of ${typeName(model, e.from)} and what ${e.prop} holds`;
    return [
      inspHead({ back, lead: kindIcon(e), title: e.label || e.prop, full: e.label || e.prop, sub: e.prop, mono: true }),
      trail, seenNote, badges, figures,
      actsRow(route, objects),
      usedIn(state, model, e.prop),
    ].filter((k): k is HTMLElement => k != null);
  }

  /** The pair view (All types, a number picked): the references between two types, both ways. */
  function cellView(state: AtlasState, model: AtlasModel, from: string, to: string): HTMLElement[] {
    const fromName = typeName(model, from), toName = typeName(model, to);
    const there = edgesBetween(model, from, to), back = from === to ? [] : edgesBetween(model, to, from);
    return [
      inspHead({ title: refLine(fromName, toName), full: `${fromName} references ${toName}`, count: plural(there.length + back.length, 'reference'), sub: from === to ? from : `${from} · ${to}`, mono: true }),
      actsRow(btn('ui-btn primary at-btn-n', fromName, () => actions.pickType(from), 'One type'), btn('ui-btn', undefined, () => actions.routeBetween(from, to), 'Route')),
      ...refSections(state, model, `cell:${from}>${to}`, there, back, () => false),
    ].filter((k): k is HTMLElement => k != null);
  }

  /** All types, nothing picked: what the grid holds. */
  /** All types, nothing picked: how to read the grid (the counts are in the header). */
  function overview(): HTMLElement[] {
    const sample = (n: number | null, dark = false) => {
      const c = el('span', `at-cell at-lg-cell${n == null ? ' none' : ''}${dark ? ' dark' : ''}`, n == null ? '' : String(n));
      if (n != null) c.style.setProperty('--a', String(Math.min(1, 0.12 + 0.2 * Math.log2(n + 1))));
      c.setAttribute('aria-hidden', 'true');
      return c;
    };
    const item = (mark: HTMLElement, text: string) => el('li', 'at-lg-i', el('span', 'at-lg-m', mark), el('span', '', text));
    return [inspHead({ title: 'How to read the grid', full: 'How to read the grid', close: false }),
      el('ul', 'at-lg',
        item(sample(3), 'A row references a column: the number is how many reference properties.'),
        item(el('span', 'at-lg-pair', sample(1), sample(8, true)), 'Darker: more references.'),
        item(sample(null), 'Empty: no reference.'),
        item(el('span', 'at-ct', '43'), 'Objects of the type.')),
      el('p', 'at-note', 'Pick a number to see its references, or a name to see the type.')];
  }

  // ── One type ────────────────────────────────────────────────────

  function sideCard(model: AtlasModel, cls: string, edges: AtlasEdge[], on: boolean, title: string): HTMLButtonElement {
    const t = model.types[cls];
    return tip(btn(`at-card${on ? ' on' : ''}`, undefined, () => actions.pickType(cls), glyph(cls),
      el('span', 'at-card-n', typeName(model, cls)), el('span', 'at-card-v', plural(edges.length, 'ref')), t?.count != null ? objectsTitle(el('span', 'at-ct', num(t.count)), t.count) : null),
    () => [tipTitle(typeName(model, cls), cls), tipLine('Objects', t?.count != null ? num(t.count) : ''), ...edgeList(model, title, edges)]);
  }

  const colCap = (text: string, n: number) => el('div', 'at-colcap', el('span', '', text), el('span', 'at-colcap-n', num(n)));

  function renderType(state: AtlasState, model: AtlasModel): void {
    const cls = state.focus;
    if (!cls) { redraw = null; main.replaceChildren(empty('Pick a type')); return; }
    const byFill = (a: AtlasEdge, b: AtlasEdge) => (b.filled ?? -1) - (a.filled ?? -1) || a.prop.localeCompare(b.prop);
    const own = model.edges.filter(e => e.from === cls).sort(byFill);
    const inBy = new Map<string, AtlasEdge[]>(), outBy = new Map<string, AtlasEdge[]>();
    for (const e of model.edges) if (e.to.includes(cls) && e.from !== cls) inBy.set(e.from, [...(inBy.get(e.from) ?? []), e]);
    for (const e of own) for (const t of e.to) if (t !== cls) outBy.set(t, [...(outBy.get(t) ?? []), e]);
    const picked = own.find(e => e.prop === state.prop) ?? null;
    const byRefs = (m: Map<string, AtlasEdge[]>) => [...m].sort((a, b) => b[1].length - a[1].length || typeName(model, a[0]).localeCompare(typeName(model, b[0])));

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'at-lines');
    const leftCards = new Map<string, HTMLElement>(), rightCards = new Map<string, HTMLElement>(), rowEls = new Map<string, HTMLElement>();
    const ins = part(byRefs(inBy), SIDE_SHOWN, ['type', cls, 'in']);
    const outs = part(byRefs(outBy), SIDE_SHOWN, ['type', cls, 'out'], ([c]) => picked?.to.includes(c) ?? false);
    const left = el('div', 'at-col', inBy.size ? colCap('Referenced by', inBy.size) : null);
    for (const [c, edges] of ins.shown) { const card = sideCard(model, c, edges.sort(byFill), false, 'References'); leftCards.set(c, card); left.append(card); }
    if (ins.toggle) left.append(ins.toggle);
    const right = el('div', 'at-col', outBy.size ? colCap('References', outBy.size) : null);
    for (const [c, edges] of outs.shown) { const card = sideCard(model, c, edges, picked?.to.includes(c) ?? false, 'References'); rightCards.set(c, card); right.append(card); }
    if (outs.toggle) right.append(outs.toggle);

    const t = model.types[cls];
    const headRow = tip(btn(`at-focus-h${picked ? '' : ' on'}`, undefined, () => actions.pickProp(cls, null), glyph(cls, 18),
      el('span', 'at-focus-n', typeName(model, cls)), t?.count != null ? objectsTitle(el('span', 'at-ct', num(t.count)), t.count) : null), () => typeTip(model, cls));
    const focus = el('div', 'at-focus', headRow);
    const rows = part(own, ROWS_SHOWN, ['type', cls, 'rows'], e => e.prop === state.prop);
    for (const e of rows.shown) {
      const row = tip(btn(`at-row${e.prop === state.prop ? ' on' : ''}${e.filled === 0 ? ' zero' : ''}`, undefined, () => actions.pickProp(cls, e.prop === state.prop ? null : e.prop),
        el('span', 'at-row-p', e.prop), e.to.includes(cls) ? el('span', 'at-tag', 'itself') : null, fillMeter(model, e)),
      () => edgeTip(state, model, e));
      rowEls.set(e.prop, row);
      focus.append(row);
    }
    if (rows.toggle) { rows.toggle.classList.add('at-row-more'); focus.append(rows.toggle); }
    if (own.length === 0) focus.append(el('div', 'at-row-none', 'No references'));
    const star = el('div', 'at-star', svg, left, el('div', 'at-mid', focus), right);
    main.replaceChildren(star);

    redraw = () => {
      const box = star.getBoundingClientRect();
      svg.replaceChildren();
      svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
      const f = focus.getBoundingClientRect();
      for (const card of leftCards.values()) link(svg, box, card.getBoundingClientRect(), f, 'at-e');
      for (const [c, card] of rightCards) if (!picked?.to.includes(c)) link(svg, box, f, card.getBoundingClientRect(), 'at-e');
      const r = picked ? rowEls.get(picked.prop)?.getBoundingClientRect() : undefined;
      if (picked && r) for (const c of picked.to) { const card = rightCards.get(c); if (card) link(svg, box, f, card.getBoundingClientRect(), 'at-e hot', undefined, r.top + r.height / 2); }
    };
    redraw();
  }

  /** Open a hit's code at one line, and mark its row (and keep it marked). */
  function openHit(h: UsageHit, n: number | undefined, row: HTMLElement): void {
    lastHit = `${h.rid}|${h.codeProp}|${n ?? 0}`;
    for (const m of insp.querySelectorAll('.at-uo.on, .at-ul.on')) m.classList.remove('on');
    row.classList.add('on');
    row.closest('.at-uh')?.querySelector('.at-uo')?.classList.add('on');
    actions.openHit(h, n);
  }

  /** One object whose code reads the property: its name, the property holding the code when it is not
   *  the group's (`groupProp`, said once on the group's head), then the lines, each on up to two lines. */
  function hitBlock(h: UsageHit, context: string, groupProp: string): HTMLElement {
    const key = `${h.rid}|${h.codeProp}|`;
    const obj = tip(btn(`at-uo${lastHit.startsWith(key) ? ' on' : ''}`, undefined, () => openHit(h, h.lines[0]?.n, obj),
      el('span', 'at-uo-n', h.name || h.businessId || h.type), h.codeProp !== groupProp ? el('span', 'at-uo-p', h.codeProp) : null),
    () => [tipTitle(h.name || h.businessId || h.type, h.type), tipLine('ID', h.businessId), tipLine('Parent', h.where), tipLine('Property', h.codeProp), tipLine('Lines', num(h.uses))]);
    obj.setAttribute('aria-label', `${h.name || h.businessId || h.type}, ${h.codeProp}: open the code`);
    const where = `${context}|${key}`;
    const f = foldPart(h.lines, HIT_LINES, lists.isOpen('use', context, where));
    const lines = f.shown.map(l => {
      const b = btn(`at-ul${lastHit === `${key}${l.n}` ? ' on' : ''}`, undefined, () => openHit(h, l.n, b), el('span', 'at-ul-n', String(l.n)), el('code', 'at-ul-t', l.text));
      b.title = `Line ${l.n}: ${l.text}`;
      return b;
    });
    const hidden = h.lines.length - f.shown.length;
    const toggle = f.toggle ? btn('at-more at-ul-more', undefined, () => { lists.toggle('use', context, where); again(); }, hidden > 0 ? `${num(hidden)} more ${hidden === 1 ? 'line' : 'lines'}` : f.toggle) : null;
    const past = f.shown.length === h.lines.length && h.uses > h.lines.length ? el('p', 'at-note at-ul-past', `${plural(h.uses - h.lines.length, 'more line')} in the code`) : null;
    return el('div', 'at-uh', obj, ...lines, toggle, past);
  }

  /** The property most objects of a group hold the code in: named once, on the group's head. */
  const groupProp = (hits: readonly UsageHit[]): string => {
    const n = new Map<string, number>();
    for (const h of hits) n.set(h.codeProp, (n.get(h.codeProp) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? '';
  };

  /** "1,200 of 8,400 objects" while the code copy is read; "" before the first batch. */
  const usageRead = (u: AtlasUsage | null): string => {
    if (u?.state !== 'loading' || !u.read) return '';
    return u.toRead ? `${num(u.read)} of ${plural(u.toRead, 'object')}` : plural(u.read, 'object');
  };

  /** "About the code copy": opens the panel that explains it. */
  const aboutCopy = () => btn('at-link', undefined, () => setPanel(true), 'About the code copy');

  /** Where the server's code reads the property, from the code copy: per type of the object that holds the code, each object with its lines. */
  function usedIn(state: AtlasState, model: AtlasModel, prop: string): HTMLElement {
    const u = state.usage;
    if (!u || u.state === 'loading') return section('Used in', null, loadingNote('at-usage', 'Reading the code copy', el('span', 'at-uread', usageRead(u)), u?.since ?? null));
    if (u.state === 'none') {
      // While a copy is made, the shared progress (lib/copy-progress) says everything.
      if (u.making && copyProgress) return section('Used in', null, el('div', 'at-hint at-copying', copyProgress));
      const making = u.making ? el('p', 'at-note', u.making.toRead ? `${num(u.making.read)} of ${num(u.making.toRead)}` : '') : null;
      const make = u.canMake ? btn('ui-btn primary', undefined, () => actions.makeCopy(), state.copyPending ? 'Asking\u2026' : u.resume ? 'Resume' : 'Make a copy') : null;
      if (make) make.disabled = state.copyPending;
      return section('Used in', null, el('div', 'at-hint', el('p', '', u.reason), making, el('div', 'at-hint-acts', make, aboutCopy())));
    }
    const hits = u.byProp[prop] ?? [];
    const all = usageSummary(hits);
    // Where the list comes from: the copy of its date, and the way to update it.
    const updating = state.copy?.state === 'refreshing';
    const split = copySplit(u);
    const source = tip(el('span', '', `From the code copy${u.at ? ` of ${readDate(u.at)}` : ''}.${updating ? ' Updating it now.' : ''}`), () => [
      tipTitle('Code copy'), tipText(`${copyObjectsWords(u.objects)}${split ? `: ${split}` : ''}.`), tipText('It changes only when you update it.')]);
    const update = !updating && copyAction(state.copy) === 'update' ? copyActionButton(state, 'at-link') : null;
    const cover = el('p', 'at-note at-cover', source, update ? ' ' : null, update);
    if (hits.length === 0) return section('Used in', 0, noneLine('Not used in code'), cover);
    const context = `${prop}`;
    const nameOf = (type: string) => (model.types[type] ? typeName(model, type) : typeLabel(type));
    const box = el('div', 'at-ugs');
    const sum = el('p', 'at-use-sum');
    const fill = () => {
      const q = useQuery.get(context) ?? '';
      const shown = q ? filterHits(hits, q, nameOf) : hits;
      const s = usageSummary(shown);
      sum.textContent = q ? `${plural(s.uses, 'use')} in ${plural(s.objects, 'object')} of ${num(all.objects)}` : `${plural(all.uses, 'use')} in ${plural(all.objects, 'object')}`;
      const groups = groupHits(shown);
      box.replaceChildren(...(groups.length ? groups.map(g => {
        const open = !closedGroups.has(g.type);
        const prop = groupProp(g.hits);
        const objects = new Set(g.hits.map(h => h.rid)).size;
        const head = btn(`at-ug${open ? ' open' : ''}`, undefined, () => { if (open) closedGroups.add(g.type); else closedGroups.delete(g.type); fill(); },
          icon('i-chev', 'at-ug-c'), glyph(g.type, 14), line('at-ug-n', nameOf(g.type)), el('span', 'at-ug-p', prop), objectsTitle(el('span', 'at-ug-ct', num(objects)), objects));
        head.setAttribute('aria-expanded', String(open));
        if (!open) return el('div', 'at-ugrp', head);
        const f = foldPart(g.hits, HITS_SHOWN, lists.isOpen('use', context, g.type));
        return el('div', 'at-ugrp', head, ...f.shown.map(h => hitBlock(h, context, prop)),
          f.toggle ? btn('at-more at-ug-more', undefined, () => { lists.toggle('use', context, g.type); again(); }, f.toggle) : null);
      }) : [noneLine('Nothing matches')]));
    };
    fill();
    const find = all.objects > USE_FILTER_AT ? el('div', 'at-ifind', filterField('Filter uses', useQuery.get(context) ?? '', t => useQuery.set(context, t), fill)) : null;
    return section('Used in', null, sum, find, box, cover);
  }

  /** The inspector for the state: a reference, a type, a pair or a route. */
  function inspector(state: AtlasState, model: AtlasModel): HTMLElement[] {
    const find = (cls: string, prop: string) => model.edges.find(e => e.from === cls && e.prop === prop);
    if (state.ref) {
      const e = find(state.ref.cls, state.ref.prop);
      if (e) return refView(state, model, e, () => actions.closeRef());
    }
    if (state.view === 'type') {
      const cls = state.focus;
      if (!cls) return [];
      const e = state.prop ? find(cls, state.prop) : undefined;
      return e ? refView(state, model, e, () => actions.pickProp(cls, null)) : typeView(state, model, cls);
    }
    if (state.picked && (model.types[state.picked] || model.edges.some(e => e.from === state.picked || e.to.includes(state.picked!)))) return typeView(state, model, state.picked);
    if (state.view === 'all') return state.cell ? cellView(state, model, state.cell.from, state.cell.to) : overview();
    return routeInspector(state, model);
  }

  // ── Route ───────────────────────────────────────────────────────

  function typeSelect(model: AtlasModel, value: string | null, label: string, pick: (cls: string | null) => void): HTMLElement {
    const s = el('select', 'at-sel') as HTMLSelectElement;
    s.setAttribute('aria-label', label);
    s.append(new Option('Pick a type', ''));
    for (const cls of gridOrder(model).sort((a, b) => typeName(model, a).localeCompare(typeName(model, b)))) s.append(new Option(typeName(model, cls), cls));
    s.value = value ?? '';
    s.title = value ? typeName(model, value) : '';
    s.addEventListener('change', () => pick(s.value || null));
    return s;
  }

  /** A route with an end missing: the types the known end reaches in one or two steps, each with its
   *  number of routes; one click picks the other end. */
  function routeAsk(model: AtlasModel, from: string | null, to: string | null): HTMLElement {
    const known = from ?? to;
    if (!known) return empty('Pick two types');
    const dir = from ? 'from' : 'to';
    const reach = reachableTypes(model, known, dir);
    const name = typeName(model, known);
    if (reach.length === 0) return empty(from ? `No route from ${name}` : `No route to ${name}`, 'Not in one or two steps, with the types the filter shows.');
    const list = el('div', 'at-reach');
    for (const r of reach) {
      const b = tip(btn('at-reach-b', undefined, () => actions.routeBetween(from ? known : r.cls, from ? r.cls : known),
        glyph(r.cls, 14), el('span', 'at-reach-n', typeName(model, r.cls)), el('span', 'at-reach-c', plural(r.routes, 'route'))), () => typeTip(model, r.cls));
      b.setAttribute('aria-label', `${typeName(model, r.cls)}: ${plural(r.routes, 'route')} in one or two steps`);
      list.append(b);
    }
    return el('div', 'at-reach-box',
      el('h2', 'at-reach-h', from ? `Routes from ${name}` : `Routes to ${name}`),
      el('p', 'at-reach-t', from ? `Pick where to go. ${reach.length === 1 ? '1 type is' : `${num(reach.length)} types are`} reached in one or two steps.`
        : `Pick where to start. ${reach.length === 1 ? '1 type reaches' : `${num(reach.length)} types reach`} it in one or two steps.`),
      list);
  }

  function routeTip(state: AtlasState, model: AtlasModel, x: AtlasRoute): Array<HTMLElement | null> {
    const steps = x.steps.map((s, i) => {
      const owner = s.dir === 'out' ? x.classes[i] : x.classes[i + 1];
      const e = model.edges.find(d => d.from === owner && d.prop === s.prop);
      return el('div', 'at-tip-l', el('span', 'at-mono', stepLabel(s)), el('span', '', e ? filledOf(model, e) : ''));
    });
    return [tipTitle(typeTrail(x.classes.map(c => typeName(model, c)))), el('div', 'at-tip-c', 'Filled, per step'), ...steps,
      tipLine('The route', x.fill != null ? `about ${Math.round(x.fill * 100)} % filled` : ''),
      tipLine('Used in code', state.usage?.state === 'ready' ? plural(x.used, 'object') : '')];
  }

  function renderRoute(state: AtlasState, model: AtlasModel): void {
    const r = state.route;
    const pickers = el('div', 'at-ends', el('span', '', 'From'), typeSelect(model, r.from, 'From', c => actions.routeBetween(c, r.to)),
      btn('ui-ibtn', 'Other direction', () => actions.swapRoute(), icon('i-swap')),
      el('span', '', 'to'), typeSelect(model, r.to, 'To', c => actions.routeBetween(r.from, c)));
    if (!r.from || !r.to) {
      redraw = null;
      main.replaceChildren(el('div', 'at-route', pickers, routeAsk(model, r.from, r.to)));
      // One end is known ("Route from here"): the first type of the list takes the focus, unless the user
      // is in another field (the button pressed in the inspector is drawn again right after this).
      const active = document.activeElement;
      if ((r.from || r.to) && (!active || active === document.body || !active.isConnected || insp.contains(active))) main.querySelector<HTMLButtonElement>('.at-reach-b')?.focus();
      return;
    }
    const from = r.from, to = r.to;
    const chosen = pickedRoute(r);
    if (!chosen) { redraw = null; main.replaceChildren(el('div', 'at-route', pickers, empty('No route'))); return; }
    const direct = r.routes.filter(x => x.steps.length === 1);
    const via = new Map<string, AtlasRoute[]>();
    for (const x of r.routes) if (x.steps.length === 2) via.set(x.classes[1], [...(via.get(x.classes[1]) ?? []), x]);
    const rows = r.rows;
    const passed = (i: number, cls: string): string => {
      if (!rows || r.loading) return '';
      const n = new Set(rows.map(row => row[i]?.rid)).size;
      const total = model.types[cls]?.count;
      return r.scope === 'all' && total != null ? `${num(n)} of ${num(total)}` : num(n);
    };
    // A node: the step's number (or the type's glyph), the name, a count. Where the room is short the
    // count goes before the name does (atlas.css, .at-gcol container); the card on hover has both.
    const pill = (cls: string, on: boolean, step: number | null, note: string, noteTitle: string, pick: (() => void) | null, more: () => Array<HTMLElement | null>): HTMLElement => {
      const kids = [step != null ? el('i', '', String(step)) : glyph(cls, 14), el('span', 'at-pill-n', typeName(model, cls)), note ? attrs(el('small', '', note), { title: noteTitle || null }) : null];
      return tip(pick ? btn(`at-pill${on ? ' on' : ''}`, undefined, pick, ...kids) : el('div', `at-pill${on ? ' on' : ''}`, ...kids), more);
    };
    const passedTitle = (i: number, cls: string) => { const p = passed(i, cls); return p ? `${p} objects of ${typeName(model, cls)} on this route` : ''; };
    const two = chosen.steps.length === 2;
    const endTip = (i: number, cls: string) => () => [...typeTip(model, cls), tipLine('On this route', passed(i, cls) ? `${passed(i, cls)} objects` : '')];
    const fromPill = pill(from, true, 1, passed(0, from), passedTitle(0, from), null, endTip(0, from));
    const toPill = pill(to, true, two ? 3 : 2, passed(chosen.steps.length, to), passedTitle(chosen.steps.length, to), null, endTip(chosen.steps.length, to));
    const mids = new Map<string, HTMLElement>();
    const midCol = el('div', 'at-gcol');
    const ordered = [...via].sort((a, b) => r.routes.indexOf(a[1][0]) - r.routes.indexOf(b[1][0]));
    // The chosen type sits in the middle of the column, so its line runs straight.
    const chosenMid = two ? chosen.classes[1] : null;
    const midPart = part(ordered, MIDS_SHOWN, ['route', `${from}>${to}`, 'via'], ([c]) => c === chosenMid);
    const rest = midPart.shown.filter(([c]) => c !== chosenMid);
    const half = Math.ceil(rest.length / 2);
    const mine = midPart.shown.find(([c]) => c === chosenMid);
    const column = mine ? [...rest.slice(0, half), mine, ...rest.slice(half)] : midPart.shown;
    for (const [c, list] of column) {
      const on = c === chosenMid;
      const p = pill(c, on, on ? 2 : null, on ? passed(1, c) : plural(list.length, 'route'),
        on ? passedTitle(1, c) : `${plural(list.length, 'route')} via ${typeName(model, c)}`, () => actions.pickRoute(routeKey(list[0])), () => [
          tipTitle(typeName(model, c), c), el('div', 'at-tip-c', `${plural(list.length, 'route')} · filled`),
          ...list.slice(0, 6).map(x => el('div', 'at-tip-l', stepTrail(x, 'at-mono'), el('span', '', x.empty ? 'empty' : x.fill != null ? `${Math.round(x.fill * 100)} %` : ''))),
          more(list.length - 6)]);
      mids.set(c, p);
      midCol.append(p);
    }
    if (midPart.toggle) { midPart.toggle.classList.add('at-gmore'); midCol.append(midPart.toggle); }
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'at-lines');
    const labels = el('div', 'at-glabels');
    const graph = el('div', `at-graph${direct.length ? ' has-direct' : ''}`, svg, labels, el('div', 'at-gcol at-gend', fromPill), midCol, el('div', 'at-gcol at-gend', toPill));

    const canOne = state.home != null && state.home.cls === from;
    const code = routeEc(chosen.steps, r.start);
    const copy = btn('ui-btn', undefined, () => actions.copy(code, copy), icon('i-copy'), el('span', 'at-copy-t', 'Copy'));
    // "Objects 45": the rows read, one per way from a start object to an end object.
    const rowCount = rows && !r.loading ? Math.max(r.total, rows.length) : null;
    const rowsTabBtn = btn(`at-tab${r.tab === 'rows' ? ' on' : ''}`, undefined, () => actions.setTab('rows'),
      r.loading ? el('span', 'at-tab-l', spinner(), 'Objects') : 'Objects', rowCount != null ? el('span', 'at-tab-n', num(rowCount)) : null);
    if (rowCount != null) rowsTabBtn.title = `${plural(rowCount, 'row')}: one for each way from a ${typeName(model, from)} to a ${typeName(model, to)}`;
    const startFrom = (seg: HTMLElement) => el('span', 'at-startfrom', el('span', 'at-startfrom-l', 'Start from'), seg);
    const allLabel = `All ${pluralTypeName(typeName(model, from))}`;
    const tabs = el('div', 'at-tabs',
      rowsTabBtn,
      btn(`at-tab${r.tab === 'code' ? ' on' : ''}`, undefined, () => actions.setTab('code'), 'Extended Code'),
      el('span', 'at-grow'),
      r.tab === 'code'
        ? startFrom(segment('at-start', [['this.object', 'this.object'], ['this', 'this']], r.start, v => actions.setStart(v)))
        : startFrom(segment('', [['all', allLabel], ['one', 'This object']], r.scope, v => actions.setScope(v), canOne ? [] : ['one'])),
      copy,
      btn('ui-btn primary', undefined, () => actions.openCode(routeEc(chosen.steps, 'this.object'), canOne ? state.home?.rid : undefined), 'Open in Extended Code'));
    let body: HTMLElement;
    if (r.tab === 'code') body = el('pre', 'at-code', code);
    else if (r.loading) {
      const count = model.types[from]?.count;
      const start = r.scope === 'one' && canOne ? 'From one object'
        : count != null ? count > ATLAS_ROUTE_START ? `From the first ${num(ATLAS_ROUTE_START)} of ${plural(count, 'object')}` : `From ${plural(count, 'object')}` : null;
      body = loadingNote('at-pad', 'Reading the objects of this route', start, r.since);
    } else if (r.error) body = el('p', 'at-note at-pad', r.error);
    else if (!rows || rows.length === 0) body = el('p', 'at-note at-pad', 'No rows');
    else {
      const table = el('table', 'at-table');
      table.append(el('tr', '', ...chosen.classes.map(c => { const th = el('th', '', typeName(model, c)); th.title = `${typeName(model, c)} (${c})`; return th; })));
      let prev: AtlasObjectRef[] | null = null;
      for (const row of rows.slice(0, 200)) {
        const before = prev;
        table.append(el('tr', '', ...row.map((o, i) => el('td', '', tip(btn(`at-obj${before && before[i]?.rid === o.rid && i < row.length - 1 ? ' same' : ''}`, undefined, () => actions.openObject(o), o.name || o.id || o.rid),
          () => [tipTitle(o.name || o.id || o.rid, o.cls), tipLine('ID', o.id)])))));
        prev = row;
      }
      const big = r.scope === 'all' && (model.types[from]?.count ?? 0) > ATLAS_ROUTE_START;
      const note = `${big ? `First ${ATLAS_ROUTE_START} objects, 10 per step. ` : ''}${r.total > 200 ? `200 of ${num(r.total)} rows.` : ''}`.trim();
      body = el('div', 'at-rows', table, note ? el('p', 'at-note at-pad', note) : null);
    }
    main.replaceChildren(el('div', 'at-route', pickers, graph, el('div', 'at-sheet', tabs, body)));

    redraw = () => {
      const box = graph.getBoundingClientRect();
      svg.replaceChildren();
      labels.replaceChildren();
      svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
      const a = fromPill.getBoundingClientRect(), b = toPill.getBoundingClientRect();
      const width = (n: number) => 1.2 + 1.2 * Math.log2(n + 1);
      // A label sits in the gap it names and never on a node: it is as wide as the gap at most (cut with
      // an ellipsis); a gap too narrow for a readable label gets none (the route list and the cards say it).
      const label = (text: string, x: number, y: number, room: number, quiet = false) => {
        if (room < LABEL_MIN) return;
        const l = el('span', `at-glabel${quiet ? ' quiet' : ''}`, text);
        l.style.left = `${x}px`;
        l.style.top = `${y}px`;
        l.style.maxWidth = `${Math.floor(room)}px`;
        labels.append(l);
      };
      if (direct.length) {
        const x1 = a.left + a.width / 2 - box.left, x2 = b.left + b.width / 2 - box.left;
        path(svg, `M${x1} ${a.top - box.top} C${x1} 4 ${x2} 4 ${x2} ${b.top - box.top}`, two ? 'at-e dash' : 'at-e hot', two ? width(direct.length) : undefined);
        label(two ? `${num(direct.length)} direct` : stepLabel(chosen.steps[0]), (x1 + x2) / 2, 14, x2 - x1 - 16, two);
      }
      for (const [c, list] of via) {
        const pillEl = mids.get(c);
        if (c === chosenMid || !pillEl) continue;
        const m = pillEl.getBoundingClientRect();
        link(svg, box, a, m, 'at-e', width(new Set(list.map(x => x.steps[0].prop)).size));
        link(svg, box, m, b, 'at-e', width(new Set(list.map(x => x.steps[1].prop)).size));
      }
      const chosenEl = chosenMid ? mids.get(chosenMid) : undefined;
      if (chosenEl) {
        const m = chosenEl.getBoundingClientRect();
        link(svg, box, a, m, 'at-e hot');
        link(svg, box, m, b, 'at-e hot');
        // Under the line, in the middle of the gap between two nodes.
        const cy = (p: DOMRect, q: DOMRect) => (p.top + p.height / 2 + q.top + q.height / 2) / 2 - box.top + LABEL_BELOW;
        label(stepLabel(chosen.steps[0]), (a.right + m.left) / 2 - box.left, cy(a, m), m.left - a.right - 2 * LABEL_INSET);
        label(stepLabel(chosen.steps[1]), (m.right + b.left) / 2 - box.left, cy(m, b), b.left - m.right - 2 * LABEL_INSET);
      }
    };
    redraw();
  }

  function routeInspector(state: AtlasState, model: AtlasModel): HTMLElement[] {
    const r = state.route;
    if (!r.from || !r.to) {
      // One end known: the head names it, and the note asks only for the other.
      const known = r.from ?? r.to;
      if (!known) return [inspHead({ title: 'Route', full: 'Route', close: false }), el('p', 'at-note', 'Pick the two types the route joins.')];
      // The canvas asks for the other end; here the known end's summary.
      return typeView(state, model, known, false);
    }
    const chosen = pickedRoute(r);
    const chosenKey = chosen ? routeKey(chosen) : null;
    const list = part(r.routes, ROUTES_SHOWN, ['route', `${r.from}>${r.to}`, 'routes'], x => routeKey(x) === chosenKey);
    const fromName = typeName(model, r.from), toName = typeName(model, r.to);
    // Two lines: the start, then the arrow and the end; each name whole or cut at its own end. The
    // count is a bare figure, as on a type's head, with its unit on hover, so the start keeps the room.
    const title = el('span', 'at-ih-2', el('span', 'at-ih-l1', fromName), el('span', 'at-ih-l2', arrowIcon(), srText(' to '), toName));
    const out: HTMLElement[] = [inspHead({ title, full: `From ${fromName} to ${toName}`, count: String(r.routes.length), countTitle: `${plural(r.routes.length, 'route')} in one or two steps`, sub: `${r.from} \u00b7 ${r.to}`, mono: true })];
    if (r.routes.length === 0) { out.push(noneLine('No route in one or two steps')); return out; }
    const groups = new Map<string, AtlasRoute[]>();
    for (const x of list.shown) {
      const g = x.steps.length === 1 ? 'Direct' : `Via ${typeName(model, x.classes[1])}`;
      groups.set(g, [...(groups.get(g) ?? []), x]);
    }
    for (const [g, routes] of groups) {
      const total = r.routes.filter(x => (x.steps.length === 1 ? 'Direct' : `Via ${typeName(model, x.classes[1])}`) === g).length;
      out.push(section(g, total, ...routes.map(x => tip(btn(`at-rt${routeKey(x) === chosenKey ? ' on' : ''}${x.empty ? ' zero' : ''}`, undefined, () => actions.pickRoute(routeKey(x)),
        el('span', 'at-rt-top', stepTrail(x), routeMeter(x))), () => routeTip(state, model, x)))));
    }
    if (list.toggle) out.push(list.toggle);
    return out;
  }

  // ── Frame ───────────────────────────────────────────────────────

  /** The head and the strip of a running read; the reading view of a first open. */
  function live(state: AtlasState): void {
    const model = state.model ? shownModel(state.model, state.filter) : null;
    drawFilter(state);
    const types = model ? gridOrder(model).length : 0;
    root.classList.toggle('busy', state.reading);
    refresh.setAttribute('aria-disabled', String(state.reading));
    refresh.classList.toggle('turning', state.reading);
    const f = refreshFacts(state);
    refresh.setAttribute('aria-description', `${refreshSentence(f)}${f.copy ? ` Code copy: ${f.copy}.` : ''}`);
    drawCopy(state);
    // While a read runs, the strip below says what runs and which copy is in use.
    if (state.reading) { read.textContent = ''; read.title = ''; }
    else if (model && state.fetchedAt) {
      const failed = state.error ? 'Read failed. ' : '';
      read.textContent = `${failed}${readSummary(types, model.edges.length, state.fetchedAt)}`;
      read.title = state.error ?? '';
    } else { read.textContent = ''; read.title = ''; }

    const p = state.progress;
    const at = p?.startedAt ?? state.readSince;
    const stepText = p ? progressLine(p) : 'Starting';
    const share = p ? progressShare(p) : 0;
    strip.hidden = !(state.reading && model);
    if (state.reading && model) {
      let t = strip.querySelector<HTMLElement>('.at-ptext');
      if (!t) {
        t = el('span', 'at-ptext');
        strip.replaceChildren(spinner(), t, el('span', 'at-pstep'), since(at), el('span', 'at-pbar', el('i')));
      }
      t.textContent = `Reading the types again. The types read ${readDate(state.fetchedAt ?? Date.now())} stay in use until the read ends.`;
    } else strip.replaceChildren();
    for (const s of root.querySelectorAll<HTMLElement>('.at-pstep')) s.textContent = stepText;
    for (const b of root.querySelectorAll<HTMLElement>('.at-pbar > i')) b.style.width = `${Math.round(share * 100)}%`;
    for (const e of root.querySelectorAll<HTMLElement>('.at-el')) if (at != null && e.closest('.at-progress, .at-first')) e.dataset.since = String(at);
    for (const u of root.querySelectorAll<HTMLElement>('.at-uread')) u.textContent = usageRead(state.usage);
    tick();
  }

  function render(state: AtlasState): void {
    lastState = state;
    hideTip();
    server.textContent = state.server;
    server.title = state.server;
    seg.replaceChildren(...views.map(([v, label]) => btn(`at-seg-b${state.view === v ? ' on' : ''}`, undefined, () => actions.setView(v), label)));
    notice.hidden = !state.notice;
    notice.classList.toggle('ok', !!state.noticeOk);
    notice.setAttribute('role', state.noticeOk ? 'status' : 'alert');
    notice.replaceChildren(el('span', '', state.notice ?? ''), btn('ui-ibtn ui-ibtn-sm', 'Close', () => actions.dismissNotice(), icon('i-x')));
    // Narrow pages put the inspector over the grid (atlas.css): there it shows only what is picked.
    root.dataset.view = state.view;
    root.classList.toggle('picked', !!(state.cell || state.picked || state.ref));
    if (input.value !== state.query) input.value = state.query;
    menu.hidden = state.matches.length === 0;
    menu.replaceChildren(...state.matches.map(m => m.kind === 'type'
      ? btn('at-menu-b', undefined, () => actions.pickType(m.cls), glyph(m.cls, 14), el('span', 'at-menu-n', m.name), el('span', 'ui-id', m.cls))
      : btn('at-menu-b', undefined, () => actions.pickProp(m.cls, m.prop), el('span', 'at-menu-n at-mono', m.prop), el('span', 'ui-id', m.name))));

    const full = state.model;
    const model = full ? shownModel(full, state.filter) : null;
    if (!model) {
      redraw = null;
      insp.replaceChildren();
      main.replaceChildren(state.reading
        ? el('div', 'ui-empty at-first', el('p', 'ui-empty-title', 'Reading the types of this server'),
          el('p', 'ui-empty-text at-pstep'), el('span', 'at-pbar wide', el('i')),
          el('p', 'ui-empty-text', 'Atlas opens when the read ends. ', since(state.readSince)))
        : empty('Not read', state.error ?? '', el('div', 'ui-empty-actions', btn('ui-btn', undefined, () => actions.refresh(), 'Try again'))));
    } else {
      if (state.view === 'all') renderAll(state, model);
      else if (state.view === 'type') renderType(state, model);
      else renderRoute(state, model);
      insp.replaceChildren(...inspector(state, model));
    }
    live(state);
  }

  return { render, live, focusSearch: () => input.focus(), mark };
}
