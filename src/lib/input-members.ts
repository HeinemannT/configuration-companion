/**
 * The members of a rendered input view (buttons, labels, inputs of its input
 * set), joined to their objects.
 *
 * BMP puts no RID on these elements. React does: every member is rendered by
 * a component whose props carry `inputRid` (the member's RID) and
 * `inputViewRid` (the input view it belongs to) — `InputComponent` for a
 * member of the set, `GroupedButtonInput` for a button inside a button group.
 * Measured on BMP 5.6.20 (Steadfast DEV, 2026-12-17): every member of 18
 * input views had exactly one such outermost component; a member hidden by
 * its show expression keeps the component but renders no element.
 *
 * Two halves:
 *  - `extractInputMembers` runs in the page's MAIN world (interceptor.ts):
 *    it walks the fibers below each input view's element and reports, per
 *    member, its RID, kind, caption and the child-index path to the one
 *    element it renders.
 *  - `resolveInputMemberTargets` runs in the content script: it follows each
 *    path and checks the element before a badge goes on it. Any doubt (no
 *    single root, a path that ends elsewhere, an element claimed twice, a
 *    label whose own test id names another RID) means no badge for that
 *    member; it stays reachable from the input view's card.
 *
 * Reads only. Nothing here touches BMP's DOM.
 */

import { isRidShaped } from './rid-shape';

export interface InputMemberFact {
  rid: string;
  /** The member it is nested in (a button group), when nested. */
  parentRid?: string;
  /** BMP's member kind as rendered: `label`, `text`, `date`, `rid`,
   *  `number`, `boolean`, `button`, `buttonGroup`, … */
  kind: string;
  /** The caption BMP shows (button text, field label). */
  label?: string;
  /** False: BMP renders nothing for it (hidden by its show expression). */
  rendered: boolean;
  /** Child-index path from the input view's element to the member's one
   *  element. Absent when it renders nothing, or more than one element, or
   *  outside the view (unsure: no badge). */
  path?: number[];
  /** Tag name of that element, checked again when the path is followed. */
  tag?: string;
}

export interface InputViewMembers {
  viewRid: string;
  members: InputMemberFact[];
}

interface FiberLike {
  memoizedProps?: Record<string, unknown> | null;
  pendingProps?: Record<string, unknown> | null;
  stateNode?: unknown;
  return?: FiberLike | null;
  child?: FiberLike | null;
  sibling?: FiberLike | null;
}

/** Bounds: work stays small whatever the page holds. */
export const MAX_VIEWS = 40;
export const MAX_MEMBERS = 100;
const MAX_FIBERS_PER_VIEW = 2_500;
const MAX_UP = 30;
const MAX_PATH = 24;
const MAX_LABEL = 120;

function fiberOf(element: Element): FiberLike | undefined {
  const key = Object.keys(element).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
  return key ? (element as unknown as Record<string, FiberLike>)[key] : undefined;
}

function propsOf(f: FiberLike): Record<string, unknown> | undefined {
  return (f.memoizedProps ?? f.pendingProps) ?? undefined;
}

/** The element is the root of an input view widget (its widget fiber says
 *  so, for this very RID). */
function isInputViewElement(element: Element, rid: string): boolean {
  let f = fiberOf(element);
  for (let d = 0; f && d < MAX_UP; d++, f = f.return ?? undefined) {
    const p = propsOf(f);
    const o = p?.object as Record<string, unknown> | undefined;
    if (p && typeof p.widgetType === 'string' && o?.rid === rid) return p.widgetType === 'InputView';
  }
  return false;
}

/** BMP's member kind from the component props. A grouped button carries its
 *  button type (`EXPRESSION`, `ACTION`, …) in `type`. */
export function memberKind(p: Record<string, unknown>): string {
  const t = typeof p.type === 'string' ? p.type : '';
  if (typeof p.buttonType === 'string' || /^[A-Z][A-Z_]*$/.test(t)) return 'button';
  return t.slice(0, 40);
}

