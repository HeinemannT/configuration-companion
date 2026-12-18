/**
 * The words for the local code copy ("Keep a copy on this computer") that
 * more than one page shows: how far a copy is (copy-progress.ts), why one
 * stopped (CodeCopyProblem) and what Companion keeps in the server's memory.
 * Pure: driven by a CodeIndexStatus and the time, no messaging, no DOM.
 *
 * Wording: plain BMP words, short sentences, no em dashes. Every sentence
 * says where the thing it counts lives: on this computer (the copy, in this
 * browser profile) or on the server (its memory, its load).
 */

import type { CodeCopyProblem, CodeIndexStatus } from './messages';
import { dateTimeText, timeOfDay } from './coverage-line';
import { mbPhrase } from './script-ledger';

const fmt = (n: number): string => String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const plural = (n: number, one: string, many = `${one}s`): string => `${fmt(n)} ${n === 1 ? one : many}`;

/** "42 s", "3 min 20 s", "1 h 5 min". */
export function durationWords(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** "4.3 M", "850 K", "120" characters. */
export function charsWords(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} M`;
  if (n >= 10_000) return `${Math.round(n / 1_000)} K`;
  return fmt(n);
}

/** Size of code text on this computer: "1.2 MB", "380 KB". */
export function sizeWords(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1_000))} KB`;
}

/** A sync of the copy runs now. */
export const copyRunning = (s: Pick<CodeIndexStatus, 'state'> | null | undefined): boolean => s?.state === 'building' || s?.state === 'refreshing';

/** Where the read of a running sync started counting, so the time left
 *  rests on what was measured in this sync (copy-progress keeps it).
 *  `moved`: when the read count last went up (the pace is measured to
 *  there, not to the clock's tick); `left`: the estimate on screen, kept
 *  steady by `steadyLeft` and counted down between statuses. */
export interface ReadMark { at: number; read: number; toRead: number; moved?: number; left?: LeftEstimate | null }

/** Time left in ms, as it stood at `at`. */
export interface LeftEstimate { ms: number; at: number }

export interface CopyProgressView {
  /** "Making the copy", "Refreshing the copy", "Copying stopped". */
  title: string;
  /** One short line of what happens now. */
  line: string;
  /** 0..1 when the total is known; null: not known yet (indeterminate). */
  fraction: number | null;
  /** Elapsed time ("2 min 14 s") and the time left when it can be told
   *  from this sync's own pace. */
  facts: string[];
  /** What is there on hover: the place read now, the characters, the
   *  requests sent and a wait of the load governor with what is left of it. */
  detail: string[];
  /** The load governor holds the work back now. */
  waiting: boolean;
  /** The work runs (Stop applies). */
  running: boolean;
}

/** The progress of the copy in words (null: nothing to show). */
export function copyProgressView(s: CodeIndexStatus, now = Date.now(), mark: ReadMark | null = null): CopyProgressView | null {
  const running = copyRunning(s);
  const p = s.progress;
  if (!running && !(s.state === 'paused' && p?.toRead)) return null;
  const refresh = s.state === 'refreshing';
  const title = !running ? 'Copying stopped' : refresh ? 'Refreshing the copy' : 'Making the copy';
  const reading = p?.phase === 'reading' && p.toRead > 0;
  const fraction = reading || (!running && p?.toRead) ? Math.min(1, p!.read / p!.toRead) : p?.phase === 'done' ? 1 : null;
  // The line says the step and its count only. While listing there is no share
  // (the total is not known); the place, the size, the requests and the waits are on hover.
  let line: string;
  if (!running) line = `${fmt(p!.read)} of ${plural(p!.toRead, 'object')} read. Resume continues from there.`;
  else if (!p || p.phase === 'listing') line = listingWords(p?.listed ?? 0, refresh);
  else if (p.phase === 'done' || (reading && p.read >= p.toRead)) line = 'Writing the copy on this computer.';
  else if (reading) line = `Reading the code: ${fmt(p.read)} of ${plural(p.toRead, 'object')}.`;
  else line = 'Reading the code.';
  const facts: string[] = [];
  if (running && p?.startedAt) facts.push(durationWords(now - p.startedAt));
  const left = running ? timeLeft(s, now, mark) : null;
  if (left) facts.push(left);
  const detail: string[] = [];
  const waiting = running && !!s.wait && s.wait.until > now;
  if (waiting) {
    const wait = durationWords(s.wait!.until - now);
    detail.push(s.wait!.kind === 'slow' ? `The server answers slowly. Companion waits ${wait} before the next request.` : `Companion keeps its load on the server low. Waiting ${wait}.`);
  }
  if (running && p?.sources && p.sources > 1) detail.push(`${p.place ? `${p.place}: ` : ''}place ${fmt(Math.min(p.sources, Math.max(1, p.source ?? 1)))} of ${fmt(p.sources)}`);
  if (p?.chars) detail.push(`${charsWords(p.chars)} characters read`);
  if (p?.posts) detail.push(`${plural(p.posts, 'request')} to the server`);
  return { title, line, fraction, facts, detail, waiting, running };
}

