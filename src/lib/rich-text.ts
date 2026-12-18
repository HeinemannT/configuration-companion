/**
 * Rich text (HTML) of properties such as `description`: the one sanitiser
 * for what the rich text editor shows, what it hands back, and what the
 * write gate accepts.
 *
 * String based (no DOM), so it runs the same in the window, in the service
 * worker (no DOMParser there) and in tests. Allow-list:
 *  - formatting tags BMP's own editor produces (paragraphs, line breaks,
 *    bold, italic, underline, strike, lists, links, headings, quotes, code,
 *    tables, spans and divs);
 *  - `script`, `style`, `iframe`, `object`, `embed`, `svg`, `math`,
 *    `template`, `noscript`, `textarea`, `title`, `select`, `button`, `form`
 *    and `input` are removed WITH their content; any other tag is removed and
 *    its content kept;
 *  - attributes: `href`, `title`, `target` (`_blank` only) and `rel` on links
 *    (http, https, mailto, tel and relative addresses only), `colspan` and
 *    `rowspan` on table cells, and `style` limited to text formatting
 *    declarations; everything else (event handlers above all) is dropped;
 *  - comments and doctypes are dropped.
 *
 * Sanitising is idempotent: `sanitizeRichText(sanitizeRichText(x))` equals
 * `sanitizeRichText(x)`, so the gate can require that a written value is
 * already in sanitised form.
 *
 * Unchanged values are never rewritten: the editor stages a value only after
 * the user changed something, so stored HTML the user did not touch keeps
 * every byte.
 */

const KEEP = new Set([
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ins', 'sub', 'sup', 'ul', 'ol', 'li', 'a',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'code', 'span', 'div', 'hr',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
]);
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template', 'noscript', 'textarea', 'title',
  'select', 'button', 'form', 'input', 'frame', 'frameset', 'applet', 'audio', 'video', 'canvas', 'head', 'xmp', 'plaintext', 'noembed', 'noframes',
]);
const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'area', 'base', 'col', 'embed', 'param', 'source', 'track', 'wbr']);
const STYLE_PROPS = new Set([
  'color', 'background-color', 'text-align', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line',
  'font-size', 'margin-left', 'padding-left', 'list-style-type', 'vertical-align',
]);

interface Attr { name: string; value: string | null }

const ATTR_RE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function parseAttrs(text: string): Attr[] {
  const out: Attr[] = [];
  for (const m of text.matchAll(ATTR_RE)) out.push({ name: m[1].toLowerCase(), value: m[2] ?? m[3] ?? m[4] ?? null });
  return out;
}

/** Decode the character references of an attribute value (for checks only). */
function decodeRefs(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (all, ref: string) => {
    if (ref[0] === '#') {
      const n = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':', tab: '\t', newline: '\n', nbsp: ' ' };
    return named[ref.toLowerCase()] ?? all;
  });
}

/** Whether a link address is one a description may hold. */
export function isSafeHref(raw: string): boolean {
  // Control characters and white space are ignored by browsers inside a scheme.
  // eslint-disable-next-line no-control-regex
  const v = decodeRefs(raw).replace(/[\u0000- \u007f-\u009f]/g, '').toLowerCase();
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(v);
  if (!scheme) return true;
  return ['http', 'https', 'mailto', 'tel'].includes(scheme[1]);
}

