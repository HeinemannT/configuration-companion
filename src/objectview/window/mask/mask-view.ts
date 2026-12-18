/**
 * The property mask on screen: a one-line strip of the groups (jump links
 * with their counts), a "Find property" field, then every group on one
 * scrolling page in Configuration Studio's order, every row shown. Each row:
 * the label (it wraps to a second line rather than end in "…"; its
 * technical name on a quick tip, a click copies it) and the field. Editable
 * values are fields in place; read-only ones are plain text with the short
 * reason at the right. All groups share one label column (CSS subgrid);
 * in a wide window the short rows of a group run in two columns, column
 * first. Only the read-only group ("Set by the system") closes by default.
 *
 * The controls themselves come from the window (`MaskHost.control`).
 */

import type { PropertyKind } from '../../../lib/property-schema';
import { tipAttrs, type PropTip } from '../prop-tip';
import { attrs, btn as button, el, icon, type Kid } from '../../../lib/dom';
import { rowHay, rowMatches, type MaskGroup, type MaskModel, type MaskRow } from './mask-model';

/** The glyph and word of a property's kind (the table view's rows; the
 *  mask names the kind on the label's hover only). */
export const KIND_GLYPH: Readonly<Record<PropertyKind, readonly [string, string]>> = {
  text: ['k-text', 'Text'], multiline: ['i-list', 'Long text'], rich: ['i-list', 'Formatted text'],
  number: ['k-num', 'Number'], boolean: ['k-bool', 'Yes or no'], choice: ['k-choice', 'Choice'], listItem: ['k-choice', 'List item'], enum: ['k-choice', 'Choice'],
  reference: ['i-link', 'Reference'], referenceList: ['k-refs', 'List of references'], principal: ['i-user', 'User or group'],
  date: ['k-date', 'Date'], code: ['k-code', 'Code'], file: ['k-file', 'File'], other: ['k-other', 'Other'],
};

export const OVERRIDES_TEMPLATE = 'Overrides the template';

export interface MaskUi {
  /** The "Find property" text. */
  query: string;
  /** Open state per group key (the read-only group). */
  folds: Map<string, boolean>;
}

export interface MaskHost {
  /** The control of a row: its editor, or the value read-only; can: it edits here. */
  control(row: MaskRow): { node: HTMLElement; can: boolean };
  /** The value in words (Find matches it). Never a secret's value. */
  valueText(row: MaskRow): string;
  unsaved(row: MaskRow): boolean;
  /** The server's refusal of this row's last write. */
  refused(row: MaskRow): string | undefined;
  /** The value overrides the template's. */
  overrides(row: MaskRow): boolean;
  /** Extra row actions (reset to template …), after the value. */
  actions?(row: MaskRow): Kid[];
  revert(row: MaskRow): void;
  rerender(): void;
  labels: { at?: number; error?: string; missing: boolean; refresh?(): void; remove?(): void };
}

const dayText = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const HISTORICAL = 'Historical: keeps dated values; a change takes effect from today';

/** A read-only row's reason, short enough for the row's right edge (the
 *  whole sentence on its hover): the part before a colon. */
export function shortReason(text: string): string {
  const i = text.indexOf(':');
  return (i > 0 ? text.slice(0, i) : text).trim();
}

/** Rows that take a group's full width when it runs in two columns, by the
 *  kind of value alone (a row never changes width while it is edited):
 *  formatted and multi-line text, code, and every list of references. */
export function fullWidth(r: MaskRow): boolean {
  return r.kind === 'rich' || r.kind === 'multiline' || r.kind === 'code' || r.kind === 'referenceList';
}

/** The tip of a row's name: technical name, kind, marks, help. */
export function rowTip(r: MaskRow, marks: { over?: boolean; dated?: boolean } = {}): PropTip {
  const notes = [...(marks.over ? [OVERRIDES_TEMPLATE] : []), ...(marks.dated ? ['Historical'] : [])];
  return { accessor: r.accessor, kind: KIND_GLYPH[r.kind][1], ...(notes.length ? { notes } : {}), ...(r.help ? { help: r.help } : {}) };
}