/** The DOM elements a component renders at its top (it may render none). */
function domRoots(f: FiberLike, cap = 4): Element[] {
  const out: Element[] = [];
  const stack: Array<FiberLike | null | undefined> = [f.child];
  let steps = 0;
  while (stack.length && out.length < cap && steps++ < 400) {
    const c = stack.pop();
    if (!c) continue;
    stack.push(c.sibling);
    if (c.stateNode instanceof Element) out.push(c.stateNode);
    else stack.push(c.child);
  }
  return out;
}

function pathTo(element: Element, view: Element): number[] | undefined {
  const path: number[] = [];
  for (let e: Element | null = element; e && e !== view; e = e.parentElement) {
    const parent: Element | null = e.parentElement;
    if (!parent || path.length >= MAX_PATH) return undefined;
    path.unshift(Array.prototype.indexOf.call(parent.children, e) as number);
  }
  return element === view || !view.contains(element) ? undefined : path;
}

function membersBelow(view: Element, viewRid: string): InputMemberFact[] {
  const start = fiberOf(view);
  if (!start) return [];
  const members: InputMemberFact[] = [];
  const seen = new Set<string>();
  const stack: Array<[FiberLike | null | undefined, string | undefined]> = [[start.child, undefined]];
  let visited = 0;
  while (stack.length && visited < MAX_FIBERS_PER_VIEW && members.length < MAX_MEMBERS) {
    const [f, parent] = stack.pop()!;
    if (!f) continue;
    visited++;
    stack.push([f.sibling, parent]);
    const p = propsOf(f);
    const rid = p?.inputRid;
    if (p && isRidShaped(rid) && rid !== parent) {
      if (p.inputViewRid === viewRid && !seen.has(rid)) {
        seen.add(rid);
        const roots = domRoots(f);
        const path = roots.length === 1 ? pathTo(roots[0], view) : undefined;
        const label = typeof p.displayName === 'string' ? p.displayName : typeof p.label === 'string' ? p.label : undefined;
        members.push({
          rid,
          ...(parent ? { parentRid: parent } : {}),
          kind: memberKind(p),
          ...(label ? { label: label.slice(0, MAX_LABEL) } : {}),
          rendered: roots.length > 0,
          ...(path ? { path, tag: roots[0].tagName } : {}),
        });
        stack.push([f.child, rid]);
        continue;
      }
    }
    stack.push([f.child, parent]);
  }
  return members;
}

/** MAIN world: the members of every rendered input view in `root`. */
export function extractInputMembers(root: ParentNode = document): InputViewMembers[] {
  const out: InputViewMembers[] = [];
  for (const element of root.querySelectorAll('[data-rid]')) {
    if (out.length >= MAX_VIEWS) break;
    const rid = element.getAttribute('data-rid');
    if (!isRidShaped(rid) || !isInputViewElement(element, rid)) continue;
    if (out.some(v => v.viewRid === rid)) continue;
    out.push({ viewRid: rid, members: membersBelow(element, rid) });
  }
  return out;
}

/** BMP class a member kind stands for, when the kind says it plainly. Used
 *  only until the object's own type is known. */
const KIND_TYPE: Readonly<Record<string, string>> = {
  label: 'Label', text: 'TextInput', date: 'DateInput', number: 'NumberInput', boolean: 'BooleanInput',
  rid: 'ReferenceInput', reference: 'ReferenceInput', list: 'ListInput', choice: 'ChoiceInput',
  button: 'ButtonInput', buttonGroup: 'ButtonGroup',
};

export function typeForKind(kind: string): string | undefined {
  return KIND_TYPE[kind];
}

// ── content script side ─────────────────────────────────────────────

export interface InputMemberTarget {
  element: HTMLElement;
  rid: string;
  viewRid: string;
  kind: string;
}

const LABEL_TEST_ID = /^label-input-.*?-(-?\d{1,20})$/;

function follow(view: Element, path: readonly number[]): Element | null {
  let e: Element | null = view;
  for (const i of path) {
    e = e?.children[i] ?? null;
    if (!e) return null;
  }
  return e;
}

/** A label states its own RID in its test id: it must be this member's. */
function labelIdAgrees(element: Element, rid: string): boolean {
  const own = element.matches('[data-testid^="label-input-"]') ? element : element.querySelector('[data-testid^="label-input-"]');
  if (!own) return true;
  const m = LABEL_TEST_ID.exec(own.getAttribute('data-testid') ?? '');
  return !m || m[1] === rid;
}

