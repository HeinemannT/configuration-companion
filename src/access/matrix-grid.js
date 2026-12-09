// Transposed access matrix: object types run down in bands, roles run across.
// Built on the saved-policy index (matrix-model.js). Marks never claim more than
// the evidence: unresolved evidence is "?", never zero. The engine is grant-only,
// so a Deny statement has no mark: a cell it alone matches is not granted.
import { PBAC_ACTIONS } from './pbac-syntax';
import { roleAncestry } from './role-lookup.js';
import { UNDECIDED, UNDECIDED_GLYPH, EVERY_USER, EVERY_USER_START } from './access-terms';
import { ANY_TYPE } from './matrix-model';
import { isEveryoneRole } from './everyone-role';

/** The row of statements that name no type, and its name on screen. */
export { ANY_TYPE };
export const ANY_TYPE_NAME = 'Any type';
/** A type's name on screen: BMP's display name when known (names: class ID -> name), else the ID. */
export const typeName = (id, names) => id === ANY_TYPE ? ANY_TYPE_NAME : names?.[id] || id;
/** "CeRiskAssessment" -> "Ce Risk Assessment": the class ID split at capitals. */
export const splitTypeId = id => id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
/** Does a type match the search text? By ID, by BMP's name, or by the ID split at capitals
 *  ("CE Risk Assessment" and "risk assess" both find CeRiskAssessment). */
export function typeMatches(id, name, text) {
  const q = String(text ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!q) return true;
  return [id, name ?? '', splitTypeId(id)].some(h => h.toLowerCase().includes(q)) || id.toLowerCase().includes(q.replace(/ /g, ''));
}

export const BANDS = ['Structure', 'Enterprise objects', 'Interface objects', 'Other types'];
export const MARKS = {
  granted: { glyph: 'check', word: 'Granted', legend: 'Allowed' },
  inherited: { glyph: 'check', word: 'Inherited', legend: 'Inherited' },
  conditional: { glyph: 'C', word: 'Granted', legend: 'Granted' },
  unresolved: { glyph: UNDECIDED_GLYPH, word: UNDECIDED, legend: UNDECIDED },
  none: { glyph: '', word: 'Not granted', legend: 'Not granted' },
};
/** The kinds of condition (matrix-evaluation CONDITION_KINDS), in words. */
export const KINDS = {
  own: { short: 'own', word: 'own objects', title: 'only objects that name the user, such as the owner' },
  related: { short: 'related', word: 'through a related object', title: 'only with access to, or a role on, a related object' },
  model: { short: 'model', word: 'in certain models', title: 'only objects in certain models' },
  some: { short: 'certain', word: 'certain objects', title: 'only objects with certain field values, or certain named objects' },
};
export const kindWords = kinds => (kinds ?? []).map(k => KINDS[k]?.word ?? k).join(', ');
/** The kinds of condition a conditional operation hangs on. */
export const cellKinds = (index, rid, type, action) => index.summary(rid, type).kinds?.[action] ?? [];
/** Granted through a parent role or every user (*), not by a statement that names the role. A role's
 *  own conditional grant does not make a full grant from above its own. */
export function cellInherited(index, rid, type, action) {
  if (!index.own || isEveryoneRole(index.roles.find(r => r.rid === rid))) return false; // statements for everyone (*) are Everyone's own
  const own = index.own(rid, type), full = !index.summary(rid, type).conditionalActions.includes(action);
  return !(own.actions.includes(action) && !(full && own.conditionalActions.includes(action)));
}
const GRANTS = new Set(['granted', 'inherited', 'conditional']);
export const grants = mark => GRANTS.has(mark);

/** hideEmpty: "Only types a statement names". everyUser: include what statements for every
 *  user (*) grant. typeSel: the type whose row header is selected (the roles pane). */
export function matrixGridState() {
  return { roleQ: '', typeQ: '', lens: 'All', hideEmpty: true, everyUser: true, role: '', closed: [], selected: null, typeSel: '',
    scroll: [0, 0], focus: '' };
}