/** Escape a value for a double-quoted attribute, keeping character references. */
function attrValue(v: string): string {
  return v.replace(/&(?!(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);)/gi, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function cleanStyle(raw: string, lost?: Set<string>): string {
  const decoded = decodeRefs(raw);
  if (/url\s*\(|expression\s*\(|@import|\\/i.test(decoded)) { lost?.add('style'); return ''; }
  const kept: string[] = [];
  for (const decl of decoded.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const value = decl.slice(i + 1).trim();
    if (!STYLE_PROPS.has(prop) || !value || !/^[#\w\s.,%()'"-]+$/.test(value)) { if (prop) lost?.add(`style ${prop}`); continue; }
    kept.push(`${prop}: ${value}`);
  }
  return kept.join('; ');
}

function cleanAttrs(tag: string, attrs: Attr[], lost?: Set<string>): string {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const { name, value } of attrs) {
    if (seen.has(name)) continue;
    seen.add(name);
    const v = value ?? '';
    if (tag === 'a' && name === 'href') { if (isSafeHref(v)) out.push(`href="${attrValue(v)}"`); else lost?.add('href'); continue; }
    if (tag === 'a' && name === 'target') { if (v === '_blank') out.push('target="_blank"'); else lost?.add('target'); continue; }
    if (tag === 'a' && name === 'rel') { if (/^[a-z\s]+$/i.test(v)) out.push(`rel="${attrValue(v)}"`); else lost?.add('rel'); continue; }
    if (name === 'title' && (tag === 'a' || tag === 'span')) { out.push(`title="${attrValue(v)}"`); continue; }
    if ((name === 'colspan' || name === 'rowspan') && (tag === 'td' || tag === 'th')) { if (/^\d{1,3}$/.test(v)) out.push(`${name}="${v}"`); else lost?.add(name); continue; }
    if (name === 'style') { const s = cleanStyle(v, lost); if (s) out.push(`style="${attrValue(s)}"`); continue; }
    lost?.add(name);
  }
  return out.length ? ` ${out.join(' ')}` : '';
}

/** Escape text outside tags: a `<` or `>` that starts no tag becomes a
 *  reference; a bare `&` that starts no reference becomes `&amp;`. */
function cleanText(t: string): string {
  return t.replace(/&(?!(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The sanitised form of `html` (see the module comment). `lost` collects
 *  what is removed: tags as `<img>`, attributes by name, style declarations
 *  as `style <property>`, comments. */
export function sanitizeRichText(html: string, lost?: Set<string>): string {
  let out = '';
  let i = 0;
  /** Inside a tag removed with its content: its name and nesting depth. */
  let skip: { tag: string; depth: number } | null = null;
  const open: string[] = [];
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { if (!skip) out += cleanText(html.slice(i)); break; }
    if (lt > i && !skip) out += cleanText(html.slice(i, lt));
    i = lt;
    if (html.startsWith('<!--', i)) {
      if (!skip) lost?.add('comments');
      const end = html.indexOf('-->', i + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html[i + 1] === '!' || html[i + 1] === '?') {
      const end = html.indexOf('>', i);
      i = end < 0 ? html.length : end + 1;
      continue;
    }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/.exec(html.slice(i));
    if (!m) {
      // A "<" that starts no tag is text.
      if (!skip) out += '&lt;';
      i++;
      continue;
    }
    i += m[0].length;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (skip) {
      if (tag === skip.tag) skip.depth += closing ? -1 : VOID.has(tag) || /\/\s*$/.test(m[3]) ? 0 : 1;
      if (skip.depth <= 0) skip = null;
      continue;
    }
    if (DROP_WITH_CONTENT.has(tag)) {
      if (!closing) lost?.add(`<${tag}>`);
      if (!closing && !VOID.has(tag) && !/\/\s*$/.test(m[3])) skip = { tag, depth: 1 };
      continue;
    }
    if (!KEEP.has(tag)) { if (!closing) lost?.add(`<${tag}>`); continue; }
    if (VOID.has(tag)) { if (!closing) out += `<${tag}${cleanAttrs(tag, parseAttrs(m[3]), lost)}>`; continue; }
    if (closing) {
      const at = open.lastIndexOf(tag);
      if (at < 0) continue;
      // Close what is still open inside it, so the output stays well nested.
      for (let k = open.length - 1; k >= at; k--) out += `</${open[k]}>`;
      open.length = at;
      continue;
    }
    out += `<${tag}${cleanAttrs(tag, parseAttrs(m[3].replace(/\/\s*$/, '')), lost)}>`;
    open.push(tag);
  }
  for (let k = open.length - 1; k >= 0; k--) out += `</${open[k]}>`;
  return out;
}

/** What an edit of stored `html` removes (the sanitiser keeps less than BMP
 *  may store: images, fonts, classes, other styles), in words, or [] when the
 *  sanitised form keeps all of it. Never lost silently: the editor and the
 *  review say this before anything is saved. */
export function richTextLoss(html: string): string[] {
  const lost = new Set<string>();
  sanitizeRichText(html, lost);
  return [...lost];
}

/** The sentence that names a loss (editor and review). */
export function richLossText(lost: readonly string[]): string {
  return `Saving removes markup this editor does not keep: ${lost.join(', ')}`;
}

/** Why a rich text value may not be written, or null: it must already be in
 *  sanitised form (the editor hands back only that). */
export function richTextProblem(html: string): string | null {
  return sanitizeRichText(html) === html ? null : 'The formatted text holds markup that cannot be saved';
}

/** The text of a rich value on one line (row previews, search, the review). */
export function richTextPlain(html: string): string {
  return decodeRefs(html.replace(/<(br|\/?(?:p|div|li|ul|ol|h[1-6]))\b[^>]*>/gi, ' ').replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ').trim();
}

/** Whether two rich values are the same apart from white space between tags
 *  (a server may reformat; the read-back compares with this). */
export function sameRichText(a: string, b: string): boolean {
  if (a === b) return true;
  const norm = (s: string) => s.replace(/\r\n/g, '\n').replace(/>\s+</g, '><').trim();
  return norm(a) === norm(b);
}
