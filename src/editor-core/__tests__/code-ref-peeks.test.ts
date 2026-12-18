// @vitest-environment happy-dom
/**
 * Peeks in the Extended Code editor (code-ref-links.ts): references inside a
 * peek are live, a click on one opens a nested peek below it (RefUi, the
 * object window's peeks), and the nested state lives in the editor state,
 * keyed by path under a stable peek id: it survives widget rebuilds and edits
 * above the peek, and goes with the peek that holds it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { codeRefLinks, nestedPeeksChanged, peekPath, peeks, pruneNested, togglePeek } from '../code-ref-links';
import type { CodeRefCache, TargetCode } from '../../lib/code-ref-client';
import type { RefTarget } from '../../lib/code-ref-resolve';

const target = (rid: string, name: string): RefTarget => ({ rid, type: 'ExtendedExpression', name, businessId: name, codeProp: 'expression' });
const TARGETS: Record<string, RefTarget> = {
  't.outer': target('9223372036854775801', 'outer'),
  't.inner': target('9223372036854775802', 'inner'),
  't.deep': target('9223372036854775803', 'deep'),
};
const CODE: Record<string, TargetCode> = {
  '9223372036854775801': { prop: 'expression', text: 'a := 1\nb := t.inner\n' },
  '9223372036854775802': { prop: 'expression', text: 'c := t.deep' },
  '9223372036854775803': { prop: 'expression', text: 'd := 4' },
};

function fakeCache(): CodeRefCache {
  return {
    version: 1,
    ref: (key: string) => (TARGETS[key] ? { found: true, target: TARGETS[key] } : { found: false }),
    code: (rid: string) => CODE[rid],
    requestCode: vi.fn(async () => undefined),
    request: vi.fn(async () => undefined),
    retry: vi.fn(async () => undefined),
    subscribe: () => () => undefined,
  } as unknown as CodeRefCache;
}

const DOC = 'x := 1\ny := t.outer\n';
const OUTER = DOC.indexOf('t.outer');

function setup() {
  const open = vi.fn();
  const openObject = vi.fn();
  const { extension } = codeRefLinks({ cache: fakeCache(), open, openObject, openLabel: n => `Open ${n} in the Extended Code editor` });
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new EditorView({ state: EditorState.create({ doc: DOC, extensions: [extension] }), parent });
  return { view, open, openObject };
}

afterEach(() => { document.body.replaceChildren(); });

describe('nested peek state', () => {
  it('a peek gets a stable id; edits above it keep the id and the nested state', () => {
    const { view } = setup();
    view.dispatch({ effects: togglePeek.of(OUTER) });
    const st = view.state.field(peeks);
    expect(st.open).toEqual([{ pos: OUTER, id: 1 }]);
    st.nested.peeks.add(`${peekPath(1)}/7`);
    view.dispatch({ effects: nestedPeeksChanged.of(null) });
    view.dispatch({ changes: { from: 0, insert: '// note\n' } });
    const after = view.state.field(peeks);
    expect(after.open).toEqual([{ pos: OUTER + 8, id: 1 }]);
    expect([...after.nested.peeks]).toEqual(['peek:1/7']);
    view.destroy();
  });

  it('closing a peek drops what was nested inside it, and only that', () => {
    const nested = { peeks: new Set(['peek:1/7', 'peek:1/7/3', 'peek:2/5', 'peek:10/1']), full: new Set(['peek:1']), folded: new Set(['peek:1/7']), calls: new Set<string>() };
    const pruned = pruneNested(nested, 'peek:1');
    expect([...pruned.peeks]).toEqual(['peek:2/5', 'peek:10/1']);
    expect(pruned.full.size).toBe(0);
    expect(pruned.folded.size).toBe(0);
    // The input is not changed (a stale widget cannot bring keys back).
    expect(nested.peeks.size).toBe(4);
  });

  it('deleting the calling reference closes its peek and its nested peeks', () => {
    const { view } = setup();
    view.dispatch({ effects: togglePeek.of(OUTER) });
    view.state.field(peeks).nested.peeks.add('peek:1/7');
    view.dispatch({ changes: { from: OUTER, to: OUTER + 't.outer'.length } });
    const st = view.state.field(peeks);
    expect(st.open).toEqual([]);
    expect(st.nested.peeks.size).toBe(0);
    view.destroy();
  });
});

describe('references inside a peek', () => {
  it('are live: a click opens a nested peek below, again inside it, and the state survives a rebuild', async () => {
    const { view } = setup();
    view.dispatch({ effects: togglePeek.of(OUTER) });
    const top = view.dom.querySelector<HTMLElement>('.cm-ref-peek')!;
    expect(top).not.toBeNull();
    const inner = [...top.querySelectorAll<HTMLElement>('.ow-xref')].find(a => a.textContent === 't.inner')!;
    expect(inner).toBeDefined();
    // A Ctrl/Cmd+Click is the editor's peek gesture: it shows the code too, never opens.
    inner.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true, metaKey: true }));
    const key = `peek:1/${'a := 1\nb := '.length}`;
    expect([...view.state.field(peeks).nested.peeks]).toEqual([key]);
    const nested = view.dom.querySelector<HTMLElement>(`.cm-ref-peek .ow-peek[data-key="${key}"]`)!;
    expect(nested).not.toBeNull();
    expect(nested.textContent).toContain('c := t.deep');

    // One level deeper.
    const deep = [...nested.querySelectorAll<HTMLElement>('.ow-xref')].find(a => a.textContent === 't.deep')!;
    deep.click();
    expect(view.state.field(peeks).nested.peeks.size).toBe(2);
    expect(view.dom.textContent).toContain('d := 4');

    // An unrelated transaction rebuilds the decorations: the nested peeks stay.
    view.dispatch({ changes: { from: 0, insert: ' ' } });
    expect(view.dom.querySelectorAll('.cm-ref-peek .ow-peek')).toHaveLength(2);
    view.destroy();
  });

  it('the open controls: the editor first, the object window second and quieter', () => {
    const { view, open, openObject } = setup();
    view.dispatch({ effects: togglePeek.of(OUTER) });
    const buttons = [...view.dom.querySelectorAll<HTMLButtonElement>('.cm-ref-peek > .ow-peek-h .cm-ref-btn')];
    expect(buttons.map(b => b.textContent)).toEqual(['Open', 'Object window', '×']);
    expect(buttons[0].getAttribute('aria-label')).toBe('Open outer in the Extended Code editor (F12)');
    expect(buttons[1].classList.contains('cm-ref-btn--quiet')).toBe(true);
    buttons[0].click();
    expect(open).toHaveBeenCalledWith(TARGETS['t.outer'], 2, expect.objectContaining({ key: 't.outer' }));
    buttons[1].click();
    expect(openObject).toHaveBeenCalledWith(TARGETS['t.outer'], 2);

    // A nested peek's open goes to the editor too, with the line that called the outer peek.
    const inner = [...view.dom.querySelectorAll<HTMLElement>('.ow-xref')].find(a => a.textContent === 't.inner')!;
    inner.click();
    const nestedOpen = view.dom.querySelector<HTMLButtonElement>('.cm-ref-peek .ow-peek .acts .ui-ibtn')!;
    expect(nestedOpen.getAttribute('aria-label')).toMatch(/^Open inner in the Extended Code editor/);
    nestedOpen.click();
    expect(open).toHaveBeenLastCalledWith(TARGETS['t.inner'], 2, expect.objectContaining({ key: 't.inner' }));
    view.destroy();
  });

  it('Escape closes the innermost nested peek first, then the peek', () => {
    const { view } = setup();
    view.dispatch({ effects: togglePeek.of(OUTER) });
    [...view.dom.querySelectorAll<HTMLElement>('.ow-xref')].find(a => a.textContent === 't.inner')!.click();
    expect(view.state.field(peeks).nested.peeks.size).toBe(1);
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(view.state.field(peeks).nested.peeks.size).toBe(0);
    expect(view.state.field(peeks).open).toHaveLength(1);
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(view.state.field(peeks).open).toHaveLength(0);
    view.destroy();
  });
});

describe('the hover card and the preview (audit r21b item 1)', () => {
  function setupHover() {
    const { extension, hoverAt } = codeRefLinks({ cache: fakeCache(), open: vi.fn(), openObject: vi.fn() });
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new EditorView({ state: EditorState.create({ doc: DOC, extensions: [extension] }), parent });
    return { view, hoverAt };
  }

  it('shows no card for a reference whose preview is open', () => {
    const { view, hoverAt } = setupHover();
    expect(hoverAt(view, OUTER + 2)?.key).toBe('t.outer');
    view.dispatch({ effects: togglePeek.of(OUTER) });
    expect(hoverAt(view, OUTER + 2)).toBeNull();
    view.destroy();
  });

  it('a press in the code (a Ctrl+click too) keeps the card away for a moment', () => {
    vi.useFakeTimers();
    try {
      const { view, hoverAt } = setupHover();
      view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 1, clientY: 1 }));
      expect(hoverAt(view, OUTER + 2)).toBeNull();
      vi.advanceTimersByTime(500);
      expect(hoverAt(view, OUTER + 2)?.key).toBe('t.outer');
      view.destroy();
    } finally { vi.useRealTimers(); }
  });

  it("the card inside a preview closes on a press elsewhere and when the window loses focus", () => {
    const { view } = setup();
    view.dispatch({ effects: togglePeek.of(OUTER) });
    const card = () => document.getElementById('cm-ref-card')!;
    // The card is open (as after a hover on a reference inside the preview).
    card().hidden = false;
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(card().hidden).toBe(true);
    card().hidden = false;
    window.dispatchEvent(new Event('blur'));
    expect(card().hidden).toBe(true);
    view.destroy();
  });
});

describe('the preview header (audit r21b item 10)', () => {
  it('names the open "Open beside" in the editor, keeps the name and puts the ID on hover', () => {
    const { extension } = codeRefLinks({ cache: fakeCache(), open: vi.fn(), openObject: vi.fn(), openLabel: n => `Open beside: ${n} in the Extended Code editor`, openText: 'Open beside' });
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new EditorView({ state: EditorState.create({ doc: DOC, extensions: [extension] }), parent });
    view.dispatch({ effects: togglePeek.of(OUTER) });
    const head = view.dom.querySelector<HTMLElement>('.cm-ref-peek > .ow-peek-h')!;
    expect([...head.querySelectorAll('.cm-ref-btn')].map(b => [b.textContent, b.getAttribute('title')])).toEqual([
      ['Open beside', 'Open beside: outer in the Extended Code editor (F12)'],
      ['Object window', 'Open outer in the object window'],
      ['×', 'Close the peek of outer'],
    ]);
    expect(head.querySelector('.ui-id')).toBeNull();
    expect(head.querySelector('.nm')!.getAttribute('title')).toBe('outer · Extended expression');
    view.destroy();
  });
});
