/**
 * Paging for the two tools that return raw text to the model: read_code
 * (stored source) and preview_ec (the Preview log).
 *
 * Both results travel as serialized JSON, so the budget is measured in
 * JSON-escaped characters, not raw characters. A page therefore always fits
 * its transport cap and is never turned into a "result too large" error.
 */

import type { ToolDataMap } from './tool-results';

/** Transport cap, in serialized JSON characters, for one read_code or
 * preview_ec result. Measured on stored Steadfast scripts: expressions of
 * 4,700–6,400 characters grow 1–4 % under JSON escaping, and the largest
 * stored source seen (a 325,000-character JavaScript bundle) grows 1 %.
 * 48,000 characters (about 12,000–16,000 tokens) returns ordinary long
 * scripts whole in one call; a ten-call turn stays far inside the input
 * windows of the built-in models. */
export const TEXT_TOOL_RESULT_CAP = 48_000;

/** Room left in the cap for the result envelope (schema fields, identity,
 * instruction sentences). Measured envelopes stay below 1,500 characters. */
const ENVELOPE_RESERVE = 2_000;

/** Budget for the text itself in one page. */
export const TEXT_PAGE_BUDGET = TEXT_TOOL_RESULT_CAP - ENVELOPE_RESERVE;

/** Characters JSON.stringify writes for one UTF-16 code unit. */
function escapedLength(code: number, lone: boolean): number {
  if (code === 0x22 || code === 0x5c) return 2; // " and \
  if (code === 0x0a || code === 0x0d || code === 0x09 || code === 0x08 || code === 0x0c) return 2;
  if (code < 0x20) return 6;
  if (lone) return 6; // a lone surrogate is written as \udxxx
  return 1;
}

export interface TextPage {
  /** First character index, inclusive. */
  start: number;
  /** End character index, exclusive. */
  end: number;
}

/**
 * Choose the page that starts at `start` and whose JSON-escaped form fits
 * `budget`. The page ends after a line break when one exists in its second
 * half, so lines are not cut unless one line alone exceeds the budget. A
 * surrogate pair is never split. A non-empty remainder always yields a page of
 * at least one character.
 */
export function pageText(text: string, start: number, budget: number): TextPage {
  const from = Math.max(0, Math.min(start, text.length));
  let used = 0;
  let index = from;
  let lastLineEnd = -1;
  while (index < text.length) {
    const code = text.charCodeAt(index);
    const high = code >= 0xd800 && code <= 0xdbff;
    const next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
    const pair = high && next >= 0xdc00 && next <= 0xdfff;
    const lone = !pair && code >= 0xd800 && code <= 0xdfff;
    const width = pair ? 2 : 1;
    const cost = pair ? 2 : escapedLength(code, lone);
    if (used + cost > budget && index > from) break;
    used += cost;
    index += width;
    if (code === 0x0a) lastLineEnd = index;
  }
  let end = index;
  if (end < text.length && lastLineEnd > from + (end - from) / 2) end = lastLineEnd;
  return { start: from, end };
}

/** 1-based line number of the character at `index`. */
function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 0x0a) line++;
  return line;
}

function lineCount(text: string): number {
  return text ? lineAt(text, text.length) : 0;
}

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

/** A short content hash of a stored source (53-bit, cyrb53, with the length):
 * enough to tell that the source changed between two read_code pages. */
export function sourceHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return `${text.length.toString(36)}-${hash.toString(36)}`;
}

/** The answer when a later page names another version of the source. */
export const SOURCE_CHANGED_ERROR = 'The stored source changed since the earlier page (its sourceHash differs). Start again: call read_code with offset 0 and without sourceHash.';

export interface ReadCodePageOptions {
  objectRid: string;
  property: string;
  language: ToolDataMap['read_code']['language'];
  /** Complete stored source. */
  source: string;
  /** First character to return, 0-based. */
  offset?: number;
  /** JSON-escaped character budget for the code text. */
  budget?: number;
  /** sourceHash of the earlier page the caller continues from. */
  expectedHash?: string;
}

/**
 * Build the read_code result for one page of a stored source. Returns an
 * error sentence when the offset lies outside the source.
 */
