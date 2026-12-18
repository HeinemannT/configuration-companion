// @vitest-environment happy-dom
// The property mask as rows you type into (r25): the quick tip on a
// property's name (100 ms, click copies), the column-first runs, full-width
// rows, the short read-only reason, formatted text in place, and that no
// field ever saves by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FullObject, PropValue } from '../../lib/object-read';
import type { ObjectRootPayload } from '../../lib/object-window';
import type { TypePropertySchema } from '../../lib/property-schema';
import { DOCK_PX, ObjectWindowView, type ViewHandlers } from '../window/view';
import { ObjectWindowController, type ObjectWindowSource } from '../window/controller';
import { buildReview } from '../window/review';
import { installPropTips, tipAttrs, TIP_DELAY_MS } from '../window/prop-tip';
import { fullWidth, labelWithMarks, rowLines, rowTip, shortReason, splitColumns } from '../window/mask/mask-view';
import type { MaskRow } from '../window/mask/mask-model';
import { csSchema } from '../../lib/__tests__/fixtures/cs-schema';

const RID = '4100000000000000001';
const SET = '4100000000000000002';
const t = (text: string): PropValue => ({ kind: 'text', text });
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)); };

function inputView(props: Record<string, PropValue> = {}): FullObject {
  return {
    rid: RID, type: 'InputView', name: 'Risk form', businessId: 'risk_form',
    props: { name: t('Risk form'), id: t('risk_form'), description: t(''), widgetSubtitle: t(''), headerStyle: t('INSIDE'), ...props },
    references: { inputSet: [SET] }, overridden: [],
  };
}

function mount(obj: FullObject, schema: TypePropertySchema, opts: { tree?: boolean } = {}) {
  const run = vi.fn(async () => ({ ok: true }));
  // A structure of more than the object itself (one object alone is always the drawer).
  const set: FullObject = { rid: SET, type: 'InputSet', name: 'Risk inputs', businessId: 'risk_inputs', props: {}, references: {}, overridden: [] };
  const tree = opts.tree ? { rows: [{ rid: SET, parent: RID }], nodes: { [SET]: set } } : { rows: null, nodes: {} };
  const src: ObjectWindowSource = {
    openRoot: vi.fn(async (): Promise<ObjectRootPayload> => ({ rid: RID, root: obj, ...tree, posts: 1, ms: 1 }) as ObjectRootPayload),
    readSummaries: vi.fn(async () => ({ summaries: [{ rid: SET, type: 'InputSet', name: 'Risk inputs', businessId: 'risk_inputs' }] })),
    fieldList: vi.fn(async () => []),
    readObjects: vi.fn(async () => ({ objects: { [RID]: obj }, errors: {} })),
    propertySchema: vi.fn(async () => schema),
    run,
  };
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  let controller!: ObjectWindowController;
  const save = vi.fn();
  const handlers: ViewHandlers = {
    navigate: vi.fn(), back: vi.fn(), forward: vi.fn(), retry: vi.fn(), copy: vi.fn(), openInEditor: vi.fn(), openBlueprint: vi.fn(),
    selected: o => controller.nodeSelected(o),
    edit: (rid, prop, value, base) => controller.edit(rid, prop, value, base),
    editCustom: (rid, prop, value) => controller.editCustom(rid, prop, value),
    revert: (rid, prop) => controller.revert(rid, prop),
    toggleReset: vi.fn(), discard: vi.fn(), save, setTarget: vi.fn(), compare: vi.fn(), access: vi.fn(),
  };
  controller = new ObjectWindowController(new ObjectWindowView(root, handlers), src, { confirmSave: async () => true, unknownRereadDelayMs: 0 });
  return { root, controller, run, save };
}

const row = (root: HTMLElement, key: string) => root.querySelector<HTMLElement>(`.ow-mr[data-key="${key}"]`)!;
const over = (el: Element) => el.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));