/** A label and its marks (clock, overrides dot): the marks are glued to the
 *  label's last word, so a wrapped label breaks between words and never
 *  leaves a mark alone on a line. */
export function labelWithMarks(label: string, marks: readonly Kid[]): Kid[] {
  const shown = marks.filter(m => !!m);
  if (!shown.length) return [label];
  const i = label.lastIndexOf(' ');
  return [i > 0 ? label.slice(0, i + 1) : '', el('span', 'ow-mr-tail', i > 0 ? label.slice(i + 1) : label, ...shown)];
}

function row(r: MaskRow, host: MaskHost): HTMLElement {
  const unsaved = host.unsaved(r);
  const refused = host.refused(r);
  // A historical custom property: a small clock after the label.
  const dated = !!r.model.historical;
  const over = host.overrides(r) && !unsaved;
  const name = el('div', 'ow-mr-l',
    unsaved ? attrs(el('i', 'ow-mr-dot'), { 'aria-hidden': 'true' }) : '',
    // The marks sit in the label's own text flow, so a wrapped label carries
    // them after its last word, not at the column's far edge. The technical
    // name is on the label's quick tip (prop-tip.ts); a click copies it.
    attrs(el('span', 'ow-mr-name', ...labelWithMarks(r.label, [
      dated ? attrs(el('span', 'ow-mr-hist', icon('i-clock', 'ic-sm')), { 'aria-hidden': 'true' }) : '',
      over ? attrs(el('i', 'ow-mr-over'), { 'aria-hidden': 'true' }) : '',
    ])), tipAttrs(rowTip(r, { over, dated }))),
    unsaved ? el('span', 'ow-sr', ', unsaved') : '',
    unsaved ? el('span', 'ow-pr-nomatch', 'Does not match') : '');
  const control = host.control(r);
  const value = el('div', 'ow-mr-v', control.node);
  const tags: Kid[] = [];
  if (r.model.deprecated) tags.push(attrs(el('span', 'ow-tag', 'deprecated'), { title: 'No longer used by BMP; shown because it holds a value' }));
  // Read-only: the short reason at the row's right edge, the whole on hover.
  if (!r.model.editability.ok && !r.special) {
    tags.push(attrs(el('span', 'ow-mr-lock', shortReason(r.model.editability.text)), { title: r.model.editability.text }));
  }
  // Revert and the row's actions sit next to the value, not at the pane's edge.
  tags.push(...(host.actions?.(r) ?? []));
  if (unsaved) tags.push(button('ui-ibtn ui-ibtn-sm ow-mr-revert', `Revert ${r.label}`, () => host.revert(r), icon('i-undo')));
  value.append(...tags.filter((t): t is Node | string => !!t));
  if (refused) value.append(el('div', 'ow-perr', icon('i-warn', 'ic-sm'), el('span', '', `Not saved: ${refused}`)));
  return attrs(el('div', `ow-mr${fullWidth(r) ? ' full' : ''}${unsaved ? ' chg' : ''}${control.can ? ' can' : ' ro'}${refused ? ' err' : ''}`, name, value), {
    'data-key': r.key, 'data-hay': rowHay(r, host.valueText(r)),
  });
}

/** A row's height in lines, estimated (no layout read): a long label wraps
 *  to two or three lines (lists of objects are full width, never in a run), a refusal a
 *  line of its own. Used to balance the two columns by height. */
export function rowLines(r: MaskRow, refused = false): number {
  // A long label wraps at the narrowest label column, not at a wide one:
  // each further line counts half.
  const label = 1 + (Math.min(3, Math.ceil(r.label.length / LABEL_LINE_CHARS)) - 1) / 2;
  return label + (refused ? 1 : 0);
}
/** Characters of a label on one line of the label column (170 px, the
 *  marks included). */
const LABEL_LINE_CHARS = 20;

/** Where a run of rows splits into two columns: the left takes the first k
 *  rows. Balanced by height (the taller stack as short as it can be); on a
 *  tie the left column is the longer one. */
