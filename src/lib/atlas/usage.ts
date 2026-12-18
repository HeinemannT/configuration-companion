/**
 * Where a reference property is used in the server's Extended Code, from the
 * local code copy (lib/code-index-store.ts): the objects whose code reads the
 * property (`.controls`, `rref(controls)`). Read-only and local: no server
 * request. Without a copy there is no answer, and Atlas says so in the place
 * of the list.
 *
 * A property is found by its ID in the text, so a property of another type
 * with the same ID is counted too, and a read built from text at run time is
 * not found.
 */
import type { CodeIndexStatus } from '../messages';
import { copyPhaseView, copyProblemView } from '../copy-status-text';
import { readDate } from '../read-date';
import type { CodeIndexStore, IndexedObject } from '../code-index-store';

export interface UsageHit {
  rid: string;
  type: string;
  name: string;
  businessId: string;
  /** "Grandparent › Parent". */
  where: string;
  /** The property of the object that holds the code. */
  codeProp: string;
  /** The lines that read the property: line number (from 1) and the line, trimmed and cut. At most USAGE_LINES_KEPT. */
  lines: UsageLine[];
  /** Lines that read the property, also past the ones kept. */
  uses: number;
}

export interface UsageLine { n: number; text: string }

/** Lines kept per hit, and the length a line is cut to: the copy is in memory, the list keeps only what it shows. */
export const USAGE_LINES_KEPT = 20;
export const USAGE_LINE_CHARS = 160;

export type AtlasUsage =
  /** The copy is being read: `read` of `toRead` objects (0 when the copy does not say), since `since`. */
  | { state: 'loading'; read?: number; toRead?: number; since?: number }
  /** `objects`: every object of the copy; `underOrgs`: of them, the ones under the organisation root
   *  (organisation instances), which the code search window leaves out unless asked. */
  | { state: 'ready'; byProp: Record<string, UsageHit[]>; objects: number; underOrgs: number; at: number | null }
  /** No copy to read: `reason` in the words of the code search window; `canMake` when the user can make one; `making` while one is made. */
  | { state: 'none'; reason: string; canMake: boolean; making?: { read: number; toRead: number }; resume?: boolean };

