// @vitest-environment happy-dom
// The property mask after the UX audit (r22): header row, label column,
// choices, code rows, relations, dates, review words, the unsaved bar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCalendarZone } from '../../lib/calendar-date';
import type { FullObject, PropValue } from '../../lib/object-read';
import type { ObjectRootPayload } from '../../lib/object-window';
import type { TypePropertySchema } from '../../lib/property-schema';
import { CHOICE_SEARCH_MIN, fitPops, fitsSegments, ObjectWindowView, type ViewHandlers } from '../window/view';
import { ObjectWindowController, type ObjectWindowSource } from '../window/controller';
import { buildReview } from '../window/review';
import { csSchema } from '../../lib/__tests__/fixtures/cs-schema';

const RID = '4100000000000000001';
const SET = '4100000000000000002';
const t = (text: string): PropValue => ({ kind: 'text', text });
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)); };

function inputView(extra: Partial<FullObject> = {}): FullObject {
  return {
    rid: RID, type: 'InputView', name: 'Risk form', businessId: 'risk_form',
    props: {
      name: t('Risk form'), id: t('risk_form'), description: t(''), widgetSubtitle: t(''), headerStyle: t('INSIDE'),
      lastModifiedDate: { kind: 'time', text: '2026-12-17 14:32:44 UTC' } as PropValue,
      showExpression: { kind: 'code', text: 'IF a THEN\n  b\nENDIF' } as PropValue,
    },
    references: { inputSet: [SET] }, overridden: [],
    ...extra,
  };
}

function mount(obj: FullObject, schema: TypePropertySchema, opts: { focus?: { prop: string; line: number } } = {}) {
  const src: ObjectWindowSource = {
    openRoot: vi.fn(async (): Promise<ObjectRootPayload> => ({ rid: RID, root: obj, rows: null, nodes: {}, posts: 1, ms: 1 })),
    readSummaries: vi.fn(async () => ({ summaries: [{ rid: SET, type: 'InputSet', name: 'Risk inputs', businessId: 'risk_inputs' }] })),
    fieldList: vi.fn(async () => []),
    readObjects: vi.fn(async () => ({ objects: { [RID]: obj }, errors: {} })),
    propertySchema: vi.fn(async () => schema),
    run: vi.fn(async () => ({ ok: true })),
  };
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  let controller!: ObjectWindowController;
  const handlers: ViewHandlers = {
    navigate: vi.fn(), back: vi.fn(), forward: vi.fn(), retry: vi.fn(), copy: vi.fn(), openInEditor: vi.fn(), openBlueprint: vi.fn(),
    selected: o => controller.nodeSelected(o),
    edit: (rid, prop, value, base) => controller.edit(rid, prop, value, base),
    editCustom: (rid, prop, value) => controller.editCustom(rid, prop, value),
    revert: (rid, prop) => controller.revert(rid, prop),
    toggleReset: vi.fn(), discard: vi.fn(), save: () => { void controller.save(); }, setTarget: vi.fn(), compare: vi.fn(), access: vi.fn(),
  };
  const view = new ObjectWindowView(root, handlers);
  controller = new ObjectWindowController(view, src, { confirmSave: async () => true, resolveConflict: async () => 'cancel', unknownRereadDelayMs: 0 });
  return { root, controller, view, opts, handlers };
}

const row = (root: HTMLElement, key: string) => root.querySelector<HTMLElement>(`.ow-mr[data-key="${key}"]`);

beforeEach(() => { document.body.textContent = ''; setCalendarZone('Europe/Berlin'); });
afterEach(() => setCalendarZone(undefined));

describe('the header', () => {
  it('the root selected: one head row (name, type, ID chip, Copy); no trail chip, no second block, the RID in Copy and on the ID hover', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const head = root.querySelector<HTMLElement>('.ow-head')!;
    expect(head.querySelector('.ow-head-name')?.textContent).toBe('Risk form');
    expect(head.querySelector('.ow-chip .v')?.textContent).toBe('risk_form');
    expect(head.querySelector<HTMLElement>('.ow-chip')!.title).toContain(`RID ${RID}`);
    expect(head.querySelector('.ow-menu')?.textContent).toContain(RID);
    // No chip labelled RID anywhere, no one-step trail, no repeated name block.
    expect([...root.querySelectorAll('.ow-chip .k')].map(k => k.textContent)).not.toContain('RID');
    expect(root.querySelector('.ow-detail > .ow-trail')).toBeNull();
    expect(root.querySelector('.ow-detail .ow-sub-row')).toBeNull();
  });

  it('a click on the ID chip copies the ID', async () => {
    const { root, controller, handlers } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    root.querySelector<HTMLElement>('.ow-head .ow-chip')!.click();
    await flush();
    expect(handlers.copy).toHaveBeenCalledWith('risk_form');
  });

  it('an empty name shows "(unnamed)"', async () => {
    const { root, controller } = mount(inputView({ name: '', props: { ...inputView().props, name: t('') } }), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    expect(root.querySelector('.ow-head h2')?.textContent).toBe('(unnamed)');
  });
});

