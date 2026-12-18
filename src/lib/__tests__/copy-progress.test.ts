// @vitest-environment happy-dom
/**
 * The shared progress of the local code copy (copy-progress.ts) and its
 * words (copy-status-text.ts): driven by a CodeIndexStatus and the clock
 * only. Phase in words, n of m on a determinate bar (indeterminate while the
 * total is unknown), requests and elapsed time, the time left only once this
 * sync's own pace tells it, the governor's waits with a countdown, Stop.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCopyProgress } from '../copy-progress';
import { copyPhaseView, copyProblemView, copyProgressView, durationWords, leftWords, serverScriptsSentence, steadyLeft, timeLeft } from '../copy-status-text';
import type { CodeIndexStatus } from '../messages';

const T0 = new Date(2026, 10, 27, 14, 0).getTime();
const base: CodeIndexStatus = { environment: 'p1@https://bmp.test/W/', state: 'building', syncedAt: null, builtAt: null, objects: 0, bytes: 0, pending: 0, version: 1 };
const st = (more: Partial<CodeIndexStatus>): CodeIndexStatus => ({ ...base, ...more });

describe('the words', () => {
  it('durations read as people say them', () => {
    expect(durationWords(4_000)).toBe('4 s');
    expect(durationWords(134_000)).toBe('2 min 14 s');
    expect(durationWords(120_000)).toBe('2 min');
    expect(durationWords(3_900_000)).toBe('1 h 5 min');
  });

  it('listing, reading, writing: the step and its count on the line; the place, size and requests on hover', () => {
    expect(copyProgressView(st({ progress: { phase: 'listing', read: 0, toRead: 0, startedAt: T0 } }), T0 + 4_000)).toMatchObject({ title: 'Making the copy', line: 'Listing objects.', fraction: null, facts: ['4 s'] });
    // Listing: how many were found, no share and no place on the line.
    expect(copyProgressView(st({ progress: { phase: 'listing', read: 0, toRead: 0, listed: 8400, source: 3, sources: 12 } }), T0)).toMatchObject({ line: 'Listing objects: 8,400 found.', fraction: null, detail: ['place 3 of 12'] });
    expect(copyProgressView(st({ progress: { phase: 'reading', read: 1240, toRead: 3573, chars: 4_300_000, posts: 42, startedAt: T0 } }), T0 + 134_000)).toMatchObject({
      line: 'Reading the code: 1,240 of 3,573 objects.', facts: ['2 min 14 s'], detail: ['4.3 M characters read', '42 requests to the server'], running: true,
    });
    expect(copyProgressView(st({ progress: { phase: 'reading', read: 400, toRead: 1200, place: 'Group', source: 3, sources: 12 } }), T0)).toMatchObject({ line: 'Reading the code: 400 of 1,200 objects.', detail: ['Group: place 3 of 12'] });
    expect(copyProgressView(st({ progress: { phase: 'reading', read: 10, toRead: 10 } }), T0)!.line).toBe('Writing the copy on this computer.');
    expect(copyProgressView(st({ state: 'refreshing', progress: { phase: 'listing', read: 0, toRead: 0 } }), T0)).toMatchObject({ title: 'Refreshing the copy', line: 'Asking the server what changed.' });
    expect(copyProgressView(st({ state: 'paused', progress: { phase: 'reading', read: 976, toRead: 1632 } }), T0)).toMatchObject({ title: 'Copying stopped', running: false, line: '976 of 1,632 objects read. Resume continues from there.' });
    expect(copyProgressView(st({ state: 'ready' }), T0)).toBeNull();
  });

  it('the governor\'s waits, with what is left of them, on hover; the line keeps the step', () => {
    expect(copyProgressView(st({ progress: { phase: 'reading', read: 1, toRead: 9 }, wait: { kind: 'budget', until: T0 + 4_000 } }), T0)).toMatchObject({ line: 'Reading the code: 1 of 9 objects.', detail: ['Companion keeps its load on the server low. Waiting 4 s.'], waiting: true });
    expect(copyProgressView(st({ progress: { phase: 'reading', read: 1, toRead: 9 }, wait: { kind: 'slow', until: T0 + 110_000 } }), T0)!.detail).toEqual(['The server answers slowly. Companion waits 1 min 50 s before the next request.']);
    // Over: the work line again.
    expect(copyProgressView(st({ progress: { phase: 'reading', read: 1, toRead: 9 }, wait: { kind: 'budget', until: T0 - 1 } }), T0)).toMatchObject({ waiting: false });
  });

  it('time left only from this sync\'s own pace: 10 s and 2 % at least', () => {
    const s = st({ progress: { phase: 'reading', read: 300, toRead: 1000 } });
    expect(timeLeft(s, T0 + 60_000, null)).toBeNull();
    expect(timeLeft(s, T0 + 5_000, { at: T0, read: 100, toRead: 1000 })).toBeNull();
    expect(timeLeft(s, T0 + 60_000, { at: T0, read: 295, toRead: 1000 })).toBeNull();
    // 200 objects a minute, 700 to go: about 4 min (3.5 rounded).
    expect(timeLeft(s, T0 + 60_000, { at: T0, read: 100, toRead: 1000 })).toBe('about 4 min left');
    expect(timeLeft(st({ progress: { phase: 'reading', read: 950, toRead: 1000 } }), T0 + 60_000, { at: T0, read: 100, toRead: 1000 })).toBe('less than a minute left');
  });

  it('time left in coarse steps, rounded up, so a countdown only goes down', () => {
    expect(leftWords(59_000)).toBe('less than a minute left');
    expect(leftWords(3.2 * 60_000)).toBe('about 4 min left');
    expect(leftWords(10 * 60_000)).toBe('about 10 min left');
    expect(leftWords(11 * 60_000)).toBe('about 15 min left');
    expect(leftWords(61 * 60_000)).toBe('about 1 h 15 min left');
  });

  it('a new estimate replaces the shown one when lower or clearly higher; a small rise keeps the countdown', () => {
    const shown = { ms: 300_000, at: T0 };
    // 10 s later the shown one stands at 290 s.
    expect(steadyLeft(shown, { ms: 250_000, at: T0 + 10_000 })).toEqual({ ms: 250_000, at: T0 + 10_000 });
    expect(steadyLeft(shown, { ms: 320_000, at: T0 + 10_000 })).toEqual({ ms: 290_000, at: T0 + 10_000 });
    expect(steadyLeft(shown, { ms: 420_000, at: T0 + 10_000 })).toEqual({ ms: 420_000, at: T0 + 10_000 });
    expect(steadyLeft(null, { ms: 1, at: T0 })).toEqual({ ms: 1, at: T0 });
    expect(steadyLeft(shown, null)).toBe(shown);
  });

  it('a problem says where it lives and what helps', () => {
    const o = copyProblemView({ kind: 'overload', until: T0 + 30 * 60_000, detail: 'HTTP 503' }, T0);
    expect(o).toMatchObject({ where: 'server', actions: ['retry'], retryAt: T0 + 30 * 60_000, detail: 'HTTP 503' });
    expect(o.sentence).toBe('The server answered like an overloaded one, so copying stopped. Companion sends it no background work until 14:30. Searches still read the server.');
    expect(copyProblemView({ kind: 'busy' }, T0)).toMatchObject({ where: 'computer', actions: ['retry'] });
    expect(copyProblemView({ kind: 'too-large', sources: ['Group'] }, T0).actions).toEqual([]);
    expect(copyProblemView({ kind: 'not-listed', sources: ['Portal'] }, T0).sentence).toBe('The server did not list the code of Portal. The copy on this computer is not complete for them.');
    // Where the 13 MB are: on the server, not on this computer.
    expect(serverScriptsSentence({ entries: 213, bytes: 13_000_000, since: null, restartSeen: false }, T0)).toBe('Companion has left about 213 parsed scripts (about 13 MB) in this server\'s memory, not disk space on this computer, and starts the count again by itself when it sees the server restart. Other background work that needs a new script waits; a copy you start does not.');
  });

  it('plain words: no em dash, no "index"', () => {
    const src = readFileSync(join(__dirname, '..', 'copy-status-text.ts'), 'utf8') + readFileSync(join(__dirname, '..', 'copy-progress.ts'), 'utf8');
    const strings = [...src.matchAll(/'([^'\n]*)'|`([^`]*)`/g)].map(m => m[1] ?? m[2]);
    expect(strings.filter(t => /—/.test(t))).toEqual([]);
    expect(strings.filter(t => /\bindex(es|ed)?\b/i.test(t))).toEqual([]);
  });
});

describe('the steps and places of the animation', () => {
  const states = (s: CodeIndexStatus, now = T0) => copyPhaseView(s, now)!.steps.map(x => `${x.key}:${x.state}`);

  it('one step after the other, from the phase the worker reports', () => {
    expect(states(st({}))).toEqual(['list:now', 'read:todo', 'write:todo']);
    expect(states(st({ progress: { phase: 'listing', read: 0, toRead: 0, listed: 300 } }))).toEqual(['list:now', 'read:todo', 'write:todo']);
    expect(states(st({ progress: { phase: 'reading', read: 10, toRead: 90 } }))).toEqual(['list:done', 'read:now', 'write:todo']);
    expect(states(st({ progress: { phase: 'reading', read: 90, toRead: 90 } }))).toEqual(['list:done', 'read:done', 'write:now']);
    expect(states(st({ progress: { phase: 'done', read: 90, toRead: 90 } }))).toEqual(['list:done', 'read:done', 'write:now']);
    expect(copyPhaseView(st({}))!.steps.map(x => x.label)).toEqual(['Listing', 'Reading', 'Writing']);
  });

  it('a wait of the load governor holds the running step; a stopped copy shows where it stopped', () => {
    const waiting = st({ progress: { phase: 'reading', read: 1, toRead: 9 }, wait: { kind: 'budget', until: T0 + 4_000 } });
    expect(states(waiting)).toEqual(['list:done', 'read:wait', 'write:todo']);
    expect(states(waiting, T0 + 5_000)).toEqual(['list:done', 'read:now', 'write:todo']);
    expect(states(st({ state: 'paused', progress: { phase: 'reading', read: 976, toRead: 1632 } }))).toEqual(['list:done', 'read:stop', 'write:todo']);
    expect(copyPhaseView(st({ state: 'ready' }))).toBeNull();
  });

  it('one read: no places, the bar at n of m, "42 %"; nothing known while listing', () => {
    expect(copyPhaseView(st({ progress: { phase: 'reading', read: 420, toRead: 1000 } }))).toMatchObject({ parts: null, at: 0.42, short: '42 %' });
    expect(copyPhaseView(st({ progress: { phase: 'listing', read: 0, toRead: 0 } }))).toMatchObject({ parts: null, at: null, short: '' });
  });

  it('place by place: the places before are done, the one now fills with its own count, the rest wait', () => {
    const v = copyPhaseView(st({ progress: { phase: 'reading', read: 300, toRead: 1200, place: 'Group', source: 3, sources: 4 } }))!;
    expect(v.parts!.map(x => [x.state, x.fill])).toEqual([['done', 1], ['done', 1], ['now', 0.25], ['todo', 0]]);
    expect(v.parts![2].label).toBe('Group');
    expect(v.parts![3].label).toBe('Place 4 of 4');
    expect(v.at).toBeCloseTo((2 + 0.25) / 4);
    expect(v.short).toBe('56 %');
    // Listed place by place: the place being listed has no fill yet.
    const l = copyPhaseView(st({ progress: { phase: 'listing', read: 0, toRead: 0, listed: 800, source: 2, sources: 5 } }))!;
    expect(l.parts!.map(x => [x.state, x.fill])).toEqual([['done', 1], ['now', null], ['todo', 0], ['todo', 0], ['todo', 0]]);
    expect(l.at).toBe(0.2);
    expect(l.short).toBe('800 found');
    // Read in one go after a listing of several places: one bar.
    expect(copyPhaseView(st({ progress: { phase: 'reading', read: 5, toRead: 10, source: 5, sources: 5 } }))!.parts).toBeNull();
  });
});

describe('the component', () => {
  it('a determinate bar with the mark on its leading edge, reading; Stop calls back', () => {
    let now = T0;
    const onStop = vi.fn();
    const p = createCopyProgress({ onStop, now: () => now });
    document.body.append(p.el);
    expect(p.el.hidden).toBe(true);
    p.update(st({ progress: { phase: 'reading', read: 250, toRead: 1000, posts: 12, startedAt: T0 } }));
    expect(p.el.hidden).toBe(false);
    expect(p.el.style.getPropertyValue('--cp')).toBe('0.25');
    expect(p.el.hasAttribute('data-known')).toBe(true);
    expect(p.el.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('25');
    expect(p.el.querySelector('.crev-cp-rider')!.getAttribute('data-mood')).toBe('read');
    expect(p.el.querySelector('.crev-cp-rider svg')).not.toBeNull();
    expect(p.el.querySelector('.crev-cp-title')!.textContent).toBe('Making the copy');
    const stop = p.el.querySelector<HTMLButtonElement>('.crev-cp-stop')!;
    expect(stop.hidden).toBe(false);
    stop.click();
    expect(onStop).toHaveBeenCalledOnce();
    // 20 s later, 200 more read: the time left appears.
    now = T0 + 20_000;
    p.update(st({ progress: { phase: 'reading', read: 450, toRead: 1000, posts: 20, startedAt: T0 } }));
    expect(p.el.querySelector('.crev-cp-facts')!.textContent).toBe('20 s · less than a minute left');
    // The requests are on hover.
    expect(p.el.title).toBe('20 requests to the server');
    p.destroy();
  });

  it('the time left does not jitter: ticks between statuses count it down, batches of uneven pace never raise it a little', () => {
    vi.useFakeTimers();
    try {
      let now = T0;
      const p = createCopyProgress({ now: () => now });
      const left = () => /(about .* left|less than a minute left)/.exec(p.el.querySelector('.crev-cp-facts')!.textContent ?? '')?.[1] ?? null;
      const minutes = (t: string) => t.startsWith('less') ? 0 : Number(/about (\d+) min/.exec(t)![1]);
      let read = 0;
      const status = () => st({ progress: { phase: 'reading', read, toRead: 6_000, startedAt: T0 } });
      p.update(status());
      const seen: string[] = [];
      // A batch every 4 s of 60 to 110 objects (BMP's batch reads differ that much); the page's clock ticks each second between.
      const sizes = [100, 60, 110, 70, 105, 65, 100, 60, 110, 70, 105, 65, 100, 60, 110, 70, 105, 65, 100, 60];
      for (const n of sizes) {
        for (let i = 0; i < 4; i++) {
          now += 1_000;
          vi.advanceTimersByTime(1_000);
          if (i === 3) { read += n; p.update(status()); }
          const t = left();
          if (t) seen.push(t);
        }
      }
      expect(seen.length).toBeGreaterThan(40);
      const mins = seen.map(minutes);
      // Never up, not once.
      for (let i = 1; i < mins.length; i++) expect(mins[i], seen.join(' | ')).toBeLessThanOrEqual(mins[i - 1]);
      p.destroy();
    } finally { vi.useRealTimers(); }
  });

  it('indeterminate while the total is unknown; a wait rests the mark; a finished copy hides it', () => {
    const p = createCopyProgress({ now: () => T0 });
    p.update(st({ progress: { phase: 'listing', read: 0, toRead: 0 } }));
    expect(p.el.hasAttribute('data-known')).toBe(false);
    expect(p.el.querySelector('[role="progressbar"]')!.hasAttribute('aria-valuenow')).toBe(false);
    // No onStop: no Stop.
    expect(p.el.querySelector<HTMLButtonElement>('.crev-cp-stop')!.hidden).toBe(true);
    p.update(st({ progress: { phase: 'reading', read: 1, toRead: 9 }, wait: { kind: 'budget', until: T0 + 4_000 } }));
    expect(p.el.hasAttribute('data-wait')).toBe(true);
    expect(p.el.querySelector('.crev-cp-rider')!.hasAttribute('data-mood')).toBe(false);
    p.update(st({ state: 'ready', builtAt: T0, syncedAt: T0 }));
    expect(p.el.hidden).toBe(true);
    p.destroy();
  });

  it('lights the running step and splits the bar per place, without making the parts again for each status', () => {
    const p = createCopyProgress({ now: () => T0 });
    p.update(st({ progress: { phase: 'reading', read: 300, toRead: 1200, place: 'Group', source: 3, sources: 4 } }));
    const steps = [...p.el.querySelectorAll<HTMLElement>('.crev-cp-step')];
    expect(steps.map(s => s.dataset.state)).toEqual(['done', 'now', 'todo']);
    expect(steps[1].getAttribute('aria-current')).toBe('step');
    expect(p.el.hasAttribute('data-parts')).toBe(true);
    const parts = [...p.el.querySelectorAll<HTMLElement>('.crev-cp-part')];
    expect(parts.map(x => x.dataset.state)).toEqual(['done', 'done', 'now', 'todo']);
    expect(parts[2].style.getPropertyValue('--pf')).toBe('0.25');
    expect(p.el.style.getPropertyValue('--cp')).toBe('0.5625');
    p.update(st({ progress: { phase: 'reading', read: 600, toRead: 1200, place: 'Group', source: 3, sources: 4 } }));
    expect(p.el.querySelectorAll('.crev-cp-part')[2]).toBe(parts[2]);
    expect(parts[2].style.getPropertyValue('--pf')).toBe('0.5');
    // One read: no parts.
    p.update(st({ progress: { phase: 'reading', read: 1, toRead: 4 } }));
    expect(p.el.hasAttribute('data-parts')).toBe(false);
    expect(p.el.querySelectorAll('.crev-cp-part')).toHaveLength(0);
    p.destroy();
  });

  it('a page can name the update of a complete copy in its own words', () => {
    const p = createCopyProgress({ onStop: () => {}, now: () => T0, refreshTitle: 'Updating the copy', refreshStopTitle: 'Stop the update.' });
    p.update(st({ state: 'refreshing', progress: { phase: 'listing', read: 0, toRead: 0 } }));
    expect(p.el.querySelector('.crev-cp-title')!.textContent).toBe('Updating the copy');
    expect(p.el.querySelector<HTMLButtonElement>('.crev-cp-stop')!.title).toBe('Stop the update.');
    // Without them, the code search window's words.
    const q = createCopyProgress({ onStop: () => {}, now: () => T0 });
    q.update(st({ state: 'refreshing', progress: { phase: 'listing', read: 0, toRead: 0 } }));
    expect(q.el.querySelector('.crev-cp-title')!.textContent).toBe('Refreshing the copy');
    p.destroy(); q.destroy();
  });

  it('its stylesheet has no dark variant and stops moving under reduced motion', () => {
    const css = readFileSync(join(__dirname, '..', '..', 'styles', 'copy-progress.css'), 'utf8');
    expect(css).not.toMatch(/dark/i);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    // Movement by transform and opacity: no width or left in a transition or a keyframe.
    expect(css).not.toMatch(/transition:[^;]*\b(width|left)\b/);
    expect([...css.matchAll(/@keyframes[^{]*\{([\s\S]*?)\n\}/g)].map(m => m[1]).join('')).not.toMatch(/\b(width|left):/);
  });
});