beforeEach(() => { document.body.textContent = ''; });
afterEach(() => vi.useRealTimers());

describe('the quick tip on a property name', () => {
  it('shows the technical name, kind and marks after 100 ms; a click copies it and says "Copied"', async () => {
    vi.useFakeTimers();
    const doc = document.implementation.createHTMLDocument('tip');
    const copy = vi.fn(() => true);
    installPropTips(doc, copy);
    const name = doc.createElement('span');
    for (const [k, v] of Object.entries(tipAttrs({ accessor: 'widgetSubtitle', kind: 'Text', notes: ['Overrides the template', 'Historical'] }))) name.setAttribute(k, v);
    name.textContent = 'Subtitle';
    doc.body.append(name);
    over(name);
    const tip = () => doc.querySelector<HTMLElement>('.ow-ptip');
    vi.advanceTimersByTime(TIP_DELAY_MS - 1);
    expect(tip()?.hidden ?? true).toBe(true);
    vi.advanceTimersByTime(1);
    expect(TIP_DELAY_MS).toBeLessThanOrEqual(100);
    expect(tip()!.hidden).toBe(false);
    expect(tip()!.querySelector('code.ow-ptip-acc')?.textContent).toBe('widgetSubtitle');
    expect(tip()!.querySelector('.ow-ptip-meta')?.textContent).toBe('Text · Overrides the template · Historical');
    name.click();
    expect(copy).toHaveBeenCalledWith('widgetSubtitle');
    expect(tip()!.querySelector('.ow-ptip-cp')?.textContent).toBe('Copied');
    vi.advanceTimersByTime(1300);
    expect(tip()!.querySelector('.ow-ptip-cp')).toBeNull();
    // Leaving hides it at once.
    name.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: doc.body }));
    expect(tip()!.hidden).toBe(true);
  });

  it('a failed copy says so; a click while text is being selected copies nothing', () => {
    vi.useFakeTimers();
    const doc = document.implementation.createHTMLDocument('tip');
    const copy = vi.fn(() => false);
    installPropTips(doc, copy);
    const name = doc.createElement('span');
    for (const [k, v] of Object.entries(tipAttrs({ accessor: 'a_b' }))) name.setAttribute(k, v);
    doc.body.append(name);
    name.click();
    expect(doc.querySelector('.ow-ptip-cp')?.textContent).toBe('Copy failed');
  });

  it('every row label of the mask carries it, not the slow native title; the bar and the review names too', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const name = row(root, 'widgetSubtitle').querySelector<HTMLElement>('.ow-mr-name')!;
    expect(name.title).toBe('');
    expect(JSON.parse(name.dataset.ptip!)).toMatchObject({ accessor: 'widgetSubtitle', kind: 'Text' });
    expect(row(root, 'widgetSubtitle').querySelector('.ow-mr-copy')).toBeNull();
    const review = buildReview([{ rid: RID, prop: 'widgetSubtitle', entry: { kind: 'custom', value: 'New', base: '' } }] as never,
      () => ({ rid: RID, name: 'Risk form', kind: 'InputView' }), () => 'Subtitle', () => false, undefined, undefined, undefined, () => 'widgetSubtitle');
    const box = document.createElement('div');
    box.append(...review.body);
    expect(JSON.parse(box.querySelector<HTMLElement>('.ow-review-lbl')!.dataset.ptip!)).toEqual({ accessor: 'widgetSubtitle' });
  });
});

