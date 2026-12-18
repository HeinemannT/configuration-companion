import { describe, expect, it } from 'vitest';
import { pageText, previewLogData, readCodePage, sourceHash, SOURCE_CHANGED_ERROR, TEXT_PAGE_BUDGET, TEXT_TOOL_RESULT_CAP } from '../code-paging';
import { toolSuccess } from '../tool-results';

const escaped = (text: string): number => JSON.stringify(text).length - 2;

describe('pageText', () => {
  it('fits the JSON-escaped page into the budget, ending on a line break', () => {
    const text = 'say "hi"\\there\n'.repeat(400);
    const page = pageText(text, 0, 1_000);
    expect(escaped(text.slice(page.start, page.end))).toBeLessThanOrEqual(1_000);
    expect(text[page.end - 1]).toBe('\n');
  });

  it('cuts inside a line only when one line exceeds the budget', () => {
    const text = 'x'.repeat(5_000);
    expect(pageText(text, 0, 1_000)).toEqual({ start: 0, end: 1_000 });
  });

  it('never splits a surrogate pair and always makes progress', () => {
    const text = '😀'.repeat(10);
    const page = pageText(text, 0, 3);
    expect(page.end % 2).toBe(0);
    expect(pageText(text, 0, 1).end).toBe(2);
  });
});

describe('readCodePage', () => {
  const base = { objectRid: '42', property: 'expression', language: 'extended' as const };

  it('returns a typical long script whole in one call', () => {
    // About 1,000 lines of ordinary EC, 40,000 characters.
    const source = Array.from({ length: 1_000 }, (_, i) => `_v${i} := t.risk_${i}.name + "x"`.padEnd(39, ' ')).join('\n');
    const page = readCodePage({ ...base, source });
    expect('error' in page).toBe(false);
    if ('error' in page) return;
    expect(page).toMatchObject({ complete: true, reachedEnd: true, charCount: source.length, lineCount: 1_000, endLine: 1_000 });
    expect(page.nextOffset).toBeUndefined();
    expect(JSON.stringify(toolSuccess('read_code', page)).length).toBeLessThanOrEqual(TEXT_TOOL_RESULT_CAP);
  });

  it('reports the range and the exact continuation for a longer source', () => {
    const source = Array.from({ length: 3_000 }, (_, i) => `line ${i} "quoted" \\ value`).join('\n');
    const first = readCodePage({ ...base, source });
    if ('error' in first) throw new Error(first.error);
    expect(first.complete).toBe(false);
    expect(first.offset).toBe(0);
    expect(first.startLine).toBe(1);
    expect(first.nextOffset).toBe(first.endOffset);
    expect(first.note).toContain(`ref "42", refType "rid", property "expression", offset ${first.nextOffset} and sourceHash "${first.sourceHash}"`);
    expect(JSON.stringify(toolSuccess('read_code', first)).length).toBeLessThanOrEqual(TEXT_TOOL_RESULT_CAP);
    const second = readCodePage({ ...base, source, offset: first.nextOffset });
    if ('error' in second) throw new Error(second.error);
    expect(second.startLine).toBe(first.endLine + 1);
    expect(source.slice(0, second.endOffset)).toBe(first.code + second.code);
  });

  it('carries a content hash; a later page of a changed source asks to start again', () => {
    const source = Array.from({ length: 3_000 }, (_, i) => `line ${i} value`).join('\n');
    const first = readCodePage({ ...base, source });
    if ('error' in first) throw new Error(first.error);
    expect(first.sourceHash).toBe(sourceHash(source));
    // Same source: the next page follows.
    const same = readCodePage({ ...base, source, offset: first.nextOffset, expectedHash: first.sourceHash });
    expect('error' in same).toBe(false);
    // Changed in between: no spliced page.
    const changed = source.replace('line 5 value', 'line 5 VALUE');
    expect(sourceHash(changed)).not.toBe(first.sourceHash);
    expect(readCodePage({ ...base, source: changed, offset: first.nextOffset, expectedHash: first.sourceHash })).toEqual({ error: SOURCE_CHANGED_ERROR });
    // Starting again from 0 is always answered.
    expect('error' in readCodePage({ ...base, source: changed, offset: 0, expectedHash: first.sourceHash })).toBe(false);
  });

  it('marks a missing source and rejects an offset outside it', () => {
    const empty = readCodePage({ ...base, source: '' });
    expect(empty).toMatchObject({ complete: true, charCount: 0, lineCount: 0, note: expect.stringContaining('no stored source') });
    expect(readCodePage({ ...base, source: 'abc', offset: 3 })).toEqual({ error: expect.stringContaining('largest valid offset is 2') });
    expect(readCodePage({ ...base, source: 'abc', offset: -1 })).toEqual({ error: expect.stringContaining('whole number') });
  });
});

describe('previewLogData', () => {
  it('returns a short log whole', () => {
    expect(previewLogData('Result: 3', false)).toEqual({ ok: true, log: 'Result: 3', hasWarning: false, complete: true });
  });

  it('cuts a long log inside the budget and says what was cut', () => {
    const log = 'row\n'.repeat(TEXT_PAGE_BUDGET);
    const data = previewLogData(log, true);
    expect(data.complete).toBe(false);
    expect(data.logCharCount).toBe(log.length);
    expect(data.returnedChars).toBe(data.log.length);
    expect(escaped(data.log)).toBeLessThanOrEqual(TEXT_PAGE_BUDGET);
    expect(data.note).toContain('cannot return the rest');
  });

  it('keeps the whole log’s totals when an already cut log is cut again', () => {
    const log = 'row\n'.repeat(1_000);
    const data = previewLogData(log.slice(0, 400), false, 100, { charCount: log.length, lineCount: 1_000 });
    expect(data).toMatchObject({ complete: false, logCharCount: log.length, logLineCount: 1_000 });
    expect(data.note).toContain(`${log.length.toLocaleString('en-US')} characters (1000 lines)`);
  });
});
