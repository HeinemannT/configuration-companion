/**
 * Code references in CodeMirror (the Extended Code window, and the object
 * window's in-place editor): the same finder (lib/code-refs), the same
 * batched resolve and the same peek card as the object window's read view.
 *
 * An editor places the caret on a plain click, so:
 *  - hover shows the card;
 *  - Ctrl/Cmd+Click (or Alt+F12 at the caret) peeks the target's code under
 *    the calling line; the same again closes it;
 *  - F12 at the caret, or the peek's open control, hands the target to
 *    `open` (the Extended Code window: another editor window; the object
 *    window's in-place editor: the object window). Where `openObject` is
 *    given, the peek and the card also offer the object window, quieter.
 * Links are underlined on hover only; an unresolved one gets a dashed
 * underline in the error colour.
 *
 * References inside a peek are live too: the peek's code is drawn by the
 * object window's RefUi (code-links.ts), so a click on one of them (with or
 * without Ctrl/Cmd) opens a nested peek below it, to the same depth. The
 * nested state lives in the editor state (`peeks`), keyed by path: each
 * peek has a stable id (`peek:<id>`), and RefUi keys peeks inside it by
 * `<path>/<offset>`. Widgets are rebuilt from it after every change, and a
 * peek whose height changes asks CodeMirror to measure again.
 */

import { cmBindings, isMac } from '../lib/shortcuts'
import { Decoration, EditorView, MatchDecorator, ViewPlugin, WidgetType, closeHoverTooltips, hasHoverTooltips, hoverTooltip, keymap, type DecorationSet } from '@codemirror/view';
import { MapMode, Prec, RangeSetBuilder, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { findCodeRefs, refLabel, type CodeRef } from '../lib/code-refs';
import { CodeRefCache, type CodeRefIo } from '../lib/code-ref-client';
import type { RefTarget } from '../lib/code-ref-resolve';
import { CARD_DELAY_MS, RefUi, countLines, fillRefCard, linesText, notFoundText, readFailure, targetName, typeTile, type RefCtx, type RefUiState } from './code-links';
import { typeLabel } from '../lib/object-window-table';
import { EXPRESSION_READ_HINT, formatCount } from './code-view';

/** `.expression` in the code gets the hover text every surface gives it
 *  (code-view EXPRESSION_READ_HINT); its look comes from the highlighter. */
const expressionHint = (() => {
  const deco = Decoration.mark({ attributes: { title: EXPRESSION_READ_HINT } });
  const matcher = new MatchDecorator({
    regexp: /\.(expression)\b(?!\s*\()/gi,
    decorate: (add, from, _to, match) => { const start = from + 1; add(start, start + match[1].length, deco); },
  });
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = matcher.createDeco(view); }
    update(u: import('@codemirror/view').ViewUpdate) { this.decorations = matcher.updateDeco(u, this.decorations); }
  }, { decorations: v => v.decorations });
})();
import { escapeLayers } from '../lib/escape-layers';

export interface CodeRefLinksOptions {
  /** Transport for a cache of its own, or a cache to share. */
  io?: CodeRefIo;
  cache?: CodeRefCache;
  /** Go to the target. `line`: the calling line in this editor's text;
   *  `ref`: the reference that was used (its trailing code property names
   *  the property to open, when it has one). */
  open(target: RefTarget, line: number, ref?: CodeRef): void;
  /** Accessible name of the open control; default "Open X in the object
   *  window". */
  openLabel?(name: string): string;
  /** Its text in the preview's header; default "Open". */
  openText?: string;
  /** A second, quieter open in the peeks and the card: the object window. */
  openObject?(target: RefTarget, line: number): void;
}

const PEEK_LINES = 12;
/** No card right after a press in the code: the press places a caret or
 *  opens a preview, and a card appearing under it would cover that. */
const AFTER_PRESS_MS = 450;

/** One open peek under a calling line: the reference's start in the text
 *  (mapped through edits) and an id that keys the peeks nested inside it. */
export interface OpenPeek { pos: number; id: number }

export interface PeekState {
  open: readonly OpenPeek[];
  /** Next peek id. */
  next: number;
  /** Bumped whenever a nested peek opens, closes, folds or shows all. */
  version: number;
  /** Peeks nested inside the open ones (RefUi's state, keys `peek:<id>/…`). */
  nested: RefUiState;
}

/** A cache answer arrived: redraw decorations and peeks. */
const refsChanged = StateEffect.define<null>();
/** Toggle the peek of the reference that starts at `pos`. */
export const togglePeek = StateEffect.define<number>();
/** RefUi changed the nested state (it mutates `nested` in place, then asks
 *  for a redraw). */
