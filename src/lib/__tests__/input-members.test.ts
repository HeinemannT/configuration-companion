// @vitest-environment happy-dom
/**
 * Input view members joined to their elements through React (lib/input-members.ts).
 * The fixtures copy what BMP 5.6.20 renders on Steadfast DEV (measured 2026-12-17):
 *  - control execution ?rid=6927744009323405098, Work tab, input view
 *    7683898943578204097 "Submit and review": a text input, a hidden button,
 *    "Accept record", and the disabled "Return for correction";
 *  - assessment ?rid=6988829436718576270, input view 3299232058979374341 with a
 *    rich label and the button group 9109933180828661152 (one rendered grouped
 *    button, one hidden).
 * React 16: the fiber sits under `__reactInternalInstance$…`; inner components
 * repeat a member's `inputRid` (without `inputViewRid`), only the outermost counts.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { extractInputMembers, orderedMembers, resolveInputMemberTargets, type InputViewMembers } from '../input-members';
import { MAX_REPORTED_MEMBERS, parseInterceptorMessage } from '../validate-inbound';

interface F {
  memoizedProps?: Record<string, unknown>;
  stateNode?: unknown;
  return?: F | null;
  child?: F | null;
  sibling?: F | null;
}

/** A fiber with children linked the way React links them. */
function f(props: Record<string, unknown> | undefined, stateNode?: Element | null, kids: F[] = []): F {
  const fiber: F = { memoizedProps: props, stateNode: stateNode ?? null, child: kids[0] ?? null };
  kids.forEach((k, i) => { k.return = fiber; k.sibling = kids[i + 1] ?? null; });
  return fiber;
}

function attach(element: Element, fiber: F, key = '__reactInternalInstance$m'): void {
  Object.defineProperty(element, key, { configurable: true, enumerable: true, value: fiber });
}

const VIEW = '7683898943578204097';
const TEXT = '1138941640949121023';
const HIDDEN_BTN = '7043540151081904543';
const ACCEPT = '412538788597869143';
const RETURN = '237475262017440115';

/** "Submit and review": view > wrapper > container (role=group) > members. */
function submitAndReview(): HTMLElement {
  document.body.innerHTML = `
    <section id="view" data-rid="${VIEW}">
      <div class="InputView__Wrapper">
        <div class="InputView__Container edit-page-content" role="group">
          <div class="property-editor"><label>Decision reason</label><textarea></textarea></div>
          <button data-testid="button-input_Accept record">Accept record</button>
          <button data-testid="button-input_Return for correction" disabled>Return for correction</button>
        </div>
      </div>
    </section>`;
  const view = document.getElementById('view')!;
  const wrapper = view.children[0];
  const container = wrapper.children[0];
  const [editor, accept, ret] = [...container.children];
  const member = (rid: string, extra: Record<string, unknown>, host: Element | null) =>
    f({ inputRid: rid, inputViewRid: VIEW, ...extra }, null, [
      // BMP's inner components repeat the rid, without the view.
      f({ inputRid: rid, displayName: extra.displayName }, null, host ? [f({ className: 'x' }, host)] : []),
    ]);
  const viewFiber = f({ widgetType: 'InputView', object: { rid: VIEW, type: 'InputView' } }, view, [
    f({}, wrapper, [
      f({}, container, [
        member(TEXT, { type: 'text', displayName: 'Decision reason', textType: 'multiline' }, editor),
        member(HIDDEN_BTN, { type: 'button', buttonType: 'EXPRESSION', displayName: 'Submit performance' }, null),
        member(ACCEPT, { type: 'button', buttonType: 'EXPRESSION', displayName: 'Accept record' }, accept),
        member(RETURN, { type: 'button', buttonType: 'EXPRESSION', displayName: 'Return for correction' }, ret),
      ]),
    ]),
  ]);
  // The element's own fiber is its host fiber; the widget component is its parent.
  const host = f({ 'data-rid': VIEW }, view);
  host.return = viewFiber;
  host.child = viewFiber.child;
  attach(view, host);
  return view;
}

