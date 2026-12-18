// @vitest-environment happy-dom
/**
 * Stored rich text markup the sanitiser does not keep (images, fonts,
 * classes, other styles) is never lost silently: the editor and the review
 * name it before anything is saved.
 */
import { describe, expect, it, vi } from 'vitest';
import { richTextLoss } from '../../lib/rich-text';
import { richEditor } from '../window/mask/rich-editor';
import { buildReview } from '../window/review';

const STORED = '<p class="lead">Intro <font color="red">red</font> <img src="x.png"> <span style="font-family: Arial; color: blue">b</span></p>';

describe('rich text markup an edit would remove', () => {
  it('names what the sanitiser removes, and nothing for markup it keeps', () => {
    expect(richTextLoss(STORED)).toEqual(['class', '<font>', '<img>', 'style font-family']);
    expect(richTextLoss('<p>Plain <b>bold</b> <a href="https://x.test" target="_blank">x</a></p>')).toEqual([]);
  });

  it('the editor says so before any edit', () => {
    const root = richEditor({ label: 'Description', html: STORED, fk: 'x:description', apply: vi.fn(() => undefined), cancel: vi.fn() });
    expect(root.querySelector('.ow-rich-loss')?.textContent).toBe('Saving removes markup this editor does not keep: class, <font>, <img>, style font-family.');
    const clean = richEditor({ label: 'Description', html: '<p>ok</p>', fk: 'x:description', apply: vi.fn(() => undefined), cancel: vi.fn() });
    expect(clean.querySelector('.ow-rich-loss')).toBeNull();
  });

  it('the review says so on the row', () => {
    const review = buildReview(
      [{ rid: '1', prop: 'description', entry: { kind: 'custom', value: '<p>New</p>', base: STORED, definition: 'description', accessor: 'description', valueKind: 'rich' } }] as never,
      rid => ({ rid, name: 'View', kind: 'Input view' }),
      () => 'Description',
      () => false,
      () => undefined,
      () => undefined,
      () => ({ loss: richTextLoss(STORED) }),
    );
    const host = document.createElement('div');
    host.append(...review.body);
    expect(host.querySelector('.ow-review-loss')?.textContent).toContain('<img>');
    expect(review.entries[0].loss).toEqual(['class', '<font>', '<img>', 'style font-family']);
  });
});