/** "Listing objects: 3,613 found." (an update first asks what changed). */
function listingWords(listed: number, refresh: boolean): string {
  if (!listed) return refresh ? 'Asking the server what changed.' : 'Listing objects.';
  return `Listing objects: ${fmt(listed)} found.`;
}

/** Where a step of the copy is: done, running now, held back by the load
 *  governor, stopped by the user, or still to come. */
export type CopyStepState = 'done' | 'now' | 'wait' | 'stop' | 'todo';

/** The three steps every sync goes through, in order. */
export interface CopyStep { key: 'list' | 'read' | 'write'; label: string; state: CopyStepState }

/** One place of a copy that is listed or read place by place. `fill`: the
 *  share of it read (0..1), null while that is not known (it is listed). */
export interface CopyPart { state: 'done' | 'now' | 'todo'; fill: number | null; label: string }

export interface CopyPhaseView {
  steps: CopyStep[];
  /** The places in order, when the server's code is gone through place by
   *  place (more than one); null: one read of everything. */
  parts: CopyPart[] | null;
  /** Where the work is on the track, 0..1; null: not known (indeterminate). */
  at: number | null;
  /** Short words for a compact status: "42 %" while reading, "3,613 found"
   *  while listing (no share before the reading starts), "". */
  short: string;
  /** The step that runs (or stopped) now. */
  current: CopyStep['key'];
}

const STEP_LABELS: Record<CopyStep['key'], string> = { list: 'Listing', read: 'Reading', write: 'Writing' };

/** What the copy does now as steps and places, for the animation: only what
 *  the status reports (phase, counts, place), never a guess. Null when there
 *  is nothing to show (as copyProgressView). */
export function copyPhaseView(s: CodeIndexStatus, now = Date.now()): CopyPhaseView | null {
  const running = copyRunning(s);
  const p = s.progress;
  if (!running && !(s.state === 'paused' && p?.toRead)) return null;
  const waiting = running && !!s.wait && s.wait.until > now;
  const reading = p?.phase === 'reading' && p.toRead > 0;
  const writing = p?.phase === 'done' || (reading && p.read >= p.toRead);
  const current: CopyStep['key'] = !running ? 'read' : writing ? 'write' : reading ? 'read' : 'list';
  const order: Array<CopyStep['key']> = ['list', 'read', 'write'];
  const at = order.indexOf(current);
  const nowState: CopyStepState = !running ? 'stop' : waiting ? 'wait' : 'now';
  const steps = order.map((key, i): CopyStep => ({ key, label: STEP_LABELS[key], state: i < at ? 'done' : i === at ? nowState : 'todo' }));

  // Place by place: the copy names the place it reads (perSource), or the
  // listing counts the places it lists.
  const n = p?.sources ?? 0;
  const byPlace = running && n > 1 && (!!p?.place || p?.phase === 'listing');
  const found = current === 'list' && p?.listed ? `${fmt(p.listed)} found` : '';
  if (!byPlace || !p) {
    const fraction = reading || (!running && p?.toRead) ? Math.min(1, p!.read / p!.toRead) : p?.phase === 'done' ? 1 : null;
    const short = fraction != null ? `${Math.floor(fraction * 100)} %` : found;
    return { steps, parts: null, at: fraction, short, current };
  }
  const cur = Math.min(n, Math.max(1, p.source ?? 1));
  const fill = writing ? 1 : reading && p.place ? Math.min(1, p.read / p.toRead) : null;
  const parts = Array.from({ length: n }, (_, i): CopyPart => {
    const k = i + 1;
    const label = k === cur && p.place ? p.place : `Place ${fmt(k)} of ${fmt(n)}`;
    return k < cur ? { state: 'done', fill: 1, label } : k === cur ? { state: 'now', fill, label } : { state: 'todo', fill: 0, label };
  });
  const share = (cur - 1 + (fill ?? 0)) / n;
  return { steps, parts, at: share, short: current === 'list' ? found : `${Math.floor(share * 100)} %`, current };
}

/** The time left from this sync's own pace (the average since `mark`,
 *  measured to the moment the read count last went up), as it stood then.
 *  Null until at least 10 s and 2 % of the objects were read since `mark`,
 *  and never source by source (the next place's size is not known). */
export function paceLeft(s: CodeIndexStatus, mark: ReadMark | null, now: number): LeftEstimate | null {
  const p = s.progress;
  if (!p || p.phase !== 'reading' || !p.toRead || !mark || mark.toRead !== p.toRead) return null;
  if (p.sources && p.sources > 1 && p.place) return null;
  const at = mark.moved ?? now;
  const done = p.read - mark.read;
  const ms = at - mark.at;
  if (ms < 10_000 || done < Math.max(1, p.toRead * 0.02)) return null;
  return { ms: ((p.toRead - p.read) / done) * ms, at };
}

