// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCalendarZone } from '../../lib/calendar-date';
import type { FullObject, PropValue } from '../../lib/object-read';
import type { ObjectRootPayload } from '../../lib/object-window';
import type { TypePropertySchema } from '../../lib/property-schema';
import { ObjectWindowView, type ViewHandlers } from '../window/view';
import { ObjectWindowController, type ObjectWindowSource } from '../window/controller';
import type { SaveStep } from '../window/save-plan';
import { csSchema } from '../../lib/__tests__/fixtures/cs-schema';

const RID = '4100000000000000001';
const t = (text: string): PropValue => ({ kind: 'text', text });
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)); };

function inputView(): FullObject {
  return {
    rid: RID, type: 'InputView', name: 'Risk form', businessId: 'risk_form',
    props: {
      name: t('Risk form'), description: t('<p>Old <b>text</b></p>'), widgetSubtitle: t(''), headerStyle: t('INSIDE'),
      columnsLargeScreen: { kind: 'number', text: '4', num: 4 }, showToolMenu: { kind: 'boolean', text: 'true', bool: true },
      fullPath: t('/a/b'), uuid: t('u-1'),
    },
    references: {}, overridden: [],
  };
}

function mount(obj: FullObject, schema: TypePropertySchema) {
  const run = vi.fn<ObjectWindowSource['run']>(async () => ({ ok: true }));
  const src: ObjectWindowSource = {
    openRoot: vi.fn(async (): Promise<ObjectRootPayload> => ({ rid: RID, root: obj, rows: null, nodes: {}, posts: 1, ms: 1 })),
    readSummaries: vi.fn(async () => ({ summaries: [] })),
    fieldList: vi.fn(async () => []),
    readObjects: vi.fn(async () => ({ objects: { [RID]: obj }, errors: {} })),
    propertySchema: vi.fn(async () => schema),
    run,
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
  return { root, controller, run };
}

const row = (root: HTMLElement, key: string) => root.querySelector<HTMLElement>(`.ow-mr[data-key="${key}"]`);

beforeEach(() => { document.body.textContent = ''; });

describe('the property mask of a configuration object', () => {
  it('lists what Configuration Studio shows, grouped in its order, every row shown: no "N more"', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    expect(root.querySelector('.ow-mask')).not.toBeNull();
    const tabs = [...root.querySelectorAll('.ow-mask-tab .t')].map(e => e.textContent);
    expect(tabs).toEqual(['General', 'Input', 'Card', 'Layout', 'Features', 'Access control', 'Set by the system']);
    // The strip: jump links with their counts.
    expect([...root.querySelectorAll('.ow-mask-tab .n')].map(e => e.textContent)[3]).toBe('11');
    expect(row(root, 'fullPath')).toBeNull();
    expect(row(root, 'uuid')).toBeNull();
    expect(row(root, 'name')).toBeNull();
    // Layout is all Advanced in Configuration Studio: every row shows, no toggle.
    const layout = root.querySelector<HTMLElement>('.ow-mg[data-group="m:Layout"]')!;
    expect(layout.querySelectorAll('.ow-mr')).toHaveLength(11);
    expect(layout.querySelector<HTMLElement>('.ow-mg-body')!.hidden).toBe(false);
    expect(root.querySelector('.ow-mg-toggle, .ow-mg-more')).toBeNull();
    // No kind glyph before the labels.
    expect(root.querySelector('.ow-mr .ow-kind')).toBeNull();
    // The bar shows only while there is something to save.
    expect(root.querySelector<HTMLElement>('.ow-bar')!.hidden).toBe(true);
  });

  it('shows a lone Advanced row in place (the Card group)', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const card = root.querySelector<HTMLElement>('.ow-mg[data-group="m:Card"]')!;
    expect(card.querySelectorAll('.ow-mr')).toHaveLength(1);
    expect(card.querySelector<HTMLElement>('.ow-mr')!.closest<HTMLElement>('.ow-mg-body')!.hidden).toBe(false);
  });

  it('with Find active: every match shows, the closed group\'s too, and no toggle', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const q = root.querySelector<HTMLInputElement>('.ow-mask .ow-ps-q')!;
    q.value = 'modified';
    q.dispatchEvent(new Event('input'));
    expect(row(root, 'lastModifiedDate')!.hidden).toBe(false);
    expect(row(root, 'lastModifiedDate')!.closest<HTMLElement>('.ow-mg-body')!.hidden).toBe(false);
    expect(root.querySelector('.ow-mg-toggle')).toBeNull();
    q.value = '';
    q.dispatchEvent(new Event('input'));
    expect(row(root, 'lastModifiedDate')!.closest<HTMLElement>('.ow-mg-body')!.hidden).toBe(true);
  });

  it('Find searches folded rows by label, technical name and value', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const q = root.querySelector<HTMLInputElement>('.ow-mask .ow-ps-q')!;
    q.value = 'headerstyle';
    q.dispatchEvent(new Event('input'));
    expect(row(root, 'headerStyle')!.hidden).toBe(false);
    expect(row(root, 'headerStyle')!.closest<HTMLElement>('.ow-mg-body')!.hidden).toBe(false);
    expect(row(root, 'columnsLargeScreen')!.hidden).toBe(true);
    q.value = 'inside';
    q.dispatchEvent(new Event('input'));
    expect(row(root, 'headerStyle')!.hidden).toBe(false);
  });

  it('an enum of up to four values stages with one click and saves by its constant', async () => {
    const { root, controller, run } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const radios = [...row(root, 'headerStyle')!.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map(r => r.textContent)).toEqual(['Inside', 'Outside', 'None']);
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    radios[1].click();
    expect(controller.dirtyCount).toBe(1);
    expect(row(root, 'headerStyle')!.classList.contains('chg')).toBe(true);
    // The bar shows the count.
    expect(row(root, 'headerStyle')!.closest<HTMLElement>('.ow-mg-body')!.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('.ow-bar')!.hidden).toBe(false);
    expect(root.querySelector('.ow-bar-long')?.textContent).toBe('1 change');
    await controller.save();
    const steps = run.mock.calls.map(c => c[0] as SaveStep);
    expect(steps[0]).toMatchObject({ route: 'APPLY_CUSTOM_CHANGES', rid: RID, changes: [{ definition: 'headerStyle', accessor: 'headerStyle', kind: 'enum', value: 'OUTSIDE' }] });
  });

  it('a boolean is a switch; a number edits in the row; formatted text opens its editor', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const sw = row(root, 'showToolMenu')!.querySelector<HTMLButtonElement>('button.ui-sw')!;
    expect(sw.getAttribute('aria-checked')).toBe('true');
    sw.click();
    expect(controller.dirtyCount).toBe(1);
    // Formatted text: shown formatted in its field; a click turns it into the editor in place.
    const desc = row(root, 'description')!;
    expect(desc.querySelector('.ow-fld.rich .ow-rich-view')?.innerHTML).toBe('<p>Old <b>text</b></p>');
    expect(desc.classList.contains('full')).toBe(true);
    desc.querySelector<HTMLElement>('.ow-fld.rich')!.click();
    const ed = row(root, 'description')!.querySelector('.ow-fld.rich.open .ow-rich.inline');
    expect(ed).not.toBeNull();
    expect(ed!.querySelector('.ow-pop-btn')).toBeNull();
    expect(row(root, 'description')!.querySelector('.ow-rich-pop')).toBeNull();
    // Leaving without a change stages nothing.
    const area = row(root, 'description')!.querySelector<HTMLElement>('.ow-rich-area')!;
    area.focus();
    area.blur();
    area.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await flush();
    expect(controller.dirtyCount).toBe(1);
    expect(row(root, 'description')!.querySelector('.ow-rich')).toBeNull();
  });

  it('read-only rows say why on hover; the system group is closed', async () => {
    const { root, controller } = mount(inputView(), csSchema('InputView'));
    await controller.open(RID);
    await flush();
    const sys = root.querySelector<HTMLElement>('.ow-mg.ro')!;
    expect(sys.querySelector<HTMLElement>(':scope > .ow-mg-body')!.hidden).toBe(true);
    expect(sys.querySelector('.ow-mg-h')?.getAttribute('aria-expanded')).toBe('false');
    expect(row(root, 'lastModifiedDate')!.classList.contains('can')).toBe(false);
  });
});

