/**
 * @vitest-environment happy-dom
 * @vitest-environment-options {"settings":{"enableIframePageLoading":true}}
 *
 * Two Extended Code editor windows in the page (content-frame-overlay.ts):
 * a navigation from an editor window opens a second one beside it instead of
 * replacing it; each window has its own host, placement slot, unsaved
 * changes, title and close handshake; navigating again reuses the other
 * window through its guard; the back link brings the first window forward
 * at the calling line. Every other kind keeps exactly one window.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

type FrameOverlayModule = typeof import('../../content-frame-overlay');

const hostOf = (id: string) => document.getElementById(`crev-frame-overlay-${id}`) as HTMLElement | null;
const iframeOf = (id: string) => hostOf(id)!.querySelector('iframe')!;
const editorHosts = () => [...document.querySelectorAll<HTMLElement>('.crev-eo-host[data-kind="editor"]')];

function from(iframe: HTMLIFrameElement, data: Record<string, unknown>): void {
  const event = new MessageEvent('message', { data });
  Object.defineProperty(event, 'source', { value: iframe.contentWindow });
  window.dispatchEvent(event);
}

let sent: Array<Record<string, unknown>> = [];

async function freshModule(): Promise<FrameOverlayModule> {
  vi.resetModules();
  sent = [];
  (globalThis as any).chrome = {
    runtime: {
      sendMessage: vi.fn(async (msg: Record<string, unknown>) => {
        sent.push(msg);
        return msg.type === 'FRAME_BOUNDS_GET' ? { type: 'FRAME_BOUNDS_DATA', bounds: null } : undefined;
      }),
    },
  };
  return import('../../content-frame-overlay');
}

const EDITOR = { kind: 'editor' as const, url: 'about:blank', defaultWidth: 960, defaultHeight: 640 };
const A = { ...EDITOR, label: 'ExtendedTable · Results', resourceKey: 'editor:p@https://bmp.test:1001', activation: { type: 'editor' as const, rid: '1001', property: 'expression' } };
const fromA = { frame: 'editor', rid: '1001', name: 'Results', property: 'expression', line: 7 };
const B = { ...EDITOR, label: 'ExtendedExpression · Score', resourceKey: 'editor:p@https://bmp.test:2002', beside: 'editor', activation: { type: 'editor' as const, rid: '2002', property: 'expression', from: fromA } };

afterEach(() => {
  document.documentElement.querySelectorAll('.crev-eo-host').forEach(h => h.remove());
  document.getElementById('crev-inspector-styles')?.remove();
  document.body.classList.remove('crev-task-open');
  delete (globalThis as any).chrome;
});

describe('two editor windows', () => {
  it('a navigation opens a second window beside the first, with its own placement slot and back link', async () => {
    const m = await freshModule();
    expect(await m.mountFrameOverlay(A)).toBe('mounted');
    expect(await m.mountFrameOverlay(B)).toBe('mounted');
    expect(editorHosts()).toHaveLength(2);
    expect(hostOf('editor')!.dataset.frame).toBe('editor');
    expect(hostOf('editor-2')!.dataset.frame).toBe('editor-2');
    expect(hostOf('editor-2')!.dataset.kind).toBe('editor');
    // The first window is untouched: same title, no close request.
    expect(hostOf('editor')!.querySelector('.crev-eo-titlebar-label')?.textContent).toBe('ExtendedTable · Results');
    expect(hostOf('editor-2')!.querySelector('.crev-eo-titlebar-label')?.textContent).toBe('ExtendedExpression · Score');
    // The second window asks for its own stored placement.
    const gets = sent.filter(s => s.type === 'FRAME_BOUNDS_GET');
    expect(gets).toEqual([{ type: 'FRAME_BOUNDS_GET', kind: 'editor' }, { type: 'FRAME_BOUNDS_GET', kind: 'editor', slot: 2 }]);
    // The back link reaches the new window with its activation once it is ready.
    const post = vi.spyOn(iframeOf('editor-2').contentWindow!, 'postMessage');
    from(iframeOf('editor-2'), { type: 'CREV_FRAME_READY' });
    expect(post).toHaveBeenCalledWith({ type: 'CREV_FRAME_ACTIVATE', activation: B.activation }, '*');
  });

  it('a third editor never appears: navigating again reuses the other window through its unsaved-changes guard', async () => {
    const m = await freshModule();
    await m.mountFrameOverlay(A);
    await m.mountFrameOverlay(B);
    const askB = vi.spyOn(iframeOf('editor-2').contentWindow!, 'postMessage');
    const askA = vi.spyOn(iframeOf('editor').contentWindow!, 'postMessage');
    const C = { ...EDITOR, label: 'Label · Note', resourceKey: 'editor:p@https://bmp.test:3003', beside: 'editor', activation: { type: 'editor' as const, rid: '3003' } };
    expect(await m.mountFrameOverlay(C)).toBe('replacement-pending');
    expect(editorHosts()).toHaveLength(2);
    expect(askB).toHaveBeenCalledWith({ type: 'CREV_OVERLAY_CLOSE_REQUEST', purpose: 'replace' }, '*');
    expect(askA).not.toHaveBeenCalled();
    // The other window has unsaved changes and the user keeps them: nothing is replaced.
    from(iframeOf('editor-2'), { type: 'CREV_OVERLAY_CLOSE_RESPONSE', ok: false });
    expect(hostOf('editor-2')!.querySelector('.crev-eo-titlebar-label')?.textContent).toBe('ExtendedExpression · Score');
    // Asked again and allowed: the second window shows the new target.
    await m.mountFrameOverlay(C);
    from(iframeOf('editor-2'), { type: 'CREV_OVERLAY_CLOSE_RESPONSE', ok: true });
    expect(hostOf('editor-2')!.querySelector('.crev-eo-titlebar-label')?.textContent).toBe('Label · Note');
    expect(hostOf('editor')!.querySelector('.crev-eo-titlebar-label')?.textContent).toBe('ExtendedTable · Results');
    // From the second window, the first one is the other one.
    const D = { ...C, resourceKey: 'editor:p@https://bmp.test:4004', label: 'Button · Go', beside: 'editor-2' };
    await m.mountFrameOverlay(D);
    expect(askA).toHaveBeenCalledWith({ type: 'CREV_OVERLAY_CLOSE_REQUEST', purpose: 'replace' }, '*');
  });

  it('a target already shown in the other window is brought forward, not opened twice', async () => {
    const m = await freshModule();
    await m.mountFrameOverlay(A);
    await m.mountFrameOverlay(B);
    from(iframeOf('editor'), { type: 'CREV_FRAME_READY' });
    from(iframeOf('editor-2'), { type: 'CREV_FRAME_READY' });
    const post = vi.spyOn(iframeOf('editor-2').contentWindow!, 'postMessage');
    expect(await m.mountFrameOverlay({ ...B, activation: { ...B.activation, scrollToLine: 3 } })).toBe('activated');
    expect(post).toHaveBeenCalledWith({ type: 'CREV_FRAME_ACTIVATE', activation: { ...B.activation, scrollToLine: 3 } }, '*');
    expect(hostOf('editor-2')!.style.zIndex).toBe('2147483646');
  });

  it('a launch from elsewhere goes to the editor window used last', async () => {
    const m = await freshModule();
    await m.mountFrameOverlay(A);
    await m.mountFrameOverlay(B);
    // The user works in the first window again.
    hostOf('editor')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const askA = vi.spyOn(iframeOf('editor').contentWindow!, 'postMessage');
    const askB = vi.spyOn(iframeOf('editor-2').contentWindow!, 'postMessage');
    await m.mountFrameOverlay({ ...EDITOR, label: 'Other', resourceKey: 'editor:p@https://bmp.test:5005' });
    expect(askA).toHaveBeenCalledWith({ type: 'CREV_OVERLAY_CLOSE_REQUEST', purpose: 'replace' }, '*');
    expect(askB).not.toHaveBeenCalled();
    expect(editorHosts()).toHaveLength(2);
  });

  it('unsaved changes, close and Escape are per window', async () => {
    const m = await freshModule();
    await m.mountFrameOverlay(A);
    await m.mountFrameOverlay(B);
    vi.useFakeTimers();
    try {
      from(iframeOf('editor'), { type: 'CREV_FRAME_DIRTY', dirty: true });
      // A silent clean second window closes after the fallback; the dirty first one stays.
      hostOf('editor-2')!.querySelector<HTMLButtonElement>('.crev-eo-close')!.click();
      hostOf('editor')!.querySelector<HTMLButtonElement>('.crev-eo-close')!.click();
      vi.advanceTimersByTime(1600);
      expect(hostOf('editor-2')).toBeNull();
      expect(hostOf('editor')).not.toBeNull();
    } finally { vi.useRealTimers(); }
    // Other kinds still have exactly one window.
    await m.mountFrameOverlay({ kind: 'objectview', url: 'about:blank', label: 'Object', defaultWidth: 900, defaultHeight: 600, resourceKey: 'objectview:window' });
    await m.mountFrameOverlay({ kind: 'objectview', url: 'about:blank', label: 'Object', defaultWidth: 900, defaultHeight: 600, resourceKey: 'objectview:window', beside: 'objectview' });
    expect(document.querySelectorAll('.crev-eo-host[data-kind="objectview"]')).toHaveLength(1);
  });

  it('relays an editor window\'s open request to the worker with that window as the origin', async () => {
    const m = await freshModule();
    await m.mountFrameOverlay(A);
    await m.mountFrameOverlay(B);
    sent = [];
    from(iframeOf('editor-2'), { type: m.EDITOR_OPEN_MESSAGE, rid: '9223372036854775807', property: 'html', from: { frame: 'editor', rid: '2002', name: 'Score', line: 4 } });
    await Promise.resolve();
    expect(sent).toEqual([{
      type: 'OPEN_EDITOR', rid: '9223372036854775807', property: 'html', beside: 'editor-2',
      from: { frame: 'editor-2', rid: '2002', name: 'Score', line: 4 },
    }]);
    // A RID that is not a string of digits is dropped.
    sent = [];
    from(iframeOf('editor-2'), { type: m.EDITOR_OPEN_MESSAGE, rid: 42 });
    expect(sent).toEqual([]);
  });

  it('the back link brings the first window forward at the calling line; closed, it is opened again beside', async () => {
    const m = await freshModule();
    await m.mountFrameOverlay(A);
    await m.mountFrameOverlay(B);
    from(iframeOf('editor'), { type: 'CREV_FRAME_READY' });
    const post = vi.spyOn(iframeOf('editor').contentWindow!, 'postMessage');
    from(iframeOf('editor-2'), { type: m.EDITOR_BACK_MESSAGE, from: fromA });
    expect(post).toHaveBeenCalledWith({ type: 'CREV_FRAME_ACTIVATE', activation: { type: 'editor', rid: '1001', property: 'expression', scrollToLine: 7 } }, '*');
    expect(hostOf('editor')!.style.zIndex).toBe('2147483646');

    m.unmountFrameOverlay('editor');
    sent = [];
    from(iframeOf('editor-2'), { type: m.EDITOR_BACK_MESSAGE, from: fromA });
    await Promise.resolve();
    expect(sent).toEqual([{ type: 'OPEN_EDITOR', rid: '1001', property: 'expression', scrollToLine: 7, beside: 'editor-2' }]);
  });

  it('re-injection hands both editor windows over by id', async () => {
    const old = await freshModule();
    await old.mountFrameOverlay(A);
    await old.mountFrameOverlay(B);
    old.teardownFrameOverlayModule();
    const m = await freshModule();
    expect(m.adoptMountedFrames()).toBe(2);
    const ask = vi.spyOn(iframeOf('editor-2').contentWindow!, 'postMessage');
    hostOf('editor-2')!.querySelector<HTMLButtonElement>('.crev-eo-close')!.click();
    expect(ask).toHaveBeenCalledWith({ type: 'CREV_OVERLAY_CLOSE_REQUEST' }, '*');
    from(iframeOf('editor-2'), { type: 'CREV_OVERLAY_CLOSE_RESPONSE', ok: true });
    expect(hostOf('editor-2')).toBeNull();
    expect(hostOf('editor')).not.toBeNull();
  });
});
