import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calendarDateOf, dateLiteral, formatCalendarDate, isCalendarDate, setCalendarZone } from '../calendar-date';
import { isSafeHref, richTextPlain, richTextProblem, sameRichText, sanitizeRichText } from '../rich-text';
import { enumLabel, fieldCategory, fieldLabel, flattenBundle, resolveText, schemaLabels, tidyConstant, tidyName } from '../property-labels';
import { enumsFor, parseEnumCatalogue } from '../enum-catalogue';
import { ABSENT, encodeCustomValue, storedEquals, storedValue, type FieldDescription } from '../property-schema';
import { CS, csSchema } from './fixtures/cs-schema';

describe('calendar dates', () => {
  beforeAll(() => setCalendarZone('Europe/Berlin'));
  afterAll(() => setCalendarZone(undefined));

  it('reads the day of a value that is exactly midnight in the zone, without a shift', () => {
    // Midnight of 1 Sep at UTC+2 (summer) and of 1 Feb at UTC+1 (winter), read back in UTC.
    expect(calendarDateOf('2026-08-31 22:00:00 UTC')).toBe('2026-09-01');
    expect(calendarDateOf('2026-01-31 23:00:00 UTC')).toBe('2026-02-01');
    expect(calendarDateOf('2026-02-28')).toBe('2026-02-28');
    // West of UTC and on a quarter-hour zone, by the zone given.
    expect(calendarDateOf('2026-09-01 04:00:00 UTC', 'America/New_York')).toBe('2026-09-01');
    expect(calendarDateOf('2026-08-31 18:15:00 UTC', 'Asia/Kathmandu')).toBe('2026-09-01');
  });

  it('a server at UTC+13 or +14 reads the right day, not one early', () => {
    // Midnight of 1 Mar 2026 in Auckland (NZDT, UTC+13) and on Kiritimati (UTC+14).
    expect(calendarDateOf('2026-02-28 11:00:00 UTC', 'Pacific/Auckland')).toBe('2026-03-01');
    expect(calendarDateOf('2026-02-28 10:00:00 UTC', 'Pacific/Kiritimati')).toBe('2026-03-01');
  });

  it('a custom date reads as the server\'s day text (measured: "Mar 1, 2026"), in any zone', () => {
    expect(calendarDateOf('Mar 1, 2026')).toBe('2026-03-01');
    expect(calendarDateOf('Dec 31, 2026', 'Pacific/Kiritimati')).toBe('2026-12-31');
    expect(calendarDateOf('Feb 30, 2026')).toBeNull();
    // With a time, or another language: timed, never edited.
    expect(calendarDateOf('Mar 1, 2026, 2:00:00 PM')).toBeNull();
    expect(calendarDateOf('1. März 2026')).toBeNull();
  });

  it('a real time of day is timed, also on a quarter hour', () => {
    // 14:00 UTC is 15:00 in Berlin: the old rounding read it as a date and a save set it to midnight.
    expect(calendarDateOf('2026-09-01 14:00:00 UTC')).toBeNull();
    expect(calendarDateOf('2026-09-01 12:15:00 UTC')).toBeNull();
    // Midnight UTC is 02:00 in Berlin in summer.
    expect(calendarDateOf('2026-09-01 00:00:00 UTC')).toBeNull();
    expect(calendarDateOf('2026-09-01 14:37:00 UTC')).toBeNull();
    expect(calendarDateOf('2026-09-01 00:00:05 UTC')).toBeNull();
    expect(calendarDateOf('')).toBeNull();
    expect(calendarDateOf('2026-02-30')).toBeNull();
    expect(calendarDateOf('yesterday')).toBeNull();
  });

  it('writes date("YYYY-MM-DD") and formats without a zone', () => {
    expect(dateLiteral('2026-02-01')).toEqual({ rhs: 'date("2026-02-01")' });
    expect(dateLiteral('2026-02-01") + x')).toEqual({ error: 'Not a date (YYYY-MM-DD)' });
    expect(isCalendarDate('0999-01-01')).toBe(false);
    expect(formatCalendarDate('2026-02-01')).toBe('1 Feb 2026');
  });

  it('round trip: stored form, write, compare', () => {
    const obj = { props: { start: { kind: 'text', text: '2026-01-31 23:00:00 UTC' } }, references: {} };
    expect(storedValue(obj, 'start', 'date')).toBe('2026-02-01');
    expect(storedValue({ props: { start: { kind: 'text', text: '' } }, references: {} }, 'start', 'date')).toBe(ABSENT);
    expect(encodeCustomValue('date', '2026-02-01')).toEqual({ rhs: 'date("2026-02-01")' });
    expect(encodeCustomValue('date', ABSENT, { allowBlank: true })).toEqual({ clear: true });
    expect(encodeCustomValue('date', ABSENT)).toEqual({ error: 'This property cannot be left not set' });
    expect(storedEquals('date', '2026-02-01', storedValue(obj, 'start', 'date'))).toBe(true);
  });
});

