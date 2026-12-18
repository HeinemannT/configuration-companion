/**
 * Progress of the local code copy ("Keep a copy on this computer"), one
 * component for every page that shows it (the code search window, the Atlas
 * page). Driven only by a CodeIndexStatus and the local clock: no messaging
 * inside. The page passes each status it gets to `update` and wires Stop
 * (`onStop`, the page sends CODE_INDEX_CANCEL).
 *
 *   const progress = createCopyProgress({ onStop: () => sendFireForget({ type: 'CODE_INDEX_CANCEL' }) });
 *   slot.append(progress.el);
 *   onStatus = s => progress.update(s);
 *
 * Styles: src/styles/copy-progress.css (the page loads it after ui.css,
 * with mark.css for the mark's eyes). Light theme only.
 *
 * What it shows, all from the status: the three steps (listing, reading,
 * writing) with the one that runs now lit, n of m objects on a determinate
 * bar (an indeterminate one while the objects are listed), and, when the
 * server's code is gone through place by place, one part of the bar per
 * place that fills in turn. Then the line of what happens now ("Listing
 * objects: 3,613 found", no share before the reading starts), the time
 * since the start and the time left once this sync's own pace tells it. The
 * place, the requests sent and the load governor's waits are on hover. The Companion
 * mark rides the bar's leading edge and reads while the work runs; it rests
 * while the server is waited for. Moves with transform and opacity only;
 * under reduced motion nothing moves and the states still show.
 */

import type { CodeIndexStatus } from './messages';
import { markSvg, setMarkMood } from './companion-mark';
import { copyPhaseView, copyProgressView, copyRunning, paceLeft, steadyLeft, type CopyPart, type CopyStep, type ReadMark } from './copy-status-text';

export interface CopyProgress {
  /** The component's root (hidden while there is nothing to show). */
  el: HTMLElement;
  /** Show this status (any state; only a running or paused copy shows). */
  update(status: CodeIndexStatus | null): void;
  /** Stop the clock (the page drops the component). */
  destroy(): void;
}