describe('extractInputMembers (MAIN world)', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('reads each member once, outermost component, with its one element', () => {
    submitAndReview();
    const [view] = extractInputMembers();
    expect(view.viewRid).toBe(VIEW);
    expect(view.members).toEqual([
      { rid: TEXT, kind: 'text', label: 'Decision reason', rendered: true, path: [0, 0, 0], tag: 'DIV' },
      { rid: HIDDEN_BTN, kind: 'button', label: 'Submit performance', rendered: false },
      { rid: ACCEPT, kind: 'button', label: 'Accept record', rendered: true, path: [0, 0, 1], tag: 'BUTTON' },
      { rid: RETURN, kind: 'button', label: 'Return for correction', rendered: true, path: [0, 0, 2], tag: 'BUTTON' },
    ]);
  });

  it('ignores an element whose widget is not an input view, and members of another view', () => {
    document.body.innerHTML = '<div id="b" data-rid="5555555555555555555"><button>Go</button></div>';
    const el = document.getElementById('b')!;
    const fiber = f({ widgetType: 'actionButton', object: { rid: '5555555555555555555' } }, el, [
      f({ inputRid: ACCEPT, inputViewRid: VIEW, type: 'button' }, null, [f({}, el.children[0])]),
    ]);
    attach(el, fiber, '__reactFiber$m');
    expect(extractInputMembers()).toEqual([]);

    // An input view whose components name another view: none of them is its member.
    document.body.innerHTML = `<div id="v" data-rid="${VIEW}"><button>Go</button></div>`;
    const v = document.getElementById('v')!;
    attach(v, f({ widgetType: 'InputView', object: { rid: VIEW } }, v, [
      f({ inputRid: ACCEPT, inputViewRid: '1014207573692786712', type: 'button' }, null, [f({}, v.children[0])]),
    ]));
    expect(extractInputMembers()).toEqual([{ viewRid: VIEW, members: [] }]);
  });

  it('reports no path when a member renders more than one element (no badge then)', () => {
    document.body.innerHTML = `<div id="v" data-rid="${VIEW}"><span>a</span><span>b</span></div>`;
    const v = document.getElementById('v')!;
    attach(v, f({ widgetType: 'InputView', object: { rid: VIEW } }, v, [
      f({ inputRid: TEXT, inputViewRid: VIEW, type: 'label' }, null, [f({}, v.children[0]), f({}, v.children[1])]),
    ]));
    expect(extractInputMembers()[0].members).toEqual([{ rid: TEXT, kind: 'label', rendered: true }]);
  });

  it('nests the buttons of a button group under the group', () => {
    const GROUP = '9109933180828661152';
    const SHOWN = '5740010739887507614';
    const HIDDEN = '7939457073424803488';
    const V2 = '3299232058979374341';
    document.body.innerHTML = `
      <div id="v" data-rid="${V2}"><div><div class="edit-page-content">
        <div><div data-testid="label-input-rich-76656367186302021">Intro</div></div>
        <div class="ButtonGroupRow"><button>Submit assessment</button></div>
      </div></div></div>`;
    const v = document.getElementById('v')!;
    const content = v.querySelector('.edit-page-content')!;
    const [labelRoot, groupRow] = [...content.children];
    attach(v, f({ widgetType: 'InputView', object: { rid: V2 } }, v, [f({}, v.children[0], [f({}, content, [
      f({ inputRid: '76656367186302021', inputViewRid: V2, type: 'label' }, null, [f({}, labelRoot)]),
      f({ inputRid: GROUP, inputViewRid: V2, type: 'buttonGroup', displayName: 'Submit and review' }, null, [
        f({}, groupRow, [
          f({ inputRid: SHOWN, inputViewRid: V2, type: 'EXPRESSION' }, null, [f({}, groupRow.children[0])]),
          f({ inputRid: HIDDEN, inputViewRid: V2, type: 'EXPRESSION' }, null, []),
        ]),
      ]),
    ])])]));
    const [view] = extractInputMembers();
    expect(view.members.map(m => [m.rid, m.kind, m.parentRid ?? null, m.rendered, m.path ?? null])).toEqual([
      ['76656367186302021', 'label', null, true, [0, 0, 0]],
      [GROUP, 'buttonGroup', null, true, [0, 0, 1]],
      [SHOWN, 'button', GROUP, true, [0, 0, 1, 0]],
      [HIDDEN, 'button', GROUP, false, null],
    ]);
    // The group gets no badge; its rendered button and the label do.
    expect(resolveInputMemberTargets([view]).map(t => [t.rid, t.element.tagName])).toEqual([
      ['76656367186302021', 'DIV'],
      [SHOWN, 'BUTTON'],
    ]);
    expect(orderedMembers(view).map(m => m.rid)).toEqual(['76656367186302021', GROUP, SHOWN, HIDDEN]);
  });
});