describe('rich text', () => {
  it('keeps formatting, drops scripts, handlers and unsafe links', () => {
    expect(sanitizeRichText('<p>Hi <b>there</b></p>')).toBe('<p>Hi <b>there</b></p>');
    expect(sanitizeRichText('<p onclick="x()">a<script>alert(1)</script>b</p>')).toBe('<p>ab</p>');
    expect(sanitizeRichText('<a href="javascript:alert(1)">x</a>')).toBe('<a>x</a>');
    expect(sanitizeRichText('<a href="jav&#x61;script:alert(1)">x</a>')).toBe('<a>x</a>');
    expect(sanitizeRichText('<a href="https://example.com" target="_blank" rel="noopener">x</a>')).toBe('<a href="https://example.com" target="_blank" rel="noopener">x</a>');
    expect(sanitizeRichText('<img src=x onerror=alert(1)>t')).toBe('t');
    expect(sanitizeRichText('<span style="color: red; background: url(x)">t</span>')).toBe('<span>t</span>');
    expect(sanitizeRichText('<span style="color: red">t</span>')).toBe('<span style="color: red">t</span>');
    expect(sanitizeRichText('<p><b>open')).toBe('<p><b>open</b></p>');
    expect(sanitizeRichText('a < b & c')).toBe('a &lt; b &amp; c');
    expect(sanitizeRichText('<!-- note --><p>x</p>')).toBe('<p>x</p>');
    expect(isSafeHref('mailto:a@b.c')).toBe(true);
    expect(isSafeHref(' data:text/html,x')).toBe(false);
  });

  it('is idempotent, and the gate takes only sanitised values', () => {
    for (const html of ['<p onclick="x">a<i>b</p>', '<div><ul><li>1<li>2</ul></div>', '<a href="x" title=\'t "q"\'>l</a>', '<table><tr><td colspan="2">c</td></tr></table>']) {
      const once = sanitizeRichText(html);
      expect(sanitizeRichText(once)).toBe(once);
      expect(richTextProblem(once)).toBeNull();
    }
    expect(richTextProblem('<p>x<script>1</script></p>')).not.toBeNull();
    expect(encodeCustomValue('rich', '<p>Hello "you"</p>')).toEqual({ rhs: '"<p>Hello \\"you\\"</p>"' });
    expect('error' in encodeCustomValue('rich', '<p onclick="x">a</p>')).toBe(true);
  });

  it('an unchanged value compares equal; plain text for previews', () => {
    expect(sameRichText('<p>a</p>\n<p>b</p>', '<p>a</p><p>b</p>')).toBe(true);
    expect(sameRichText('<p>a</p>', '<p>b</p>')).toBe(false);
    expect(storedEquals('rich', '<p>a</p>\r\n<p>b</p>', '<p>a</p><p>b</p>')).toBe(true);
    expect(richTextPlain('<p>One&nbsp;two</p><p>three</p>')).toBe('One two three');
    // A block that starts right after inline text is a word break too (the review showed "bolditem").
    expect(richTextPlain('QA <b>bold</b><div><ul><li>item one</li></ul></div>')).toBe('QA bold item one');
  });
});