const READ = /(?:\.(?!rref\()|\brref\(\s*)([A-Za-z_][A-Za-z0-9_]*)/g;

/** The IDs `code` reads as a property or through `rref`, each once. */
export function propsRead(code: string, wanted: ReadonlySet<string>): string[] {
  const found = new Set<string>();
  for (const m of code.matchAll(READ)) if (wanted.has(m[1])) found.add(m[1]);
  return [...found];
}

/** Per property of `found`, the lines of `code` that read it (numbered from 1), and how many. */
export function linesReading(code: string, found: readonly string[]): Map<string, { lines: UsageLine[]; uses: number }> {
  const out = new Map(found.map(p => [p, { lines: [] as UsageLine[], uses: 0 }]));
  const lines = code.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const on = new Set<string>();
    for (const m of lines[i].matchAll(READ)) if (out.has(m[1])) on.add(m[1]);
    for (const p of on) {
      const e = out.get(p)!;
      e.uses += 1;
      if (e.lines.length < USAGE_LINES_KEPT) {
        const t = lines[i].trim();
        e.lines.push({ n: i + 1, text: t.length > USAGE_LINE_CHARS ? `${t.slice(0, USAGE_LINE_CHARS - 1)}\u2026` : t });
      }
    }
  }
  // A read written over two lines (`rref(\n x)`) is found in the whole text only: one use, no line.
  for (const e of out.values()) if (e.uses === 0) e.uses = 1;
  return out;
}

/** Add the hits of one batch of stored objects. */
export function addUsage(byProp: Record<string, UsageHit[]>, batch: readonly IndexedObject[], wanted: ReadonlySet<string>): void {
  for (const o of batch) {
    for (const [codeProp, code] of Object.entries(o.code)) {
      const found = propsRead(code, wanted);
      if (!found.length) continue;
      for (const [prop, { lines, uses }] of linesReading(code, found)) {
        (byProp[prop] ??= []).push({ rid: o.rid, type: o.type, name: o.name, businessId: o.businessId, where: o.where, codeProp, lines, uses });
      }
    }
  }
}

/** Why there is no usage, from the state of the code copy. */
export function noUsage(st: Pick<CodeIndexStatus, 'state' | 'progress' | 'error' | 'problem'> | null): Extract<AtlasUsage, { state: 'none' }> {
  switch (st?.state) {
    case 'building': return { state: 'none', reason: 'Making the code copy', canMake: false, making: { read: st.progress?.read ?? 0, toRead: st.progress?.toRead ?? 0 } };
    case 'paused': return { state: 'none', reason: 'The code copy is not complete. It was stopped.', canMake: true, resume: true };
    case 'failed': return { state: 'none', reason: st.problem ? copyProblemView(st.problem).sentence : st.error || 'Code copy failed', canMake: true };
    case 'unavailable': return { state: 'none', reason: 'No code copy possible on this server', canMake: false };
    case 'none': return { state: 'none', reason: 'No code copy of this server', canMake: true };
    default: return { state: 'none', reason: 'Code copy state unknown', canMake: false };
  }
}

/** The code copy in a few words, for Atlas's header: the state, its date or
 *  how far it is. `tone` picks the quiet mark beside it. */
export interface CopyHeadline { text: string; tone: 'none' | 'ready' | 'busy' | 'problem' }

export function copyHeadline(st: CodeIndexStatus | null, now = Date.now()): CopyHeadline | null {
  if (!st) return null;
  const date = st.syncedAt ?? st.builtAt;
  switch (st.state) {
    case 'none': return { text: 'No code copy', tone: 'none' };
    case 'unavailable': return { text: 'No code copy possible', tone: 'none' };
    case 'building':
    case 'refreshing': {
      // Listing: how many objects were found (no share yet); then the share read; then writing.
      const ph = copyPhaseView(st, now);
      const what = st.state === 'building' ? 'Making the copy' : 'Updating the copy';
      if (ph?.current === 'list') return { text: ph.short ? `Listing objects: ${ph.short}` : what, tone: 'busy' };
      if (ph?.current === 'write') return { text: `${what}: writing`, tone: 'busy' };
      return { text: ph?.short ? `${what} ${ph.short}` : what, tone: 'busy' };
    }
    case 'paused': return { text: 'Code copy not complete', tone: 'problem' };
    case 'failed': return st.builtAt
      ? { text: `Code copy from ${readDate(date)}`, tone: 'problem' }
      : { text: st.problem ? copyProblemView(st.problem, now).title : 'The copy could not be made', tone: 'problem' };
    case 'ready': return { text: `Code copy from ${readDate(date)}`, tone: st.problem ? 'problem' : 'ready' };
    default: return null;
  }
}

/** What the user can do with the copy now: make one, resume one that was
 *  stopped, or update a complete one. Null while one runs (its progress has
 *  Stop) and where none can be made. */
export function copyAction(st: CodeIndexStatus | null): 'make' | 'resume' | 'update' | null {
  switch (st?.state) {
    case 'none': return 'make';
    case 'paused': return 'resume';
    case 'ready': return 'update';
    case 'failed': return st.builtAt ? 'update' : st.progress?.toRead ? 'resume' : 'make';
    default: return null;
  }
}

/** Where each of `props` is used, from the copy `st` describes. `onBatch` hears how many objects were read so far. */
export async function readUsage(store: CodeIndexStore, st: CodeIndexStatus | null, props: Iterable<string>, onBatch?: (read: number) => void): Promise<AtlasUsage> {
  if (!st || (st.state !== 'ready' && st.state !== 'refreshing')) return noUsage(st);
  const wanted = new Set(props);
  const byProp: Record<string, UsageHit[]> = {};
  let objects = 0, underOrgs = 0;
  await store.scan(st.environment, batch => {
    objects += batch.length;
    for (const o of batch) if (o.root === 'organisation') underOrgs += 1;
    addUsage(byProp, batch, wanted);
    onBatch?.(objects);
  }, 400);
  return { state: 'ready', byProp, objects, underOrgs, at: st.syncedAt ?? st.builtAt };
}

/** How often each property is used: what the route ranking takes. */
export function usageCounts(usage: AtlasUsage | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (usage?.state === 'ready') for (const [prop, hits] of Object.entries(usage.byProp)) out[prop] = hits.length;
  return out;
}

/** The hits of one property by the type of the object that holds the code, the largest group first. */
export function groupHits(hits: readonly UsageHit[]): Array<{ type: string; hits: UsageHit[]; uses: number }> {
  const by = new Map<string, UsageHit[]>();
  for (const h of hits) by.set(h.type, [...(by.get(h.type) ?? []), h]);
  return [...by].map(([type, list]) => ({ type, hits: list, uses: list.reduce((n, h) => n + h.uses, 0) }))
    .sort((a, b) => b.hits.length - a.hits.length || a.type.localeCompare(b.type));
}

/** "37 uses in 14 objects": the lines and the objects of `hits`. */
export function usageSummary(hits: readonly UsageHit[]): { uses: number; objects: number } {
  return { uses: hits.reduce((n, h) => n + h.uses, 0), objects: new Set(hits.map(h => h.rid)).size };
}

/** The hits whose object, type, property or one of whose lines contains every word of `text`. */
export function filterHits(hits: readonly UsageHit[], text: string, typeName: (type: string) => string = t => t): UsageHit[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...hits];
  return hits.filter(h => {
    const hay = `${h.name} ${h.businessId} ${h.type} ${typeName(h.type)} ${h.codeProp} ${h.lines.map(l => l.text).join(' ')}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}
