/**
 * What Atlas shows of its model: by kind of type (Enterprise objects, built-in
 * objects, or both), by kind of reference (configured, built-in, or both),
 * and whether types without connections are shown. The default shows every
 * type that has a connection: a reference to, or from, another shown type.
 *
 * `filterModel` gives the model the three views and the finder draw; the
 * model itself stays whole. `filterCounts` gives the numbers next to the
 * options. The choice is kept per server: `readFilter` / `writeFilter` in
 * extension storage (FILTER_STORE_KEY, in the local-data inventory: removed
 * with its server profile and by "Reset all"). `loadFilter` / `saveFilter`
 * are the earlier page-localStorage form (FILTER_KEY), which the worker cannot
 * reach or remove; `readFilter` moves an entry found there once.
 */
import { typeKind, type AtlasEdge, type AtlasModel, type AtlasTypeKind } from './model';

export type AtlasKindChoice = 'both' | AtlasTypeKind;
export type AtlasRefChoice = 'both' | 'configured' | 'builtin';

export interface AtlasFilter {
  types: AtlasKindChoice;
  refs: AtlasRefChoice;
  /** Show the types that have no connection under the other choices. */
  unconnected: boolean;
}

export const DEFAULT_FILTER: Readonly<AtlasFilter> = Object.freeze({ types: 'both', refs: 'both', unconnected: false });

/** A stored or sent filter, checked: anything unknown is the default. */
export function cleanFilter(raw: unknown): AtlasFilter {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof AtlasFilter, unknown>>;
  return {
    types: v.types === 'enterprise' || v.types === 'builtin' ? v.types : 'both',
    refs: v.refs === 'configured' || v.refs === 'builtin' ? v.refs : 'both',
    unconnected: v.unconnected === true,
  };
}

/** Where the page keeps the choice: one entry per server (its environment token). */
export const FILTER_KEY = 'crev-atlas-filter';

/** The choice kept for `environment` in `storage`; the default when there is none or it cannot be read. */
export function loadFilter(storage: Pick<Storage, 'getItem'> | null, environment: string): AtlasFilter {
  try {
    const all = JSON.parse(storage?.getItem(FILTER_KEY) ?? '{}') as Record<string, unknown>;
    return cleanFilter(all && typeof all === 'object' ? all[environment] : null);
  } catch { return cleanFilter(null); }
}

/** Keep the choice for `environment`, next to the other servers' choices. */
export function saveFilter(storage: Pick<Storage, 'getItem' | 'setItem'> | null, environment: string, f: AtlasFilter): void {
  if (!storage) return;
  try {
    let all: Record<string, unknown> = {};
    try { const v = JSON.parse(storage.getItem(FILTER_KEY) ?? '{}') as unknown; if (v && typeof v === 'object' && !Array.isArray(v)) all = v as Record<string, unknown>; } catch { /* a broken entry is replaced */ }
    all[environment] = cleanFilter(f);
    storage.setItem(FILTER_KEY, JSON.stringify(all));
  } catch { /* storage blocked: the choice lasts while the page is open */ }
}

/** Where the choice is kept now: chrome.storage.local, one entry per
 *  environment token (`profileId@server`). local-data.ts: 'entries'. */
export const FILTER_STORE_KEY = 'crev_atlas_filter_v1';