describe('labels', () => {
  it('resolves keys, keeps literals, and falls back to tidy words', () => {
    const labels = { 'A.b.displayName': 'Shown', 'defaultTypes.misc': 'General' };
    expect(resolveText('#L#A.b.displayName', labels)).toBe('Shown');
    expect(resolveText('Literal', undefined)).toBe('Literal');
    expect(resolveText('#L#Missing.key', labels)).toBeUndefined();
    const f = { name: 'columnsLargeScreen', businessId: '', displayName: '#L#X.columnsLargeScreen.displayName', category: '#L#WebChild.layout.category' } as FieldDescription;
    expect(fieldLabel(f, labels)).toEqual({ text: 'Columns large screen', known: false });
    expect(fieldCategory(f, labels)).toEqual({ text: 'Layout', known: false });
    expect(fieldCategory({ ...f, category: '#L#defaultTypes.misc' }, labels)).toEqual({ text: 'General', known: true });
    expect(fieldCategory({ ...f, category: '' }, undefined)).toEqual({ text: 'General', known: true });
    expect(tidyName('goDirectly2Child')).toBe('Go directly2 child');
    expect(tidyConstant('SINGLE_LINE')).toBe('Single line');
  });

  it('picks a type\'s texts and its enum labels out of the bundle, matched without case and underscores', () => {
    const schema = csSchema('Label', { labels: false });
    const sub = schemaLabels(schema, CS.labels);
    expect(sub['TextType.SINGLE_LINE']).toBe('Single line');
    expect(sub['TextType.RICH']).toBe('Rich');
    expect(sub['BusinessTreeObject.description.displayName']).toBe('Description');
    // Only what the type needs.
    expect(Object.keys(sub).length).toBeLessThan(Object.keys(CS.labels).length);
    expect(enumLabel('TextType', 'MULTILINE', sub)).toBe('Multiline');
    expect(enumLabel('Persistence', 'TRANSIENT', sub)).toBe('Transient');
  });

  it('flattens a nested bundle', () => {
    expect(flattenBundle({ a: { b: 'x', c: 2 }, d: 'y', e: null })).toEqual({ 'a.b': 'x', 'a.c': '2', d: 'y' });
    expect(flattenBundle('nope')).toEqual({});
  });
});

describe('enum constants', () => {
  it('reads the enum types of the type catalogue', () => {
    const answer = {
      types: {
        $entries: [
          [{ typeId: 'HeaderStyle' }, { isEnum: true, enumConstants: { $elements: [{ name: 'INSIDE' }, { name: 'OUTSIDE' }, 'NONE'] } }],
          [{ typeId: 'InputView' }, { isEnum: false }],
          [{ typeId: 'Odd' }, { isEnum: true, enumConstants: ['A B', 'C'] }],
        ],
      },
    };
    const catalogue = parseEnumCatalogue(answer);
    expect({ ...catalogue }).toEqual({ HeaderStyle: ['INSIDE', 'OUTSIDE', 'NONE'], Odd: ['C'] });
    expect(enumsFor(catalogue, ['HeaderStyle', 'String', 'HeaderStyle'])).toEqual({ HeaderStyle: ['INSIDE', 'OUTSIDE', 'NONE'] });
  });

  it('writes a constant by name, nothing else', () => {
    const options = ['INSIDE', 'OUTSIDE', 'NONE'];
    expect(encodeCustomValue('enum', 'OUTSIDE', { options })).toEqual({ rhs: '"OUTSIDE"' });
    expect(encodeCustomValue('enum', 'SIDEWAYS', { options })).toEqual({ error: 'Not one of the allowed values' });
    expect(encodeCustomValue('enum', 'A") + x', { options: ['A") + x'] })).toEqual({ error: 'Not one of the allowed values' });
    expect(storedValue({ props: { headerStyle: { kind: 'text', text: 'OUTSIDE' } }, references: {} }, 'headerStyle', 'enum')).toBe('OUTSIDE');
  });

  it('code is written as text, line endings normalised', () => {
    expect(encodeCustomValue('code', 'a := 1\r\nb')).toEqual({ rhs: '"a := 1\\nb"' });
    expect(storedEquals('code', 'a\r\nb', 'a\nb')).toBe(true);
  });
});