describe('resolveInputMemberTargets (content script): no badge when unsure', () => {
  let facts: InputViewMembers;
  beforeEach(() => {
    submitAndReview();
    facts = extractInputMembers()[0];
  });

  it('badges the text input and both rendered buttons, the disabled one too', () => {
    expect(resolveInputMemberTargets([facts]).map(t => [t.rid, t.element.tagName, t.kind])).toEqual([
      [TEXT, 'DIV', 'text'],
      [ACCEPT, 'BUTTON', 'button'],
      [RETURN, 'BUTTON', 'button'],
    ]);
  });

  it('a path that now ends at another kind of element is not followed; the button\'s own caption finds it', () => {
    const changed = { ...facts, members: facts.members.map(m => m.rid === ACCEPT ? { ...m, tag: 'DIV' } : m) };
    expect(resolveInputMemberTargets([changed]).map(t => [t.rid, t.element.textContent])).toEqual([[TEXT, 'Decision reason'], [ACCEPT, 'Accept record'], [RETURN, 'Return for correction']]);
    // No button with that caption in the view: no badge.
    document.querySelector('[data-testid="button-input_Accept record"]')!.setAttribute('data-testid', 'button-input_Other');
    expect(resolveInputMemberTargets([changed]).map(t => t.rid)).toEqual([TEXT, RETURN]);
  });

  it('drops a button whose caption is not the member\'s, and the one it would then share an element with', () => {
    const swapped = { ...facts, members: facts.members.map(m => m.rid === ACCEPT ? { ...m, label: 'Return for correction' } : m) };
    expect(resolveInputMemberTargets([swapped]).map(t => t.rid)).toEqual([TEXT]);
  });

  it('drops both members when two point at one element', () => {
    const twice = { ...facts, members: facts.members.map(m => m.rid === RETURN ? { ...m, path: [0, 0, 1], label: 'Accept record' } : m) };
    expect(resolveInputMemberTargets([twice]).map(t => t.rid)).toEqual([TEXT]);
  });

  it('drops everything when the view is on the page twice', () => {
    document.body.insertAdjacentHTML('beforeend', `<div data-rid="${VIEW}"></div>`);
    expect(resolveInputMemberTargets([facts])).toEqual([]);
  });

  it('drops a member whose element sits in another widget', () => {
    const editor = document.querySelector('.property-editor')!;
    editor.setAttribute('data-rid', '1111111111111111111');
    expect(resolveInputMemberTargets([facts]).map(t => t.rid)).toEqual([ACCEPT, RETURN]);
  });

  it('drops a label whose own test id names another RID', () => {
    document.body.innerHTML = `<div id="v" data-rid="${VIEW}"><div><div data-testid="label-input-rich-2557272869790985561">x</div></div></div>`;
    const view: InputViewMembers = { viewRid: VIEW, members: [
      { rid: '2855576362274067023', kind: 'label', rendered: true, path: [0], tag: 'DIV' },
    ] };
    expect(resolveInputMemberTargets([view])).toEqual([]);
    view.members[0].rid = '2557272869790985561';
    expect(resolveInputMemberTargets([view]).map(t => t.rid)).toEqual(['2557272869790985561']);
  });

  it('never badges a hidden member; without a path only a button (its caption) or a label (its test id) is found', () => {
    expect(resolveInputMemberTargets([facts]).some(t => t.rid === HIDDEN_BTN)).toBe(false);
    const noPath = { ...facts, members: facts.members.map(m => ({ ...m, path: undefined })) };
    expect(resolveInputMemberTargets([noPath]).map(t => t.rid)).toEqual([ACCEPT, RETURN]);
  });

  it('finds a label by its test id when the path does not lead to it (the rich label\'s zero-height wrapper, Assessment)', () => {
    const RICH = '1076978409767677585';
    document.body.innerHTML = `<div id="v" data-rid="${VIEW}"><div><div></div><div><div data-testid="label-input-rich-${RICH}">Missing: attestation</div></div></div></div>`;
    const view: InputViewMembers = { viewRid: VIEW, members: [{ rid: RICH, kind: 'label', rendered: true }] };
    expect(resolveInputMemberTargets([view]).map(t => [t.rid, t.element.textContent])).toEqual([[RICH, 'Missing: attestation']]);
    // In another widget it is not this view's.
    document.querySelector('[data-testid^="label-input-rich"]')!.parentElement!.setAttribute('data-rid', '1111111111111111111');
    expect(resolveInputMemberTargets([view])).toEqual([]);
  });
});

