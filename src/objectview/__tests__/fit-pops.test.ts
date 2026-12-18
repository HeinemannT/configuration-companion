// @vitest-environment happy-dom
/**
 * An in-row editor of the object window (`.ow-pop`, the rich text editor is
 * 560 px wide) opened from a value on the right stays inside the pane: it is
 * moved left, and narrowed when the pane is narrower than it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitPops } from '../window/view';

const rect = (left: number, width: number) =>
  ({ left, right: left + width, width, top: 0, bottom: 100, height: 100, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;

function setup(paneW: number, popLeft: number) {
  document.body.innerHTML = '<style>.ow-pop { position: absolute; left: -8px; }</style><div id="pane"><div class="ow-pop-anchor"><div class="ow-pop"></div></div></div>';
  const pane = document.getElementById('pane')!;
  const pop = pane.querySelector<HTMLElement>('.ow-pop')!;
  vi.spyOn(pane, 'clientWidth', 'get').mockReturnValue(paneW);
  vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue(rect(300, paneW));
  // The pop moves with its `left` and narrows with its max-width (560 px wide by default).
  vi.spyOn(pop, 'getBoundingClientRect').mockImplementation(() => {
    const shift = parseFloat(getComputedStyle(pop).left || '-8') + 8;
    const w = Math.min(560, parseFloat(pop.style.maxWidth || '560'));
    return rect(popLeft + shift, w);
  });
  return { pane, pop };
}

describe('in-row editors stay inside the object window pane', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('moves a wide editor opened on the right back inside the pane', () => {
    const { pane, pop } = setup(560, 496);
    fitPops(pane);
    const r = pop.getBoundingClientRect();
    expect(r.right).toBeLessThanOrEqual(300 + 560 - 8);
    expect(r.left).toBeGreaterThanOrEqual(300 + 8);
  });

  it('narrows it to the pane when the pane is narrower than the editor', () => {
    const { pane, pop } = setup(400, 320);
    fitPops(pane);
    const r = pop.getBoundingClientRect();
    expect(r.width).toBe(384);
    expect(r.left).toBeGreaterThanOrEqual(308);
    expect(r.right).toBeLessThanOrEqual(692);
  });

  it('leaves an editor that fits where it is', () => {
    const { pane, pop } = setup(900, 320);
    fitPops(pane);
    expect(pop.style.left).toBe('');
  });
});
