/**
 * A Companion window in a page outlives an update or reload of the
 * extension: its frame stays in the page and looks alive, but every message
 * to the worker throws "Extension context invalidated". This module notices
 * that (a failed message, or the window gaining focus or a press with
 * `chrome.runtime.id` gone) and tells the window once, so it can say so in a
 * bar instead of failing quietly.
 *
 * What a window with a dead context can still do: plain DOM work, the
 * clipboard, and navigating its own frame to one of its pages. The extension
 * keeps its id across an update or reload, so that navigation loads the new
 * version's page, which has a working context ("Reopen"). Its session storage
 * is gone, so the new page must be told what to show in its URL.
 */

const listeners = new Set<() => void>();
let lost = false;

/** True while this page can still reach the extension. */
export function extensionContextAlive(): boolean {
  try { return !!chrome.runtime?.id; } catch { return false; }
}

/** The error Chrome throws for a message from a page whose extension was
 *  reloaded or updated. */
export function isContextInvalidatedError(e: unknown): boolean {
  const message = e instanceof Error ? e.message : String((e as { message?: unknown } | null)?.message ?? e ?? '');
  return /extension context invalidated/i.test(message);
}

/** A message to the worker failed: if the context is gone, say so once. */
export function noteRuntimeFailure(e: unknown): void {
  if (isContextInvalidatedError(e) || !extensionContextAlive()) markContextLost();
}

export function markContextLost(): void {
  if (lost) return;
  lost = true;
  for (const fn of [...listeners]) {
    try { fn(); } catch { /* one window part failing must not stop the others */ }
  }
}

export function contextLost(): boolean {
  return lost;
}

/** Run `fn` once when the context is lost (at once when it already is). */
export function onContextLost(fn: () => void): () => void {
  if (lost) { queueMicrotask(fn); return () => {}; }
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Check whenever the user comes back to the window or presses in it, so
 *  the bar is there before the next action fails. */
export function watchExtensionContext(win: Window = window): () => void {
  const check = () => { if (!lost && !extensionContextAlive()) markContextLost(); };
  const onVisible = () => { if (win.document.visibilityState === 'visible') check(); };
  win.addEventListener('focus', check);
  win.addEventListener('pointerdown', check, true);
  win.document.addEventListener('visibilitychange', onVisible);
  return () => {
    win.removeEventListener('focus', check);
    win.removeEventListener('pointerdown', check, true);
    win.document.removeEventListener('visibilitychange', onVisible);
  };
}

export const CONTEXT_LOST_TEXT = 'Companion was updated. Reopen this window.';
export const CONTEXT_LOST_RELOAD_TEXT = 'Companion was updated. Reload the page to continue.';
const BAR_ID = 'crev-context-lost';

export interface ContextLostBarOptions {
  /** Reopen the window on its object (navigate the frame to a fresh page).
   *  Without it the bar asks for a page reload. */
  reopen?: () => void;
  /** Unsaved work the reopen would lose: offered for copying first. */
  unsaved?: () => string | null;
}

/** The bar at the top of the window. Styled inline: the window's own
 *  stylesheet may not cover it. Light theme, warning colours. */
export function showContextLostBar(doc: Document, opts: ContextLostBarOptions = {}): HTMLElement {
  doc.getElementById(BAR_ID)?.remove();
  const bar = doc.createElement('div');
  bar.id = BAR_ID;
  bar.setAttribute('role', 'alert');
  bar.style.cssText = 'position:sticky;top:0;z-index:2147483000;display:flex;align-items:center;gap:12px;flex-wrap:wrap;'
    + 'margin:0;padding:8px 12px;font:13px/1.4 system-ui,sans-serif;background:#fcf4d6;color:#161616;border-bottom:1px solid #f1c21b';
  const text = doc.createElement('span');
  text.style.cssText = 'flex:1 1 auto;min-width:0';
  text.textContent = opts.reopen ? CONTEXT_LOST_TEXT : CONTEXT_LOST_RELOAD_TEXT;
  bar.append(text);
  const button = (label: string, primary: boolean, onClick: () => void) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'flex:none;height:28px;padding:0 12px;border-radius:4px;font:inherit;cursor:pointer;'
      + (primary ? 'background:#161616;color:#fff;border:1px solid #161616' : 'background:#fff;color:#161616;border:1px solid #8d8d8d');
    b.addEventListener('click', onClick);
    return b;
  };
  const unsaved = opts.unsaved?.() ?? null;
  if (unsaved != null) {
    const copy = button('Copy unsaved code', false, () => {
      void navigator.clipboard?.writeText(unsaved).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Copy failed'; });
    });
    copy.title = 'Your change is not saved and reopening loses it: copy it first.';
    bar.append(copy);
  }
  if (opts.reopen) bar.append(button('Reopen', true, opts.reopen));
  doc.body.prepend(bar);
  return bar;
}