export const nestedPeeksChanged = StateEffect.define<null>();

export const peekPath = (id: number): string => `peek:${id}`;

const emptyNested = (): RefUiState => ({ peeks: new Set(), full: new Set(), folded: new Set(), calls: new Set() });

/** The nested state without the keys of the peek `path` and below it. */
export function pruneNested(nested: RefUiState, path: string): RefUiState {
  const keep = (set: Set<string>) => new Set([...set].filter(k => k !== path && !k.startsWith(`${path}/`)));
  return { peeks: keep(nested.peeks), full: keep(nested.full), folded: keep(nested.folded), calls: new Set(nested.calls) };
}

export const peeks = StateField.define<PeekState>({
  create: () => ({ open: [], next: 1, version: 0, nested: emptyNested() }),
  update(value, tr) {
    let { open, next, version, nested } = value;
    if (tr.docChanged) {
      // A peek whose reference lost its first character (deleted, or the
      // whole document replaced) closes.
      const kept: OpenPeek[] = [];
      for (const p of open) {
        const pos = tr.changes.mapPos(p.pos, 1, MapMode.TrackAfter);
        if (pos == null) nested = pruneNested(nested, peekPath(p.id));
        else kept.push({ pos, id: p.id });
      }
      if (kept.length !== open.length || kept.some((p, i) => p.pos !== open[i].pos)) open = kept;
    }
    for (const e of tr.effects) {
      if (e.is(togglePeek)) {
        const at = open.find(p => p.pos === e.value);
        if (at) {
          open = open.filter(p => p !== at);
          nested = pruneNested(nested, peekPath(at.id));
        } else {
          open = [...open, { pos: e.value, id: next++ }];
        }
        version++;
      } else if (e.is(nestedPeeksChanged)) {
        version++;
      }
    }
    return open === value.open && next === value.next && version === value.version && nested === value.nested
      ? value : { open, next, version, nested };
  },
});

function refAt(refs: readonly CodeRef[], pos: number): CodeRef | undefined {
  return refs.find(r => pos >= r.start && pos <= r.end);
}

/** What a peek widget needs from its extension. */
interface PeekHost {
  cache: CodeRefCache;
  ui(view: EditorView): RefUi;
  open(target: RefTarget, line: number, ref?: CodeRef): void;
  openLabel(name: string): string;
  /** The open button's text in the preview's header. */
  openText: string;
  openObject?(target: RefTarget, line: number): void;
}

/** The size watcher of each peek element (disconnected when CodeMirror
 *  removes the element). */
const observers = new WeakMap<HTMLElement, ResizeObserver>();

class PeekWidget extends WidgetType {
  constructor(private readonly ref: CodeRef, private readonly id: number, private readonly version: string,
    private readonly host: PeekHost) { super(); }

  eq(other: PeekWidget): boolean {
    return other.ref.key === this.ref.key && other.ref.start === this.ref.start && other.id === this.id && other.version === this.version;
  }