export interface CopyProgressOptions {
  /** Stop pressed (shown only while a copy runs and this is given). */
  onStop?: () => void;
  /** The clock (tests). */
  now?: () => number;
  /** The title and Stop's hint while a complete copy is brought up to date,
   *  in the page's own word for it (Atlas: "Updating the copy"). */
  refreshTitle?: string;
  refreshStopTitle?: string;
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export function createCopyProgress(opts: CopyProgressOptions = {}): CopyProgress {
  const now = opts.now ?? Date.now;
  const el = make('div', 'crev-cp');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Copy progress');
  el.hidden = true;
  const title = make('span', 'crev-cp-title');
  const facts = make('span', 'crev-cp-facts');
  const stop = make('button', 'crev-cp-stop', 'Stop');
  stop.type = 'button';
  stop.hidden = true;
  stop.addEventListener('click', () => opts.onStop?.());
  const head = make('div', 'crev-cp-head');
  head.append(title, facts, stop);
  // Listing, reading, writing: a dot each, joined by a rule that fills when
  // the step before it is done.
  const steps = make('ol', 'crev-cp-steps');
  const stepEls = (['list', 'read', 'write'] as const).map((key, i) => {
    const li = make('li', 'crev-cp-step');
    li.dataset.step = key;
    if (i > 0) { const rule = make('span', 'crev-cp-rule'); rule.setAttribute('aria-hidden', 'true'); rule.append(make('i', '')); li.append(rule); }
    const dot = make('span', 'crev-cp-dot');
    dot.setAttribute('aria-hidden', 'true');
    li.append(dot, make('span', 'crev-cp-step-t'));
    steps.append(li);
    return li;
  });
  const fill = make('i', 'crev-cp-fill');
  // One part per place when the code is gone through place by place.
  const parts = make('span', 'crev-cp-parts');
  parts.setAttribute('aria-hidden', 'true');
  const rider = make('span', 'crev-cp-rider crev-mark');
  rider.setAttribute('aria-hidden', 'true');
  rider.innerHTML = markSvg();
  const track = make('div', 'crev-cp-track');
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', 'Copy progress');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.append(fill, parts, rider);
  const line = make('div', 'crev-cp-line');
  line.setAttribute('aria-live', 'polite');
  el.append(head, steps, track, line);

  const drawSteps = (list: CopyStep[]): void => {
    list.forEach((step, i) => {
      const li = stepEls[i];
      if (li.dataset.state !== step.state) li.dataset.state = step.state;
      const t = li.querySelector('.crev-cp-step-t')!;
      if (t.textContent !== step.label) { t.textContent = step.label; li.title = step.label; }
      if (step.state === 'now' || step.state === 'wait' || step.state === 'stop') li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
  };

  /** The parts are made again only when the number of places changes; the
   *  fills move by transform. */
  const drawParts = (list: CopyPart[] | null): void => {
    if (!list) { if (parts.childElementCount) parts.replaceChildren(); return; }
    if (parts.childElementCount !== list.length) {
      parts.replaceChildren(...list.map(() => { const part = make('span', 'crev-cp-part'); part.append(make('i', '')); return part; }));
    }
    list.forEach((part, i) => {
      const e = parts.children[i] as HTMLElement;
      if (e.dataset.state !== part.state) e.dataset.state = part.state;
      e.toggleAttribute('data-known', part.fill != null);
      e.style.setProperty('--pf', String(part.fill ?? 0));
      if (e.title !== part.label) e.title = part.label;
    });
  };

  let status: CodeIndexStatus | null = null;
  let mark: ReadMark | null = null;
  /** The read count of the last status, to tell when it moved. */
  let seenRead = 0;
  let clock: ReturnType<typeof setInterval> | null = null;

  const render = (): void => {
    const t = now();
    const view = status ? copyProgressView(status, t, mark) : null;
    el.hidden = !view;
    if (!view) { setMarkMood(rider, false); return; }
    const phase = copyPhaseView(status!, t);
    const refresh = status?.state === 'refreshing';
    el.dataset.run = view.running ? 'on' : 'off';
    el.toggleAttribute('data-wait', view.waiting);
    const at = phase?.at ?? view.fraction;
    el.toggleAttribute('data-known', at != null);
    el.toggleAttribute('data-parts', !!phase?.parts);
    const heading = refresh && opts.refreshTitle ? opts.refreshTitle : view.title;
    if (title.textContent !== heading) title.textContent = heading;
    const f = view.facts.join(' · ');
    if (facts.textContent !== f) facts.textContent = f;
    if (line.textContent !== view.line) line.textContent = view.line;
    // The place, the size, the requests and a wait: on hover of the whole progress.
    const more = view.detail.join('\n');
    if (el.title !== more) el.title = more;
    el.style.setProperty('--cp', String(at ?? 0));
    if (phase) drawSteps(phase.steps);
    drawParts(phase?.parts ?? null);
    if (view.fraction != null) { track.setAttribute('aria-valuenow', String(Math.round(view.fraction * 100))); track.removeAttribute('aria-valuetext'); }
    else { track.removeAttribute('aria-valuenow'); track.setAttribute('aria-valuetext', view.line); }
    stop.hidden = !view.running || !opts.onStop;
    stop.title = refresh ? opts.refreshStopTitle ?? 'Stop the refresh. The copy stays usable.' : 'Stop copying. Resume continues it.';
    setMarkMood(rider, view.running && !view.waiting);
  };

  const tick = (on: boolean): void => {
    if (on && !clock) clock = setInterval(render, 1_000);
    else if (!on && clock) { clearInterval(clock); clock = null; }
  };

  return {
    el,
    update(s) {
      status = s;
      const p = s?.progress;
      // This sync's pace is measured from the first reading status it sent.
      if (!copyRunning(s)) mark = null;
      else if (!p || p.phase !== 'reading' || !p.toRead) { /* not reading yet, or a pause: keep the mark */ }
      else if (!mark || mark.toRead !== p.toRead || p.read < mark.read) mark = { at: now(), read: p.read, toRead: p.toRead, moved: now(), left: null };
      else if (p.read > seenRead) {
        // The pace is measured when the count moves, and the estimate on screen kept steady (steadyLeft).
        mark.moved = now();
        mark.left = steadyLeft(mark.left, paceLeft(s!, mark, mark.moved));
      }
      seenRead = p?.read ?? 0;
      tick(copyRunning(s));
      render();
    },
    destroy() { tick(false); },
  };
}
