/**
 * Read-only code rendering: numbered code blocks for the object window and
 * the editor's peeks (renderCode), and the one coloured-line renderer every
 * surface uses (renderCodeLine; tokenizer from lib/ec-format, colours in
 * styles/ui.css), with sibling-key marks.
 * Pure DOM; no chrome.*.
 */

import { ecCommentStarts, tokenizeEcLine } from '../lib/ec-format';
import type { CodeRef } from '../lib/code-refs';

/** Longer code is not inlined: the pane shows its head and the true size. */
export const CODE_INLINE_LIMIT = 20_000;
/** Characters of the head shown for code above the limit. */
const HEAD_CHARS = 4_000;
/** Lines shown before "expand". */
export const CODE_CAP_LINES = 12;

export interface CodeView {
  /** The `.ow-code` element. */
  el: HTMLElement;
  lines: number;
  chars: number;
  /** True when only the head is shown. */
  truncated: boolean;
}

function line(n: number, content: Node[], extraClass = ''): HTMLElement {
  const row = document.createElement('div');
  row.className = `ow-ln${extraClass ? ` ${extraClass}` : ''}`;
  const num = document.createElement('span');
  num.className = 'n';
  num.textContent = n ? String(n) : '';
  const c = document.createElement('span');
  c.className = 'c';
  if (content.length) c.append(...content);
  else c.textContent = ' ';
  row.append(num, c);
  return row;
}

/** A reference on one line: offsets relative to the line. */
interface LineRef {
  s: number;
  e: number;
  ref: CodeRef;
}

/** The hover text of `.expression` (read as a property it runs the stored
 *  code): the same on every surface, the editor included. */
export const EXPRESSION_READ_HINT = 'Reading this runs the stored code';

function tokenNode(slice: string, kind: string | null, isKey: boolean): Node {
  if (kind === null && !isKey) return document.createTextNode(slice);
  const span = document.createElement('span');
  span.className = [kind ? `s-${kind}` : '', isKey ? 's-key' : ''].filter(Boolean).join(' ');
  span.textContent = slice;
  if (kind === 'expr') span.title = EXPRESSION_READ_HINT;
  return span;
}

/** Ranges drawn over the coloured tokens of one line: the text of range `i`
 *  goes into the element `wrap(i)` makes (search hits, changed words,
 *  reference links). Neighbouring pieces with the same `key` share one
 *  element (default: one element per range). */
export interface CodeLineLayer {
  ranges: ReadonlyArray<readonly [number, number]>;
  wrap: (i: number) => HTMLElement;
  key?: (i: number) => unknown;
}

export interface CodeLineOptions {
  /** Outer layer first; an inner element sits inside the outer one. */
  layers?: readonly CodeLineLayer[];
  /** Tokens whose text is one of these get the `s-key` mark. */
  keys?: ReadonlySet<string>;
  /** No colouring (plain text in the layers). */
  plain?: boolean;
  /** The line starts inside a block comment opened on an earlier line
   *  (lib/ec-format ecCommentStarts over the whole text). */
  inComment?: boolean;
}

/** The one renderer of a read-only Extended Code line: a `span.s-<kind>`
 *  per coloured token (colours: the `.s-*` section of styles/ui.css), text
 *  nodes for the rest, split at every layer edge. Used by the object window,
 *  its peeks, the editor's panels and cookbook, code search and Compare. */