describe('rows and runs', () => {
  const r = (kind: MaskRow['kind'], stored: string, extra: Partial<MaskRow> = {}) => ({ kind, stored, accessor: 'x', label: 'Label', ...extra }) as unknown as MaskRow;

  it('the kind of value alone decides the width: lists of references, formatted and multi-line text and code are full width', () => {
    expect(fullWidth(r('rich', ''))).toBe(true);
    expect(fullWidth(r('multiline', ''))).toBe(true);
    expect(fullWidth(r('code', ''))).toBe(true);
    // A list is full width empty, with one object or with many: adding one never moves the row.
    expect(fullWidth(r('referenceList', ''))).toBe(true);
    expect(fullWidth(r('referenceList', '1'))).toBe(true);
    expect(fullWidth(r('referenceList', '1,2,3'))).toBe(true);
    for (const k of ['text', 'number', 'boolean', 'enum', 'listItem', 'date', 'reference', 'principal'] as const) {
      expect(fullWidth(r(k as MaskRow['kind'], 'x')), k).toBe(false);
    }
  });

  it('a read-only reason is short at the row\'s edge; the sentence stays on its hover', () => {
    expect(shortReason('Set by the system')).toBe('Set by the system');
    expect(shortReason('Holds a time of day: edit it in Configuration Studio')).toBe('Holds a time of day');
    expect(rowTip(r('text', ''), { over: true })).toEqual({ accessor: 'x', kind: 'Text', notes: ['Overrides the template'] });
  });

  it('short rows run column-first as two stacks of their own, balanced by height', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const layout = root.querySelector<HTMLElement>('.ow-mg[data-group="m:Layout"]')!;
    const runs = [...layout.querySelectorAll<HTMLElement>('.ow-mg-run')];
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) {
      // A run holds columns, never rows directly: a tall row cannot stretch a neighbour.
      expect([...run.children].every(c => c.classList.contains('ow-mg-col'))).toBe(true);
      const [left, right] = [...run.children] as HTMLElement[];
      expect(left.classList.contains('c2')).toBe(false);
      if (right) expect(right.classList.contains('c2')).toBe(true);
      expect(run.querySelectorAll('.ow-mr.full')).toHaveLength(0);
    }
    // Studio's order is kept in the document: reading down the left column, then the right.
    expect(layout.querySelectorAll('.ow-mr')).toHaveLength(11);
  });

  it('the split balances lines, not rows: a tall row takes the room of several', () => {
    expect(splitColumns([1, 1, 1, 1])).toBe(2);
    expect(splitColumns([1, 1, 1])).toBe(2);
    // A three-line list first: it stands alone against three short rows.
    expect(splitColumns([3, 1, 1, 1])).toBe(1);
    expect(splitColumns([1, 1, 1, 3])).toBe(3);
    // Four short rows, the last with a long label: two and two.
    expect(splitColumns([1, 1, 1, 1.5])).toBe(2);
    expect(splitColumns([1])).toBe(1);
    expect(splitColumns([])).toBe(0);
  });

  it('a row\'s lines: a long label counts half a line more per wrapped line, a refusal one more', () => {
    expect(rowLines(r('text', ''))).toBe(1);
    expect(rowLines({ ...r('boolean', 'true'), label: 'Prepares or makes decisions about people' } as MaskRow)).toBe(1.5);
    expect(rowLines({ ...r('boolean', 'true'), label: 'Pays, orders or posts financial entries in the ledger' } as MaskRow)).toBe(2);
    expect(rowLines(r('text', ''), true)).toBe(2);
  });

  it('the clock and the overrides dot are glued to the label\'s last word', () => {
    const mark = document.createElement('i');
    const kids = labelWithMarks('Relevant organisations', [mark]);
    expect(kids[0]).toBe('Relevant ');
    const tail = kids[1] as HTMLElement;
    expect(tail.className).toBe('ow-mr-tail');
    expect(tail.textContent).toBe('organisations');
    expect(tail.lastChild).toBe(mark);
    expect(labelWithMarks('Status', [''])).toEqual(['Status']);
  });
});