  toDOM(view: EditorView): HTMLElement {
    const { cache } = this.host;
    const r = cache.ref(this.ref.key);
    const box = document.createElement('div');
    box.className = 'ow-peek cm-ref-peek';
    box.dataset.key = peekPath(this.id);
    box.setAttribute('role', 'group');
    // Anything inside that changes height (code arriving, a nested peek, a
    // fold) is measured again, so the lines below stay where they belong.
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(() => view.requestMeasure());
      observer.observe(box);
      observers.set(box, observer);
    }
    if (r && r !== 'pending' && !r.found && r.error !== undefined) {
      box.append(readFailure(refLabel(this.ref), r.error, () => { void cache.retry([this.ref.key]); }, 'ow-peek-note'));
      return box;
    }
    if (!r || r === 'pending' || !r.found) {
      box.textContent = r && r !== 'pending' ? notFoundText(this.ref) : 'Looking up…';
      return box;
    }
    const t = r.target;
    const code = cache.code(t.rid);
    if (!code) void cache.requestCode(t.rid, t.codeProp);
    box.setAttribute('aria-label', `Code of ${targetName(t)}, ${typeLabel(t.type)}, called on line ${this.ref.line}`);
    const head = document.createElement('div');
    head.className = 'ow-peek-h';
    const span = (cls: string, text: string) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; return s; };
    const ui = this.host.ui(view);
    const st = view.state.field(peeks);
    const path = peekPath(this.id);
    const full = st.nested.full.has(path);
    const total = code?.text != null ? countLines(code.text) : 0;
    const nm = span('nm', targetName(t));
    // The name gets the room; type and ID are on hover (as on the card).
    nm.title = [targetName(t), typeLabel(t.type), t.businessId && t.businessId !== targetName(t) ? t.businessId : ''].filter(Boolean).join(' · ');
    head.append(typeTile(t.type), nm,
      span('cnt', code?.text != null ? linesText(full ? total : Math.min(total, PEEK_LINES), total) : ''));
    const acts = span('acts', '');
    const mk = (label: string, text: string, fn: () => void, cls = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `cm-ref-btn${cls ? ` ${cls}` : ''}`;
      b.textContent = text;
      b.setAttribute('aria-label', label);
      b.title = label;
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('click', e => { e.preventDefault(); fn(); });
      return b;
    };
    // The same actions as the card's buttons, with the same names on hover.
    acts.append(mk(`${this.host.openLabel(targetName(t))} (F12)`, this.host.openText, () => this.host.open(t, this.ref.line, this.ref)));
    const openObject = this.host.openObject;
    if (openObject) acts.append(mk(`Open ${targetName(t)} in the object window`, 'Object window', () => openObject(t, this.ref.line), 'cm-ref-btn--quiet'));
    acts.append(mk(`Close the peek of ${targetName(t)}`, '×', () => view.dispatch({ effects: togglePeek.of(this.ref.start) })));
    head.append(acts);
    box.append(head);
    if (!code || code.loading) box.append(span('ow-peek-note', 'Loading code…'));
    else if (code.error) box.append(readFailure('The code', code.error, () => { void cache.requestCode(t.rid, t.codeProp); }, 'ow-peek-note'));
    else if (code.text == null) box.append(span('ow-peek-note', 'No code.'));
    else {
      // The peek's code with live references: RefUi draws the links and the
      // peeks nested under their lines.
      const ctx: RefCtx = { rid: t.rid, prop: code.prop ?? t.codeProp ?? 'expression', path, chain: [], depth: 1 };
      const v = ui.code(code.text.replace(/\r?\n$/, ''), ctx, {
        label: targetName(t),
        ...(full ? {} : { maxLines: PEEK_LINES }),
        more: hidden => {
          const row = span('ow-more', `${formatCount(hidden)} more lines `);
          row.append(mk(`Show all ${formatCount(total)} lines of ${targetName(t)}`, 'Show all', () => {
            view.state.field(peeks).nested.full.add(path);
            view.dispatch({ effects: nestedPeeksChanged.of(null) });
          }, 'cm-ref-btn--more'));
          return row;
        },
      });
      v.el.removeAttribute('tabindex');
      box.append(v.el);
      // Ask for the references just drawn (one request), re-anchor the card.
      queueMicrotask(() => ui.flush());
    }
    return box;
  }

  destroy(dom: HTMLElement): void {
    observers.get(dom)?.disconnect();
    observers.delete(dom);
  }

  get estimatedHeight(): number { return 120; }

  ignoreEvent(): boolean { return true; }
}

