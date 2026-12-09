// Transposed access matrix: object types run down in collapsible bands, roles run
// across under a sticky header. Rows are virtualised and kept by index: scrolling
// only adds the rows that enter the window and removes the ones that leave it.
// The view owns rendering, focus and its filters; the workspace owns navigation,
// saved models and tests. No backend requests originate here.
import { icon } from './icons';
import { PBAC_ACTIONS } from './pbac-syntax';
import { ANY_TYPE, typeName, BANDS, matrixGridState, transposeMatrix, viewMark, cellOrigin, originWords, cellWhy, whyGroups,
  rowOffsets, visibleRange, unresolvedWords, selectionVisible, emptyMessage, bandLabel, bandCountText, rolesTitle, rolesForType, grants } from './matrix-grid.js';
import { statementSummary } from './statement-model';
import { crudNotationHtml, crudSlotLabel, CRUD_EMPTY } from './crud-notation';
import { UNDECIDED, UNDECIDED_GLYPH, UNDECIDED_MEANING, EVERY_USER, EVERY_USER_START, statementRef, statementLabel } from './access-terms';

import { escapeHtml as esc } from '../lib/escape';
const key = (rid, type = '') => rid + '|' + type;
/** Matrix mark -> shape of the shared C R U D notation. */
const SHAPE = { granted: 'all', inherited: 'all', conditional: 'condition', unresolved: 'unknown', none: 'none' };
/** An operation's state in at most three words, for a pane's section head. */
const STATUS = { granted: 'On all objects', inherited: 'On all objects', conditional: 'Granted', unresolved: UNDECIDED, none: 'Not granted' };
/** What a granted operation means, once, under the cell's explanation. */
export const GRANT_MEANING = 'A grant applies to the objects its statement describes. Test a real object to settle one case.';
const BAND_H = 34, ROW_H = 28, OVERSCAN = 12, HINT_DELAY = 350;
/** The hover card is the cell's detail: the slots carry no title of their own. */
const noTitles = html => html.replace(/ title="[^"]*"/g, '');

/** One slot of the shared notation, for a legend or a pane heading. */
function slotHtml(action, shape, secondary = false) {
  const glyph = shape === 'none' ? CRUD_EMPTY : shape === 'unknown' ? UNDECIDED_GLYPH : action[0];
  return `<span class="crud" aria-hidden="true"><span class="crud-slot${secondary ? ' secondary' : ''}" data-op="${action}" data-shape="${shape}">${glyph}</span></span>`;
}

/** One operation of a cell in words, for its label and hover card:
 *  "Update: granted, inherited from Viewer, every user (*) has it too". */
export function opWords(action, info) {
  return crudSlotLabel(action, SHAPE[info.mark], originWords(info.origin));
}

/** A single-operation cell: one short word. "Granted", "All objects" (no condition), "?" or
 *  blank; grey where every user (*) has it too, as in the C R U D notation. */
export function phraseHtml(info) {
  const secondary = info.origin?.secondary ? ' secondary' : '';
  if (info.mark === 'conditional') return `<span class="lw condition${secondary}">Granted</span>`;
  if (grants(info.mark)) return `<span class="lw all${secondary}">All objects</span>`;
  if (info.mark === 'unresolved') return `<span class="lw unknown">${UNDECIDED_GLYPH}</span>`;
  return '';
}

export function matrixState() {
  return { ...matrixGridState(), width: 320 };
}

/** Bring an older saved matrix state into the current shape. */
function normalise(s) {
  const fresh = matrixState();
  for (const k of Object.keys(fresh)) if (s[k] === undefined) s[k] = fresh[k];
  if (!['All', ...PBAC_ACTIONS].includes(s.lens)) s.lens = 'All';
  s.closed = Array.isArray(s.closed) ? s.closed.filter(b => BANDS.includes(b)) : [];
  if (!Array.isArray(s.scroll)) s.scroll = [0, 0];
  if (s.selected && (typeof s.selected.role !== 'string' || typeof s.selected.type !== 'string')) s.selected = null;
  if (typeof s.typeSel !== 'string') s.typeSel = '';
  s.everyUser = s.everyUser !== false;
  if (!PBAC_ACTIONS.includes(s.action)) s.action = 'Read';
}