describe('rows', () => {
  it('code sits in its Configuration Studio group as a one-line row, not under a "Behaviour" heading; a search landing opens it', async () => {
    const button: FullObject = {
      rid: RID, type: 'ButtonInput', name: 'Run', businessId: 'run',
      props: { name: t('Run'), id: t('run'), buttonType: t('EXPRESSION'), expression: { kind: 'code', text: 'IF a THEN\n  b\nENDIF' } as PropValue },
      references: {}, overridden: [],
    };
    const { root, controller } = mount(button, csSchema('ButtonInput'));
    await controller.open(RID);
    await flush();
    const code = row(root, 'expression');
    expect(code).not.toBeNull();
    expect(code!.closest('.ow-mg')?.getAttribute('data-group')).toBe('m:Configuration');
    expect(code!.querySelector('.ow-code-peek .pt')?.textContent).toBe('IF a THEN');
    expect(code!.querySelector('.ow-code-peek .hlp')?.textContent).toBe('3 lines');
    expect([...root.querySelectorAll('.ow-sec-h .t')].map(e => e.textContent)).not.toContain('Behaviour');
    expect(root.querySelector('.ow-detail > .ow-sec .ow-blk')).toBeNull();
    code!.querySelector<HTMLButtonElement>('.ow-code-peek')!.click();
    expect(row(root, 'expression')!.querySelector('.ow-code-open .ow-blk')).not.toBeNull();
  });

  it('Relations do not repeat a reference the mask shows as a row', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    expect(row(root, 'inputSet')).not.toBeNull();
    expect([...root.querySelectorAll('.ow-rel-h')].map(e => e.textContent)).not.toContain('Input set');
  });

  it('a time BMP sets reads in the browser\'s zone with UTC on hover; the footer says when the names were read', async () => {
    const { root, controller } = mount(inputView(), { ...csSchema('InputView'), labelsAt: Date.UTC(2026, 11, 17, 12) });
    await controller.open(RID);
    await flush();
    const r = row(root, 'lastModifiedDate')!;
    expect(r.querySelector('.ow-mr-v')!.textContent).toContain('17 Dec 2026, 15:32');
    expect(r.querySelector('[title$="UTC"]')?.getAttribute('title')).toBe('17 Dec 2026, 14:32:44 UTC');
    expect(r.querySelector<HTMLElement>('.ow-mr-lock')?.title).toBe('Set by the system');
    expect(root.querySelector('.ow-mask-foot')?.textContent).toContain('Property names read 17 Dec 2026');
  });

  it('the unsaved bar names a change by its row label', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const label = row(root, 'widgetSubtitle')!.querySelector('.ow-mr-name')!.textContent!;
    controller.editCustom(RID, 'widgetSubtitle', 'New subtitle');
    await flush();
    // "1 change · Subtitle": the object only where it is not the one shown; the name has the quick tip.
    expect(root.querySelector('.ow-bar-long')?.textContent).toBe('1 change');
    expect(root.querySelector('.ow-bar-where')?.textContent).toBe(label);
    expect(JSON.parse(root.querySelector<HTMLElement>('.ow-bar-prop')!.dataset.ptip!)).toMatchObject({ accessor: 'widgetSubtitle' });
  });

  it('revert sits beside the value', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    controller.editCustom(RID, 'widgetSubtitle', 'New subtitle');
    await flush();
    expect(row(root, 'widgetSubtitle')!.querySelector('.ow-mr-v .ow-mr-revert')).not.toBeNull();
    expect(row(root, 'widgetSubtitle')!.querySelector('.ow-mr-a')).toBeNull();
  });

  it('a text is a field in place: no key-hint line, focus changes nothing on screen', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const ed = row(root, 'widgetSubtitle')!.querySelector('.ow-fld')!;
    expect(ed.querySelector('.ow-phint')).toBeNull();
    expect(ed.querySelector<HTMLInputElement>('input')!.title).toContain('Enter');
    // Focus draws nothing new: the row does not move.
    const before = row(root, 'widgetSubtitle')!.outerHTML;
    ed.querySelector<HTMLInputElement>('input')!.dispatchEvent(new FocusEvent('focus'));
    expect(row(root, 'widgetSubtitle')!.outerHTML).toBe(before);
  });
});