/** Mark for one role, type and operation. */
export function cellMark(index, rid, type, action) {
  const cell = index.summary(rid, type);
  if (cell.actions.includes(action)) {
    if (cell.conditionalActions.includes(action)) return 'conditional';
    return cellInherited(index, rid, type, action) ? 'inherited' : 'granted';
  }
  if (cell.unresolvedActions.includes(action)) return 'unresolved';
  return 'none';
}

/** All four operations of a cell, in C R U D order. */
export const cellMarks = (index, rid, type) => Object.fromEntries(PBAC_ACTIONS.map(a => [a, cellMark(index, rid, type, a)]));

/** The strongest mark across the lens: one operation, or any of the four. */
export function lensMark(index, rid, type, lens) {
  if (lens !== 'All') return cellMark(index, rid, type, lens);
  const marks = PBAC_ACTIONS.map(a => cellMark(index, rid, type, a));
  for (const m of ['granted', 'inherited', 'conditional', 'unresolved']) if (marks.includes(m)) return m;
  return 'none';
}

/** A definite answer for the lens: a grant. "?" and no mark are not. */
export function resolvedMark(index, rid, type, lens) {
  return (lens === 'All' ? PBAC_ACTIONS : [lens]).some(a => { const m = cellMark(index, rid, type, a); return grants(m); });
}

/** A grant for the lens that comes from a statement naming this type (or these objects). A
 *  statement that names no type applies everywhere and has its own row: it does not make every
 *  type's row worth showing. */
export function typedGrant(index, rid, type, lens) {
  if (!index.typed) return resolvedMark(index, rid, type, lens);
  const cell = index.typed(rid, type);
  return (lens === 'All' ? PBAC_ACTIONS : [lens]).some(a => cell.actions.includes(a));
}

/** Roles in hierarchy order: Everyone first, then the roots with most heirs, each followed by its children. */
export function orderRoles(roles) {
  const byParent = new Map(), ids = new Set(roles.map(r => r.rid));
  for (const r of roles) { const p = ids.has(r.parent) ? r.parent : ''; if (!byParent.has(p)) byParent.set(p, []); byParent.get(p).push(r); }
  const size = new Map();
  const count = (r, seen = new Set()) => { if (size.has(r.rid)) return size.get(r.rid); if (seen.has(r.rid)) return 0; seen.add(r.rid);
    const n = (byParent.get(r.rid) ?? []).reduce((sum, c) => sum + 1 + count(c, seen), 0); size.set(r.rid, n); return n; };
  const everyone = r => /^everyone$/i.test(r.name) || /^everyone$/i.test(r.id);
  const sort = list => [...list].sort((a, b) => Number(everyone(b)) - Number(everyone(a)) || count(b) - count(a) || a.name.localeCompare(b.name));
  const out = [], seen = new Set();
  const visit = r => { if (seen.has(r.rid)) return; seen.add(r.rid); out.push(r); for (const c of sort(byParent.get(r.rid) ?? [])) visit(c); };
  for (const r of sort(byParent.get('') ?? [])) visit(r);
  for (const r of roles) visit(r); // parent cycles
  return out;
}

/** "11 of 38", "2 + 1? of 24" or "? of 31" while evidence is not resolved. */
export function countText({ granted, unresolved, total, pending }) {
  if (pending && !granted) return '? of ' + total;
  if (!unresolved) return granted + ' of ' + total;
  return granted ? granted + ' + ' + unresolved + '? of ' + total : '? of ' + total;
}

/** The same count in words, for prose next to the matrix (the role's Can do panel):
 * "1 of 95 · 94 undecided", "undecided · 27". */
export function countWords({ granted, unresolved, total, pending }) {
  if (pending && !granted) return 'undecided · ' + total;
  if (!unresolved) return granted + ' of ' + total;
  return granted ? granted + ' of ' + total + ' · ' + unresolved + ' undecided' : 'undecided · ' + total;
}

/** Mark for one operation as the matrix shows it: with or without the statements for every
 *  user (*). Without them a grant is never 'inherited': where it comes from is cellOrigin's. */
