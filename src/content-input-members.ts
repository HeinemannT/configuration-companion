/**
 * Inspect: a badge on every rendered member of an input view (button, label,
 * input), one click from the page to its code.
 *
 *  - The join (lib/input-members.ts): the MAIN-world interceptor reads React's
 *    `inputRid` / `inputViewRid` props below each input view; the content
 *    script follows the reported path and checks the element. A member whose
 *    element is not certain gets no badge (the input view's card lists it).
 *  - The badge: the shared identity badge (content-overlays.ts) with the
 *    member label class. A click opens the member's main expression in the
 *    Extended Code editor on that property; a double click (or Alt+Enter)
 *    opens the object window, as on every badge. Modifier clicks copy as
 *    usual. Members with code carry a small code mark.
 *  - Inside a button the badge is part of the button's DOM: every pointer,
 *    mouse and key event on the badge is stopped at the badge, so BMP's
 *    button never sees it and never runs its script.
 *  - Code: READ_INPUT_MEMBERS (object read only, never Extended Code).
 */

import type { ContentState } from './content-state';
import type { AdditionalOverlayTarget } from './content-overlays';
import { pointAt, SINGLE_CLICK_DELAY } from './content-overlays';
import { markCurrent } from './content-current';
import { placeNewBadges, TEXT_END_CLASS } from './content-badge-layout';
import { copyIdentity } from './content-copy';
import { labelElementById, resolveInputMemberTargets, typeForKind, type InputViewMembers } from './lib/input-members';
import type { InputMemberCode } from './lib/input-member-code';
import { COPY_KIND_FOR_MODIFIER, getModifier } from './lib/namespace';
import { sendFireForget, sendRequest } from './lib/messaging';
import { openObject } from './lib/open-object';
import { extractUrlRids } from './lib/dom-scanner';
import { resolvePageContext } from './lib/page-context';
import type { PageContextHint } from './lib/editor-types';

/** The page's object (EC `this`) as this page resolves it, with what the
 *  page knows of it: sent with every member open, from the badge and from
 *  the input view's card alike, so the editor gets the same context. */
export function memberPageContext(s: ContentState): PageContextHint | undefined {
  const rid = resolvePageContext(extractUrlRids(), s.fiberPageContext).rid;
  if (!rid) return undefined;
  const known = s.enrichments.get(rid);
  return {
    rid,
    ...(known?.name ? { name: known.name } : {}),
    ...(known?.type ? { type: known.type } : {}),
    ...(known?.businessId ? { businessId: known.businessId } : {}),
  };
}

function openMemberCode(s: ContentState, rid: string, property: string): void {
  const pageContext = memberPageContext(s);
  sendFireForget({ type: 'OPEN_EDITOR', rid, property, ...(pageContext ? { pageContext } : {}) });
}
import { svg } from './lib/dom';
import { ICON_CODE } from './lib/icons';
import { isRidShaped } from './lib/rid-shape';
import type { InspectorMessage } from './lib/types';

export const MEMBER_LABEL_CLASS = 'crev-input-member-label';
const CODE_MARK_CLASS = 'crev-member-code';

/** Events stopped at a member badge. React 16 (BMP) listens on the document,
 *  so a badge event that does not bubble past the badge never reaches the
 *  button's press handling. */
export const SHIELDED_EVENTS = [
  'pointerdown', 'pointerup', 'pointerover', 'pointerout', 'pointercancel',
  'mousedown', 'mouseup', 'mouseover', 'mouseout', 'click', 'dblclick', 'auxclick', 'contextmenu',
  'keydown', 'keyup', 'keypress', 'touchstart', 'touchend', 'touchcancel',
] as const;

/** A member's object: input view element present and an `.edit-page-content`
 *  under it (BMP's input view container). Cheap gate before the MAIN-world walk. */
function pageHasInputViews(): boolean {
  return !!document.querySelector('[data-rid] .edit-page-content');
}

/** Refresh the member join (a synchronous round trip through the MAIN-world
 *  interceptor: its INPUT_MEMBERS reply lands in `receiveInputMembers`
 *  before this returns). */
export function refreshInputMembers(s: ContentState): void {
  if (!pageHasInputViews()) { s.inputMembers.clear(); return; }
  document.dispatchEvent(new CustomEvent('crev-content', { detail: { type: 'EXTRACT_INPUT_MEMBERS' } }));
}

export function receiveInputMembers(s: ContentState, views: readonly InputViewMembers[]): void {
  s.inputMembers = new Map(views.map(v => [v.viewRid, v]));
}

/** Badge targets for the members whose element is certain. */
/** Members whose element is on the page but shows nothing (a label whose
 *  text is empty now): no badge, and the input view's card says "empty". */
