/**
 * A label member's badge follows the end of its text, not the far right of
 * a full-width label (work_progress_status: ~700 px from its text at 1400),
 * and its form (pill or tile) does not flip on a few pixels of resize.
 * Geometry from Steadfast DEV, 2026-12-17.
 */
import { describe, expect, it } from 'vitest';
import { layoutBadges, linesOf, STICKY_FIT, TEXT_END_GAP, textEndHome, type Box } from '../content-badge-layout';

const box = (top: number, left: number, w: number, h: number): Box => ({ top, left, bottom: top + h, right: left + w });

describe('linesOf: a label\'s text as lines and runs', () => {
  it('joins the rects of one line into one run, and keeps lines apart', () => {
    const lines = linesOf([box(100, 40, 200, 20), box(100, 242, 120, 20), box(124, 40, 90, 20)]);
    expect(lines).toEqual([[box(100, 40, 322, 20)], [box(124, 40, 90, 20)]]);
  });

  it('keeps a header\'s columns as separate runs', () => {
    const [line] = linesOf([box(100, 40, 80, 16), box(100, 300, 80, 16)]);
    expect(line).toHaveLength(2);
  });
});

describe('textEndHome: right after the text', () => {
  const pill = { w: 170, h: 20, min: 42 };

  it('one line: right after its end, centred on it (not at the label\'s far right)', () => {
    const lines = linesOf([box(200, 40, 470, 24)]);
    const spot = textEndHome(lines, 1360, pill.w, pill.h, pill.min);
    expect(spot).toEqual({ left: 510 + TEXT_END_GAP, top: 202 });
  });

  it('the first line with room for the whole badge; else the first with room for the tile', () => {
    const lines = linesOf([box(200, 40, 600, 20), box(220, 40, 300, 20)]);
    expect(textEndHome(lines, 700, pill.w, pill.h, pill.min)).toEqual({ left: 340 + TEXT_END_GAP, top: 220 });
    expect(textEndHome(lines, 390, pill.w, pill.h, pill.min)).toEqual({ left: 340 + TEXT_END_GAP, top: 220 });
    expect(textEndHome(lines, 380, pill.w, pill.h, pill.min)).toBeNull();
  });

  it('stops at a button beside the label on that line (Assessment, "Missing: …" next to Submit)', () => {
    const lines = linesOf([box(200, 40, 300, 20)]);
    const submit = box(196, 420, 120, 28);
    // 74 px to the button: no pill, but the tile.
    expect(textEndHome(lines, 1000, pill.w, pill.h, pill.min, [submit])).toEqual({ left: 340 + TEXT_END_GAP, top: 200 });
    expect(textEndHome(lines, 1000, pill.w, pill.h, 100, [submit])).toBeNull();
  });

  it('text in columns has no line to follow: null (the badge keeps its corner)', () => {
    expect(textEndHome(linesOf([box(100, 40, 80, 16), box(100, 300, 80, 16)]), 1000, pill.w, pill.h, pill.min)).toBeNull();
  });
});

describe('layoutBadges with text-end badges and form memory', () => {
  it('a text-end badge near the right edge is not pulled back over its text: it shortens its name', () => {
    const natural = box(200, 1180, 170, 20);
    const [out] = layoutBadges([{ natural, host: box(190, 40, 1300, 40), visibleTop: 0, anchor: 'left', textW: 150, minLeft: 1180 }], 1280);
    expect(1180 + out.dx).toBeGreaterThanOrEqual(1180);
    expect(out.squeeze).toBeLessThan(150);
  });

  it('without minLeft the same badge slides left (the old rule, onto the text)', () => {
    const natural = box(200, 1180, 170, 20);
    const [out] = layoutBadges([{ natural, host: box(190, 40, 1300, 40), visibleTop: 0, anchor: 'left', textW: 150 }], 1280);
    expect(out.dx).toBeLessThan(0);
  });

  it('a tile stays a tile until the full badge has STICKY_FIT to spare', () => {
    const natural = box(200, 100, 170, 20);
    // A control just past the full badge's end, closer than STICKY_FIT.
    const control = box(198, 270 + STICKY_FIT - 4, 40, 24);
    const item = { natural, host: box(190, 0, 600, 60), visibleTop: 0, anchor: 'left' as const, controls: [control] };
    expect(layoutBadges([item], 1280)[0].fit).toBeUndefined();
    expect(layoutBadges([{ ...item, wasFit: true }], 1280)[0].fit).toBe(true);
    // With the room to spare, it shows in full again.
    const far = { ...item, controls: [box(198, 270 + STICKY_FIT + 4, 40, 24)], wasFit: true };
    expect(layoutBadges([far], 1280)[0].fit).toBeUndefined();
  });
});

describe('a label member\'s badge yields to widget badges', () => {
  it('is placed after them, so a widget badge keeps its corner and the member badge moves', () => {
    const host = box(640, 140, 160, 100);
    const widget = { natural: box(641, 147, 40, 20), host, visibleTop: 0, anchor: 'left' as const };
    const member = { natural: box(635, 146, 36, 20), host, visibleTop: 0, anchor: 'right' as const, yields: true };
    const [w, m] = layoutBadges([widget, member], 1280);
    expect(w).toEqual({ dx: 0, dy: 0 });
    expect(m.dx !== 0 || m.dy !== 0 || m.dot).toBe(true);
  });
});

describe('a label member\'s corner badge near the viewport\'s left edge', () => {
  it('is not slid off its narrow label: it shows as its tile in the corner', () => {
    // A KPI card's label 41-100; the full badge (154 wide) would start at -54.
    const natural = box(656, -54, 154, 20);
    const item = { natural, host: box(666, 41, 59, 79), visibleTop: 0, anchor: 'right' as const, yields: true, tileW: 42, clip: { top: 0, left: 0, bottom: 1000, right: 117 } };
    const [out] = layoutBadges([item], 1024);
    expect(out.dx).toBe(0);
    expect(out.fit || out.dot).toBe(true);
  });
});
