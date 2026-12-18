import { describe, expect, it } from 'vitest';
import { pageContextHint } from '../editor-types';

describe('pageContextHint (a member open from the page carries the page context)', () => {
  it('keeps a RID string and short facts; refuses anything else', () => {
    expect(pageContextHint({ rid: '6988829436718576270', name: 'Supplier assessment', type: 'Assessment', x: 1 }))
      .toEqual({ rid: '6988829436718576270', name: 'Supplier assessment', type: 'Assessment' });
    expect(pageContextHint({ rid: 6988829436718576 })).toBeUndefined();
    expect(pageContextHint({ rid: '12a' })).toBeUndefined();
    expect(pageContextHint(null)).toBeUndefined();
  });
});
