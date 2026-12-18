/**
 * @vitest-environment happy-dom
 * @vitest-environment-options {"settings":{"enableIframePageLoading":true}}
 *
 * Where a window opened from another goes (content-frame-overlay.ts with
 * frame-geometry placeBeside): beside its origin, never on top of it; on a
 * page too narrow for both at their sizes, two equal columns; a wider page
 * gets the origin's own bounds back on the next open; automatic placements
 * are never stored, only the user's dragging and resizing are.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FRAME_BESIDE_GAP } from '../frame-geometry';

type FrameOverlayModule = typeof import('../../content-frame-overlay');
const hostOf = (id: string) => document.getElementById(`crev-frame-overlay-${id}`) as HTMLElement;
const box = (id: string) => {
  const s = hostOf(id).style;
  return { left: parseFloat(s.left), top: parseFloat(s.top), width: parseFloat(s.width), height: parseFloat(s.height) };
};
const overlap = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
  Math.min(a.left + a.width, b.left + b.width) > Math.max(a.left, b.left) && Math.min(a.top + a.height, b.top + b.height) > Math.max(a.top, b.top);

let sent: Array<Record<string, unknown>> = [];
let stored: Record<string, unknown> = {};

async function freshModule(width: number): Promise<FrameOverlayModule> {
  vi.resetModules();
  sent = [];
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });
  (globalThis as any).chrome = {
    runtime: {
      getURL: (p: string) => `chrome-extension://x/${p}`,
      sendMessage: vi.fn(async (msg: Record<string, unknown>) => {
        sent.push(msg);
        return msg.type === 'FRAME_BOUNDS_GET' ? { type: 'FRAME_BOUNDS_DATA', bounds: stored[`${msg.kind}${msg.slot ?? ''}`] ?? null } : undefined;
      }),
    },
  };
  return import('../../content-frame-overlay');
}

const CS = { kind: 'codesearch' as const, url: 'about:blank', label: 'Code Search', defaultWidth: 860, defaultHeight: 620, resourceKey: 'codesearch:window' };
const OW = { kind: 'objectview' as const, url: 'about:blank', label: 'Board report · Extended expression', defaultWidth: 900, defaultHeight: 720, resourceKey: 'objectview:window' };
const ED = { kind: 'editor' as const, url: 'about:blank', defaultWidth: 790, defaultHeight: 640 };
const A = { ...ED, label: 'A · Editor', resourceKey: 'editor:1', activation: { type: 'editor' as const, rid: '1' } };
const B = { ...ED, label: 'B · Editor', resourceKey: 'editor:2', beside: 'editor', activation: { type: 'editor' as const, rid: '2' } };

afterEach(() => {
  document.documentElement.querySelectorAll('.crev-eo-host').forEach(h => h.remove());
  delete (globalThis as any).chrome;
  stored = {};
});

describe('windows opened from another window', () => {
  it.each([1440, 1024, 900])('the object window opened from Code Search does not cover it (%i px page)', async (w) => {
    const m = await freshModule(w);
    await m.mountFrameOverlay(CS);
    hostOf('codesearch').querySelector('iframe')!.focus();
    await m.mountFrameOverlay(OW);
    expect(overlap(box('codesearch'), box('objectview'))).toBe(false);
  });

  it('Alt+Enter from Code Search: an editor already open on top of Code Search moves beside it', async () => {
    const m = await freshModule(1440);
    await m.mountFrameOverlay(A);
    await m.mountFrameOverlay(CS);
    // Both were centred: they overlap.
    expect(overlap(box('codesearch'), box('editor'))).toBe(true);
    hostOf('codesearch').querySelector('iframe')!.focus();
    await m.mountFrameOverlay({ ...A, activation: { ...A.activation, scrollToLine: 4 } });
    expect(overlap(box('codesearch'), box('editor'))).toBe(false);
  });

  it.each([1024, 900])('the second editor and the first split the page into two equal columns (%i px)', async (w) => {
    stored = { editor: { left: 16, top: 60, width: 606, height: 640 } };
    const m = await freshModule(w);
    await m.mountFrameOverlay(A);
    await m.mountFrameOverlay(B);
    const column = Math.floor((w - 32 - FRAME_BESIDE_GAP) / 2);
    expect(box('editor').width).toBe(column);
    expect(box('editor-2').width).toBe(column);
    expect(overlap(box('editor'), box('editor-2'))).toBe(false);
    // The split is not stored: no FRAME_BOUNDS_SAVE for either window.
    await new Promise(r => setTimeout(r, 450));
    expect(sent.filter(s => s.type === 'FRAME_BOUNDS_SAVE')).toEqual([]);
  });

  it('both editor windows open at the same width on a wide page', async () => {
    stored = { editor: { left: 16, top: 60, width: 606, height: 640 }, editor2: { left: 300, top: 60, width: 790, height: 640 } };
    const m = await freshModule(1440);
    await m.mountFrameOverlay(A);
    await m.mountFrameOverlay(B);
    expect(box('editor-2').width).toBe(606);
    expect(overlap(box('editor'), box('editor-2'))).toBe(false);
  });

  it('the page widened again: the next open gives the origin its own width back', async () => {
    stored = { editor: { left: 16, top: 60, width: 606, height: 640 } };
    const m = await freshModule(1024);
    await m.mountFrameOverlay(A);
    await m.mountFrameOverlay(B);
    expect(box('editor').width).toBeLessThan(606);
    Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
    m.unmountFrameOverlay('editor-2');
    await m.mountFrameOverlay({ ...B, resourceKey: 'editor:3', activation: { type: 'editor' as const, rid: '3' } });
    expect(box('editor').width).toBe(606);
    expect(box('editor-2').width).toBe(606);
    expect(overlap(box('editor'), box('editor-2'))).toBe(false);
  });
});

describe('a size the page forced smaller (tiny viewport)', () => {
  it('a stored size under half the default both ways was forced: the window opens at its default size', async () => {
    const { openFrameSize } = await import('../frame-geometry');
    expect(openFrameSize({ width: 417, height: 313 }, { width: 900, height: 720 })).toEqual({ width: 900, height: 720 });
    expect(openFrameSize({ width: 417, height: 700 }, { width: 900, height: 720 })).toEqual({ width: 417, height: 700 });
    expect(openFrameSize(null, { width: 900, height: 720 })).toEqual({ width: 900, height: 720 });
    stored = { objectview: { left: 40, top: 40, width: 417, height: 313 } };
    const m = await freshModule(1440);
    await m.mountFrameOverlay(OW);
    expect(box('objectview').width).toBe(900);
    expect(box('objectview').left).toBe(40);
  });

  it('grows back when the page is wide again, and never stores the forced size', async () => {
    const m = await freshModule(1440);
    await m.mountFrameOverlay(OW);
    expect(box('objectview').width).toBe(900);
    Object.defineProperty(window, 'innerWidth', { value: 430, configurable: true });
    window.dispatchEvent(new Event('resize'));
    await new Promise(r => setTimeout(r, 300));
    expect(box('objectview').width).toBeLessThan(430);
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    window.dispatchEvent(new Event('resize'));
    await new Promise(r => setTimeout(r, 300));
    expect(box('objectview').width).toBe(900);
    expect(sent.some(s => s.type === 'FRAME_BOUNDS_SAVE')).toBe(false);
  });
});

describe('title bar hover text', () => {
  it('adds the IDs without saying the type twice', async () => {
    const m = await freshModule(1440);
    expect(m.frameLabelTitle('Board report · Extended expression', 'Extended expression · board_report_page · RID 3908156141829853410'))
      .toBe('Board report · Extended expression · board_report_page · RID 3908156141829853410');
    expect(m.frameLabelTitle('Board report · Editor', 'Extended expression · board_report_page · RID 1'))
      .toBe('Board report · Editor · Extended expression · board_report_page · RID 1');
  });
});

describe('a page resize keeps a placement beside another window', () => {
  it('the object window placed beside Code Search keeps its column width when the page narrows (no growing back to 900)', async () => {
    const m = await freshModule(1440);
    await m.mountFrameOverlay(CS);
    hostOf('codesearch').querySelector('iframe')!.focus();
    await m.mountFrameOverlay(OW);
    const placed = box('objectview');
    expect(placed.width).toBeLessThan(900);
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
    window.dispatchEvent(new Event('resize'));
    await new Promise(r => setTimeout(r, 300));
    expect(box('objectview').width).toBe(placed.width);
    expect(sent.some(s => s.type === 'FRAME_BOUNDS_SAVE')).toBe(false);
  });
});
