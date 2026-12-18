/**
 * How far a read of the Atlas model is, and how the page says it. The service
 * worker reports a step with a count where one is known (handlers/atlas.ts,
 * ATLAS_PROGRESS); the page words it. Everything here is pure.
 *
 *  1. properties: the configured reference properties and the types they are on (one script);
 *  2. builtin: the built-in types and their built-in references (BMP's field
 *     description, one request per type; builtin.ts);
 *  3. held: per type, what its references hold and how many objects fill them;
 *  4. counts: the objects of the types that are only referenced or have no
 *     connection (a few types per script).
 */

import { readDate } from '../read-date';

export type AtlasReadStep ='properties' | 'builtin' | 'held' | 'counts';

export interface AtlasReadProgress {
  step: AtlasReadStep;
  /** Types done in this step, of `total`. Both 0 where the step has no count. */
  done: number;
  total: number;
  /** When the read started (worker clock, ms). */
  startedAt: number;
}

const STEPS: readonly AtlasReadStep[] = ['properties', 'builtin', 'held', 'counts'];
const STEP_TEXT: Record<AtlasReadStep, string> = {
  properties: 'Reference properties',
  builtin: 'Built-in types',
  held: 'What the references hold',
  counts: 'Objects per type',
};
/** The share of the whole read each step takes: the held step is most of it (measured on Steadfast before the built-in step; its share is an estimate). */
const WEIGHT: Record<AtlasReadStep, [number, number]> = { properties: [0, 0.06], builtin: [0.06, 0.2], held: [0.2, 0.9], counts: [0.9, 1] };

const num = (n: number) => n.toLocaleString('en-US');

/** How much of the whole read is done, 0 to 1. */
export function progressShare(p: AtlasReadProgress): number {
  const [a, b] = WEIGHT[p.step];
  const inStep = p.total > 0 ? Math.min(1, Math.max(0, p.done / p.total)) : 0;
  return a + (b - a) * inStep;
}

/** "Step 3 of 4: What the references hold, 12 of 140 types". */
export function progressLine(p: AtlasReadProgress): string {
  const step = `Step ${STEPS.indexOf(p.step) + 1} of ${STEPS.length}: ${STEP_TEXT[p.step]}`;
  return p.total > 0 ? `${step}, ${num(p.done)} of ${num(p.total)} ${p.total === 1 ? 'type' : 'types'}` : step;
}

/** "0.4 s", "6.2 s", "42 s", "2 min 5 s". */
export function elapsedText(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  if (s < 10) return `${s.toFixed(1)} s`;
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${Math.round(s - m * 60)} s`;
}

/** "284 types · 1,912 references · read 19 Nov 14:32": the date in the form
 *  every dated thing on the page uses (readDate); how long the read took is
 *  on the refresh card. Without a date, the counts only. */
export function readSummary(types: number, references: number, readAt?: number | null): string {
  const counts = `${num(types)} ${types === 1 ? 'type' : 'types'} · ${num(references)} ${references === 1 ? 'reference' : 'references'}`;
  return readAt != null ? `${counts} · read ${readDate(readAt)}` : counts;
}

/**
 * A reporter that passes progress on, at most every `everyMs`, but always a
 * new step and the last type of a step. The page draws what it gets, so
 * dropped reports in between lose nothing.
 */
export function progressReporter(send: (p: AtlasReadProgress) => void, now: () => number = Date.now, everyMs = 200): (p: AtlasReadProgress) => void {
  let lastAt = -Infinity;
  let lastStep: AtlasReadStep | null = null;
  return p => {
    const t = now();
    if (p.step !== lastStep || (p.total > 0 && p.done >= p.total) || t - lastAt >= everyMs) {
      lastAt = t;
      lastStep = p.step;
      send(p);
    }
  };
}
