// @vitest-environment happy-dom
/** A code search hit in long code (above the inline limit: only the head is
 *  drawn) lands on its line: the code is drawn to it and the line marked.
 *  The block's controls stay those of long code. */
import { describe, expect, it, vi } from 'vitest';
import type { FullObject, PropValue } from '../../lib/object-read';
import type { ObjectRootPayload } from '../../lib/object-window';
import { ObjectWindowView, type ViewHandlers } from '../window/view';
import { ObjectWindowController, type ObjectWindowSource } from '../window/controller';

const EXPR = '9223372036854775807';
const OTHER = '9223372036854775801';
const code = (text: string): PropValue => ({ kind: 'code', text });
// "Board report": 533 lines, over the 20,000 characters drawn inline.
const lines = Array.from({ length: 533 }, (_, i) => (i === 178 ? '_d := today' : `_row${i} := "a line of the board report, long enough"`)).join('\n');
const ROOT: FullObject = { rid: EXPR, type: 'ExtendedExpression', name: 'Board report', businessId: 'board_report',
  props: { name: { kind: 'text', text: 'Board report' }, expression: code(lines) }, references: {}, overridden: [] };
const payload = (root: FullObject): ObjectRootPayload => ({ rid: root.rid, root, rows: [], nodes: {}, posts: 1, ms: 1 });

function mount() {
  const src: ObjectWindowSource = {
    openRoot: vi.fn(async (rid: string) => payload(rid === EXPR ? ROOT : { ...ROOT, rid: OTHER, name: 'Other' })),
    readSummaries: vi.fn(async () => []), fieldList: vi.fn(async () => []),
    readObjects: vi.fn(async () => ({ objects: {}, errors: {} })), run: vi.fn(async () => ({ ok: true })),
  };
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  let controller!: ObjectWindowController;
  const toOrigin = vi.fn();
  const findReferences = vi.fn();
  const searchCode = vi.fn();
  const handlers: ViewHandlers = {
    navigate: rid => { void controller.open(rid); }, back: () => { void controller.back(); }, forward: () => { void controller.forward(); },
    retry: vi.fn(), copy: vi.fn(), openInEditor: vi.fn(), openBlueprint: vi.fn(), edit: vi.fn(), revert: vi.fn(), toggleReset: vi.fn(),
    discard: vi.fn(), save: vi.fn(), setTarget: vi.fn(), compare: vi.fn(), access: vi.fn(),
    selectionChanged: (sel, trail, via) => controller.selectionChanged(sel, trail, via), neighbour: dir => controller.neighbour(dir),
    toOrigin, findReferences, searchCode,
  };
  const onOrigin = vi.fn();
  const view = new ObjectWindowView(root, handlers);
  controller = new ObjectWindowController(view, src, { onOrigin });
  return { root, controller, toOrigin, onOrigin, findReferences, searchCode };
}

const origin = { kind: 'search' as const, label: 'Search: today', mode: 'text' as const, query: 'today' };

describe('landing in long code', () => {
  it('draws the code to the hit and marks line 179', async () => {
    expect(lines.length).toBeGreaterThan(20_000);
    const { root, controller } = mount();
    await controller.land(EXPR, undefined, { focus: { prop: 'expression', line: 179 }, origin });
    const hot = root.querySelector('.ow-ln.hot');
    expect(hot?.querySelector('.n')?.textContent).toBe('179');
    expect(hot?.textContent).toContain('_d := today');
  });

  it('keeps the controls of long code: no Copy or Edit, the editor opens it', async () => {
    const { root, controller } = mount();
    await controller.land(EXPR, undefined, { focus: { prop: 'expression', line: 520 }, origin });
    expect(root.querySelector('.ow-ln.hot .n')?.textContent).toBe('520');
    const blk = root.querySelector('.ow-ln.hot')!.closest('.ow-blk')!;
    const labels = [...blk.querySelectorAll('.ow-blk-h button')].map(b => b.getAttribute('aria-label') ?? b.textContent);
    expect(labels).not.toContain('Copy code');
    expect(labels).toContain('Open in editor');
    expect(blk.querySelector('.cnt')?.textContent).toMatch(/^533 lines · .* chars$/);
  });
});