export function readCodePage(options: ReadCodePageOptions): ToolDataMap['read_code'] | { error: string } {
  const source = options.source;
  const offset = options.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) {
    return { error: 'read_code "offset" must be a whole number of 0 or more.' };
  }
  const hash = sourceHash(source);
  // A later page of another version would splice two sources together.
  if (options.expectedHash !== undefined && options.expectedHash !== hash && offset > 0) {
    return { error: SOURCE_CHANGED_ERROR };
  }
  if (offset > 0 && offset >= source.length) {
    return {
      error: `read_code "offset" ${offset} is at or after the end of the source. The source has ${source.length} characters, so the largest valid offset is ${Math.max(0, source.length - 1)}.`,
    };
  }
  const page = pageText(source, offset, options.budget ?? TEXT_PAGE_BUDGET);
  const code = source.slice(page.start, page.end);
  const totalLines = lineCount(source);
  const startLine = source ? lineAt(source, page.start) : 0;
  const lastIndex = Math.max(page.start, page.end - 1);
  const endLine = source ? lineAt(source, lastIndex) : 0;
  const reachedEnd = page.end >= source.length;
  const complete = page.start === 0 && reachedEnd;
  const meta = {
    objectRid: options.objectRid,
    property: options.property,
    language: options.language,
    charCount: source.length,
    lineCount: totalLines,
    offset: page.start,
    endOffset: page.end,
    startLine,
    endLine,
    complete,
    reachedEnd,
    sourceHash: hash,
  };
  // The note precedes the code so a reader meets the range first.
  if (!source) {
    return { ...meta, note: `The property "${options.property}" has no stored source.`, code };
  }
  if (complete) return { ...meta, code };
  const range = `This result holds characters ${formatCount(page.start)} to ${formatCount(page.end)} (lines ${startLine} to ${endLine}) of ${formatCount(source.length)} characters (${totalLines} lines).`;
  if (reachedEnd) {
    return {
      ...meta,
      note: `${range} It ends at the end of the source. Characters before ${formatCount(page.start)} come from read_code calls with a smaller offset.`,
      code,
    };
  }
  const nextLine = lineAt(source, page.end);
  return {
    ...meta,
    nextOffset: page.end,
    note: `${range} The source continues. To read the rest, call read_code with ref "${options.objectRid}", refType "rid", property "${options.property}", offset ${page.end} and sourceHash "${hash}"; that call starts at line ${nextLine}.`,
    code,
  };
}

/**
 * Cut an existing read_code result by about `overflow` serialized characters.
 * Used only by the transport guard; the handler already returns fitting pages.
 */
export function shrinkReadCodeData(
  data: ToolDataMap['read_code'],
  overflow: number,
): ToolDataMap['read_code'] {
  const budget = Math.max(1, JSON.stringify(data.code).length - 2 - overflow - 600);
  const page = pageText(data.code, 0, budget);
  const end = data.offset + page.end;
  const reachedEnd = data.reachedEnd && page.end === data.code.length;
  const startLine = data.startLine;
  const endLine = startLine + (data.code.slice(0, Math.max(0, page.end - 1)).match(/\n/g)?.length ?? 0);
  return {
    ...data,
    code: data.code.slice(0, page.end),
    endOffset: end,
    endLine,
    complete: data.offset === 0 && reachedEnd,
    reachedEnd,
    ...(reachedEnd ? {} : { nextOffset: end }),
    note: reachedEnd
      ? data.note
      : `This result holds characters ${formatCount(data.offset)} to ${formatCount(end)} (lines ${startLine} to ${endLine}) of ${formatCount(data.charCount)} characters (${data.lineCount} lines). The source continues. To read the rest, call read_code with ref "${data.objectRid}", refType "rid", property "${data.property}", offset ${end}${data.sourceHash ? ` and sourceHash "${data.sourceHash}"` : ''}.`,
  };
}

/**
 * Build the preview_ec success data for a Preview log. A log longer than the
 * budget is cut after its first part, and the result says what was cut and
 * how to see the rest.
 */
export function previewLogData(
  log: string,
  hasWarning: boolean,
  budget: number = TEXT_PAGE_BUDGET,
  /** The whole log's size when `log` is already its cut first part. */
  totals?: { charCount: number; lineCount: number },
): ToolDataMap['preview_ec'] {
  const page = pageText(log, 0, budget);
  if (page.end >= log.length && !totals) return { ok: true, log, hasWarning, complete: true };
  const shownLines = lineAt(log, Math.max(0, page.end - 1));
  const totalChars = totals?.charCount ?? log.length;
  const totalLines = totals?.lineCount ?? lineCount(log);
  return {
    ok: true,
    hasWarning,
    complete: false,
    logCharCount: totalChars,
    logLineCount: totalLines,
    returnedChars: page.end,
    note: `The Preview log has ${formatCount(totalChars)} characters (${totalLines} lines). Only the first ${formatCount(page.end)} characters (lines 1 to ${shownLines}) are returned; the rest is cut. preview_ec cannot return the rest of this log. To see it, run preview_ec again with a script that writes less: for example fewer rows, fewer columns, only the rows after the ones already seen, or a count or total instead of the rows.`,
    log: log.slice(0, page.end),
  };
}