export function viewMark(index, rid, type, action, everyUser = true) {
  return everyUser || !index.added ? cellMark(index, rid, type, action) : addedMark(index, rid, type, action);
}
/** The strongest shown mark across the lens. */
export function viewLensMark(index, rid, type, lens, everyUser = true) {
  if (everyUser || !index.added) return lensMark(index, rid, type, lens);
  if (lens !== 'All') return addedMark(index, rid, type, lens);
  const marks = PBAC_ACTIONS.map(a => addedMark(index, rid, type, a));
  for (const m of ['granted', 'conditional', 'unresolved']) if (marks.includes(m)) return m;
  return 'none';
}
/** The kinds of condition of a shown conditional operation. */
export function viewKinds(index, rid, type, action, everyUser = true) {
  const cell = everyUser || !index.added ? index.summary(rid, type) : index.added(rid, type);
  return cell.kinds?.[action] ?? [];
}

/** "Only types a statement names": for the lens, a statement that names this type grants the
 *  operation or leaves it open ("?"). A statement that names no type is in the Any type row. */
export function namedMark(index, rid, type, lens, everyUser = true) {
  if (!index.typed) return resolvedMark(index, rid, type, lens) ? 'granted' : 'none';
  const cell = everyUser || !index.typedAdded ? index.typed(rid, type) : index.typedAdded(rid, type);
  const ops = lens === 'All' ? PBAC_ACTIONS : [lens];
  if (ops.some(a => cell.actions.includes(a))) return 'granted';
  return ops.some(a => cell.unresolvedActions.includes(a)) ? 'unresolved' : 'none';
}

/** Does every user (*) have this shown grant too? Every user grants the operation on the type,
 *  and not only under a condition where the role grants it on all objects. Only while the
 *  statements for every user (*) are included. */
export function everyUserHas(index, type, action, mark, everyUser = true) {
  if (!everyUser || !grants(mark)) return false;
  const base = index.everyUser ? index.everyUser(type) : null;
  if (!base) { const everyone = index.roles.find(isEveryoneRole); if (!everyone) return false; return everyUserHas({ ...index, everyUser: t => index.summary(everyone.rid, t) }, type, action, mark); }
  return base.actions.includes(action) && (mark === 'conditional' || !base.conditionalActions.includes(action));
}

/** Where a shown grant comes from. via: 'own' (a statement names the role), 'parent' (role: the
 *  nearest parent role whose statements grant it), 'everyone' (only statements for every user (*)).
 *  A role's own conditional grant does not make a full grant from above its own (cellInherited).
 *  shared: every user (*) has it too (everyUserHas). secondary: drawn in the secondary colour,
 *  exactly when shared, so a dark letter is what a role has beyond every user. The Everyone
 *  role's grants are what every user has: all secondary. Null when nothing is granted. */
export function cellOrigin(index, rid, type, action, everyUser = true) {
  const mark = viewMark(index, rid, type, action, everyUser);
  if (!grants(mark)) return null;
  const chain = roleAncestry(index.roles, rid), full = mark !== 'conditional';
  const shared = everyUserHas(index, type, action, mark, everyUser), everyone = isEveryoneRole(chain[0]);
  const at = (via, role = null) => ({ via, ...(via === 'parent' ? { role } : {}), shared, everyone, secondary: shared });
  const gives = cell => cell.actions.includes(action) && !(full && cell.conditionalActions.includes(action));
  if (!index.own || gives(index.own(rid, type))) return at('own');
  for (const parent of chain.slice(1)) if (gives(index.own(parent.rid, type))) return at('parent', parent);
  if (everyUser && !(index.added && gives(index.added(rid, type)))) return at('everyone');
  // A parent's statement that grants only once read for this role (a condition that checks
  // this role): the nearest parent that such a statement names, not simply the first parent.
  const rules = index.cell ? index.cell(rid, type).rules : [];
  const names = (rule, role) => [].concat(rule.statement?.Subject ?? []).includes('role:' + role.id);
  const parent = chain.slice(1).find(p => rules.some(r => r.actions.includes(action) && names(r, p)));
  return at('parent', parent ?? chain[1] ?? null);
}
/** The origin in words, for a label: "from this role", "inherited from Viewer", "from every
 *  user (*)", with ", every user (*) has it too" when every user has the grant as well. */