export function renderCodeLine(text: string, opts: CodeLineOptions = {}): Node[] {
  const layers = opts.layers ?? [];
  const keys = opts.keys;
  const toks = opts.plain ? [{ start: 0, end: text.length, kind: null as string | null }] : tokenizeEcLine(text, opts.inComment);
  const cuts = new Set<number>([0, text.length]);
  for (const t of toks) { cuts.add(t.start); cuts.add(t.end); }
  for (const l of layers) for (const [s, e] of l.ranges) { cuts.add(s); cuts.add(e); }
  const points = [...cuts].filter(x => x >= 0 && x <= text.length).sort((x, y) => x - y);
  const out: Node[] = [];
  const open: Array<{ key: unknown; el: HTMLElement } | null> = layers.map(() => null);
  let t = 0;
  for (let p = 0; p < points.length - 1; p++) {
    const a = points[p], b = points[p + 1];
    if (a === b) continue;
    layers.forEach((l, d) => {
      const i = l.ranges.findIndex(([s, e]) => s <= a && a < e);
      const key = i < 0 ? null : l.key ? l.key(i) : i;
      if (open[d] && key !== null && open[d]!.key === key) return;
      for (let x = d; x < open.length; x++) open[x] = null;
      if (key === null) return;
      const host = open.slice(0, d).reverse().find(o => o != null)?.el;
      const elx = l.wrap(i);
      if (host) host.append(elx); else out.push(elx);
      open[d] = { key, el: elx };
    });
    while (t < toks.length && toks[t].end <= a) t++;
    const tok = t < toks.length && toks[t].start <= a ? toks[t] : null;
    const isKey = !!tok && !!keys?.size && keys.has(text.slice(tok.start, tok.end));
    const node = tokenNode(text.slice(a, b), tok?.kind ?? null, isKey);
    const host = [...open].reverse().find(o => o != null)?.el;
    if (host) host.append(node); else out.push(node);
  }
  return out;
}

/** End of a line's lead: its indentation and the first word after it, or 0
 *  for a line without indentation (or one that is only indentation). A
 *  wrapping code view puts the lead in `span.lead` (`word-break: break-all`):
 *  otherwise a deep indentation followed by one long word wraps after the
 *  indentation, and the line number stands alone on an empty first row. */
export function leadEnd(text: string): number {
  const indent = /^[ \t]+/.exec(text)?.[0].length ?? 0;
  if (!indent || indent >= text.length) return 0;
  const gap = text.slice(indent).search(/\s/);
  return gap < 0 ? text.length : indent + gap;
}

function leadSpan(): HTMLElement {
  const span = document.createElement('span');
  span.className = 'lead';
  return span;
}

/** Colour one line; the text of each reference goes into the element
 *  `link` makes for it (tokens are split at reference edges). */
function colourLine(text: string, keys: ReadonlySet<string>, refs: readonly LineRef[] = [], link?: (ref: CodeRef) => HTMLElement, inComment = false): Node[] {
  const lead = leadEnd(text);
  const layers: CodeLineLayer[] = [
    ...(lead ? [{ ranges: [[0, lead] as const], wrap: leadSpan }] : []),
    ...(link && refs.length ? [{ ranges: refs.map(r => [r.s, r.e] as const), wrap: (i: number) => link(refs[i].ref) }] : []),
  ];
  return renderCodeLine(text, { layers, keys, inComment });
}

/** The line's text as written, then without regard to case: where `query`
 *  occurs in `text` (a search landing marks its match on the line). */
export function queryRanges(text: string, query: string): Array<[number, number]> {
  if (!query) return [];
  const find = (hay: string, needle: string) => {
    const out: Array<[number, number]> = [];
    for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) out.push([i, i + needle.length]);
    return out;
  };
  const exact = find(text, query);
  return exact.length ? exact : find(text.toLowerCase(), query.toLowerCase());
}

/** Wrap the text in `ranges` (offsets into `container`'s text) in
 *  `mark.ow-hit`, one mark per text node a range crosses. Returns the marks. */
export function markText(container: HTMLElement, ranges: ReadonlyArray<readonly [number, number]>): HTMLElement[] {
  if (!ranges.length) return [];
  const doc = container.ownerDocument;
  const walker = doc.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const texts: Array<{ node: Text; start: number }> = [];
  let offset = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    texts.push({ node: n as Text, start: offset });
    offset += (n as Text).data.length;
  }
  const marks: HTMLElement[] = [];
  for (const { node, start } of texts) {
    const end = start + node.data.length;
    // Right to left, so the offsets of the pieces still to wrap stay valid.
    const cuts = ranges.map(([a, b]) => [Math.max(a, start), Math.min(b, end)] as const).filter(([a, b]) => a < b).sort((x, y) => y[0] - x[0]);
    for (const [a, b] of cuts) {
      const piece = node.splitText(a - start);
      piece.splitText(b - a);
      const mark = doc.createElement('mark');
      mark.className = 'ow-hit';
      piece.replaceWith(mark);
      mark.append(piece);
      marks.unshift(mark);
    }
  }
  return marks;
}

