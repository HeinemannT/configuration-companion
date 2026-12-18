/**
 * Two Extended Code editor windows (lib/editor-windows.ts): which window a
 * launch goes to, the checked navigation origin, the back link's words, the
 * second window's own stored placement and where it opens beside the first
 * (frame-geometry besideFrameBounds).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chooseEditorWindow, editorNavigationFrom, editorSlot, fromLinkParts, fromLinkText, fromLinkTitle, isEditorFrameId } from '../editor-windows';
import { besideFrameBounds, FRAME_BESIDE_GAP, framesOverlap, placeBeside } from '../frame-geometry';
import { frameBoundsKey } from '../handlers/page-prefs';

const w = (id: string, rid: string, lastUsed: number) => ({ id, resourceKey: `editor:p@https://bmp.test:${rid}`, lastUsed });
const key = (rid: string) => `editor:p@https://bmp.test:${rid}`;

describe('which editor window a launch goes to', () => {
  it('no window: the first one opens', () => {
    expect(chooseEditorWindow([], { resourceKey: key('42') })).toEqual({ action: 'mount', id: 'editor' });
    expect(chooseEditorWindow([], { resourceKey: key('42'), beside: 'editor' })).toEqual({ action: 'mount', id: 'editor' });
  });

  it('a navigation from the only window opens the second beside it, never replaces the first', () => {
    expect(chooseEditorWindow([w('editor', '1', 5)], { resourceKey: key('2'), beside: 'editor' }))
      .toEqual({ action: 'mount', id: 'editor-2', beside: 'editor' });
    // The first window closed earlier: a navigation from the second reopens the first id.
    expect(chooseEditorWindow([w('editor-2', '1', 5)], { resourceKey: key('2'), beside: 'editor-2' }))
      .toEqual({ action: 'mount', id: 'editor', beside: 'editor-2' });
  });

  it('a navigation from either window reuses the other one (through its guard: replace)', () => {
    const open = [w('editor', '1', 9), w('editor-2', '2', 3)];
    expect(chooseEditorWindow(open, { resourceKey: key('3'), beside: 'editor' })).toEqual({ action: 'replace', id: 'editor-2' });
    expect(chooseEditorWindow(open, { resourceKey: key('3'), beside: 'editor-2' })).toEqual({ action: 'replace', id: 'editor' });
  });

  it('the window that already shows the target is brought forward, wherever the launch came from', () => {
    const open = [w('editor', '1', 9), w('editor-2', '2', 3)];
    expect(chooseEditorWindow(open, { resourceKey: key('2'), beside: 'editor' })).toEqual({ action: 'activate', id: 'editor-2' });
    expect(chooseEditorWindow(open, { resourceKey: key('2') })).toEqual({ action: 'activate', id: 'editor-2' });
    // A reference to the object itself: the asking window.
    expect(chooseEditorWindow(open, { resourceKey: key('1'), beside: 'editor' })).toEqual({ action: 'activate', id: 'editor' });
  });

  it('a launch from elsewhere goes to the window used last and never opens a second one', () => {
    expect(chooseEditorWindow([w('editor', '1', 2), w('editor-2', '2', 7)], { resourceKey: key('3') })).toEqual({ action: 'replace', id: 'editor-2' });
    expect(chooseEditorWindow([w('editor', '1', 8), w('editor-2', '2', 7)], { resourceKey: key('3') })).toEqual({ action: 'replace', id: 'editor' });
    expect(chooseEditorWindow([w('editor', '1', 8)], { resourceKey: key('3') })).toEqual({ action: 'replace', id: 'editor' });
  });

  it('a fresh document for a shown resource replaces that window (its guard), not the one used last', () => {
    const open = [{ id: 'editor', resourceKey: 'editor:extended:p', lastUsed: 1 }, w('editor-2', '2', 7)];
    expect(chooseEditorWindow(open, { resourceKey: 'editor:extended:p', replaceExisting: true })).toEqual({ action: 'replace', id: 'editor' });
  });

  it('an origin that is not open counts as no origin', () => {
    expect(chooseEditorWindow([w('editor', '1', 1)], { resourceKey: key('3'), beside: 'editor-2' })).toEqual({ action: 'replace', id: 'editor' });
  });
});

describe('the navigation origin and its back link', () => {
  it('accepts only an editor window id, a string RID and plain fields', () => {
    expect(isEditorFrameId('editor')).toBe(true);
    expect(isEditorFrameId('editor-2')).toBe(true);
    expect(isEditorFrameId('objectview')).toBe(false);
    expect(editorNavigationFrom({ frame: 'editor', rid: '9223372036854775807', name: 'Risk score', property: 'expression', line: 12 }))
      .toEqual({ frame: 'editor', rid: '9223372036854775807', name: 'Risk score', property: 'expression', line: 12 });
    // A RID as a number (precision lost above 2^53) is refused, as is any other frame.
    expect(editorNavigationFrom({ frame: 'editor', rid: 2 ** 63 })).toBeUndefined();
    expect(editorNavigationFrom({ frame: 'diff', rid: '42' })).toBeUndefined();
    expect(editorNavigationFrom({ frame: 'editor', rid: '42', line: -1, name: 7 })).toEqual({ frame: 'editor', rid: '42' });
    expect(editorNavigationFrom(null)).toBeUndefined();
  });

  it('the back link names where it goes ("← Board report, line 54"); the whole text is its title', () => {
    expect(fromLinkText({ frame: 'editor', rid: '42', name: 'Board report', line: 54 })).toBe('← Board report, line 54');
    expect(fromLinkText({ frame: 'editor', rid: '42' })).toBe('← 42');
    expect(fromLinkParts({ frame: 'editor', rid: '42', name: 'Board report', line: 54 })).toEqual({ name: 'Board report', line: ', line 54' });
    expect(fromLinkTitle({ frame: 'editor', rid: '42', name: 'Board report', line: 54 })).toBe('Go back to Board report, line 54');
    expect(fromLinkTitle({ frame: 'editor', rid: '42' })).toBe('Go back to 42');
  });

  it('the header gives way in order: the ID first, then the back link\'s name, then the context chip; the name last', () => {
    const css = readFileSync(join(__dirname, '..', '..', 'editor', 'editor.css'), 'utf8');
    const shrink = (sel: string) => Number(new RegExp(`\\${sel} \\{[^}]*flex-shrink: (\\d+)`).exec(css)?.[1]);
    expect(shrink('.editor-id-bid')).toBeGreaterThan(shrink('.editor-from-name'));
    expect(shrink('.editor-from-name')).toBeGreaterThan(shrink('.editor-id-context'));
    expect(shrink('.editor-id-context')).toBeGreaterThan(shrink('.editor-id-name'));
    // The arrow and the line of the back link never shrink: it never shrinks to nothing.
    expect(/\.editor-from-line \{[^}]*flex-shrink: 0/.test(css)).toBe(true);
    // A narrow window shows only the chip's badge (name and "context" on hover).
    expect(css).toMatch(/@media \(max-width: 560px\) \{\s*\.editor-id-context \.object-chip-label,\s*\.editor-id-context \.object-chip-annotation \{ display: none; \}/);
    // The context chip gives way before the name, and clips at its own box (never runs into a divider).
    expect(/\.editor-id-context \{[^}]*min-width: 0;[^}]*overflow: hidden/.test(css)).toBe(true);
  });
});

describe('placement of the second editor window', () => {
  const viewport = { width: 1920, height: 1080 };

  it('has a stored placement of its own; every other window and slot keeps the kind key', () => {
    expect(editorSlot('editor')).toBe(1);
    expect(editorSlot('editor-2')).toBe(2);
    expect(frameBoundsKey('editor')).toBe('crev_overlay_bounds_editor');
    expect(frameBoundsKey('editor', 2)).toBe('crev_overlay_bounds_editor_2');
    expect(frameBoundsKey('objectview', 2)).toBe('crev_overlay_bounds_objectview');
    expect(frameBoundsKey('editor', '2')).toBe('crev_overlay_bounds_editor');
  });

  it('goes side by side, on the side with more room, at the origin\'s top and height', () => {
    const origin = { left: 16, top: 40, width: 900, height: 700 };
    const b = besideFrameBounds(origin, { width: 960, height: 640 }, viewport);
    expect(b.left).toBe(16 + 900 + FRAME_BESIDE_GAP);
    expect(b.top).toBe(40);
    expect(b.height).toBe(700);
    expect(b.left + b.width).toBeLessThanOrEqual(1920 - 16);
    // Origin on the right: the new window goes left of it.
    const right = { left: 1000, top: 40, width: 904, height: 700 };
    const l = besideFrameBounds(right, { width: 960, height: 640 }, viewport);
    expect(l.left + l.width).toBe(1000 - FRAME_BESIDE_GAP);
  });

  it('splits the page into two equal columns when both do not fit at their sizes (1024 and 900 px pages)', () => {
    for (const W of [1024, 900]) {
      const vp = { width: W, height: 768 };
      const origin = { left: 16, top: 60, width: 606, height: 640 };
      const p = placeBeside(origin, { width: 790, height: 640 }, vp);
      const column = Math.floor((W - 32 - FRAME_BESIDE_GAP) / 2);
      expect(p.origin).toEqual({ left: 16, top: 60, width: column, height: 640 });
      expect(p.bounds).toEqual({ left: W - 16 - column, top: 60, width: column, height: 640 });
      // Neither covers the other: the origin's marked line stays in view.
      expect(framesOverlap(p.bounds, p.origin!)).toBe(false);
    }
    // An origin on the right keeps the right column.
    const r = placeBeside({ left: 400, top: 60, width: 600, height: 640 }, { width: 790, height: 640 }, { width: 1024, height: 768 });
    expect(r.origin!.left).toBeGreaterThan(r.bounds.left);
  });

  it('a maximized origin is split too, never cascaded over', () => {
    const max = { left: 16, top: 16, width: 1888, height: 1048 };
    const p = placeBeside(max, { width: 960, height: 640 }, viewport);
    expect(p.origin!.width).toBe(p.bounds.width);
    expect(framesOverlap(p.bounds, p.origin!)).toBe(false);
  });

  it('fills the free side without moving the origin when that side is at least half the page', () => {
    const vp = { width: 1440, height: 900 };
    const p = placeBeside({ left: 16, top: 40, width: 600, height: 700 }, { width: 900, height: 640 }, vp);
    expect(p.origin).toBeUndefined();
    expect(p.bounds).toEqual({ left: 16 + 600 + FRAME_BESIDE_GAP, top: 40, width: 1440 - 16 - 624, height: 700 });
  });

  it('keeps its own stored placement unless that covers the origin', () => {
    const origin = { left: 16, top: 40, width: 900, height: 700 };
    const own = { left: 1000, top: 60, width: 800, height: 600 };
    expect(besideFrameBounds(origin, own, viewport, own)).toEqual(own);
    const onTop = { left: 30, top: 50, width: 880, height: 680 };
    // Overlapping the origin at all is not kept (the old rule kept up to a quarter).
    const slightly = { left: 900, top: 60, width: 800, height: 600 };
    expect(besideFrameBounds(origin, slightly, viewport, slightly).left).toBe(16 + 900 + FRAME_BESIDE_GAP);
    expect(besideFrameBounds(origin, onTop, viewport, onTop).left).toBe(16 + 900 + FRAME_BESIDE_GAP);
  });
});