const emptyMembers = new Set<string>();

/** Whether a member is on the page but empty (as of the last badge pass). */
export function memberIsEmpty(rid: string): boolean {
  return emptyMembers.has(rid);
}

export function inputMemberOverlayTargets(s: ContentState, root: ParentNode = document): AdditionalOverlayTarget[] {
  emptyMembers.clear();
  return resolveInputMemberTargets([...s.inputMembers.values()], root)
    .map(t => {
      // A rich label's wrapper has no height (its text is pulled up into the
      // row above): the label's own element, named by its RID, carries the badge.
      if (t.kind !== 'label' || t.element.getBoundingClientRect().height > 0) return t;
      const own = labelElementById(t.element, t.rid, t.element.closest('[data-rid]') ?? t.element);
      return own ? { ...t, element: own } : t;
    })
    .filter(t => {
      if (t.element.getBoundingClientRect().height > 0) return true;
      emptyMembers.add(t.rid);
      return false;
    })
    .map(t => {
      // Only the two kinds measured to be these classes colour the badge before its read.
      const visualType = t.kind === 'button' || t.kind === 'label' ? typeForKind(t.kind) : undefined;
      return {
        element: t.element,
        rid: t.rid,
        labelClassName: MEMBER_LABEL_CLASS,
        ...(visualType ? { visualType } : {}),
        decorate: (label: HTMLElement) => {
          // A label's badge follows its text (content-badge-layout.ts), not the corner of its box.
          if (t.kind === 'label') label.classList.add(TEXT_END_CLASS);
          decorateMemberLabel(s, label, t.rid);
        },
      };
    });
}

/** Wire a member badge: event shield, click to code, hover card, code mark. */
export function decorateMemberLabel(s: ContentState, label: HTMLElement, rid: string): void {
  let pending: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => { if (pending) { clearTimeout(pending); pending = null; } };

  // Before the stub's own copy handler (capture on the badge runs first).
  label.addEventListener('click', (e) => {
    const onStub = (e.target as Element | null)?.closest?.('.crev-stub');
    if (!onStub) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.detail > 1) { cancel(); return; }
    const known = s.enrichments.get(rid);
    pointAt(rid, known);
    markCurrent(rid);
    cancel();
    const kind = COPY_KIND_FOR_MODIFIER[getModifier(e)];
    const main = s.memberCode.get(rid)?.main;
    if (kind !== 'id') { void copyIdentity({ rid, ...known }, kind, { loading: !known }); return; }
    const act = () => {
      pending = null;
      if (main) openMemberCode(s, rid, main.prop);
      else void copyIdentity({ rid, ...s.enrichments.get(rid) }, 'id', { loading: !s.enrichments.get(rid) });
    };
    // A keyboard activation (detail 0) acts at once; a click waits for a second one.
    if (e.detail === 0) act(); else pending = setTimeout(act, SINGLE_CLICK_DELAY);
  }, { capture: true });
  label.addEventListener('dblclick', cancel, { capture: true });

  // Nothing from the badge reaches the page (registered after the badge's own handlers).
  for (const type of SHIELDED_EVENTS) label.addEventListener(type, e => e.stopPropagation());

  label.addEventListener('mouseenter', () => { s.hoveredLabelEl = label; memberHover?.(s, label, rid); });
  label.addEventListener('mouseleave', () => { if (s.hoveredLabelEl === label) s.hoveredLabelEl = null; memberLeave?.(s); });

  applyCodeMark(label, s.memberCode.get(rid));
}

/** Hover wiring, set by content.ts (keeps this module free of the tooltip's imports). */
let memberHover: ((s: ContentState, label: HTMLElement, rid: string) => void) | null = null;
let memberLeave: ((s: ContentState) => void) | null = null;
export function setMemberHover(enter: typeof memberHover, leave: typeof memberLeave): void {
  memberHover = enter;
  memberLeave = leave;
}

/** Whether the mark was added or removed (the tile's width changed). */
function applyCodeMark(label: HTMLElement, code: InputMemberCode | undefined): boolean {
  const stub = label.querySelector('.crev-stub');
  if (!stub) return false;
  const mark = stub.querySelector(`.${CODE_MARK_CLASS}`);
  if (code?.main && !mark) {
    const m = document.createElement('span');
    m.className = CODE_MARK_CLASS;
    m.setAttribute('aria-hidden', 'true');
    m.appendChild(svg(ICON_CODE));
    stub.appendChild(m);
    stub.setAttribute('aria-description', 'Click opens its code; double-click opens the object window.');
    return true;
  }
  if (!code?.main && mark) { mark.remove(); return true; }
  return false;
}

