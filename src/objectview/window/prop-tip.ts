/**
 * The property tip: hovering a property's name (a mask row's label, a name
 * in the unsaved bar or the review dialog) shows its technical name at
 * once, in monospace, with the kind of value and its marks ("Overrides the
 * template", "Historical"). A click on the name copies the technical name;
 * the same tip then says "Copied".
 *
 * One tip element per document and one set of delegated listeners: any
 * element with `data-ptip` (see `tipAttrs`) gets it, wherever it is drawn.
 * The native `title` is too slow (about a second) for a name people look up
 * all the time.
 */

import { el } from '../../lib/dom';

export interface PropTip {
  /** The technical name: what is shown and copied. */
  accessor: string;
  /** The kind of value, in words. */
  kind?: string;
  /** Marks: "Overrides the template", "Historical" … */
  notes?: string[];
  /** Field help, cut to a few lines. */
  help?: string;
}

/** Shown this long after the pointer comes to rest on a name. */
export const TIP_DELAY_MS = 100;
/** "Copied" stays this long. */
const COPIED_MS = 1200;

export function tipAttrs(t: PropTip): Record<string, string> {
  return { 'data-ptip': JSON.stringify(t), 'aria-description': [t.accessor, t.kind, ...(t.notes ?? [])].filter(Boolean).join(', ') };
}

function read(anchor: Element): PropTip | null {
  try {
    const t = JSON.parse((anchor as HTMLElement).dataset.ptip ?? '') as PropTip;
    return t && typeof t.accessor === 'string' ? t : null;
  } catch {
    return null;
  }
}

const installed = new WeakSet<Document>();

/** Install the tip in `doc` (once). `copy` writes the clipboard; false: it failed. */
export function installPropTips(doc: Document, copy: (text: string) => Promise<boolean> | boolean | void): void {
  if (installed.has(doc)) return;
  installed.add(doc);
  const tip = el('div', 'ow-ptip');
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  let anchor: Element | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  const place = (a: Element) => {
    const r = a.getBoundingClientRect();
    const view = doc.documentElement;
    const w = tip.offsetWidth || 240;
    const h = tip.offsetHeight || 40;
    let top = r.bottom + 6;
    if (top + h > view.clientHeight - 4 && r.top - h - 6 > 4) top = r.top - h - 6;
    const left = Math.max(4, Math.min(r.left, view.clientWidth - w - 4));
    tip.style.top = `${Math.round(top)}px`;
    tip.style.left = `${Math.round(left)}px`;
  };
  const draw = (t: PropTip, copied: 'ok' | 'failed' | null) => {
    const meta = [t.kind, ...(t.notes ?? [])].filter(Boolean).join(' · ');
    tip.replaceChildren(
      el('code', 'ow-ptip-acc', t.accessor),
      copied ? el('span', `ow-ptip-cp${copied === 'failed' ? ' bad' : ''}`, copied === 'ok' ? 'Copied' : 'Copy failed') : '',
      meta ? el('div', 'ow-ptip-meta', meta) : '',
      t.help ? el('div', 'ow-ptip-help', t.help) : '',
      copied ? '' : el('div', 'ow-ptip-hint', 'Click to copy the technical name'));
  };
  const show = (a: Element, copied: 'ok' | 'failed' | null = null) => {
    const t = read(a);
    if (!t) return;
    anchor = a;
    if (!tip.isConnected) doc.body.append(tip);
    draw(t, copied);
    tip.hidden = false;
    place(a);
  };
  const hide = () => {
    clearTimeout(timer);
    clearTimeout(copiedTimer);
    anchor = null;
    tip.hidden = true;
  };

  doc.addEventListener('pointerover', e => {
    const a = (e.target as Element | null)?.closest?.('[data-ptip]') ?? null;
    if (a === anchor) return;
    clearTimeout(timer);
    if (!a) { if (anchor) hide(); return; }
    if (anchor) { show(a); return; }
    timer = setTimeout(() => show(a), TIP_DELAY_MS);
  });
  doc.addEventListener('pointerout', e => {
    const from = (e.target as Element | null)?.closest?.('[data-ptip]');
    const to = (e.relatedTarget as Element | null)?.closest?.('[data-ptip]');
    if (from && from !== to) { clearTimeout(timer); if (!to) hide(); }
  });
  doc.addEventListener('click', e => {
    const a = (e.target as Element | null)?.closest?.('[data-ptip]');
    if (!a) return;
    // A control inside the name keeps its own click.
    const ctl = (e.target as Element).closest('button, a, input, textarea, select');
    if (ctl && ctl !== a && a.contains(ctl)) return;
    const t = read(a);
    if (!t) return;
    // A name in a selection someone is making is not a click to copy.
    if (String(doc.getSelection?.() ?? '')) return;
    clearTimeout(timer);
    const done = (ok: boolean) => {
      show(a, ok ? 'ok' : 'failed');
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => { if (anchor === a) show(a); }, COPIED_MS);
    };
    const r = copy(t.accessor);
    if (r && typeof (r as Promise<boolean>).then === 'function') void (r as Promise<boolean>).then(ok => done(ok !== false), () => done(false));
    else done(r !== false);
  });
  // Scrolling, typing or leaving the window takes the tip away.
  doc.addEventListener('scroll', () => { if (anchor) hide(); }, true);
  doc.addEventListener('keydown', () => { if (anchor) hide(); }, true);
  doc.defaultView?.addEventListener('blur', hide);
}
