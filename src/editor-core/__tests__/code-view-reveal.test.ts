// @vitest-environment happy-dom
/**
 * renderCode with a line to reveal: code above the inline limit shows only
 * its head, which left a Code Search landing on line 179 of a 533-line
 * script with no row to mark (the object window stayed at line 1). With
 * `reveal` the lines to the landing and a few after are drawn.
 */
import { describe, expect, it } from 'vitest';
import { CODE_INLINE_LIMIT, REVEAL_AFTER, renderCode } from '../code-view';

// 533 lines of 60 characters: about 32,000, above the inline limit.
const code = Array.from({ length: 533 }, (_, i) => `_v${i + 1} := "${'x'.repeat(50)}"`.padEnd(60, ' ')).join('\n');
const rows = (el: HTMLElement) => [...el.querySelectorAll(':scope > .ow-ln:not(.cut)')].map(r => Number(r.querySelector('.n')!.textContent));

describe('renderCode reveal', () => {
  it('long code shows its head only, without a line to reveal', () => {
    expect(code.length).toBeGreaterThan(CODE_INLINE_LIMIT);
    const v = renderCode(code, { label: 'Expression' });
    expect(v.truncated).toBe(true);
    expect(rows(v.el)).not.toContain(179);
  });

  it('a landing past the head draws the lines to it and a few after, then the cut', () => {
    const v = renderCode(code, { label: 'Expression', reveal: 179 });
    const n = rows(v.el);
    expect(n).toContain(179);
    expect(n.at(-1)).toBe(179 + REVEAL_AFTER);
    expect(v.truncated).toBe(true);
    expect(v.lines).toBe(533);
    expect(v.el.querySelector('.ow-ln.cut')).not.toBeNull();
  });

  it('a landing near the end draws the whole code', () => {
    const v = renderCode(code, { label: 'Expression', reveal: 530 });
    expect(rows(v.el).at(-1)).toBe(533);
    expect(v.truncated).toBe(false);
    expect(v.el.querySelector('.ow-ln.cut')).toBeNull();
  });

  it('a landing within the head changes nothing', () => {
    expect(rows(renderCode(code, { label: 'Expression', reveal: 10 }).el)).toEqual(rows(renderCode(code, { label: 'Expression' }).el));
  });
});