/** An estimate goes up only on clear evidence: by more than a minute and a
 *  fifth of what it was. Below that the shown one keeps counting down. */
const RISE_MS = 60_000;
const RISE_SHARE = 0.2;

/**
 * The estimate to show after a new measurement. The shown one counts down
 * with the clock; a new one that is lower replaces it (the copy goes faster
 * than thought), a new one that is higher replaces it only when it is higher
 * by more than a minute and a fifth. So the time left never goes up by a
 * little from one status to the next, which is what made it jitter: the
 * pace of a batch read differs from the next one's by a few per cent.
 */
export function steadyLeft(shown: LeftEstimate | null | undefined, next: LeftEstimate | null): LeftEstimate | null {
  if (!next) return shown ?? null;
  if (!shown) return next;
  const counted = shown.ms - (next.at - shown.at);
  if (next.ms <= counted) return next;
  return next.ms - counted > Math.max(RISE_MS, counted * RISE_SHARE) ? next : { ms: counted, at: next.at };
}

/**
 * Time left in coarse steps, rounded up so that a countdown only ever goes
 * down a step: under a minute, whole minutes to 10 min, 5 min steps to an
 * hour, then quarter hours. An estimate from a pace is not finer than that.
 */
export function leftWords(ms: number): string {
  if (ms < 60_000) return 'less than a minute left';
  const min = ms / 60_000;
  const step = min <= 10 ? 1 : min <= 60 ? 5 : 15;
  return `about ${durationWords(Math.ceil(min / step) * step * 60_000)} left`;
}

/** "about 3 min left", from this sync's own pace (paceLeft), the shown
 *  estimate counted down to `now`; never while the load governor waits. */
export function timeLeft(s: CodeIndexStatus, now: number, mark: ReadMark | null): string | null {
  if (s.wait && s.wait.until > now) return null;
  const est = paceLeft(s, mark, now);
  if (!est) return null;
  const shown = mark?.left ?? est;
  return leftWords(shown.ms - (now - shown.at));
}

/** What the page offers for a problem: `retry`, worded by the page (Try
 *  again, Resume or Refresh). */
export type CopyProblemAction = 'retry';

export interface CopyProblemView {
  title: string;
  sentence: string;
  /** Where the thing it is about lives. */
  where: 'server' | 'computer';
  actions: CopyProblemAction[];
  /** The retry is held back until this time (an overload cool-down). */
  retryAt?: number;
  /** The reason as it came, for Details. */
  detail?: string;
}

/** A problem in words, with what helps. */
export function copyProblemView(pr: CodeCopyProblem, now = Date.now()): CopyProblemView {
  const names = (pr.sources ?? []).join(', ');
  const detail = pr.detail ? { detail: pr.detail } : {};
  switch (pr.kind) {
    case 'overload': {
      const until = pr.until ?? now;
      const later = until > now;
      return {
        title: 'The server is overloaded',
        sentence: `The server answered like an overloaded one, so copying stopped. ${later ? `Companion sends it no background work until ${timeOfDay(until, now)}.` : 'The pause is over.'} Searches still read the server.`,
        where: 'server', actions: ['retry'], ...(later ? { retryAt: until } : {}), ...detail,
      };
    }
    case 'unavailable':
      return { title: 'No copy of this server', sentence: 'This server cannot be copied: it has no bulk read. Searches read the code from the server.', where: 'server', actions: [], ...detail };
    case 'too-large':
      return { title: 'The copy cannot be completed', sentence: `${names || 'One place'} alone holds more code than one read can hold. What was copied so far stays on this computer; searches read the server.`, where: 'server', actions: [], ...detail };
    case 'not-listed':
      return { title: 'Some code was not listed', sentence: `The server did not list the code of ${names || 'some places'}. The copy on this computer is not complete for them.`, where: 'server', actions: ['retry'], ...detail };
    case 'busy':
      return { title: 'A copy is already being made', sentence: 'Companion is making a copy of this server for another server profile. It makes one at a time per server. Try again when it is done.', where: 'computer', actions: ['retry'] };
    default:
      return { title: 'The copy could not be made', sentence: 'Copying stopped on an error. What is on this computer stays as it was.', where: 'computer', actions: ['retry'], ...detail };
  }
}

/** The note about Companion's parsed scripts in the server's memory. */
export function serverScriptsSentence(sc: NonNullable<CodeIndexStatus['serverScripts']>, now = Date.now()): string {
  const since = sc.since != null ? ` Counted since ${dateTimeText(sc.since, now)}${sc.restartSeen ? ', the last server restart Companion saw' : ''}.` : '';
  return `Companion has left about ${fmt(sc.entries)} parsed scripts (${mbPhrase(sc.bytes)}) in this server's memory, not disk space on this computer, and starts the count again by itself when it sees the server restart. Other background work that needs a new script waits; a copy you start does not.${since}`;
}
