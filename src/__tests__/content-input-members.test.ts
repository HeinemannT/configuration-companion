// @vitest-environment happy-dom
/**
 * Member badges of an input view (content-input-members.ts): they land on the
 * joined element, leave with it, never let a click reach BMP's button, open
 * the member's code on a click, and their cards show the code.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentState } from '../content-state';
import { syncOverlays } from '../content-overlays';
import { decorateMemberLabel, inputMemberOverlayTargets, MEMBER_LABEL_CLASS, ensureMemberCode, memberCodeLoading, openMember, resetMemberLists } from '../content-input-members';
import { buildMemberCard, buildMemberList, memberRows } from '../content-member-card';
import { showTooltipForElement, wireObjectPopover } from '../content-tooltip';
import { TEXT_END_CLASS } from '../content-badge-layout';
import type { InputMemberCode } from '../lib/input-member-code';

const { sendToSW, sendFireForget, sendRequest } = vi.hoisted(() => ({
  sendToSW: vi.fn(),
  sendFireForget: vi.fn(),
  sendRequest: vi.fn(),
}));
vi.mock('../lib/content-port', () => ({ sendToSW }));
vi.mock('../lib/messaging', () => ({ sendFireForget, sendRequest }));
const { placeNewBadges } = vi.hoisted(() => ({ placeNewBadges: vi.fn() }));
vi.mock('../content-badge-layout', async orig => ({ ...(await orig<typeof import('../content-badge-layout')>()), placeNewBadges }));

const VIEW = '7683898943578204097';
const ACCEPT = '412538788597869143';
const RETURN = '237475262017440115';
const HIDDEN = '7043540151081904543';
const TEXT_EMPTY = '76656367186302021';

const ACCEPT_CODE: InputMemberCode = {
  rid: ACCEPT, type: 'ButtonInput', name: 'Accept record', businessId: 'btn_accept',
  main: { prop: 'expression', head: '_o.status := "accepted"\n_o.save()\nnotify(_o.owner)', lines: 14 },
  codeProps: ['expression', 'showExpression', 'enableExpression'],
};

function page(): { accept: HTMLButtonElement; ret: HTMLButtonElement } {
  document.body.innerHTML = `
    <section data-rid="${VIEW}"><div><div class="edit-page-content" role="group">
      <button id="accept" data-testid="button-input_Accept record">Accept record</button>
      <button id="ret" data-testid="button-input_Return for correction" disabled>Return for correction</button>
    </div></div></section>`;
  const accept = document.getElementById('accept') as HTMLButtonElement;
  const ret = document.getElementById('ret') as HTMLButtonElement;
  // happy-dom lays nothing out: give the buttons a height.
  for (const b of [accept, ret]) b.getBoundingClientRect = () => ({ top: 10, bottom: 46, left: 0, right: 120, width: 120, height: 36, x: 0, y: 10, toJSON() {} }) as DOMRect;
  return { accept, ret };
}

function joined(s: ContentState): void {
  s.inputMembers.set(VIEW, { viewRid: VIEW, members: [
    { rid: ACCEPT, kind: 'button', label: 'Accept record', rendered: true, path: [0, 0, 0], tag: 'BUTTON' },
    { rid: RETURN, kind: 'button', label: 'Return for correction', rendered: true, path: [0, 0, 1], tag: 'BUTTON' },
    { rid: HIDDEN, kind: 'button', label: 'Submit performance', rendered: false },
  ] });
}

describe('member badges on the page', () => {
  let s: ContentState;
  beforeEach(() => {
    vi.useFakeTimers();
    s = new ContentState();
    s.enrichMode = 'all';
    s.inspectActive = true;
    sendToSW.mockClear(); sendFireForget.mockClear(); sendRequest.mockReset();
    resetMemberLists();
  });
  afterEach(() => { s.resetAll(); vi.useRealTimers(); });

  it('puts one member badge on each rendered button, the disabled one too, none for the hidden one', () => {
    const { accept, ret } = page();
    joined(s);
    syncOverlays(s, inputMemberOverlayTargets(s));
    for (const b of [accept, ret]) {
      const labels = b.querySelectorAll(`:scope > .${MEMBER_LABEL_CLASS}`);
      expect(labels).toHaveLength(1);
    }
    expect(accept.querySelector('.crev-label')?.getAttribute('data-crev-label')).toBe(ACCEPT);
    expect(document.querySelectorAll('.crev-label[data-crev-label="' + HIDDEN + '"]')).toHaveLength(0);
    // The badge is positioned by the shared rule and inline: it never joins the caption's flow.
    expect(accept.textContent?.startsWith('Accept record')).toBe(true);
  });

  it('a rich label: the badge goes on its inner box, not on BMP\'s zero-height wrapper, and follows its text', () => {
    const RICH = '1076978409767677585';
    document.body.innerHTML = `
      <section data-rid="${VIEW}"><div><div id="wrap"><div id="inner" data-testid="label-input-rich-${RICH}">Missing: attestation, conclusion, evidence</div></div></div></section>`;
    const wrap = document.getElementById('wrap')!;
    const inner = document.getElementById('inner')!;
    wrap.getBoundingClientRect = () => ({ top: 10, bottom: 10, left: 0, right: 880, width: 880, height: 0, x: 0, y: 10, toJSON() {} }) as DOMRect;
    inner.getBoundingClientRect = () => ({ top: -14, bottom: 10, left: 0, right: 880, width: 880, height: 24, x: 0, y: -14, toJSON() {} }) as DOMRect;
    s.inputMembers.set(VIEW, { viewRid: VIEW, members: [{ rid: RICH, kind: 'label', rendered: true, path: [0, 0], tag: 'DIV' }] });
    // A label box narrower than the badge (a KPI card's): the badge is not
    // made compact for it; the layout pass decides its form after the text.
    Object.defineProperty(inner, 'clientWidth', { configurable: true, get: () => 40 });
    const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 170 });
    try { syncOverlays(s, inputMemberOverlayTargets(s)); } finally { if (offsetWidth) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offsetWidth); }
    const label = inner.querySelector(`:scope > .${MEMBER_LABEL_CLASS}`);
    expect(label?.classList.contains('crev-label--compact')).toBe(false);
    expect(label).not.toBeNull();
    expect(wrap.querySelector(`:scope > .${MEMBER_LABEL_CLASS}`)).toBeNull();
    expect(label!.classList.contains(TEXT_END_CLASS)).toBe(true);
    // Not hung on the label's far edge.
    expect(label!.classList.contains('crev-label--edge')).toBe(false);
  });

  it('removes a member badge once the join no longer names its element', () => {
    const { accept } = page();
    joined(s);
    syncOverlays(s, inputMemberOverlayTargets(s));
    expect(accept.querySelector(`.${MEMBER_LABEL_CLASS}`)).not.toBeNull();
    s.inputMembers.clear();
    syncOverlays(s, inputMemberOverlayTargets(s));
    expect(document.querySelectorAll(`.${MEMBER_LABEL_CLASS}`)).toHaveLength(0);
  });

  it('no badge when the page no longer matches the join', () => {
    const { accept } = page();
    accept.setAttribute('data-testid', 'button-input_Something else');
    joined(s);
    syncOverlays(s, inputMemberOverlayTargets(s));
    expect(accept.querySelector(`.${MEMBER_LABEL_CLASS}`)).toBeNull();
  });

  it('keeps every badge event from BMP\'s button and opens the member\'s code on a click', () => {
    const { accept } = page();
    joined(s);
    s.memberCode.set(ACCEPT, ACCEPT_CODE);
    syncOverlays(s, inputMemberOverlayTargets(s));
    const pressed = vi.fn();
    accept.addEventListener('click', pressed);
    document.addEventListener('click', pressed);
    document.addEventListener('mousedown', pressed);
    document.addEventListener('pointerdown', pressed);
    const stub = accept.querySelector<HTMLElement>(`.${MEMBER_LABEL_CLASS} .crev-stub`)!;
    expect(stub.querySelector('.crev-member-code')).not.toBeNull();

    stub.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    stub.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    stub.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(pressed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(250);
    expect(sendFireForget).toHaveBeenCalledWith({ type: 'OPEN_EDITOR', rid: ACCEPT, property: 'expression' });
  });

  it('the badge and the input view\'s card open a member with the same page context (EC this)', () => {
    const { accept } = page();
    joined(s);
    s.memberCode.set(ACCEPT, ACCEPT_CODE);
    s.fiberPageContext = { rid: '4400000000000000001' };
    s.enrichments.set('4400000000000000001', { name: 'Supplier assessment', type: 'Assessment', businessId: 'sa_1' } as never);
    syncOverlays(s, inputMemberOverlayTargets(s));
    const stub = accept.querySelector<HTMLElement>(`.${MEMBER_LABEL_CLASS} .crev-stub`)!;
    stub.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    vi.advanceTimersByTime(250);
    openMember(s, ACCEPT);
    const opens = sendFireForget.mock.calls.map(c => c[0] as Record<string, unknown>).filter(m => m.type === 'OPEN_EDITOR');
    expect(opens).toHaveLength(2);
    expect(opens[0]).toEqual(opens[1]);
    expect(opens[1].pageContext).toEqual({ rid: '4400000000000000001', name: 'Supplier assessment', type: 'Assessment', businessId: 'sa_1' });
  });

  it('a double click opens the object window, not the code', () => {
    const { accept } = page();
    joined(s);
    s.memberCode.set(ACCEPT, ACCEPT_CODE);
    syncOverlays(s, inputMemberOverlayTargets(s));
    const stub = accept.querySelector<HTMLElement>(`.${MEMBER_LABEL_CLASS} .crev-stub`)!;
    stub.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    stub.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    stub.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    vi.advanceTimersByTime(400);
    const sent = sendFireForget.mock.calls.map(c => (c[0] as { type: string }).type);
    expect(sent).not.toContain('OPEN_EDITOR');
    expect(sent).toContain('OPEN_OBJECT_VIEW');
  });

  it('asks for the members\' code once, by RID, through READ_INPUT_MEMBERS', async () => {
    page();
    joined(s);
    sendRequest.mockResolvedValue({ type: 'INPUT_MEMBERS_DATA', environment: 'e', ok: true, members: [ACCEPT_CODE] });
    await ensureMemberCode(s);
    await ensureMemberCode(s);
    expect(sendRequest).toHaveBeenCalledTimes(1);
    expect(sendRequest).toHaveBeenCalledWith({ type: 'READ_INPUT_MEMBERS', rid: VIEW, rids: [ACCEPT, RETURN, HIDDEN] });
    expect(s.memberCode.get(ACCEPT)?.main?.prop).toBe('expression');
  });

  it('places the badges again when a code mark widens a member tile', async () => {
    page();
    joined(s);
    syncOverlays(s, inputMemberOverlayTargets(s));
    placeNewBadges.mockClear();
    sendRequest.mockResolvedValue({ type: 'INPUT_MEMBERS_DATA', environment: 'e', ok: true, members: [ACCEPT_CODE] });
    await ensureMemberCode(s);
    expect(document.querySelector(`.${MEMBER_LABEL_CLASS}[data-crev-label="${ACCEPT}"] .crev-member-code`)).not.toBeNull();
    expect(placeNewBadges).toHaveBeenCalledWith(true);
  });

  it('a member answered without an object ends in a plain state, not "Reading the code…"', async () => {
    page();
    joined(s);
    sendRequest.mockResolvedValue({ type: 'INPUT_MEMBERS_DATA', environment: 'e', ok: true, members: [ACCEPT_CODE] });
    await ensureMemberCode(s);
    expect(memberCodeLoading(s, ACCEPT)).toBe(false);
    expect(memberCodeLoading(s, RETURN)).toBe(false);
    expect(s.memberCodeNone.has(RETURN)).toBe(true);
    expect(buildMemberCard({ rid: RETURN }, s.memberCode.get(RETURN), memberCodeLoading(s, RETURN), { onCopy: async () => true, onOpenFull: () => {} }).textContent).toContain('Code not read.');
    // Not asked again on the next call.
    await ensureMemberCode(s);
    expect(sendRequest).toHaveBeenCalledTimes(1);
  });

  it('a failed chunk leaves itself and the later chunks to be asked again', async () => {
    const many = Array.from({ length: 150 }, (_, i) => String(1000000000000000000n + BigInt(i)));
    s.inputMembers.set(VIEW, { viewRid: VIEW, members: many.map(rid => ({ rid, kind: 'button' as const, label: rid, rendered: false })) });
    sendRequest.mockResolvedValueOnce({ type: 'INPUT_MEMBERS_DATA', environment: 'e', ok: false, members: [] });
    await ensureMemberCode(s);
    expect(sendRequest).toHaveBeenCalledTimes(1);
    for (const rid of many) expect(memberCodeLoading(s, rid)).toBe(false);
    expect(s.memberCodeAsked.size).toBe(0);
    // After the retry pause both chunks are asked.
    vi.advanceTimersByTime(5_001);
    sendRequest.mockResolvedValue({ type: 'INPUT_MEMBERS_DATA', environment: 'e', ok: true, members: [] });
    await ensureMemberCode(s);
    expect(sendRequest).toHaveBeenCalledTimes(3);
    expect(s.memberCodeAsked.size).toBe(150);
  });

  it('a decorated label outside a page stays inert for the page', () => {
    const label = document.createElement('span');
    label.innerHTML = '<span class="crev-stub"></span>';
    document.body.appendChild(label);
    decorateMemberLabel(s, label, ACCEPT);
    const seen = vi.fn();
    document.addEventListener('keydown', seen);
    label.querySelector('.crev-stub')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(seen).not.toHaveBeenCalled();
  });
});

describe('member cards', () => {
  it('shows type, name, ID, the main expression\'s first lines and the further code properties', () => {
    const card = buildMemberCard({ rid: ACCEPT }, ACCEPT_CODE, false, { onCopy: async () => true, onOpenFull: () => {}, onOpenCode: () => {} });
    const text = card.textContent ?? '';
    expect(text).toContain('Accept record');
    expect(text).toContain('btn_accept');
    expect(card.querySelector('.crev-tt-ty')?.textContent).toMatch(/Button/);
    const code = card.querySelector('.ow-code')!;
    expect(code.querySelectorAll('.ow-ln')).toHaveLength(3);
    // Syntax colour spans from the shared renderer.
    expect(code.querySelector('[class^="s-"]')).not.toBeNull();
    expect(text).toContain('Expression · 14 lines · 2 more code properties');
    expect(text).toContain('11 more lines in the editor');
    expect(card.querySelector('[aria-label="Open in the Extended Code editor"]')).not.toBeNull();
  });

  it('says when there is no code, and offers no code button then', () => {
    const card = buildMemberCard({ rid: RETURN, name: 'Return for correction' }, { rid: RETURN, type: 'ButtonInput', name: 'Return for correction', businessId: 'btn_ret', codeProps: [] }, false, { onCopy: async () => true, onOpenFull: () => {} });
    expect(card.textContent).toContain('No code.');
    expect(card.querySelector('[aria-label="Open in the Extended Code editor"]')).toBeNull();
  });

  it('lists an input view\'s members, hidden ones marked, each with its code and its object window one click away', () => {
    const codes = new Map([[ACCEPT, ACCEPT_CODE]]);
    const rows = memberRows({ viewRid: VIEW, members: [
      { rid: ACCEPT, kind: 'button', label: 'Accept record', rendered: true },
      { rid: HIDDEN, kind: 'button', label: 'Submit performance', rendered: false },
    ] }, codes);
    const openCode = vi.fn();
    const openWindow = vi.fn();
    const list = buildMemberList(rows, false, { openCode, openWindow });
    const items = [...list.querySelectorAll<HTMLElement>('.crev-mlist-row')];
    expect(items.map(i => i.querySelector('.crev-mlist-nm')?.textContent)).toEqual(['Accept record', 'Submit performance']);
    expect(items[1].querySelector('.crev-mlist-tag')?.textContent).toBe('hidden');
    // With code: the code button and the window button; the row opens the code.
    items[0].querySelector<HTMLButtonElement>('button.crev-mlist-code')!.click();
    expect(openCode).toHaveBeenLastCalledWith(expect.objectContaining({ rid: ACCEPT }));
    items[0].querySelector<HTMLButtonElement>('button.crev-mlist-win')!.click();
    expect(openWindow).toHaveBeenLastCalledWith(expect.objectContaining({ rid: ACCEPT }));
    items[0].querySelector<HTMLButtonElement>('.crev-mlist-main')!.click();
    expect(openCode).toHaveBeenCalledTimes(2);
    // Without code: no code button; the row and its window button open the object window.
    expect(items[1].querySelector('button.crev-mlist-code')).toBeNull();
    items[1].querySelector<HTMLButtonElement>('.crev-mlist-main')!.click();
    expect(openWindow).toHaveBeenLastCalledWith(expect.objectContaining({ rid: HIDDEN, hidden: true }));
  });

  it('marks a rendered member that has no badge on the page: the list is its way in', () => {
    const rows = memberRows({ viewRid: VIEW, members: [
      { rid: ACCEPT, kind: 'button', label: 'Accept record', rendered: true },
      { rid: RETURN, kind: 'button', label: 'Return for correction', rendered: true },
      { rid: HIDDEN, kind: 'button', label: 'Submit performance', rendered: false },
      { rid: TEXT_EMPTY, kind: 'label', label: '', rendered: true },
    ] }, new Map(), undefined, rid => (rid === ACCEPT ? 'badge' : rid === TEXT_EMPTY ? 'empty' : 'none'));
    expect(rows.map(r => !!r.unbadged)).toEqual([false, true, false, false]);
    const list = buildMemberList(rows, false, { openCode: () => {}, openWindow: () => {} });
    const tags = [...list.querySelectorAll('.crev-mlist-row')].map(r => r.querySelector('.crev-mlist-tag')?.textContent ?? '');
    expect(tags).toEqual(['', 'no badge', 'hidden', 'empty']);
  });

  it('states its click rule where every badge card does, in the same form', () => {
    const withCode = buildMemberCard({ rid: ACCEPT }, ACCEPT_CODE, false, { onCopy: async () => true, onOpenFull: () => {}, onOpenCode: () => {} });
    expect(withCode.querySelector('.crev-tt-legend')?.textContent).toBe('Clickopen the codeDouble-clickobject window');
    const noCode = buildMemberCard({ rid: RETURN }, { rid: RETURN, type: 'ButtonInput', name: 'Return for correction', businessId: 'btn_ret', codeProps: [] }, false, { onCopy: async () => true, onOpenFull: () => {} });
    expect(noCode.querySelector('.crev-tt-legend')?.textContent).toBe('Clickcopy IDShiftRIDCtrlReference');
    expect(withCode.querySelector('.crev-mcard-hint')).toBeNull();
  });

  it('a member without a name: its ID is the title, not a second row', () => {
    const card = buildMemberCard({ rid: RETURN }, { rid: RETURN, type: 'LabelInput', name: '', businessId: 'work_progress_status', codeProps: [] }, false, { onCopy: async () => true, onOpenFull: () => {} });
    expect(card.querySelector('.crev-tt-nm')?.textContent).toBe('work_progress_status');
    expect(card.querySelector('.crev-tt-cprow[data-copy-kind="id"]')).toBeNull();
    expect(card.querySelector('.crev-tt-cprow[data-copy-kind="reference"]')?.textContent).toContain('t.work_progress_status');
  });

  it('falls back to the object read\'s list when the page gave no members', () => {
    const rows = memberRows(undefined, new Map(), [ACCEPT_CODE, { rid: '5740010739887507614', type: 'ButtonInput', name: 'Submit assessment', businessId: 'b', codeProps: [], parent: '9109933180828661152' }]);
    expect(rows.map(r => [r.name, r.hasCode, r.nested])).toEqual([['Accept record', true, false], ['Submit assessment', false, true]]);
  });

  it('the input view\'s hover card carries the member list; the member badge\'s card carries the code', () => {
    vi.useFakeTimers();
    const s = new ContentState();
    const tooltip = document.createElement('div');
    tooltip.id = 'crev-tooltip';
    document.documentElement.appendChild(tooltip);
    wireObjectPopover(s, tooltip);
    joined(s);
    s.memberCode.set(ACCEPT, ACCEPT_CODE);
    s.enrichments.set(VIEW, { name: 'Submit and review', type: 'InputView', businessId: 'iv_submit' });

    const viewLabel = document.createElement('span');
    viewLabel.className = 'crev-label';
    viewLabel.dataset.crevLabel = VIEW;
    document.body.appendChild(viewLabel);
    showTooltipForElement(s, viewLabel, VIEW);
    expect([...tooltip.querySelectorAll('.crev-mlist-nm')].map(e => e.textContent)).toEqual(['Accept record', 'Return for correction', 'Submit performance']);

    const memberLabel = document.createElement('span');
    memberLabel.className = `crev-label ${MEMBER_LABEL_CLASS}`;
    memberLabel.dataset.crevLabel = ACCEPT;
    document.body.appendChild(memberLabel);
    showTooltipForElement(s, memberLabel, ACCEPT);
    expect(tooltip.querySelector('.ow-code')?.textContent).toContain('_o.status');
    expect(tooltip.querySelector('.crev-mlist')).toBeNull();

    s.resetAll();
    tooltip.remove();
    vi.useRealTimers();
  });
});
