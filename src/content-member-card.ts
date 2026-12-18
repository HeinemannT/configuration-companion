/**
 * Hover-card parts for input view members (content-input-members.ts):
 *
 *  - the member card: a member badge's card. The shared object card (name,
 *    type, copyable ID and RID) with the member's main expression under it,
 *    syntax-coloured, and how many more code properties it has;
 *  - the member list: added to an input view's card. One row per member of
 *    its input set (glyph, name; "hidden" when BMP does not render it, "no
 *    badge" when it is rendered but its element is not known), each with
 *    its code and its object window one click away.
 *
 * Code shown here comes from the object read (READ_INPUT_MEMBERS), never
 * from Extended Code. Pure DOM builders; no listeners beyond the rows' own.
 */

import { buildObjectCard } from './lib/object-card';
import { renderCode } from './editor-core/code-view';
import { h, svg } from './lib/dom';
import { ICON_ARROWS_OUT_SIMPLE, ICON_CODE } from './lib/icons';
import { getTypeColor } from './lib/types';
import { typeIcon } from './lib/type-badge';
import { typeLabel } from './lib/object-window-table';
import { moreCodeText, type InputMemberCode } from './lib/input-member-code';
import { orderedMembers, typeForKind, type InputMemberFact, type InputViewMembers } from './lib/input-members';
import type { CopyKind } from './lib/namespace';

/** Lines of the main expression the member card shows. */
export const MEMBER_CARD_LINES = 6;
/** Rows of the member list before "and N more". */
export const MEMBER_LIST_MAX = 14;

export interface MemberCardIdentity {
  rid: string;
  name?: string;
  type?: string;
  businessId?: string;
}

export interface MemberCardActions {
  onCopy: (kind: CopyKind) => Promise<boolean>;
  onOpenFull: () => void;
  /** Opens the main expression (absent when the member has no code). */
  onOpenCode?: () => void;
}