/** A line without colouring, its lead in `span.lead` (leadEnd). */
function plainLine(text: string): Node[] {
  const lead = leadEnd(text);
  if (!lead) return [document.createTextNode(text)];
  const span = leadSpan();
  span.textContent = text.slice(0, lead);
  return lead < text.length ? [span, document.createTextNode(text.slice(lead))] : [span];
}

export function formatCount(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export interface RenderCodeOptions {
  plain?: boolean;
  keys?: ReadonlySet<string>;
  label: string;
  orig?: string;
  /** References in `code` (lib/code-refs findCodeRefs) drawn as links. */
  refs?: readonly CodeRef[];
  link?: (ref: CodeRef) => HTMLElement;
  /** Nodes drawn right after a line (inline peeks under the calling line). */
  after?: (line: number) => Node[];
  /** Show only the first lines; `more` draws the row that offers the rest. */
  maxLines?: number;
  more?: (hidden: number) => HTMLElement;
  /** A line that must be drawn (a search hit landed on it): code above the
   *  inline limit is shown to that line and REVEAL_AFTER lines past it,
   *  instead of only its head, so that the line can be marked. */
  reveal?: number;
}

/** Lines drawn past a revealed line in code above the inline limit. */
export const REVEAL_AFTER = 20;

/** Render `code` as numbered lines. `plain` skips EC colouring. */
export function renderCode(code: string, opts: RenderCodeOptions): CodeView {
  const chars = code.length;
  let shown = code;
  if (chars > CODE_INLINE_LIMIT) {
    const cut = code.lastIndexOf('\n', HEAD_CHARS);
    shown = code.slice(0, cut > 0 ? cut : HEAD_CHARS);
    // A landing past the head: the lines to it (and a few after) are drawn.
    const headLines = shown.split('\n').length;
    if (opts.reveal != null && opts.reveal > headLines) {
      let end = -1;
      for (let n = 0; n < opts.reveal + REVEAL_AFTER; n++) { end = code.indexOf('\n', end + 1); if (end < 0) break; }
      shown = end < 0 ? code : code.slice(0, end);
    }
  }
  const truncated = shown.length < chars;
  const all = code.split('\n').length;
  const el = document.createElement('div');
  el.className = 'ow-code';
  el.tabIndex = 0;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', `${opts.label} code`);
  const keys = opts.keys ?? new Set<string>();
  // Lines that are not in the saved text (an unsaved edit) get a change mark.
  const before = opts.orig != null ? new Set(opts.orig.split('\n')) : null;
  // References per line, with offsets relative to the line.
  const lines = shown.split('\n');
  const byLine = new Map<number, LineRef[]>();
  if (opts.refs?.length && opts.link && !opts.plain) {
    let offset = 0;
    const starts = lines.map(t => { const s = offset; offset += t.length + 1; return s; });
    for (const ref of opts.refs) {
      const ls = starts[ref.line - 1];
      if (ls == null || ref.end > ls + lines[ref.line - 1].length) continue;
      const list = byLine.get(ref.line) ?? [];
      list.push({ s: ref.start - ls, e: ref.end - ls, ref });
      byLine.set(ref.line, list);
    }
  }
  const limit = opts.maxLines != null && opts.maxLines < lines.length ? opts.maxLines : lines.length;
  // A block comment over several lines is a comment on every one of them.
  const inComment = opts.plain ? [] : ecCommentStarts(lines.slice(0, limit));
  for (let i = 0; i < limit; i++) {
    const text = lines[i];
    const changed = before != null && !before.has(text);
    const content = text === '' ? [] : opts.plain ? plainLine(text) : colourLine(text, keys, byLine.get(i + 1), opts.link, inComment[i]);
    const row = line(i + 1, content, changed ? 'chg' : '');
    if (changed) row.title = 'Changed line';
    el.append(row);
    const extra = opts.after?.(i + 1);
    if (extra?.length) el.append(...extra);
  }
  if (limit < lines.length && opts.more) el.append(opts.more(lines.length - limit));
  if (truncated) {
    el.append(line(0, [document.createTextNode(`… ${formatCount(chars - shown.length)} more characters`)], 'cut'));
  }
  return { el, lines: all, chars, truncated };
}

/** Sibling keys that the code mentions as whole words. */
export function keysReadBy(code: string, keys: readonly string[]): string[] {
  return keys.filter(k => new RegExp(`(^|[^A-Za-z0-9_])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9_]|$)`).test(code));
}
