// @vitest-environment happy-dom
/**
 * The rich text editor hands back the empty value, not leftover markup, when
 * the user deletes all its text (Chrome leaves a `<br>` behind).
 */
import { describe, expect, it, vi } from 'vitest';
import { emptyIfBlank, richEditor } from '../window/mask/rich-editor';

describe('rich text editor, emptied', () => {
  it('reads markup without text as empty', () => {
    expect(emptyIfBlank('<br>')).toBe('');
    expect(emptyIfBlank('<p><br></p><div> </div>')).toBe('');
    expect(emptyIfBlank('QA <b>bold</b>')).toBe('QA <b>bold</b>');
  });

  it('applies the empty value when the user cleared a set description', () => {
    const apply = vi.fn(() => undefined);
    const root = richEditor({ label: 'Description', html: 'QA <b>bold</b>', fk: 'x:description', apply, cancel: vi.fn() });
    document.body.append(root);
    const area = root.querySelector<HTMLElement>('.ow-rich-area')!;
    area.innerHTML = '<br>';
    area.dispatchEvent(new Event('input'));
    [...root.querySelectorAll('button')].find(b => b.textContent === 'Apply')!.click();
    expect(apply).toHaveBeenCalledWith('');
  });
});
