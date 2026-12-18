/**
 * The editor window's header and title words (audit r21b items 7 and 8):
 * the context chip says where the code runs; the title is "<name> · Editor"
 * with the type and IDs on hover, not a RID.
 */
import { describe, expect, it } from 'vitest';
import { contextChipTitle } from '../editor-header';
import { frameTitleHint } from '../../lib/editor-windows';

describe('editor header words', () => {
  it('the context chip explains itself: where the code runs', () => {
    expect(contextChipTitle({ rid: '1', name: 'Home', type: 'Scorecard' })).toBe('Runs in: Home (Scorecard). The object of the page: this in the code.');
    expect(contextChipTitle({ rid: '6988829436718576270' })).toMatch(/^Runs in: 6988829436718576270\./);
  });

  it('a window title keeps the RID for hover', () => {
    expect(frameTitleHint({ type: 'Extended expression', businessId: 'board_report_page', rid: '1004421221200880970' }))
      .toBe('Extended expression · board_report_page · RID 1004421221200880970');
  });
});