/** Every member badge on the page shows the code mark it should. A mark
 *  changes its tile's width, so the badges are placed again (before the next
 *  paint): a tile that grew must not cover a neighbour. */
export function updateCodeMarks(s: ContentState): void {
  let changed = false;
  for (const label of document.querySelectorAll<HTMLElement>(`.${MEMBER_LABEL_CLASS}[data-crev-label]`)) {
    if (applyCodeMark(label, s.memberCode.get(label.dataset.crevLabel ?? ''))) changed = true;
  }
  if (changed) placeNewBadges(true);
}

let retryAt = 0;
let onCodes: ((rids: string[]) => void) | null = null;
/** Called with the members whose code just arrived (content.ts re-draws). */
export function onMemberCode(fn: typeof onCodes): void { onCodes = fn; }

/** Ask once per page for the code of every member the page shows (and of
 *  the hidden ones: the card lists them). One request per 100 members. */
export async function ensureMemberCode(s: ContentState): Promise<void> {
  if (!s.inspectActive || Date.now() < retryAt) return;
  // Per input view: the worker reads only the RIDs it confirms as members of
  // the view named with them.
  const chunks: Array<{ view: string; rids: string[] }> = [];
  const seen = new Set<string>();
  for (const v of s.inputMembers.values()) {
    const want = v.members.map(m => m.rid).filter(r => !s.memberCodeAsked.has(r) && isRidShaped(r) && !seen.has(r));
    for (const r of want) seen.add(r);
    for (let i = 0; i < want.length; i += 100) chunks.push({ view: v.viewRid, rids: want.slice(i, i + 100) });
  }
  // Each chunk is marked asked when it is sent: a failed chunk leaves itself
  // and the chunks after it to the next call, never pending for good.
  for (const { view, rids } of chunks) {
    for (const r of rids) s.memberCodeAsked.add(r);
    const answer = await sendRequest<Extract<InspectorMessage, { type: 'INPUT_MEMBERS_DATA' }>>({ type: 'READ_INPUT_MEMBERS', rid: view, rids }).catch(() => null);
    if (answer?.type !== 'INPUT_MEMBERS_DATA' || !answer.ok) {
      for (const r of rids) s.memberCodeAsked.delete(r);
      retryAt = Date.now() + 5_000;
      return;
    }
    for (const m of answer.members) s.memberCode.set(m.rid, m);
    // Answered without an object (not read, or not confirmed as a member of
    // the view): known, with no code to show.
    for (const r of rids) if (!s.memberCode.has(r)) s.memberCodeNone.add(r);
    updateCodeMarks(s);
    onCodes?.(rids);
  }
}

/** Whether a member's code is still being read (its card waits for it). */
export function memberCodeLoading(s: ContentState, rid: string): boolean {
  return !s.memberCode.has(rid) && s.memberCodeAsked.has(rid) && !s.memberCodeNone.has(rid);
}

/** Members of an input view the page could not join (no React data): read
 *  through the input set's structure, once per view. */
const listed = new Map<string, InputMemberCode[] | 'loading' | 'failed'>();
export function listedMembers(viewRid: string): InputMemberCode[] | 'loading' | 'failed' | undefined {
  return listed.get(viewRid);
}
export async function listMembersOf(s: ContentState, viewRid: string): Promise<void> {
  if (listed.has(viewRid)) return;
  listed.set(viewRid, 'loading');
  const answer = await sendRequest<Extract<InspectorMessage, { type: 'INPUT_MEMBERS_DATA' }>>({ type: 'READ_INPUT_MEMBERS', rid: viewRid }).catch(() => null);
  if (answer?.type !== 'INPUT_MEMBERS_DATA' || !answer.ok) { listed.set(viewRid, 'failed'); return; }
  listed.set(viewRid, answer.members);
  for (const m of answer.members) s.memberCode.set(m.rid, m);
  onCodes?.(answer.members.map(m => m.rid));
}

/** Forget the per-page lists (page left, inspect off, server switched). */
export function resetMemberLists(): void {
  listed.clear();
  retryAt = 0;
}

/** Open a member from a card row: its main code, or the object window. */
export function openMember(s: ContentState, rid: string): void {
  const main = s.memberCode.get(rid)?.main;
  if (main) openMemberCode(s, rid, main.prop);
  else openMemberWindow(s, rid);
}

/** Open a member in the object window, with what the page knows of it. */
export function openMemberWindow(s: ContentState, rid: string): void {
  const code = s.memberCode.get(rid);
  openObject(rid, s.enrichments.get(rid) ?? (code ? { name: code.name, type: code.type, businessId: code.businessId } : undefined));
}