describe('date rows of the property mask', () => {
  const ASSET = RID;
  // The fixture's made-up definition RID of approved_at (a DateMethodConfig on Steadfast DEV).
  const APPROVED = '9000000000000000020';
  const asset = (start: string): FullObject => ({
    rid: ASSET, type: 'CeAsset', name: 'Group ERP', businessId: 'group_erp',
    props: { name: t('Group ERP'), start: { kind: 'time', text: start } as PropValue },
    references: {}, overridden: [],
  });
  const schema = () => {
    const s = csSchema('CeAsset');
    s.definitions = { [APPROVED]: { configClass: 'DateMethodConfig' } };
    return s;
  };
  beforeEach(() => setCalendarZone('Europe/Berlin'));
  afterEach(() => setCalendarZone(undefined));

  it('a custom date edits with the date field and saves as a calendar date; "Not set" is offered as Clear', async () => {
    const { root, controller, run } = mount(asset('2026-08-31 22:00:00 UTC'), schema());
    await controller.open(ASSET);
    await flush();
    const r = row(root, APPROVED)!;
    expect(r.classList.contains('can')).toBe(true);
    expect(r.textContent).not.toContain('later version');
    // Already a date field; Clear only while there is a day.
    const input = row(root, APPROVED)!.querySelector<HTMLInputElement>('.ow-fld input[type="date"]')!;
    expect(input.value).toBe('');
    // Empty: "Not set" as every empty field (the CSS shows it while the field is empty and not focused).
    expect(input.classList.contains('empty')).toBe(true);
    expect(row(root, APPROVED)!.querySelector('.ow-date-fld > .ow-date-ph')?.textContent).toBe('Not set');
    expect(row(root, APPROVED)!.querySelector<HTMLElement>('.ow-date-clear')?.hidden).toBe(true);
    input.value = '2026-03-01';
    input.dispatchEvent(new Event('input'));
    expect(input.classList.contains('empty')).toBe(false);
    expect(row(root, APPROVED)!.querySelector<HTMLElement>('.ow-date-clear')?.hidden).toBe(false);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(controller.dirtyCount).toBe(1);
    await controller.save();
    const steps = run.mock.calls.map(c => c[0] as SaveStep);
    expect(steps[0]).toMatchObject({ route: 'APPLY_CUSTOM_CHANGES', changes: [{ definition: APPROVED, accessor: 'approved_at', kind: 'date', value: '2026-03-01' }] });
  });

  it('a value with a time of day on a quarter hour is shown, not edited', async () => {
    const { root, controller } = mount(asset('2026-09-01 12:00:00 UTC'), schema());
    await controller.open(ASSET);
    await flush();
    const r = row(root, 'start')!;
    expect(r.classList.contains('can')).toBe(false);
    expect(r.querySelector('input[type="date"], .ow-pbox')).toBeNull();
    // In the browser's zone, UTC on hover.
    expect(r.textContent).toContain('1 Sep 2026, 14:00');
    expect(r.querySelector('[title*="UTC"]')?.getAttribute('title')).toBe('1 Sep 2026, 12:00:00 UTC');
    // One lock, with the reason.
    const locks = r.querySelectorAll('.ow-mr-lock');
    expect(locks).toHaveLength(1);
    expect(locks[0].getAttribute('title')).toContain('Holds a time of day');
  });

  it('a read-only date with a time keeps its own reason, one lock', async () => {
    const obj = asset('2026-08-31 22:00:00 UTC');
    obj.props.lastModifiedDate = { kind: 'time', text: '2026-10-19 17:16:37 UTC' } as PropValue;
    const { root, controller } = mount(obj, schema());
    await controller.open(ASSET);
    await flush();
    const r = row(root, 'lastModifiedDate')!;
    const locks = r.querySelectorAll('.ow-mr-lock');
    expect(locks).toHaveLength(1);
    expect(locks[0].getAttribute('title')).not.toContain('Holds a time of day');
  });
});