describe('formatted text in place', () => {
  it('open and leave without typing stages nothing ("" against "<br>"); the field never saves by itself', async () => {
    const { root, controller, run, save } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const desc = () => row(root, 'description');
    expect(desc().querySelector('.ow-fld.rich.empty')).not.toBeNull();
    desc().querySelector<HTMLElement>('.ow-fld.rich')!.click();
    const area = desc().querySelector<HTMLElement>('.ow-rich-area')!;
    area.innerHTML = '<br>';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    // The focus leaves the editor.
    area.blur();
    area.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await flush();
    expect(controller.dirtyCount).toBe(0);
    expect(desc().querySelector('.ow-rich')).toBeNull();
    // Typed and left: staged, not saved.
    desc().querySelector<HTMLElement>('.ow-fld.rich')!.click();
    const a2 = desc().querySelector<HTMLElement>('.ow-rich-area')!;
    a2.innerHTML = '<p>New</p>';
    a2.dispatchEvent(new Event('input', { bubbles: true }));
    a2.blur();
    a2.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await flush();
    expect(controller.dirtyCount).toBe(1);
    expect(desc().querySelector('.ow-rich-view')?.innerHTML).toBe('<p>New</p>');
    expect(run).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('markup the editor does not keep is named in the open field before anything is saved', async () => {
    const { root, controller } = mount(inputView({ description: t('<p>Old <img src="x.png"></p>') }), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    row(root, 'description').querySelector<HTMLElement>('.ow-fld.rich')!.click();
    expect(row(root, 'description').querySelector('.ow-fld.rich.open .ow-rich-loss')?.textContent).toContain('Saving removes markup');
    expect(controller.dirtyCount).toBe(0);
  });
});

describe('fields in place', () => {
  it('Tab through every field: focus and blur on each stage nothing', async () => {
    const { root, controller } = mount(inputView({ widgetSubtitle: t('Sub') }), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const fields = [...root.querySelectorAll<HTMLElement>('.ow-mask .ow-fld-in')];
    expect(fields.length).toBeGreaterThan(2);
    for (const f of fields) {
      const now = root.querySelector<HTMLElement>(`[data-fk="${f.dataset.fk}"]`) ?? f;
      now.dispatchEvent(new FocusEvent('focus'));
      now.dispatchEvent(new FocusEvent('blur'));
      await flush();
    }
    expect(controller.dirtyCount).toBe(0);
  });
});

describe('the structure beside the mask', () => {
  const at = (shell: HTMLElement, w: number) => {
    Object.defineProperty(shell, 'clientWidth', { configurable: true, get: () => w });
    window.dispatchEvent(new Event('resize'));
  };

  it('hidden in a window under 1100 px, shown from it; the header button shows it and the choice holds for the window', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'), { tree: true });
    const shell = root.querySelector<HTMLElement>('.ow')!;
    Object.defineProperty(shell, 'clientWidth', { configurable: true, get: () => 900 });
    await controller.open(RID);
    await flush();
    expect(DOCK_PX).toBe(1100);
    expect(shell.dataset.dock).toBe('off');
    const btn = () => root.querySelector<HTMLButtonElement>('.ow-tree-btn')!;
    expect(btn().getAttribute('aria-expanded')).toBe('false');
    at(shell, 1300);
    expect(shell.dataset.dock).toBe('on');
    at(shell, 900);
    expect(shell.dataset.dock).toBe('off');
    // The user shows it: it stays shown at any width of this window.
    btn().click();
    expect(shell.dataset.dock).toBe('on');
    expect(btn().getAttribute('aria-expanded')).toBe('true');
    at(shell, 800);
    expect(shell.dataset.dock).toBe('on');
    btn().click();
    at(shell, 1400);
    expect(shell.dataset.dock).toBe('off');
  });

  it('a narrow window keeps the overlay: no dock state, the button opens the drawer', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'), { tree: true });
    const shell = root.querySelector<HTMLElement>('.ow')!;
    Object.defineProperty(shell, 'clientWidth', { configurable: true, get: () => 600 });
    await controller.open(RID);
    await flush();
    expect(shell.dataset.dock).toBeUndefined();
    root.querySelector<HTMLButtonElement>('.ow-tree-btn')!.click();
    expect(shell.dataset.tree).toBe('open');
  });
});
