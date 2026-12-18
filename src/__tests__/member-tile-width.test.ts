// @vitest-environment happy-dom
/**
 * A member's tile is placed at its width with the code mark even while the
 * badge is a dot (which hides the mark): measured from the dot, the tile
 * was placed too narrow and covered its input view's badge once the mark
 * showed again (Asset page at 1024 px).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIT_W, MEMBER_CODE_W, tileExtra } from '../content-badge-layout';

function member(form: string, code: boolean): HTMLElement {
  const label = document.createElement('div');
  label.className = `crev-label crev-input-member-label ${form}`;
  label.innerHTML = `<span class="crev-stub">${code ? '<span class="crev-member-code"></span>' : ''}</span>`;
  return label;
}

describe('a member tile\'s width', () => {
  it('counts the code mark in every form, the dot too', () => {
    expect(tileExtra(member('crev-label--dot', true))).toBe(MEMBER_CODE_W);
    expect(tileExtra(member('crev-label--fit', true))).toBe(MEMBER_CODE_W);
    expect(tileExtra(member('crev-label--dot', false))).toBe(0);
    expect(FIT_W + MEMBER_CODE_W).toBe(42);
  });

  it('matches the mark\'s size in the stylesheet (12px glyph, 4px each side in the tile-only forms)', () => {
    const css = readFileSync(join(__dirname, '..', 'content-overlay.css'), 'utf8');
    expect(css).toMatch(/\.crev-label--fit \.crev-member-code,\s*\.crev-input-member-label\.crev-label--compact \.crev-member-code \{ padding: 0 4px; \}/);
    expect(css).toMatch(/\.crev-member-code svg \{ width: 12px; height: 12px;/);
    expect(MEMBER_CODE_W).toBe(4 + 12 + 4);
  });
});