export function splitColumns(lines: readonly number[]): number {
  const n = lines.length;
  if (n < 2) return n;
  const total = lines.reduce((a, b) => a + b, 0);
  let best = n, bestH = Infinity, left = 0;
  for (let k = 1; k < n; k++) {
    left += lines[k - 1];
    const h = Math.max(left, total - left);
    if (h < bestH || (h === bestH && left >= total - left)) { best = k; bestH = h; }
  }
  return best;
}

/** A group's rows in runs: a full-width row stands alone; the short rows
 *  between two of them form a run that a wide mask lays out as two
 *  independent stacks, column first (Studio's order reads top to bottom,
 *  then on), balanced by height: a tall row never stretches its neighbour. */
function runs(rows: readonly { el: HTMLElement; lines: number }[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  let run: { el: HTMLElement; lines: number }[] = [];
  const flush = () => {
    if (!run.length) return;
    const k = splitColumns(run.map(r => r.lines));
    const left = run.slice(0, k).map(r => r.el), right = run.slice(k).map(r => r.el);
    out.push(el('div', 'ow-mg-run', el('div', 'ow-mg-col', ...left), right.length ? el('div', 'ow-mg-col c2', ...right) : ''));
    run = [];
  };
  for (const r of rows) {
    if (r.el.classList.contains('full')) { flush(); out.push(r.el); } else run.push(r);
  }
  flush();
  return out;
}

function group(g: MaskGroup, host: MaskHost, ui: MaskUi): HTMLElement {
  const dirty = g.rows.filter(r => host.unsaved(r)).length;
  // The read-only group is closed until opened; every other group is open.
  const open = g.readOnly ? ui.folds.get(g.key) ?? false : true;
  const head = el('div', 'ow-mg-h',
    g.readOnly ? icon('i-chev', `ui-disc-chev${open ? '' : ' closed'}`) : '',
    el('span', 't', g.title),
    el('span', 'n', String(g.rows.length)),
    dirty ? el('span', 'ow-ps-dirty', attrs(el('i', 'ow-dia'), { 'aria-hidden': 'true' }), `${dirty} unsaved`) : '');
  if (g.readOnly) {
    attrs(head, { role: 'button', tabindex: '0', 'aria-expanded': String(open), 'data-fk': `fold:${g.key}`, title: 'Values BMP sets: read-only' });
    const toggle = () => { ui.folds.set(g.key, !open); host.rerender(); };
    head.addEventListener('click', toggle);
    head.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  }
  const body = el('div', 'ow-mg-body', ...runs(g.rows.map(r => ({ el: row(r, host), lines: rowLines(r, !!host.refused(r)) }))));
  body.hidden = !open;
  return attrs(el('section', `ow-mg${g.readOnly ? ' ro' : ''}`, head, body), { 'data-group': g.key, id: `mg-${g.key.replace(/\W/g, '-')}` });
}

/** The group strip on one line: it scrolls sideways (wheel too), with a
 *  fade at an edge that hides more. */
function stripScroll(strip: HTMLElement): void {
  const edges = () => {
    const more = strip.scrollWidth - strip.clientWidth;
    strip.classList.toggle('more-l', strip.scrollLeft > 1);
    strip.classList.toggle('more-r', more - strip.scrollLeft > 1);
  };
  strip.addEventListener('scroll', edges, { passive: true });
  strip.addEventListener('wheel', e => {
    if (strip.scrollWidth <= strip.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    strip.scrollLeft += e.deltaY;
  }, { passive: false });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(edges).observe(strip);
}

/** The mask: strip, Find, groups, label note. */
export function renderMask(mask: MaskModel, host: MaskHost, ui: MaskUi): HTMLElement {
  const input = attrs(el('input', 'ow-ps-q') as HTMLInputElement, {
    type: 'text', placeholder: 'Find property', 'aria-label': 'Find property', autocomplete: 'off', spellcheck: 'false', 'data-fk': 'mask:find',
  });
  input.value = ui.query;
  const clear = button('ui-ibtn ui-ibtn-sm ow-ps-clear', 'Clear', () => { input.value = ''; ui.query = ''; apply(); input.focus(); }, icon('i-x'));
  const count = el('span', 'ow-ps-cnt');
  const groups = mask.groups.map(g => group(g, host, ui));
  const strip = el('nav', 'ow-mask-strip', ...mask.groups.map((g, i) => {
    const dirty = g.rows.some(r => host.unsaved(r));
    const b = button('ow-mask-tab', undefined, () => {
      const id = groups[i].id;
      const doc = groups[i].ownerDocument;
      if (g.readOnly && !ui.folds.get(g.key)) { ui.folds.set(g.key, true); host.rerender(); }
      doc.getElementById(id)?.scrollIntoView?.({ block: 'start' });
      b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }, dirty ? attrs(el('i', 'ow-mr-dot'), { 'aria-hidden': 'true' }) : '', el('span', 't', g.title), el('small', 'n', String(g.rows.length)));
    return attrs(b, { 'data-group': g.key, ...(dirty ? { 'aria-description': 'has unsaved changes' } : {}) });
  }));
  attrs(strip, { 'aria-label': 'Property groups' });
  stripScroll(strip);
  const nothing = el('div', 'ow-quiet ow-pad-y', 'No property matches.');
  const wrap = el('div', 'ow-mask');

  const apply = () => {
    const q = ui.query.trim();
    clear.hidden = !q;
    let hits = 0;
    groups.forEach((sec, i) => {
      let shown = 0;
      for (const r of sec.querySelectorAll<HTMLElement>('.ow-mr')) {
        const hit = !q || rowMatches(r.dataset.hay ?? '', q);
        const unsaved = r.classList.contains('chg');
        r.hidden = !hit && !unsaved;
        r.classList.toggle('ow-nomatch', !!q && !hit && unsaved);
        if (hit) { hits++; shown++; }
      }
      // A query shows every match, the closed group's too; no toggles.
      const body = sec.querySelector<HTMLElement>(':scope > .ow-mg-body');
      if (body) body.hidden = q ? !body.querySelector('.ow-mr:not([hidden])') : sec.classList.contains('ro') && !ui.folds.get(mask.groups[i].key);
      sec.hidden = !!q && shown === 0 && !sec.querySelector('.ow-mr.chg');
      const tab = strip.children[i] as HTMLElement | undefined;
      if (tab) tab.hidden = sec.hidden;
    });
    // Matches read in one column: the two-column places would leave holes.
    wrap.classList.toggle('finding', !!q);
    count.textContent = q ? `${hits} of ${mask.count}` : `${mask.count} properties`;
    nothing.hidden = !q || hits > 0;
  };
  input.addEventListener('input', () => { ui.query = input.value; apply(); });
  input.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !input.value) return;
    e.preventDefault();
    e.stopPropagation();
    input.value = '';
    ui.query = '';
    apply();
  });

  const l = host.labels;
  const note = l.error && !l.at
    ? el('div', 'ow-mask-foot', icon('i-warn', 'ic-sm'), el('span', '', 'Property names could not be read from the server, so technical names are shown.'),
      l.refresh ? button('ow-link', undefined, () => l.refresh?.(), 'Try again') : '')
    : el('div', 'ow-mask-foot',
      el('span', '', l.at ? `Property names read ${dayText(l.at)}` : 'Property names from the server'),
      l.missing ? attrs(el('span', '', '· some missing'), { title: 'Some names are not in the stored copy: their technical names are shown' }) : '',
      l.refresh ? el('span', 'sep', '·') : '',
      l.refresh ? button('ow-link', 'Read the property names from the server again', () => l.refresh?.(), 'Refresh') : '',
      l.remove && l.at ? el('span', 'sep', '·') : '',
      l.remove && l.at ? button('ow-link', 'Remove the stored copy of the property names', () => l.remove?.(), 'Remove stored copy') : '');

  const top = el('div', 'ow-mask-top', el('div', 'ow-ps-tools', el('div', 'ui-search ow-ps-search', icon('i-search', 'ic-sm'), input, clear), count), strip);
  wrap.append(top, el('div', 'ow-mg-all', ...groups), nothing, note);
  apply();
  return wrap;
}
