// @vitest-environment happy-dom
/**
 * renderCode for wrapping views (the object window): a line's indentation and
 * its first word sit in one `span.lead` (word-break: break-all in
 * window.css), so a deep indentation followed by one long word does not wrap
 * after the indentation and leave the line number on an empty first row.
 * markText / queryRanges: the searched text marked on a search landing line.
 */
import { describe, expect, it } from 'vitest';
import { leadEnd, markText, queryRanges, renderCode } from '../code-view';

describe('lead of an indented line', () => {
  it('is the indentation and the first word', () => {
    expect(leadEnd('        "org";_bd_i.first(),"owner" + x')).toBe('        "org";_bd_i.first(),"owner"'.length);
    expect(leadEnd('    oneWord')).toBe(11);
    expect(leadEnd('noIndent here')).toBe(0);
    expect(leadEnd('    ')).toBe(0);
  });

  it('is drawn as span.lead in coloured and plain code, the text unchanged', () => {
    const text = '            "org";_bd_i.organisations.first(),"owner";_bd_r.accountable_owner))\nflat := 1';
    for (const plain of [false, true]) {
      const view = renderCode(text, { label: 'x', plain });
      const [first, second] = [...view.el.querySelectorAll('.ow-ln')];
      const lead = first.querySelector(':scope > .c > .lead');
      expect(lead?.textContent).toBe(text.split('\n')[0]);
      expect(first.querySelector('.c')?.textContent).toBe(text.split('\n')[0]);
      expect(second.querySelector('.lead')).toBeNull();
    }
  });

  it('keeps reference links inside the lead working', () => {
    const view = renderCode('    t.abc.expression x', {
      label: 'x',
      refs: [{ key: 't:abc', ns: 't', id: 'abc', start: 4, end: 9, line: 1 } as never],
      link: () => { const a = document.createElement('a'); a.className = 'lnk'; return a; },
    });
    expect(view.el.querySelector('.lead .lnk')?.textContent).toBe('t.abc');
  });
});

describe('search mark on a line', () => {
  it('finds the query as written, else without regard to case', () => {
    expect(queryRanges('_a := Today + today', 'today')).toEqual([[14, 19]]);
    expect(queryRanges('_a := Today', 'today')).toEqual([[6, 11]]);
    expect(queryRanges('_a := 1', 'today')).toEqual([]);
  });

  it('wraps the text across token elements in mark.ow-hit', () => {
    const view = renderCode('    _owner := _r.accountable_owner', { label: 'x' });
    const c = view.el.querySelector<HTMLElement>('.ow-ln .c')!;
    const marks = markText(c, queryRanges(c.textContent ?? '', 'accountable_owner'));
    expect(marks.map(m => m.textContent).join('')).toBe('accountable_owner');
    expect(c.textContent).toBe('    _owner := _r.accountable_owner');
  });
});