export function originWords(origin) {
  if (!origin) return '';
  if (origin.via === 'everyone') return 'from ' + EVERY_USER;
  const base = origin.via === 'own' ? 'from this role' : 'inherited from ' + (origin.role?.name ?? 'a parent role');
  return base + (origin.shared && !origin.everyone ? ', ' + EVERY_USER + ' has it too' : '');
}

/** One band's count for one role as a sentence: "Enterprise objects: 54 of 54 types". */
export const bandSentence = (group, count) => group + ': ' + countText(count) + ' types';
/** A band count as the band row shows it: "all" when every type is granted, else countText. */
export const bandCountText = count => count.granted && count.granted === count.total && !count.unresolved ? 'all' : countText(count);

/**
 * Bands, visible roles and flat rows for a virtualised grid.
 * pending: evidence for some references is still loading. names: BMP's names of the types.
 * One rule for rows, band counts and the empty message: with "Only types a statement names"
 * (hideEmpty) a type counts and shows when a statement names it for the lens; without it, when
 * the cell shows a grant. Both follow the type search and the Every user (*) toggle.
 */
export function transposeMatrix(index, s, { pending = false, names } = {}) {
  const roleQ = (s.roleQ || '').toLowerCase(), typeQ = (s.typeQ || '').trim(), everyUser = s.everyUser !== false;
  let roles = orderRoles(index.roles).filter(r => !roleQ || (r.name + ' ' + r.id).toLowerCase().includes(roleQ));
  if (s.role) roles = index.roles.filter(r => r.rid === s.role);
  const bands = [], rows = [];
  // First row, pinned: what the statements that name no type grant, on every type. It does not
  // follow the type search (it applies to every type) and stays while Every user (*) is off.
  const any = roles.some(r => lensMark(index, r.rid, ANY_TYPE, s.lens) !== 'none');
  if (any) rows.push({ kind: 'type', id: ANY_TYPE, group: '', any: true });
  const counted = s.hideEmpty
    ? (rid, t) => namedMark(index, rid, t, s.lens, everyUser)
    : (rid, t) => { const m = viewLensMark(index, rid, t, s.lens, everyUser); return grants(m) ? 'granted' : m; };
  let matchingTotal = 0, shownTotal = 0;
  for (const group of BANDS) {
    const all = index.columns.filter(t => t.group === group);
    const matching = all.filter(t => typeMatches(t.id, names?.[t.id], typeQ));
    if (!matching.length) continue;
    matchingTotal += matching.length;
    const counts = new Map(), shown = new Set();
    for (const role of roles) {
      let granted = 0, conditional = 0, unresolved = 0;
      for (const t of matching) {
        const m = counted(role.rid, t.id);
        if (m === 'none') continue;
        shown.add(t.id);
        if (m === 'unresolved') { unresolved++; continue; }
        granted++;
        if (viewLensMark(index, role.rid, t.id, s.lens, everyUser) === 'conditional') conditional++;
      }
      const count = { granted, conditional, unresolved, total: matching.length, pending };
      counts.set(role.rid, { ...count, text: countText(count), sentence: bandSentence(group, count) });
    }
    const types = s.hideEmpty ? matching.filter(t => shown.has(t.id)) : matching;
    shownTotal += types.length;
    const open = !s.closed.includes(group);
    const band = { kind: 'band', group, total: matching.length, all: all.length, filtered: !!typeQ, shown: types.length, open, counts };
    bands.push(band); rows.push(band);
    if (open) for (const t of types) rows.push({ kind: 'type', id: t.id, group });
  }
  return { roles, bands, rows, any, matching: matchingTotal, shown: shownTotal };
}

/** "2 of 54 types shown", "2 of 16 matching types shown". */
export const bandLabel = band => band.open ? `${band.shown} of ${band.total} ${band.filtered ? 'matching ' : ''}types shown` : `${band.total} ${band.filtered ? 'matching ' : ''}types`;

/** What the grid body says when it has no type row, or null. showAll: the words of the button
 *  that turns "Only types a statement names" off. */