describe('INPUT_MEMBERS from the MAIN world is checked before use', () => {
  it('keeps well-formed facts and drops malformed members', () => {
    const msg = parseInterceptorMessage({
      type: 'INPUT_MEMBERS',
      views: [
        { viewRid: VIEW, members: [
          { rid: ACCEPT, kind: 'button', label: 'Accept record', rendered: true, path: [0, 0, 1], tag: 'BUTTON' },
          { rid: 'not-a-rid', kind: 'button', rendered: true },
          { rid: RETURN, kind: 'button', rendered: true, path: [0, -1], tag: 'BUTTON' },
          { rid: TEXT, kind: 'text', rendered: true, tag: '<img onerror>' },
        ] },
        { viewRid: '<script>', members: [] },
      ],
    });
    expect(msg?.type).toBe('INPUT_MEMBERS');
    const views = (msg as Extract<typeof msg, { type: 'INPUT_MEMBERS' }>).views;
    expect(views.map(v => v.viewRid)).toEqual([VIEW]);
    expect(views[0].members.find(m => m.rid === ACCEPT)).toEqual({ rid: ACCEPT, kind: 'button', label: 'Accept record', rendered: true, path: [0, 0, 1], tag: 'BUTTON' });
    expect(views[0].members.some(m => m.rid === 'not-a-rid')).toBe(false);
    // A bad path or tag never reaches the join.
    for (const m of views[0].members) {
      if (m.path) expect(m.path.every(i => i >= 0)).toBe(true);
      if (m.tag) expect(m.tag).toMatch(/^[A-Z][A-Z0-9-]*$/);
    }
  });

  it('keeps at most MAX_REPORTED_MEMBERS members over all views of one report', () => {
    const views = Array.from({ length: 40 }, (_, v) => ({
      viewRid: String(7000000000000000000n + BigInt(v)),
      members: Array.from({ length: 100 }, (_, i) => ({ rid: String(8000000000000000000n + BigInt(v * 100 + i)), kind: 'button', rendered: false })),
    }));
    const msg = parseInterceptorMessage({ type: 'INPUT_MEMBERS', views });
    const got = (msg as Extract<typeof msg, { type: 'INPUT_MEMBERS' }>).views;
    expect(got.reduce((n, v) => n + v.members.length, 0)).toBe(MAX_REPORTED_MEMBERS);
  });
});