/** The extension plus its cache (the caller may share the cache). */
export function codeRefLinks(opts: CodeRefLinksOptions): {
  extension: Extension;
  cache: CodeRefCache;
  /** The reference the hover card would show at `pos`; null: no card (no
   *  reference there, its preview is open, or the code was just pressed). */
  hoverAt(view: EditorView, pos: number): CodeRef | null;
} {
  const views = new Set<EditorView>();
  const notify = () => { for (const v of views) v.dispatch({ effects: refsChanged.of(null) }); };
  const cache = opts.cache ?? new CodeRefCache(opts.io ?? { resolve: () => Promise.resolve({}), read: () => Promise.resolve({ objects: {}, errors: {} }) });
  let unsubscribe: (() => void) | null = null;
  const uis = new WeakMap<EditorView, RefUi>();

  /** The calling line in the editor's text of the peek a RefUi path is in. */
  const callingLine = (view: EditorView, path: string): number => {
    const id = Number(/^peek:(\d+)/.exec(path)?.[1]);
    const p = view.state.field(peeks).open.find(x => x.id === id);
    return p ? view.state.doc.lineAt(Math.min(p.pos, view.state.doc.length)).number : 1;
  };

  const host: PeekHost = {
    cache,
    open: (t, line, ref) => opts.open(t, line, ref),
    openLabel: name => opts.openLabel?.(name) ?? `Open ${name} in the object window`,
    openText: opts.openText ?? 'Open',
    ...(opts.openObject ? { openObject: (t: RefTarget, line: number) => opts.openObject?.(t, line) } : {}),
    ui(view) {
      let ui = uis.get(view);
      if (!ui) {
        ui = new RefUi({
          cache: () => cache,
          state: () => view.state.field(peeks, false)?.nested ?? null,
          rerender: () => view.dispatch({ effects: nestedPeeksChanged.of(null) }),
          gestures: 'editor',
          // A reference inside a peek: the line that called the peek is the
          // place to come back to.
          open: (t, ref, ctx) => opts.open(t, callingLine(view, ctx.path), ref),
          openLabel: name => host.openLabel(name),
          ...(opts.openObject ? { openObject: (t: RefTarget, _ref: CodeRef, ctx: RefCtx) => opts.openObject?.(t, callingLine(view, ctx.path)) } : {}),
        }, view.dom.ownerDocument.body, { cardId: 'cm-ref-card' });
        uis.set(view, ui);
      }
      return ui;
    },
  };

  const build = (state: EditorState): { deco: DecorationSet; refs: CodeRef[] } => {
    const refs = findCodeRefs(state.doc.toString());
    void cache.request(refs.map(r => r.key));
    const st = state.field(peeks);
    const items: Array<{ from: number; to: number; deco: Decoration }> = [];
    for (const r of refs) {
      const rs = cache.ref(r.key);
      const cls = rs && rs !== 'pending' && !rs.found ? 'cm-xref cm-xref-nf' : 'cm-xref';
      items.push({ from: r.start, to: r.end, deco: Decoration.mark({ class: cls }) });
      const open = st.open.find(p => p.pos === r.start);
      if (open) {
        const line = state.doc.lineAt(r.start);
        const widget = new PeekWidget(r, open.id, `${cache.version}:${st.version}`, host);
        items.push({ from: line.to, to: line.to, deco: Decoration.widget({ widget, block: true, side: 1 }) });
      }
    }
    items.sort((a, b) => a.from - b.from || (a.to - a.from) - (b.to - b.from));
    const b = new RangeSetBuilder<Decoration>();
    for (const it of items) b.add(it.from, it.to, it.deco);
    return { deco: b.finish(), refs };
  };

  // Block widgets (the peeks) must come from state, not from a plugin.
  const field = StateField.define<{ deco: DecorationSet; refs: CodeRef[] }>({
    create: state => build(state),
    update(value, tr) {
      if (tr.docChanged || tr.effects.some(e => e.is(refsChanged) || e.is(togglePeek) || e.is(nestedPeeksChanged))) return build(tr.state);
      return value;
    },
    provide: f => EditorView.decorations.from(f, v => v.deco),
  });

  /** Escape: the card, then the innermost nested peek, then the last peek. */
  const escape = (view: EditorView): boolean => {
    if (hasHoverTooltips(view.state)) { view.dispatch({ effects: closeHoverTooltips }); return true; }
    if (uis.get(view)?.escape()) return true;
    const open = view.state.field(peeks).open;
    if (!open.length) return false;
    view.dispatch({ effects: togglePeek.of(open[open.length - 1].pos) });
    view.focus();
    return true;
  };

  /** No card before this time (a press in the code, a link used). */
  let quietUntil = 0;
  /** Close the card (the CodeMirror one and RefUi's, inside previews). */
  const dismiss = (view: EditorView) => {
    if (hasHoverTooltips(view.state)) view.dispatch({ effects: closeHoverTooltips });
    uis.get(view)?.hideCard();
  };
  /** Close the card and keep it closed for a moment. */
  const hush = (view: EditorView) => {
    quietUntil = Date.now() + AFTER_PRESS_MS;
    dismiss(view);
  };

  const plugin = ViewPlugin.fromClass(class {
    private readonly unregister: () => void;
    private readonly unlisten: () => void;
    constructor(readonly view: EditorView) {
      views.add(view);
      unsubscribe ??= cache.subscribe(notify);
      // Escape pressed inside a peek (the editor's keymap does not see it):
      // back out of the peeks before the window closes.
      const doc = view.dom.ownerDocument;
      this.unregister = escapeLayers(doc).register({
        kind: 'peek', name: 'code-ref-peek',
        isOpen: () => (view.state.field(peeks, false)?.open.length ?? 0) > 0 || !!uis.get(view)?.busy,
        close: () => escape(view),
      });
      // The card belongs to the pointer and to this window: it closes when
      // the pointer leaves the window or the window loses focus (to the other
      // editor window or the page), never left behind over them.
      const win = doc.defaultView;
      const away = () => dismiss(view);
      win?.addEventListener('blur', away);
      doc.documentElement.addEventListener('mouseleave', away);
      this.unlisten = () => {
        win?.removeEventListener('blur', away);
        doc.documentElement.removeEventListener('mouseleave', away);
      };
    }
    destroy() {
      this.unlisten();
      this.unregister();
      uis.get(this.view)?.destroy();
      uis.delete(this.view);
      views.delete(this.view);
      if (!views.size) { unsubscribe?.(); unsubscribe = null; }
    }
  });

  const refsOf = (view: EditorView) => view.state.field(field, false)?.refs ?? findCodeRefs(view.state.doc.toString());
  const peekAt = (view: EditorView, pos: number): boolean => {
    const ref = refAt(refsOf(view), pos);
    if (!ref) return false;
    const r = cache.ref(ref.key);
    if (!r || r === 'pending' || !r.found) return false;
    // No code to show: open the object instead of doing nothing.
    if (!r.target.codeProp) { (opts.openObject ?? opts.open)(r.target, ref.line, ref); return true; }
    const opening = !view.state.field(peeks).open.some(p => p.pos === ref.start);
    const line = view.state.doc.lineAt(ref.start);
    hush(view);
    view.dispatch({
      effects: [togglePeek.of(ref.start), closeHoverTooltips,
        ...(opening ? [EditorView.scrollIntoView(Math.min(line.to + 1, view.state.doc.length), { y: 'nearest', yMargin: 240 })] : [])],
    });
    return true;
  };
  const openAt = (view: EditorView, pos: number): boolean => {
    const ref = refAt(refsOf(view), pos);
    const r = ref ? cache.ref(ref.key) : undefined;
    if (!ref || !r || r === 'pending' || !r.found) return false;
    hush(view);
    opts.open(r.target, ref.line, ref);
    return true;
  };

  const hoverAt = (view: EditorView, pos: number): CodeRef | null => {
    if (Date.now() < quietUntil) return null;
    const ref = refAt(refsOf(view), pos);
    if (!ref) return null;
    // Its code is open below the line: the card would only repeat it.
    if (view.state.field(peeks).open.some(p => p.pos === ref.start)) return null;
    return ref;
  };

  const hover = hoverTooltip((view, pos) => {
    const ref = hoverAt(view, pos);
    if (!ref) return null;
    return {
      pos: ref.start, end: ref.end, above: false,
      create: () => {
        const dom = document.createElement('div');
        dom.className = 'cm-ref-card-host';
        const card = document.createElement('div');
        dom.append(card);
        const close = () => hush(view);
        const openObject = opts.openObject;
        // The card's open button does what F12 at the caret does; the object
        // window is the second, quieter button where it is offered.
        const fill = () => fillRefCard(card, ref, cache, 'editor', t => {
          close();
          opts.open(t, ref.line, ref);
        }, {
          openLabel: host.openLabel,
          ...(openObject ? { openObject: (t: RefTarget) => { close(); openObject(t, ref.line); } } : {}),
        });
        fill();
        // The card fills in as the identity and the code arrive.
        const timer = window.setInterval(fill, 250);
        return { dom, destroy: () => window.clearInterval(timer) };
      },
    };
  }, { hoverTime: CARD_DELAY_MS });

  const extension: Extension = [
    peeks,
    field,
    plugin,
    expressionHint,
    hover,
    EditorView.domEventHandlers({
      mousedown(e, view) {
        // Any press in the code closes the card: it places a caret, starts a
        // selection or opens a preview, and the card must not cover that.
        if ((e.target as Element | null)?.closest?.('.cm-tooltip')) return false;
        hush(view);
        if (!(isMac() ? e.metaKey : e.ctrlKey) || e.button !== 0) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos == null || !peekAt(view, pos)) return false;
        e.preventDefault();
        return true;
      },
    }),
    keymap.of(cmBindings([
      { id: 'codeRef.peek', run: view => peekAt(view, view.state.selection.main.head) },
      { id: 'codeRef.open', run: view => openAt(view, view.state.selection.main.head) },
    ]).map(b => ({ ...b, preventDefault: false }))),
    // Escape closes the innermost thing first: the card, then the last peek;
    // only then may it reach the editor's own Escape (closing the window).
    Prec.highest(keymap.of([{ key: 'Escape', run: escape }])),
  ];
  return { extension, cache, hoverAt };
}