/** The part of chrome.storage.local the filter uses. */
export interface FilterStore {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

function extensionStore(): FilterStore | null {
  try { return typeof chrome !== 'undefined' && chrome.storage?.local ? chrome.storage.local : null; } catch { return null; }
}

async function storedFilters(store: FilterStore): Promise<Record<string, unknown>> {
  const v = (await store.get(FILTER_STORE_KEY))?.[FILTER_STORE_KEY];
  return v && typeof v === 'object' && !Array.isArray(v) ? { ...(v as Record<string, unknown>) } : {};
}

/** The choice kept for `environment`; the default when there is none or it
 *  cannot be read. An entry still in the page's localStorage (`legacy`, the
 *  earlier form) is moved to extension storage and removed there. */
export async function readFilter(
  environment: string,
  store: FilterStore | null = extensionStore(),
  legacy: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = null,
): Promise<AtlasFilter> {
  if (!store) return loadFilter(legacy, environment);
  try {
    const all = await storedFilters(store);
    if (Object.hasOwn(all, environment)) return cleanFilter(all[environment]);
    const old = legacyEntry(legacy, environment);
    if (old === undefined) return cleanFilter(null);
    const f = cleanFilter(old);
    all[environment] = f;
    await store.set({ [FILTER_STORE_KEY]: all });
    dropLegacyEntry(legacy, environment);
    return f;
  } catch { return cleanFilter(null); }
}

/** Keep the choice for `environment`, next to the other servers' choices. */
export async function writeFilter(environment: string, f: AtlasFilter, store: FilterStore | null = extensionStore()): Promise<void> {
  if (!store || !environment) return;
  try {
    const all = await storedFilters(store);
    all[environment] = cleanFilter(f);
    await store.set({ [FILTER_STORE_KEY]: all });
  } catch { /* storage unavailable: the choice lasts while the page is open */ }
}

function legacyEntry(legacy: Pick<Storage, 'getItem'> | null, environment: string): unknown {
  try {
    const all = JSON.parse(legacy?.getItem(FILTER_KEY) ?? '{}') as unknown;
    return all && typeof all === 'object' && Object.hasOwn(all, environment) ? (all as Record<string, unknown>)[environment] : undefined;
  } catch { return undefined; }
}

function dropLegacyEntry(legacy: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null, environment: string): void {
  if (!legacy) return;
  try {
    const all = JSON.parse(legacy.getItem(FILTER_KEY) ?? '{}') as Record<string, unknown>;
    delete all[environment];
    if (Object.keys(all).length) legacy.setItem(FILTER_KEY, JSON.stringify(all));
    else legacy.removeItem(FILTER_KEY);
  } catch { legacy.removeItem(FILTER_KEY); }
}

export const isDefaultFilter = (f: AtlasFilter): boolean => f.types === 'both' && f.refs === 'both' && !f.unconnected;

const refKindOk = (e: AtlasEdge, refs: AtlasRefChoice) => refs === 'both' || (refs === 'builtin') === (e.builtIn === true);
const typeKindOk = (cls: string, types: AtlasKindChoice) => types === 'both' || typeKind(cls) === types;

/** Every class the model knows: the ones with references, the ones referenced and the ones read without any. */
function classesOf(model: AtlasModel): Set<string> {
  const all = new Set(Object.keys(model.types));
  for (const e of model.edges) { all.add(e.from); for (const t of e.to) all.add(t); }
  return all;
}

/** The edges the choice keeps, each with only the targets of a shown kind; an edge left without a target it had is dropped. */
function keptEdges(model: AtlasModel, f: AtlasFilter): AtlasEdge[] {
  const out: AtlasEdge[] = [];
  for (const e of model.edges) {
    if (!refKindOk(e, f.refs) || !typeKindOk(e.from, f.types)) continue;
    const to = e.to.filter(t => typeKindOk(t, f.types));
    if (e.to.length && !to.length) continue;
    out.push(to.length === e.to.length ? e : { ...e, to });
  }
  return out;
}

/** The types with a connection among `edges`: a reference with a known target, from either end. */
function connectedOf(edges: readonly AtlasEdge[]): Set<string> {
  const on = new Set<string>();
  for (const e of edges) if (e.to.length) { on.add(e.from); for (const t of e.to) on.add(t); }
  return on;
}

/** The model as the filter shows it. A reference with no known target stays on its type when the type is shown. */
export function filterModel(model: AtlasModel, f: AtlasFilter): AtlasModel {
  const edges = keptEdges(model, f);
  const on = connectedOf(edges);
  const shown = (cls: string) => typeKindOk(cls, f.types) && (f.unconnected || on.has(cls));
  const types = Object.fromEntries(Object.entries(model.types).filter(([cls]) => shown(cls)));
  return {
    ...model, types,
    edges: edges.filter(e => shown(e.from)),
    reverses: model.reverses.filter(r => shown(r.on)),
  };
}

export interface AtlasFilterCounts {
  /** Types shown per kind choice, under the other two choices as they are. */
  types: Record<AtlasKindChoice, number>;
  /** References shown per reference choice, under the other two choices. */
  refs: Record<AtlasRefChoice, number>;
  /** Types that have no reference under the kind and reference choices. */
  unconnected: number;
  /**
   * Types shown with both kinds but under neither kind alone: their only
   * references are to or from the other kind (a built-in Edit page only an
   * enterprise type references). With them the kinds add up to both:
   * `types.enterprise + types.builtin + acrossKinds.length === types.both`.
   */
  acrossKinds: string[];
}

const typeCount = (m: AtlasModel) => classesOf(m).size;

/** The numbers next to the options ("Enterprise objects 34"). */
export function filterCounts(model: AtlasModel, f: AtlasFilter): AtlasFilterCounts {
  const kinds: AtlasKindChoice[] = ['both', 'enterprise', 'builtin'];
  const refs: AtlasRefChoice[] = ['both', 'configured', 'builtin'];
  const withAll = filterModel(model, { ...f, unconnected: true });
  const without = filterModel(model, { ...f, unconnected: false });
  const byKind = Object.fromEntries(kinds.map(k => [k, classesOf(filterModel(model, { ...f, types: k }))])) as Record<AtlasKindChoice, Set<string>>;
  return {
    types: Object.fromEntries(kinds.map(k => [k, byKind[k].size])) as Record<AtlasKindChoice, number>,
    refs: Object.fromEntries(refs.map(r => [r, filterModel(model, { ...f, refs: r }).edges.length])) as Record<AtlasRefChoice, number>,
    unconnected: typeCount(withAll) - typeCount(without),
    acrossKinds: [...byKind.both].filter(c => !byKind.enterprise.has(c) && !byKind.builtin.has(c)).sort(),
  };
}

/** How many choices differ from the default: the number on the Filter button. */
export const activeFilters = (f: AtlasFilter): number => Number(f.types !== 'both') + Number(f.refs !== 'both') + Number(f.unconnected);

/** Does the model have both kinds of reference: only then is the reference choice worth showing. */
export const hasBothRefKinds = (model: AtlasModel): boolean => model.edges.some(e => e.builtIn) && model.edges.some(e => !e.builtIn);

let memo: { model: AtlasModel; key: string; shown: AtlasModel } | null = null;
/** `filterModel`, kept for the last model and filter: the page and the view ask for it on every draw. */
export function shownModel(model: AtlasModel, f: AtlasFilter): AtlasModel {
  const key = `${f.types}|${f.refs}|${f.unconnected}`;
  if (memo?.model === model && memo.key === key) return memo.shown;
  memo = { model, key, shown: filterModel(model, f) };
  return memo.shown;
}