export function emptyMessage(grid, s) {
  if (!grid.roles.length) return { text: 'No role matches the filter.' };
  if (grid.rows.some(r => r.kind === 'type' && !r.any)) return null;
  if (grid.bands.length && grid.bands.every(b => !b.open)) return null;
  const q = (s.typeQ || '').trim();
  if (!grid.matching) return { text: q ? `No type matches '${q}'.` : 'No object type is known.' };
  if (!s.hideEmpty) return null;
  const who = grid.roles.length === 1 ? 'this role' : 'the shown roles', op = s.lens === 'All' ? 'any operation' : s.lens;
  return { text: `No statement names a ${q ? 'matching ' : ''}type for ${who} under ${op}.${grid.any ? ' Statements on any type still apply.' : ''}`,
    showAll: q ? 'Show all matching types' : 'Show all types' };
}

/** The row header's pane: "Roles that can update CE Risk Assessment". */
export const rolesTitle = (action, label) => 'Roles that can ' + action.toLowerCase() + ' ' + label;

/** Every role with what it can do on one type for one operation, grouped by shape: on all
 *  objects ('all'), granted ('condition': for the objects its statements describe), unknown.
 *  Each entry carries its origin and kinds of condition. */
export function rolesForType(index, type, action, everyUser = true) {
  const groups = { all: [], condition: [], unknown: [] };
  for (const role of orderRoles(index.roles)) {
    const m = viewMark(index, role.rid, type, action, everyUser);
    if (m === 'none') continue;
    const entry = { role, mark: m, origin: cellOrigin(index, role.rid, type, action, everyUser),
      kinds: m === 'conditional' ? viewKinds(index, role.rid, type, action, everyUser) : [] };
    groups[m === 'unresolved' ? 'unknown' : m === 'conditional' ? 'condition' : 'all'].push(entry);
  }
  return groups;
}

/** Mark for one operation from what the role and its parent roles grant, without the
 *  statements for every user (*) (index.added). */
export function addedMark(index, rid, type, action) {
  const cell = index.added(rid, type);
  if (cell.actions.includes(action)) return cell.conditionalActions.includes(action) ? 'conditional' : 'granted';
  return cell.unresolvedActions.includes(action) ? 'unresolved' : 'none';
}

/** Mark for one operation from the statements that name the role itself (index.own): what
 *  the role adds, without its parent roles and every user (*). */
export function ownMark(index, rid, type, action) {
  const cell = index.own(rid, type);
  if (cell.actions.includes(action)) return cell.conditionalActions.includes(action) ? 'conditional' : 'granted';
  return cell.unresolvedActions?.includes(action) ? 'unresolved' : 'none';
}

/** What a role can do per band for one operation, with the same count words as the matrix.
 *  everyUser: false leaves the statements for every user (*) out. own: only the statements
 *  that name the role (what it adds; the role page's Can do). conditional: how many of the
 *  granted types are granted only under a condition. */
export function roleBandCounts(index, rid, action, { pending = false, everyUser = true, own = false } = {}) {
  const mark = own && index.own ? (t => ownMark(index, rid, t, action)) : everyUser || !index.added ? (t => lensMark(index, rid, t, action)) : (t => addedMark(index, rid, t, action));
  return BANDS.map(group => {
    const types = index.columns.filter(t => t.group === group);
    if (!types.length) return null;
    let granted = 0, conditional = 0, unresolved = 0;
    for (const t of types) { const m = mark(t.id); if (grants(m)) { granted++; if (m === 'conditional') conditional++; } else if (m === 'unresolved') unresolved++; }
    const counts = { granted, unresolved, total: types.length, pending: pending && !granted };
    return { group, ...counts, conditional, text: countText(counts) };
  }).filter(Boolean);
}

/** Neutral words for an operation with nothing granted and nothing open. */
export function nothingGranted(rows) {
  return rows.every(r => !r.granted && !r.unresolved && !r.pending);
}

/** Short words for why a cell is "?", once per reason. Conditions are not listed here:
 *  they are marks on the letter (KINDS). */
const REASONS = [
  [/Object reference/i, 'a referenced object is not loaded'],
  [/Type inheritance/i, 'the type hierarchy is not loaded'],
  [/Unsupported|Ambiguous|Invalid|engine evaluation/i, 'the statement uses something the matrix cannot read'],
];
export function unresolvedWords(reasons) {
  return [...new Set((reasons ?? []).map(r => REASONS.find(([re]) => re.test(r))?.[1] ?? r))];
}