describe('read-only reasons', () => {
  const label = (hint: string): FullObject => ({
    rid: RID, type: 'Label', name: 'Help', businessId: 'help',
    props: { name: t('Help'), id: t('help'), propertyHint: { kind: 'code', text: hint } as PropValue },
    references: {}, overridden: [],
  });

  it('Information reads as plain text with a lock, "Changed in Configuration Studio" on its hover; empty, it is "Not set"', async () => {
    const a = mount(label('Process due work in passes.'), csSchema('Label'));
    await a.controller.open(RID);
    await flush();
    const r = row(a.root, 'propertyHint')!;
    expect(r.querySelector('.ow-pr-txt')?.textContent).toBe('Process due work in passes.');
    expect(r.querySelector('.ow-pr-txt')?.classList.contains('ow-mono')).toBe(false);
    expect(r.querySelector('.ow-code-peek')).toBeNull();
    expect(r.querySelector<HTMLElement>('.ow-mr-lock')?.title).toBe('Changed in Configuration Studio');
    const b = mount(label(''), csSchema('Label'));
    await b.controller.open(RID);
    await flush();
    expect(row(b.root, 'propertyHint')!.querySelector('.ow-pr-none')?.textContent).toBe('Not set');
  });
});

describe('choices', () => {
  it('segments for up to three short options; more or longer ones take the dropdown', () => {
    const o = (...names: string[]) => names.map(name => ({ name }));
    expect(fitsSegments(o('Inside', 'Outside', 'None'))).toBe(true);
    // 27 characters do not fit a two-column field: the dropdown.
    expect(fitsSegments(o('Session', 'Object', 'Object session'))).toBe(false);
    expect(fitsSegments(o('Binomial', 'Poisson'))).toBe(true);
    expect(fitsSegments(o('A', 'B', 'C', 'D'))).toBe(false);
    expect(fitsSegments(o('Use the parent setting', 'Always shown here', 'Never'))).toBe(false);
    expect(fitsSegments([])).toBe(false);
    expect(CHOICE_SEARCH_MIN).toBeGreaterThan(4);
  });

  it('a dropdown with too little room below opens upward and is held to the room above', () => {
    const pane = document.createElement('div');
    const anchor = document.createElement('div');
    const pop = document.createElement('div');
    pop.className = 'ow-pop';
    anchor.append(pop);
    pane.append(anchor);
    document.body.append(pane);
    const rect = (top: number, height: number, left = 0, width = 300) => ({ top, bottom: top + height, left, right: left + width, width, height, x: left, y: top, toJSON() {} }) as DOMRect;
    pane.getBoundingClientRect = () => rect(0, 600, 0, 800);
    Object.defineProperty(pane, 'clientHeight', { value: 600 });
    Object.defineProperty(pane, 'clientWidth', { value: 800 });
    anchor.getBoundingClientRect = () => rect(520, 28);
    pop.getBoundingClientRect = () => rect(552, 240);
    Object.defineProperty(pop, 'offsetParent', { value: anchor });
    fitPops(pane);
    expect(pop.classList.contains('up')).toBe(true);
    // Room enough below: it stays under its value.
    anchor.getBoundingClientRect = () => rect(40, 28);
    pop.getBoundingClientRect = () => rect(72, 240);
    fitPops(pane);
    expect(pop.classList.contains('up')).toBe(false);
  });
});

describe('the review', () => {
  it('names in text, the technical name apart in monospace; no "Indicator Indicator"; Save changes is the primary button', () => {
    const items = [{ rid: RID, prop: 'widgetSubtitle', entry: { kind: 'custom' as const, value: 'New', base: '' } }];
    const review = buildReview(items as never, () => ({ rid: RID, name: 'Indicator', kind: 'Indicator' }), () => 'Subtitle', () => false,
      undefined, undefined, undefined, () => 'widgetSubtitle');
    const box = document.createElement('div');
    box.append(...review.body);
    expect(box.querySelector('.ow-review-kind')).toBeNull();
    expect(box.querySelector('.crev-modal-diff-key')?.firstChild?.textContent).toBe('Subtitle');
    expect(box.querySelector('.crev-modal-diff-key code')?.textContent).toBe('widgetSubtitle');
    expect(box.querySelector('.ow-review-list')).not.toBeNull();
    expect(review.confirmLabel).toBe('Save changes');
    expect(review.confirmVariant).toBe('primary');
  });
});