/** A button states its caption in its test id: it must be this member's. */
function buttonIdAgrees(element: Element, label: string | undefined): boolean {
  const id = element.getAttribute('data-testid') ?? '';
  if (!label || !id.startsWith('button-input_')) return true;
  return id.slice('button-input_'.length) === label;
}

/** A label's own element, found by the RID its test id ends with
 *  (`label-input-rich-<rid>`, `label-input-multiline-<rid>`): exactly one
 *  inside `within`, in the same widget, else null. BMP renders a rich label
 *  in a wrapper of no height and pulls the text up into the row above it, so
 *  the wrapper the fiber names has no box to badge; this element has. */
export function labelElementById(within: Element, rid: string, widget: Element = within): HTMLElement | null {
  const hits = [...within.querySelectorAll<HTMLElement>('[data-testid^="label-input-"]')]
    .filter(e => LABEL_TEST_ID.exec(e.getAttribute('data-testid') ?? '')?.[1] === rid);
  const own = hits.length === 1 ? hits[0] : null;
  return own && own.closest('[data-rid]') === widget ? own : null;
}

/** A button found by the caption in its test id: exactly one inside the
 *  view, in the same widget, else null. */
function buttonByCaption(view: Element, label: string | undefined): HTMLElement | null {
  if (!label) return null;
  const hits = [...view.querySelectorAll<HTMLElement>('button[data-testid^="button-input_"]')]
    .filter(b => b.getAttribute('data-testid') === `button-input_${label}`);
  return hits.length === 1 && hits[0].closest('[data-rid]') === view ? hits[0] : null;
}

/** The element a member's path names, when it is the member's for sure. */
function elementAtPath(host: Element, m: InputMemberFact): HTMLElement | null {
  if (!m.path?.length || !m.tag) return null;
  const element = follow(host, m.path);
  if (!(element instanceof HTMLElement) || element.tagName !== m.tag) return null;
  if (element.closest('[data-rid]') !== host) return null;
  if (!labelIdAgrees(element, m.rid)) return null;
  if (element.tagName === 'BUTTON' && !buttonIdAgrees(element, m.label)) return null;
  return element;
}

/** Content script: the elements that may carry a member badge. A member is
 *  left out whenever its element is not certain. Button groups are left out
 *  too: their buttons carry the badges (the group is listed in the card).
 *
 *  A member whose path gives no element (it rendered more than one, or the
 *  page moved since the walk) is still found when BMP names it on the
 *  element itself: a label by the RID in its test id, a button by its
 *  caption when no other button of the view has that caption. */
export function resolveInputMemberTargets(views: readonly InputViewMembers[], root: ParentNode = document): InputMemberTarget[] {
  const found: InputMemberTarget[] = [];
  const claimed = new Map<Element, number>();
  for (const view of views) {
    const hosts = root.querySelectorAll(`[data-rid="${CSS.escape(view.viewRid)}"]`);
    if (hosts.length !== 1) continue;
    const host = hosts[0];
    for (const m of view.members) {
      if (!m.rendered || m.kind === 'buttonGroup') continue;
      const element = elementAtPath(host, m)
        ?? (m.kind === 'label' ? labelElementById(host, m.rid) : null)
        ?? (m.kind === 'button' ? buttonByCaption(host, m.label) : null);
      if (!element) continue;
      claimed.set(element, (claimed.get(element) ?? 0) + 1);
      found.push({ element, rid: m.rid, viewRid: view.viewRid, kind: m.kind });
    }
  }
  // An element two members point at belongs to neither for sure.
  return found.filter(t => claimed.get(t.element) === 1);
}

/** Members of one view as the card lists them: top level first, a group's
 *  buttons right after their group. */
export function orderedMembers(view: InputViewMembers | undefined): InputMemberFact[] {
  if (!view) return [];
  const top = view.members.filter(m => !m.parentRid || !view.members.some(p => p.rid === m.parentRid));
  const out: InputMemberFact[] = [];
  for (const m of top) {
    out.push(m);
    out.push(...view.members.filter(c => c.parentRid === m.rid));
  }
  return out;
}