/** Is the selected cell still on the grid (role column shown, type row shown)? */
export function selectionVisible(grid, selected) {
  return !!selected && grid.roles.some(r => r.rid === selected.role) && grid.rows.some(r => r.kind === 'type' && r.id === selected.type);
}

/** Where a statement in a cell comes from, relative to the role. */
export function ruleVia(rule, roles, rid) {
  const chain = roleAncestry(roles, rid), subjects = rule.statement.Subject === '*' ? ['*'] : [].concat(rule.statement.Subject ?? []);
  if (chain[0] && subjects.includes('role:' + chain[0].id)) return { via: 'own', label: 'names this role' };
  const parent = chain.slice(1).find(p => subjects.includes('role:' + p.id));
  if (parent) return { via: 'parent', label: 'inherited via ' + parent.name, role: parent };
  if (subjects.includes('*')) return { via: 'everyone', label: 'inherited via ' + EVERY_USER };
  return { via: 'other', label: '' };
}

/** The cell's "why": per operation, the statements that produce it. mark, kinds and origin
 *  follow the Every user (*) toggle; the statements are all listed (whyGroups sorts them). */
export function cellWhy(index, rid, type, everyUser = true) {
  const cell = index.cell(rid, type);
  return PBAC_ACTIONS.map(action => {
    const rules = cell.rules.filter(r => r.actions.includes(action));
    const unresolved = (cell.unresolvedRules ?? []).filter(r => r.unresolvedActions?.includes(action));
    const mark = viewMark(index, rid, type, action, everyUser), origin = cellOrigin(index, rid, type, action, everyUser);
    return { action, mark, origin,
      rules: rules.map(rule => ({ rule, ...ruleVia(rule, index.roles, rid), conditional: rule.conditionalActions?.includes(action), kinds: rule.kinds?.[action] ?? [] })),
      kinds: mark === 'conditional' ? viewKinds(index, rid, type, action, everyUser) : [], inherited: !!origin?.secondary,
      unresolved: unresolved.map(rule => ({ rule, ...ruleVia(rule, index.roles, rid), reasons: rule.unresolvedReasons })) };
  });
}

/** An operation's statements grouped by origin: "This role", "From <parent>" (nearest parent
 *  first), then "Every user (*)" (collapsed: open false). */
export function whyGroups(rules, roles, rid) {
  const chain = roleAncestry(roles, rid), groups = [];
  const add = (via, title, list, open = true, role = null) => { if (list.length) groups.push({ via, title, rules: list, open, role }); };
  add('own', 'This role', rules.filter(r => r.via === 'own'));
  for (const parent of chain.slice(1)) add('parent', 'From ' + parent.name, rules.filter(r => r.via === 'parent' && r.role?.rid === parent.rid), true, parent);
  // Closed, except on the Everyone role: there these statements are the role's own grants.
  add('everyone', EVERY_USER_START, rules.filter(r => r.via === 'everyone'), isEveryoneRole(chain[0]));
  add('other', 'Other statements', rules.filter(r => r.via === 'other'));
  return groups;
}

/** Row offsets for fixed-height virtualisation. */
export function rowOffsets(rows, bandHeight = 34, typeHeight = 28) {
  const offsets = new Float64Array(rows.length + 1);
  for (let i = 0; i < rows.length; i++) offsets[i + 1] = offsets[i] + (rows[i].kind === 'band' ? bandHeight : typeHeight);
  return offsets;
}

/** First and last row index that intersect [top, top + height]. */
export function visibleRange(offsets, top, height, overscan = 8) {
  let low = 0, high = offsets.length - 2;
  while (low < high) { const mid = (low + high + 1) >> 1; if (offsets[mid] <= top) low = mid; else high = mid - 1; }
  let end = low;
  while (end < offsets.length - 2 && offsets[end + 1] < top + height) end++;
  return [Math.max(0, low - overscan), Math.min(offsets.length - 1, end + 1 + overscan)];
}