export function mountMatrix(host, { index, state: s, openRule, test, canOpen, changed, metadataStatus = '', pending = false, retryEvidence, moreEvidence, hasDraftChanges = false, typeNames = {} }) {
  normalise(s);
  let grid, offsets, columns = '', frame = 0, disposed = false, resizeObserver, shownRange = [0, 0], tabbable = null, hintTimer = 0, hintFor = null;
  const mounted = new Map(), cellCache = new Map(), template = document.createElement('template');
  const q = selector => host.querySelector(selector);
  const roleById = rid => index.roles.find(r => r.rid === rid);
  const label = type => typeName(type, typeNames);
  const everyUser = () => s.everyUser !== false;

  /** Per operation of the lens: mark and origin. */
  function infos(role, type) {
    const ops = s.lens === 'All' ? PBAC_ACTIONS : [s.lens];
    return Object.fromEntries(ops.map(a => [a, { mark: viewMark(index, role.rid, type, a, everyUser()), origin: cellOrigin(index, role.rid, type, a, everyUser()) }]));
  }

  /** Cell content and name, computed once per render state. */
  function cell(role, type) {
    const k = role.rid + '|' + type;
    if (cellCache.has(k)) return cellCache.get(k);
    const info = infos(role, type), ops = Object.keys(info);
    const html = s.lens !== 'All' ? phraseHtml(info[s.lens])
      : noTitles(crudNotationHtml(Object.fromEntries(ops.map(a => [a, { shape: SHAPE[info[a].mark], secondary: !!info[a].origin?.secondary, origin: originWords(info[a].origin) }]))));
    const value = { html, info, label: role.name + ', ' + label(type) + ': ' + ops.map(a => opWords(a, info[a])).join('; '), open: ops.some(a => info[a].mark === 'unresolved') };
    cellCache.set(k, value);
    return value;
  }

  function rowHTML(row, i) {
    const top = offsets[i];
    if (row.kind === 'band') {
      const text = bandLabel(row);
      return `<div class="mb" role="row" aria-rowindex="${i + 2}" data-band="${esc(row.group)}" style="top:${top}px;${columns}"><div class="mc type" role="rowheader"><button type="button" class="band-toggle" aria-label="${esc(row.group + ': ' + text)}" data-matrix-band="${esc(row.group)}" data-grid-key="${esc(key('band', row.group))}" tabindex="-1" aria-expanded="${row.open}"><span class="cv ${row.open ? '' : 'cl'}">${icon('down')}</span><b>${esc(row.group)}</b><span class="ct">${text}</span></button></div>${grid.roles.map(r => { const c = row.counts.get(r.rid); return `<div class="mc cnt ${s.selected?.role === r.rid ? 'hl' : ''}" role="gridcell" aria-label="${esc(r.name + ', ' + (c?.sentence ?? ''))}" data-mx-hint="${esc((c?.sentence ?? '') + (s.hideEmpty ? '. Counted: types a statement names.' : '.'))}">${esc(c ? bandCountText(c) : '')}</div>`; }).join('')}</div>`;
    }
    const selectedRow = s.selected?.type === row.id || s.typeSel === row.id, name = label(row.id);
    const head = row.any
      ? `<button type="button" class="nm" data-matrix-type="${ANY_TYPE}" data-mx-hint="Statements that name no object type. They apply to every type, in addition to what each type shows."><span class="tn">${esc(name)}</span></button>`
      : `<button type="button" class="nm" data-matrix-type="${esc(row.id)}"><span class="tn">${esc(name)}</span>${name !== row.id ? `<code>${esc(row.id)}</code>` : ''}</button>`;
    return `<div class="mr ${row.any ? 'any ' : ''}${selectedRow ? 'rowsel' : ''}" role="row" aria-rowindex="${i + 2}" data-type="${esc(row.id)}" style="top:${top}px;${columns}"><div class="mc type" role="rowheader">${head}</div>${grid.roles.map(r => {
      const on = s.selected?.role === r.rid && s.selected?.type === row.id, c = cell(r, row.id);
      return `<div class="mc cell ${on ? 'on' : ''} ${s.selected?.role === r.rid ? 'hl' : ''}" role="gridcell"><button type="button" class="mx-cell" data-grid-key="${esc(key(r.rid, row.id))}" data-matrix-cell="${esc(r.rid)}" data-role-id="${esc(r.id)}" data-type="${esc(row.id)}" data-op="${s.lens}" tabindex="-1" aria-pressed="${on}" aria-label="${esc(c.label)}">${c.html}</button></div>`;
    }).join('')}</div>`;
  }

  function roleHeader(r) {
    return `<div class="mc role ${s.selected?.role === r.rid ? 'hl' : ''}" role="columnheader" data-role-id="${esc(r.id)}" data-role-rid="${esc(r.rid)}"><button type="button" data-matrix-role="${esc(r.rid)}" aria-label="${esc(r.name + ' (' + r.id + '). ' + (s.role ? 'Show all roles' : 'Show only this role'))}" title="${esc(r.name + '\n' + r.id + '\n' + (s.role ? 'Show all roles' : 'Show only this role'))}"><b>${esc(r.name)}</b></button></div>`;
  }

  /** The pane's head: the name on the first line, what it is about on the second, the IDs on a
   *  third (one line, cut at its end). */
  function paneHead(title, about, ids) {
    const idLine = ids.filter(Boolean).map(id => `<code>${esc(id)}</code>`).join('<span class="sep" aria-hidden="true"> · </span>');
    return `<div class="ch"><div class="pn"><b>${esc(title)}</b>${about ? `<span class="pt">${esc(about)}</span>` : ''}${idLine ? `<span class="ids" title="${esc(ids.filter(Boolean).join(' · '))}">${idLine}</span>` : ''}</div><button type="button" class="ui-ibtn ui-ibtn-sm mside-close" data-matrix-close aria-label="Close details" title="Close details">${icon('close')}</button></div>`;
  }

  /** A section head on one line: the notation slot, the operation (or shape) and a short status. */
  const sectionHead = (slot, name, status, quiet = false) => `<span class="wh-slot">${slot}</span><b>${esc(name)}</b><span class="st2${quiet ? ' quiet' : ''}">${esc(status)}</span>`;

  /** A statement row: the whole row opens the statement. Its policy and number, then what the
   *  statement itself applies to. */
  function statementLine(r, action) {
    const sum = statementSummary(r.rule.statement, index.roles), ref = statementRef(r.rule.policy.name, r.rule.index);
    const open = canOpen(r.rule.policy.rid, r.rule.index);
    return `<button type="button" class="wr" data-matrix-open="${esc(r.rule.policy.rid)}" data-statement="${r.rule.index}" data-via="${r.via}" data-op="${action}" aria-label="${esc('Open ' + ref + ': ' + sum.resource.text)}" ${open ? `title="${esc('Open ' + ref)}"` : 'disabled title="The saved statement differs from your unsaved changes; save or reload to open it"'}><span class="wr-t"><span class="pl">${esc(r.rule.policy.name)}</span> <span class="num">${statementLabel(r.rule.index)}</span></span><span class="wr-s">${esc(sum.resource.text)}</span><span class="wr-i" aria-hidden="true">${icon('open')}</span></button>`;
  }

  function groupHtml(g, action) {
    const lines = g.rules.map(r => statementLine(r, action)).join('');
    if (g.via === 'everyone') return `<details class="wg" data-via="everyone" ${g.open ? 'open' : ''}><summary class="wgh"><span class="wgl">${esc(EVERY_USER_START)}${everyUser() ? '' : ', left out'}</span><span class="n" aria-label="${esc(statementCountWords(g.rules.length))}">${g.rules.length}</span></summary>${lines}</details>`;
    return `<div class="wg" data-via="${g.via}"><div class="wgh"><span class="wgl">${esc(g.title)}</span></div>${lines}</div>`;
  }
  const statementCountWords = n => n + ' ' + (n === 1 ? 'statement' : 'statements');

  function cellPane(role, type) {
    const rows = cellWhy(index, role.rid, type, everyUser());
    const reasons = unresolvedWords(rows.flatMap(w => w.unresolved.flatMap(u => u.reasons ?? [])));
    const ops = rows.map(w => {
      const head = sectionHead(slotHtml(w.action, SHAPE[w.mark], w.inherited), w.action, STATUS[w.mark], w.mark === 'none');
      const groups = whyGroups(w.rules, index.roles, role.rid).map(g => groupHtml(g, w.action)).join('');
      if (!groups) return `<div class="wy" data-operation="${w.action}" data-mark="${w.mark}"><div class="wh">${head}</div></div>`;
      const open = w.mark !== 'none' && (s.lens === 'All' || s.lens === w.action);
      return `<details class="wy" data-operation="${w.action}" data-mark="${w.mark}" ${open ? 'open' : ''}><summary class="wh">${head}</summary><div class="wb">${groups}</div></details>`;
    }).join('');
    const about = 'on ' + (type === ANY_TYPE ? 'any type' : label(type));
    return `<aside class="mside" aria-label="Why ${esc(role.name)} ${esc(about)}" data-role-id="${esc(role.id)}" data-role-rid="${esc(role.rid)}" data-type="${esc(type)}" data-op="${s.lens}">${paneHead(role.name, about, [role.id, type === ANY_TYPE ? '' : type])}<div class="wlist">${ops}</div>${rows.some(w => grants(w.mark)) ? `<p class="qt">${esc(GRANT_MEANING)}</p>` : ''}${reasons.length ? `<p class="qt">${esc(UNDECIDED_MEANING)} Why here: ${esc(reasons.join('; '))}.</p>` : ''}<div class="actrow"><label class="chk">Operation <select data-matrix-action aria-label="Operation to test">${PBAC_ACTIONS.map(a => `<option value="${a}" ${s.action === a ? 'selected' : ''}>${a}</option>`).join('')}</select></label><button type="button" class="ui-btn sm" data-matrix-test>${icon('run')}Test as ${esc(role.name)}</button></div></aside>`;
  }

  function rolesPane(type) {
    const action = s.lens === 'All' ? s.action : s.lens, title = rolesTitle(action, type === ANY_TYPE ? 'any type' : label(type));
    const groups = rolesForType(index, type, action, everyUser());
    const line = e => { const why = originWords(e.origin); return `<button type="button" class="wr rl" data-matrix-cell="${esc(e.role.rid)}" data-type="${esc(type)}" data-role-id="${esc(e.role.id)}" aria-label="${esc(e.role.name + (why ? ': ' + why : ''))}" title="${esc('Show why ' + e.role.name + ' can ' + action.toLowerCase() + ' it')}"><span class="wr-t"><span class="pl">${esc(e.role.name)}</span></span>${why ? `<span class="wr-s">${esc(why)}</span>` : ''}<span class="wr-i" aria-hidden="true">${icon('arrow')}</span></button>`; };
    const roles = n => n + ' ' + (n === 1 ? 'role' : 'roles');
    const section = (name, shape, list) => {
      if (!list.length) return '';
      const own = list.filter(e => e.origin?.via !== 'everyone' || !e.origin.secondary), shared = list.filter(e => !own.includes(e));
      return `<div class="wy" data-shape="${shape}"><div class="wh">${sectionHead(slotHtml(action, shape), name, roles(list.length))}</div><div class="wb">${own.length ? `<div class="wg">${own.map(line).join('')}</div>` : ''}${shared.length ? `<details class="wg" data-via="everyone"><summary class="wgh"><span class="wgl">Only through ${esc(EVERY_USER)}</span><span class="n" aria-label="${esc(roles(shared.length))}">${shared.length}</span></summary>${shared.map(line).join('')}</details>` : ''}</div></div>`;
    };
    const body = section('On all objects', 'all', groups.all) + section('Granted', 'condition', groups.condition) + section(UNDECIDED, 'unknown', groups.unknown);
    const pick = s.lens === 'All' ? `<div class="seg wseg" role="group" aria-label="Operation">${PBAC_ACTIONS.map(a => `<button type="button" data-matrix-rowop="${a}" aria-pressed="${a === action}">${a}</button>`).join('')}</div>` : '';
    return `<aside class="mside" aria-label="${esc(title)}" data-type="${esc(type)}" data-op="${action}">${paneHead(title, '', [type === ANY_TYPE ? '' : type])}${pick}${body ? `<div class="wlist">${body}</div>` : `<p class="qt">No role can ${esc(action.toLowerCase())} ${esc(type === ANY_TYPE ? 'any type' : label(type))}${everyUser() ? '' : ' without ' + esc(EVERY_USER)}.</p>`}</aside>`;
  }

  function side() {
    const sel = s.selected, role = sel && roleById(sel.role);
    if (role) return cellPane(role, sel.type);
    if (s.typeSel) return rolesPane(s.typeSel);
    return `<aside class="mside" aria-label="Cell details"><p class="qt big">Select a cell to see which statements produce it, or a type to see which roles can use it.</p></aside>`;
  }

  /** The marks in words. Dark is what a role has beyond every user (*); grey, what every user
   *  has too (only while the statements for every user (*) are included). */
  function legend() {
    const item = (mark, words) => `<span>${mark}${esc(words)}</span>`, word = (cls, text) => `<span class="lw ${cls}" aria-hidden="true">${text}</span>`;
    const granted = s.lens === 'All' ? (secondary = false) => slotHtml('Read', 'condition', secondary) : (secondary = false) => word('condition' + (secondary ? ' secondary' : ''), 'Granted');
    const shapes = (everyUser() ? item(granted(), 'more than ' + EVERY_USER) + item(granted(true), EVERY_USER + ' has it too') : item(granted(), 'granted')) +
      (s.lens === 'All'
        ? item(slotHtml('Read', 'all'), 'on all objects, no condition') + item(slotHtml('Read', 'none'), 'not granted') + item(slotHtml('Read', 'unknown'), UNDECIDED.toLowerCase())
        : item(word('all', 'All objects'), 'no condition') + item(word('unknown', UNDECIDED_GLYPH), UNDECIDED.toLowerCase()));
    return `<div class="legend" role="note">${shapes}<span class="spacer"></span>${s.selected || s.typeSel ? '' : '<span class="mfoot">Select a cell or a type for details.</span>'}<span class="mfoot">Saved policies${hasDraftChanges ? ' · Unsaved changes are not included' : ''}.${metadataStatus ? ' · ' + esc(metadataStatus) : ''}</span>${retryEvidence ? '<button type="button" class="ui-tbtn" data-matrix-retry>Retry evidence</button>' : ''}${moreEvidence ? '<button type="button" class="ui-tbtn" data-matrix-more>Load next references</button>' : ''}</div>`;
  }

  function toolbar() {
    const role = s.role && roleById(s.role);
    return `<div class="mt" role="toolbar" aria-label="Matrix filters">${role ? `<span class="chip filter-chip">${icon('role')}Role: ${esc(role.name)}<button type="button" class="ui-ibtn ui-ibtn-sm" data-matrix-role-clear aria-label="Show all roles">${icon('close')}</button></span>` : `<label class="srch ui-search">${icon('search')}<input data-matrix-input="roleQ" value="${esc(s.roleQ)}" placeholder="Find role" aria-label="Find role"></label>`}<label class="srch ui-search">${icon('search')}<input data-matrix-input="typeQ" value="${esc(s.typeQ)}" placeholder="Find type" aria-label="Find type by name or ID"></label><div class="seg" role="group" aria-label="Operations shown"><span class="sl" aria-hidden="true">Show</span>${['All', ...PBAC_ACTIONS].map(a => `<button type="button" data-matrix-lens="${a}" aria-pressed="${s.lens === a}">${a}</button>`).join('')}</div><label class="chk" data-mx-hint="Show only the types that a statement names for a shown role. What statements on any type grant is in the Any type row."><input type="checkbox" data-matrix-empty ${s.hideEmpty ? 'checked' : ''}>Only types a statement names</label><label class="chk" data-mx-hint="${esc('Include what statements for ' + EVERY_USER + ' grant. Grey: ' + EVERY_USER + ' has it too. Off: only what each role and its parent roles grant.')}"><input type="checkbox" data-matrix-every-user ${everyUser() ? 'checked' : ''}>${esc(EVERY_USER_START)}</label><span class="sr-only" role="status" aria-live="polite">${esc(liveSummary())}</span></div>`;
  }

  function liveSummary() {
    const types = grid.rows.filter(r => r.kind === 'type').length;
    return `${grid.roles.length} ${grid.roles.length === 1 ? 'role' : 'roles'}, ${types} types shown, operation ${s.lens}.`;
  }

  function emptyHtml() {
    const m = emptyMessage(grid, s);
    if (!m) return '';
    if (!m.showAll && !grid.roles.length) return `<p class="state-note">${esc(m.text)}</p>`;
    return `<div class="state-note mempty" role="status">${esc(m.text)}${m.showAll ? ` <button type="button" class="ui-tbtn" data-matrix-show-empty>${esc(m.showAll)}</button>` : ''}</div>`;
  }

  function capture() {
    const scroller = q('.mscroll');
    if (scroller) s.scroll = [scroller.scrollLeft, scroller.scrollTop];
  }

  function render() {
    hideHint();
    grid = transposeMatrix(index, s, { pending, names: typeNames });
    if (s.selected && !selectionVisible(grid, s.selected)) s.selected = null; // the panel follows only cells on the grid
    if (s.typeSel && !grid.rows.some(r => r.kind === 'type' && r.id === s.typeSel)) s.typeSel = '';
    offsets = rowOffsets(grid.rows, BAND_H, ROW_H);
    columns = `grid-template-columns: var(--mx-type) repeat(${grid.roles.length}, var(--mx-role));`;
    cellCache.clear(); mounted.clear(); shownRange = [0, 0]; tabbable = null;
    const active = document.activeElement && host.contains(document.activeElement) ? document.activeElement : null;
    const attr = active && [...active.attributes].find(a => a.name.startsWith('data-matrix-'))?.name;
    const focus = active ? { key: active.dataset.gridKey, attr, value: attr ? active.getAttribute(attr) : null, selection: active.matches('input:not([type=checkbox])') ? [active.selectionStart, active.selectionEnd] : null } : null;
    const anyOpen = grid.roles.some(r => grid.rows.some(row => row.kind === 'type' && cell(r, row.id).open));
    const types = grid.rows.filter(r => r.kind === 'type' && !r.any).length;
    host.innerHTML = `<div class="mx ui" data-lens="${s.lens}" data-op-mode="${s.lens === 'All' ? 'all' : 'one'}" data-every-user="${everyUser()}" data-only-named="${!!s.hideEmpty}" data-role-count="${grid.roles.length}" data-shown-types="${types}" data-matching-types="${grid.matching}">${toolbar()}${anyOpen ? '<p class="mnote">? means Companion could not read or load what it needs to tell. Select the cell for the reason.</p>' : ''}<div class="mwork"><div class="mscroll" role="grid" aria-label="Access matrix: object types by role" aria-rowcount="${grid.rows.length + 1}" aria-colcount="${grid.roles.length + 1}"><div class="mh" role="row" aria-rowindex="1" style="${columns}"><div class="mc type corner" role="columnheader">Object type</div>${grid.roles.map(roleHeader).join('')}</div><div class="mbody" style="height:${offsets[grid.rows.length]}px"></div>${emptyHtml()}</div>${side()}</div>${legend()}<div class="mx-hint" popover="hint" role="tooltip"></div></div>`;
    const scroller = q('.mscroll');
    [scroller.scrollLeft, scroller.scrollTop] = s.scroll;
    renderRows();
    scroller.addEventListener('scroll', () => { hideHint(); capture(); if (!frame) frame = requestAnimationFrame(() => { frame = 0; renderRows(); }); }, { passive: true });
    resizeObserver?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => { if (!disposed && !frame) frame = requestAnimationFrame(() => { frame = 0; renderRows(true); }); });
      resizeObserver.observe(scroller);
    }
    if (focus) {
      const target = focus.key ? gridTarget(focus.key) : focus.attr ? [...host.querySelectorAll(`[${focus.attr}]`)].find(el => el.getAttribute(focus.attr) === focus.value) : null;
      target?.focus({ preventScroll: true });
      if (target && focus.selection && target.setSelectionRange) target.setSelectionRange(...focus.selection);
    }
  }

  /** Mount rows entering the window, drop rows leaving it; no work while the window is unchanged. */
  function renderRows(force = false) {
    const body = q('.mbody'), scroller = q('.mscroll');
    if (!body) return;
    const [from, to] = visibleRange(offsets, Math.max(0, scroller.scrollTop - 40), scroller.clientHeight || 720, OVERSCAN);
    if (!force && from === shownRange[0] && to === shownRange[1] && mounted.size) { syncTabStop(); return; }
    shownRange = [from, to];
    for (const [i, el] of mounted) if (i < from || i >= to) { el.remove(); mounted.delete(i); }
    let html = '';
    const added = [];
    for (let i = from; i < to; i++) if (!mounted.has(i)) { html += rowHTML(grid.rows[i], i); added.push(i); }
    if (added.length) {
      template.innerHTML = html;
      const elements = [...template.content.children];
      added.forEach((i, k) => mounted.set(i, elements[k]));
      body.append(template.content);
    }
    syncTabStop();
  }

  /** One tab stop in the grid: the focused, remembered or selected cell, else the first. */
  function syncTabStop() {
    const active = host.contains(document.activeElement) ? document.activeElement.dataset.gridKey : null;
    const target = gridTarget(active ?? s.focus) || gridTarget(s.selected ? key(s.selected.role, s.selected.type) : '') || q('.mbody [data-grid-key]');
    if (tabbable === target) return;
    if (tabbable) tabbable.tabIndex = -1;
    if (target) target.tabIndex = 0;
    tabbable = target;
  }

  function gridTarget(value) {
    if (!value) return null;
    const [rid, type] = value.split('|');
    const i = rid === 'band' ? grid.rows.findIndex(r => r.kind === 'band' && r.group === type) : grid.rows.findIndex(r => r.kind === 'type' && r.id === type);
    const row = mounted.get(i);
    return row ? [...row.querySelectorAll('[data-grid-key]')].find(el => el.dataset.gridKey === value) ?? null : null;
  }

  /** Navigable rows: bands and types, in display order. */
  function moveFocus(from, rowStep, colStep, e) {
    const [rid, type] = from.split('|');
    const rowIndex = rid === 'band' ? grid.rows.findIndex(r => r.kind === 'band' && r.group === type) : grid.rows.findIndex(r => r.kind === 'type' && r.id === type);
    let col = rid === 'band' ? 0 : grid.roles.findIndex(r => r.rid === rid) + 1;
    let row = rowIndex;
    if (e.key === 'PageUp' || e.key === 'PageDown') rowStep *= Math.max(1, Math.floor((q('.mscroll').clientHeight || 600) / ROW_H) - 2);
    row = Math.max(0, Math.min(grid.rows.length - 1, row + rowStep));
    col = Math.max(0, Math.min(grid.roles.length, col + colStep));
    if (e.key === 'Home') { col = 0; if (e.ctrlKey) row = 0; }
    if (e.key === 'End') { col = grid.roles.length; if (e.ctrlKey) row = grid.rows.length - 1; }
    const target = grid.rows[row];
    const next = target.kind === 'band' || col === 0 ? (target.kind === 'band' ? key('band', target.group) : key(grid.roles[0]?.rid ?? '', target.id)) : key(grid.roles[col - 1].rid, target.id);
    const scroller = q('.mscroll');
    if (offsets[row] < scroller.scrollTop + ROW_H) scroller.scrollTop = Math.max(0, offsets[row] - ROW_H);
    else if (offsets[row + 1] > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = offsets[row + 1] - scroller.clientHeight;
    capture();
    s.focus = next;
    renderRows();
    gridTarget(next)?.focus({ preventScroll: true });
    syncTabStop();
  }

  // ── hover card: one popover="hint" anchored to the hovered cell or line ──
  function hintText(el) {
    if (el.dataset.mxHint) return el.dataset.mxHint;
    if (!el.matches('.mx-cell')) return '';
    const role = roleById(el.dataset.matrixCell), c = role && cell(role, el.dataset.type);
    if (!c) return '';
    return role.name + ' on ' + label(el.dataset.type) + '\n' + Object.entries(c.info).map(([a, info]) => opWords(a, info)).join('\n');
  }
  function showHint(el) {
    const card = q('.mx-hint'), text = hintText(el);
    if (!card || !text) return;
    hintFor?.style.removeProperty('anchor-name');
    hintFor = el;
    el.style.setProperty('anchor-name', '--mx-hint');
    card.textContent = text;
    try { card.showPopover?.(); } catch { /* already open or not connected */ }
  }
  function hideHint() {
    clearTimeout(hintTimer); hintTimer = 0;
    hintFor?.style.removeProperty('anchor-name'); hintFor = null;
    const card = q('.mx-hint');
    try { if (card?.matches(':popover-open')) card.hidePopover(); } catch { /* not open */ }
  }
  const hintTarget = e => e.target.closest?.('.mx-cell, [data-mx-hint]');
  function over(e) {
    const el = hintTarget(e);
    if (!el || el === hintFor || !host.contains(el)) return;
    hideHint();
    hintTimer = setTimeout(() => showHint(el), HINT_DELAY);
  }
  function out(e) {
    const el = hintTarget(e);
    if (el && !el.contains(e.relatedTarget)) hideHint();
  }

  const toggle = (values, v) => values.includes(v) ? values.filter(x => x !== v) : [...values, v];
  function click(e) {
    const b = e.target.closest('button'); if (!b || !host.contains(b)) return;
    capture();
    if (b.hasAttribute('data-matrix-retry')) { retryEvidence?.(); return; }
    // The pane's close button (and Escape while it shows) clears the selection and closes the pane.
    if (b.hasAttribute('data-matrix-close')) { s.selected = null; s.typeSel = ''; render(); changed(); return; }
    if (b.hasAttribute('data-matrix-more')) { moreEvidence?.(); return; }
    // One operation shown: the pane's test and the roles list follow it.
    if (b.dataset.matrixLens) { s.lens = b.dataset.matrixLens; if (s.lens !== 'All') s.action = s.lens; }
    else if (b.dataset.matrixBand) { s.closed = toggle(s.closed, b.dataset.matrixBand); s.focus = b.dataset.gridKey; }
    else if (b.dataset.matrixCell) {
      // A role in the type's pane may not be a shown column: show all roles again.
      if (!grid.roles.some(r => r.rid === b.dataset.matrixCell)) { s.role = ''; s.roleQ = ''; }
      s.selected = { role: b.dataset.matrixCell, type: b.dataset.type }; s.typeSel = ''; s.focus = key(b.dataset.matrixCell, b.dataset.type);
    }
    else if (b.dataset.matrixType) { s.typeSel = s.typeSel === b.dataset.matrixType && !s.selected ? '' : b.dataset.matrixType; s.selected = null; }
    else if (b.dataset.matrixRowop) s.action = b.dataset.matrixRowop;
    else if (b.dataset.matrixRole) { s.role = s.role === b.dataset.matrixRole ? '' : b.dataset.matrixRole; s.scroll = [0, s.scroll[1]]; }
    else if (b.hasAttribute('data-matrix-role-clear')) s.role = '';
    else if (b.hasAttribute('data-matrix-show-empty')) s.hideEmpty = false;
    else if (b.hasAttribute('data-matrix-test')) { test(s.selected.type === ANY_TYPE ? { ...s.selected, type: '' } : s.selected, s.action); return; } // the Any type row names no type to test
    else if (b.dataset.matrixOpen) { openRule(b.dataset.matrixOpen, Number(b.dataset.statement)); return; }
    else return;
    render(); changed();
    if (b.hasAttribute('data-matrix-role-clear')) q('[data-matrix-input="roleQ"]')?.focus();
  }
  function input(e) { if (!e.target.dataset.matrixInput) return; capture(); s[e.target.dataset.matrixInput] = e.target.value; s.scroll = [0, 0]; render(); changed(); }
  function change(e) {
    if (e.target.hasAttribute('data-matrix-action')) { s.action = e.target.value; changed(); return; }
    if (e.target.hasAttribute('data-matrix-every-user')) { capture(); s.everyUser = e.target.checked; render(); changed(); return; }
    if (!e.target.hasAttribute('data-matrix-empty')) return;
    capture(); s.hideEmpty = e.target.checked; s.scroll = [0, 0]; render(); changed();
  }
  function focusin(e) { if (!e.target.dataset.gridKey) return; s.focus = e.target.dataset.gridKey; syncTabStop(); }
  function keyboard(e) {
    if (e.key === 'Escape') { hideHint(); if ((s.selected || s.typeSel) && host.querySelector('.mside-close')?.offsetParent) { capture(); s.selected = null; s.typeSel = ''; render(); changed(); return; } }
    if (!e.target.dataset?.gridKey) return;
    const steps = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-1, 0], PageDown: [1, 0], Home: [0, 0], End: [0, 0] };
    if (!steps[e.key]) return;
    e.preventDefault(); e.stopPropagation();
    moveFocus(e.target.dataset.gridKey, ...steps[e.key], e);
    changed();
  }
  host.addEventListener('click', click); host.addEventListener('input', input); host.addEventListener('change', change);
  host.addEventListener('focusin', focusin); host.addEventListener('keydown', keyboard);
  host.addEventListener('pointerover', over); host.addEventListener('pointerout', out);
  render();
  /** Scroll and render synchronously (the scroll bench uses this). */
  function scrollTo(top) { const scroller = q('.mscroll'); scroller.scrollTop = top; capture(); renderRows(); }
  return { capture, scrollTo, destroy() {
    if (disposed) return; disposed = true; capture(); cancelAnimationFrame(frame); resizeObserver?.disconnect(); hideHint();
    host.removeEventListener('click', click); host.removeEventListener('input', input); host.removeEventListener('change', change);
    host.removeEventListener('focusin', focusin); host.removeEventListener('keydown', keyboard);
    host.removeEventListener('pointerover', over); host.removeEventListener('pointerout', out);
  } };
}