/** "Expression", "Default expression": the property as BMP's sheet names it. */
export function propertyWords(prop: string): string {
  const w = prop.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** The code part under the identity: the main expression's first lines, or
 *  a line saying there is none / it is being read. */
export function memberCodeSection(code: InputMemberCode | undefined, loading: boolean): HTMLElement {
  const box = h('div', { class: 'crev-mcard-code' });
  if (!code) {
    box.append(h('div', { class: 'crev-mcard-note' }, loading ? 'Reading the code…' : 'Code not read.'));
    return box;
  }
  if (!code.main) {
    box.append(h('div', { class: 'crev-mcard-note' }, 'No code.'));
    return box;
  }
  const shown = code.main.head.split('\n').slice(0, MEMBER_CARD_LINES);
  const view = renderCode(shown.join('\n'), { label: propertyWords(code.main.prop) });
  view.el.removeAttribute('tabindex');
  const facts = [propertyWords(code.main.prop), `${code.main.lines} ${code.main.lines === 1 ? 'line' : 'lines'}`, moreCodeText(code)].filter(Boolean).join(' \u00b7 ');
  box.append(h('div', { class: 'crev-mcard-prop' }, facts), view.el);
  const rest = code.main.lines - shown.length;
  if (rest > 0) box.append(h('div', { class: 'crev-mcard-note' }, `${rest} more ${rest === 1 ? 'line' : 'lines'} in the editor`));
  return box;
}

/** What a click on a member badge does, in the card's legend: with code,
 *  it opens the code; without, it copies the ID like every other badge.
 *  Modifier clicks copy as on every badge. */
export const MEMBER_CODE_LEGEND: ReadonlyArray<readonly [string, string]> = [['Click', 'open the code'], ['Double-click', 'object window']];

/** The card of a member badge. */
export function buildMemberCard(id: MemberCardIdentity, code: InputMemberCode | undefined, loading: boolean, actions: MemberCardActions): HTMLElement {
  const type = code?.type || id.type;
  const card = buildObjectCard(
    {
      name: code?.name || id.name,
      type,
      typeFallback: 'Loading…',
      businessId: code?.businessId || id.businessId,
      rid: id.rid,
      color: getTypeColor(type),
      showCopyLegend: true,
      hideRepeatedId: true,
      ...(code?.main ? { legend: MEMBER_CODE_LEGEND } : {}),
    },
    {
      onCopy: actions.onCopy,
      onOpenFull: actions.onOpenFull,
      ...(actions.onOpenCode ? { onOpenEc: actions.onOpenCode } : {}),
    },
  );
  card.classList.add('crev-mcard');
  const body = card.querySelector('.crev-tt-body') ?? card;
  body.append(memberCodeSection(code, loading));
  return card;
}

export interface MemberRowFacts {
  rid: string;
  type?: string;
  name: string;
  hasCode: boolean;
  hidden: boolean;
  nested: boolean;
  /** Rendered on the page, but Companion could not tell which element is
   *  it: no badge there, so this row is the way to it. */
  unbadged?: boolean;
  /** Rendered, but it shows nothing now (an empty label): no badge. */
  empty?: boolean;
}

/** Where a member is on the page, as the badge pass found it. */
export type MemberOnPage = 'badge' | 'empty' | 'none';

/** The rows the list shows, from the page's join (rendered or not) or, when
 *  the page gave none, from the object read. `badged`: whether a member has
 *  its badge on the page (rows of rendered members without one say so). */
export function memberRows(view: InputViewMembers | undefined, codes: ReadonlyMap<string, InputMemberCode>, fallback?: readonly InputMemberCode[], onPage?: (rid: string) => MemberOnPage): MemberRowFacts[] {
  const fromPage = orderedMembers(view);
  if (fromPage.length) {
    return fromPage.map((m: InputMemberFact) => {
      const c = codes.get(m.rid);
      return {
        rid: m.rid,
        type: c?.type || typeForKind(m.kind),
        name: c?.name || m.label || c?.businessId || typeLabel(c?.type || typeForKind(m.kind) || 'Input'),
        hasCode: !!c?.main,
        hidden: !m.rendered,
        nested: !!m.parentRid,
        ...(onPage && m.rendered && m.kind !== 'buttonGroup' ? placeFacts(onPage(m.rid)) : {}),
      };
    });
  }
  return (fallback ?? []).map(c => ({
    rid: c.rid, type: c.type, name: c.name || c.businessId || typeLabel(c.type), hasCode: !!c.main, hidden: false, nested: !!c.parent,
  }));
}

function placeFacts(where: MemberOnPage): Pick<MemberRowFacts, 'unbadged' | 'empty'> {
  return where === 'none' ? { unbadged: true } : where === 'empty' ? { empty: true } : {};
}

/** A name with break chances after its underscores and dots, so a long
 *  ID-like name wraps at a word, not inside one. */
function breakable(name: string): Array<string | HTMLElement> {
  const out: Array<string | HTMLElement> = [];
  for (const part of name.split(/(?<=[_.])/)) { if (out.length) out.push(document.createElement('wbr')); out.push(part); }
  return out;
}

export interface MemberListActions {
  /** The member's code in the editor (rows of members with code). */
  openCode: (row: MemberRowFacts) => void;
  /** The member in the object window. */
  openWindow: (row: MemberRowFacts) => void;
}

/** The member list of an input view's card. Each row offers both ways in,
 *  one click each: its code (when it has code) and the object window. A
 *  click on the row itself opens the code, else the object window. */
export function buildMemberList(rows: readonly MemberRowFacts[], loading: boolean, actions: MemberListActions): HTMLElement {
  const box = h('div', { class: 'crev-mlist', role: 'group', 'aria-label': 'Input set members' });
  box.append(h('div', { class: 'crev-mlist-hd' }, rows.length ? `Input set · ${rows.length} ${rows.length === 1 ? 'member' : 'members'}` : loading ? 'Input set · reading…' : 'Input set · no members'));
  const act = (cls: string, title: string, icon: string, run: () => void) => {
    const b = h('button', {
      class: `crev-mlist-act ${cls}`, type: 'button', title, 'aria-label': title,
      onClick: (e: Event) => { e.preventDefault(); e.stopPropagation(); run(); },
    }, svg(icon));
    b.tabIndex = -1;
    return b;
  };
  for (const row of rows.slice(0, MEMBER_LIST_MAX)) {
    const main = h('button', {
      class: 'crev-mlist-main',
      type: 'button',
      title: row.unbadged ? `${row.name}: no badge on the page (Companion cannot tell which element it is)` : row.empty ? `${row.name}: on the page, but empty now` : row.name,
      onClick: (e: Event) => { e.preventDefault(); e.stopPropagation(); (row.hasCode ? actions.openCode : actions.openWindow)(row); },
    },
    h('span', { class: 'crev-mlist-glyph' }, svg(typeIcon(row.type))),
    h('span', { class: 'crev-mlist-nm' }, ...breakable(row.name)),
    row.hidden ? h('span', { class: 'crev-mlist-tag' }, 'hidden') : null,
    row.empty ? h('span', { class: 'crev-mlist-tag' }, 'empty') : null,
    row.unbadged ? h('span', { class: 'crev-mlist-tag' }, 'no badge') : null,
    );
    (main.querySelector('.crev-mlist-glyph') as HTMLElement).style.background = getTypeColor(row.type);
    main.tabIndex = -1;
    const item = h('div', { class: `crev-mlist-row${row.nested ? ' crev-mlist-row--nested' : ''}${row.hidden ? ' crev-mlist-row--hidden' : ''}` },
      main,
      row.hasCode
        ? act('crev-mlist-code', `Open the code of ${row.name}`, ICON_CODE, () => actions.openCode(row))
        : h('span', { class: 'crev-mlist-act crev-mlist-act--none', 'aria-hidden': 'true' }),
      act('crev-mlist-win', `Open ${row.name} in the object window`, ICON_ARROWS_OUT_SIMPLE, () => actions.openWindow(row)),
    );
    box.append(item);
  }
  if (rows.length > MEMBER_LIST_MAX) box.append(h('div', { class: 'crev-mcard-note' }, `and ${rows.length - MEMBER_LIST_MAX} more in the object window`));
  return box;
}
