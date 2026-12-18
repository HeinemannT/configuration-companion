/**
 * CSS integrity locks for the INJECTED stylesheets. A single unclosed comment
 * swallows every rule up to the next comment terminator — that failure silently
 * destroyed the .crev-eo-host position:fixed (2026-07-06) and left the floating
 * editor in document flow under the widgets. The SAME class of break drops the
 * badges (.crev-label) and their positioning context (.crev-outline) into normal
 * flow, piling them up in the lower-left of the page — the reported "badges leaking
 * into the page" symptom. These tests strip comments the way a CSS parser does and
 * assert that every load-bearing overlay rule survives intact.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILES = ['src/content-overlay.css', 'src/content-blueprint.css', 'src/content-pointtell.css'];

/** Every rule whose loss lets an overlay element leak into page flow. `selector`
 *  is matched as a standalone base rule (selector directly followed by `{ … }`),
 *  and each `must` substring has to survive comment-stripping. NB: content-overlay
 *  uses spaced declarations (`position: fixed`); content-blueprint is compact
 *  (`position:absolute`) — the tokens below match each file's actual style. */
const LOAD_BEARING: Array<{ file: string; selector: string; must: string[] }> = [
  // content-overlay.css — every element injected into the host page and positioned
  // by this sheet: outline context, badges, hover card, editor host,
  // drag snap-ghost, toast container. Losing any one's position drops it
  // into document flow (the lower-left leak).
  { file: 'src/content-overlay.css',   selector: '.crev-outline',         must: ['position: relative'] },
  { file: 'src/content-overlay.css',   selector: '.crev-label',           must: ['position: absolute', 'z-index'] },
  { file: 'src/content-overlay.css',   selector: '.crev-label.crev-page-label', must: ['position: static !important', 'display: inline-flex'] },
  { file: 'src/content-overlay.css',   selector: '.crev-label.crev-label--inline-start', must: ['position: static !important', 'display: inline-flex'] },
  // A new badge is hidden until placed; nothing animates its first placement.
  { file: 'src/content-overlay.css',   selector: '.crev-label.crev-label--placing', must: ['visibility: hidden', 'transition: none'] },
  { file: 'src/content-overlay.css',   selector: '#crev-tooltip',       must: ['position: fixed', 'z-index', '2147483644'] },
  { file: 'src/content-overlay.css',   selector: '.crev-eo-host',         must: ['position: fixed', 'z-index'] },
  { file: 'src/content-overlay.css',   selector: '.crev-eo-snap-ghost',   must: ['position: fixed', 'z-index'] },
  { file: 'src/content-overlay.css',   selector: '#crev-toast-container',  must: ['position: fixed', 'z-index'] },
  // Inspect outline frame and the locate spot: position and z-index are inline
  // (content-outline.ts, content-current.ts); the sheet keeps them click-through.
  { file: 'src/content-overlay.css',   selector: '.crev-frame',           must: ['pointer-events: none', 'inset: 0'] },
  { file: 'src/content-overlay.css',   selector: '#crev-locate-spot',     must: ['pointer-events: none'] },
  // Input view member badges sit on (often inside) BMP buttons: position comes from
  // .crev-label above; these keep the badge to the stub and its code mark, so it
  // never grows a rail over the button's caption. The card's code never widens it.
  { file: 'src/content-overlay.css',   selector: '.crev-input-member-label .crev-meta > .crev-sub--code', must: ['display: none'] },
  // The dot has no room for the code mark; a member with code gets a violet rim instead.
  { file: 'src/content-overlay.css',   selector: '.crev-label--dot .crev-member-code', must: ['display: none'] },
  { file: 'src/content-overlay.css',   selector: '.crev-input-member-label.crev-label--dot .crev-stub:has(.crev-member-code)', must: ['#8a3ffc'] },
  { file: 'src/content-overlay.css',   selector: '#crev-tooltip .ow-code', must: ['overflow: hidden'] },
  // content-blueprint.css — the full-page editing layer
  { file: 'src/content-blueprint.css', selector: '#crev-blueprint-layer', must: ['position:absolute', 'z-index'] },
  // Point and tell: the layer's floor. Its bar, pins, note field and the pointer surface set position and
  // z-index inline in JS (content-pointtell/*), asserted in content-pointtell/__tests__/layer.test.ts.
  { file: 'src/content-pointtell.css', selector: '#crev-pointtell-layer', must: ['position:absolute', 'z-index', 'pointer-events:none'] },
  // The ink canvas is positioned inline (content-pointtell/ink-canvas.ts); the sheet keeps it click-through
  // so a lost rule can never let it swallow the pointer meant for the surface under it.
  { file: 'src/content-pointtell.css', selector: '#crev-pointtell-layer .pt-ink', must: ['pointer-events:none'] },
  // The paper of a drawn tab or page: its sheet, veil and columns are positioned inline in JS (content-pointtell/paper.ts);
  // the sheet only paints them. A lost rule must not leave the paper transparent over the page's own widgets.
  { file: 'src/content-pointtell.css', selector: '#crev-pointtell-layer .pt-paper-col', must: ['background'] },
  { file: 'src/content-pointtell.css', selector: '#crev-pointtell-layer .pt-veil', must: ['background'] },
  { file: 'src/content-pointtell.css', selector: '#crev-pointtell-layer .pt-tab-label', must: ['white-space:nowrap'] },
  // The command bar may overflow at narrow BMP widths, but this chip must retain its intrinsic
  // width. Otherwise its badge paints outside the shrunken flex box and overlaps the edit target.
  { file: 'src/content-blueprint.css', selector: '#crev-blueprint-layer .bp-page-chip', must: ['flex:0 0 auto'] },
  // Code Search's summary row is display:flex; without this an empty row hidden by the
  // script still takes 36 px above Recent searches.
  { file: 'src/codesearch/codesearch.css', selector: '.cs-sum[hidden]', must: ['display: none'] },
  // A reference peek in the Extended Code editor never widens the editor: with lines wrapped, a wider
  // peek made CodeMirror lock its content at that width and scroll sideways (Steadfast DEV, 2026-12-17).
  { file: 'src/editor/editor.css', selector: '.cm-ref-peek', must: ['contain: inline-size'] },
  // In a narrow editor its Open and Object window buttons keep their words on one line.
  { file: 'src/editor/editor.css', selector: '.cm-ref-peek .acts', must: ['flex: none', 'white-space: nowrap'] },
  // The property mask's group strip keeps one line: it scrolls sideways, a fade marks the hidden side.
  { file: 'src/objectview/window/window.css', selector: '.ow-mask-strip', must: ['flex-wrap: nowrap', 'overflow-x: auto'] },
  { file: 'src/objectview/window/window.css', selector: '.ow-mask-strip.more-r', must: ['mask-image: linear-gradient(to right, #000 calc(100% - 32px), transparent)'] },
  // One label column for all groups, as wide as the longest label within 160–260 px; the values take the rest.
  { file: 'src/objectview/window/window.css', selector: '.ow-mg-all', must: ['grid-template-columns: [l1] minmax(160px, max-content) [v1] minmax(0, 1fr)'] },
  { file: 'src/objectview/window/window.css', selector: '.ow-mg, .ow-mg-body, .ow-mg-run, .ow-mg-col, .ow-mr', must: ['grid-template-columns: subgrid'] },
  // The mask's width decides one or two columns, not the window's.
  { file: 'src/objectview/window/window.css', selector: '.ow-mask', must: ['container: owm / inline-size'] },
  // Two columns as two independent stacks: each column one grid item on one line.
  { file: 'src/objectview/window/window.css', selector: '.ow-mg-run > .ow-mg-col', must: ['grid-column: 1 / 3', 'grid-row: 1'] },
  { file: 'src/objectview/window/window.css', selector: '.ow-mg-run > .ow-mg-col.c2', must: ['grid-column: 3 / 5'] },
  // Structure hidden beside the mask: the mask takes the window.
  { file: 'src/objectview/window/window.css', selector: '.ow[data-dock="off"] .ow-struct, .ow[data-dock="off"] .ow-split', must: ['display: none'] },
  // Fields in place: a quiet fill at rest; a border only on hover and focus (no jump: the border is always there).
  { file: 'src/objectview/window/window.css', selector: '.ow-mr :is(.ow-fld, .ow-pbox, .ow-code-peek)', must: ['border: 1px solid transparent', 'background: var(--layer-01)', 'min-height: 26px'] },
  // A long label wraps to a second line instead of ending in "…".
  { file: 'src/objectview/window/window.css', selector: '.ow-mr-name', must: ['-webkit-line-clamp: 2', 'overflow-wrap: break-word'] },
  // A label's clock and overrides dot stay on its last word's line.
  { file: 'src/objectview/window/window.css', selector: '.ow-mr-tail', must: ['white-space: nowrap'] },
  // A choice list opened upward sits above its anchor.
  { file: 'src/objectview/window/window.css', selector: '.ow-pop.up', must: ['top: auto', 'bottom: calc(100% + 4px)'] },
  // A reference chip gives the object's name priority: the business ID shrinks first ("Organi… org_process_intro_inputs").
  { file: 'src/objectview/window/window.css', selector: '.ow-ref code', must: ['flex: 0 1000 auto', 'min-width: 0', 'text-overflow: ellipsis'] },
  { file: 'src/objectview/window/window.css', selector: '.ow-ref > .ow-ref-nm', must: ['flex: 0 1 auto'] },
  { file: 'src/objectview/window/window.css', selector: '.ow-ref-ed > *', must: ['max-width: 100%'] },
  { file: 'src/objectview/window/window.css', selector: '.ow-mr-v > .ow-code-row', must: ['flex: 1 1 0'] },
  // The rich text editor's lists keep their bullets inside the box.
  { file: 'src/objectview/window/window.css', selector: '.ow-rich-area :is(ul, ol)', must: ['padding-left: 20px'] },
  // A historical property's clock badge does not touch the property name.
  { file: 'src/objectview/window/window.css', selector: '.ow-kind.hist', must: ['margin-right: 4px'] },
];

function read(p: string): string {
  return readFileSync(join(__dirname, '../../..', p), 'utf8');
}

/** Strip /* … *​/ comments; throws on an unclosed one. */
function stripComments(css: string, file: string): string {
  let out = '', i = 0;
  while (i < css.length) {
    const open = css.indexOf('/*', i);
    if (open === -1) { out += css.slice(i); break; }
    out += css.slice(i, open);
    const close = css.indexOf('*/', open + 2);
    if (close === -1) throw new Error(`${file}: unclosed comment at offset ${open}`);
    i = close + 2;
  }
  return out;
}

/** Escape a CSS selector for use inside a RegExp. */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('injected CSS integrity', () => {
  it.each(FILES)('%s has no unclosed comments and balanced braces', (f) => {
    const css = stripComments(read(f), f);
    let depth = 0;
    for (const ch of css) {
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; expect(depth).toBeGreaterThanOrEqual(0); }
    }
    expect(depth).toBe(0);
  });

  // Each load-bearing rule must survive comment-stripping with its position/z-index
  // intact. Losing any one of these drops an overlay element into document flow.
  it.each(LOAD_BEARING)('$selector keeps its layout props ($file)', ({ file, selector, must }) => {
    const css = stripComments(read(file), file);
    const m = css.match(new RegExp(esc(selector) + '\\s*\\{[^}]*\\}'));
    expect(m, `${selector} base rule missing in ${file}`).toBeTruthy();
    for (const token of must) expect(m![0], `${selector} lost "${token}"`).toContain(token);
  });

  it('leaves the window resize handles unclipped along each full edge; the children round the corners', () => {
    const css = stripComments(read('src/content-overlay.css'), 'src/content-overlay.css');
    const body = (sel: string) => css.match(new RegExp(esc(sel) + '\\s*\\{[^}]*\\}'))?.[0] ?? '';
    // A clip on the host cut the edge strips (3 px past the edge) in half.
    expect(body('.crev-eo-host')).not.toMatch(/overflow:\s*(hidden|clip)/);
    expect(body('.crev-eo-host')).not.toMatch(/contain:[^;]*paint/);
    expect(body('.crev-eo-titlebar')).toContain('border-radius: 7px 7px 0 0');
    expect(body('.crev-eo-iframe')).toContain('border-radius: 0 0 7px 7px');
    // East and west run from corner square to corner square, as north and south do.
    for (const dir of ['e', 'w']) {
      expect(body(`.crev-eo-resize--${dir}`)).toMatch(/top: 14px; bottom: 14px; width: 6px/);
    }
    expect(body('.crev-eo-resize--n')).toMatch(/left: 14px; right: 14px; height: 6px/);
  });

  it('keeps a member\'s code mark on its tile at every size but the dot', () => {
    const css = stripComments(read('src/content-overlay.css'), 'src/content-overlay.css');
    // A narrow member tile (compact or fit) showed only the type letter: the mark was hidden.
    for (const m of css.matchAll(/([^{}]*\.crev-member-code[^{}]*)\{([^}]*)\}/g)) {
      if (/display:\s*none/.test(m[2])) expect(m[1].trim()).toBe('.crev-label--dot .crev-member-code');
    }
  });

  it('keeps only the linked-property sub-badge in the pill language', () => {
    const css = stripComments(read('src/content-overlay.css'), 'src/content-overlay.css');
    const property = css.match(/\.crev-sub--property\s*\{[^}]*\}/)?.[0] ?? '';
    const base = css.match(/\.crev-sub\s*\{[^}]*\}/)?.[0] ?? '';
    expect(property).toContain('border-radius: 999px');
    expect(property).toContain('width: 20px');
    expect(base).toContain('border-radius: 2px');
  });

  it('draws a part (a tab, a field) with four short ticks and no dot: its badge is its one mark', () => {
    const css = stripComments(read('src/content-overlay.css'), 'src/content-overlay.css');
    const part = css.match(/\.crev-frame\.crev-frame--part\s*\{[^}]*\}/)?.[0] ?? '';
    expect(part).not.toMatch(/radial-gradient/);
    for (const corner of ['left top', 'right top', 'left bottom', 'right bottom'])
      expect(part.split(`) ${corner} /`).length - 1, corner).toBe(2);
  });

  it('keeps Blueprint header controls contained at narrow and zoomed viewport widths', () => {
    const css = stripComments(read('src/content-blueprint.css'), 'src/content-blueprint.css');
    const responsive = css.match(/@media\s*\(max-width:900px\)\s*\{[\s\S]*?\n\}/)?.[0] ?? '';
    expect(responsive).toContain('.bp-header{width:calc(100vw - 16px);min-width:0;max-width:none}');
    expect(responsive).toContain('.bp-chip{flex-wrap:wrap');
    expect(responsive).toContain('.bp-page-chip{flex:1 1 140px');
    expect(responsive).toContain('.bp-commit-actions{margin-left:auto}');
    expect(responsive).toContain('.bp-header.style .bp-paint{grid-column:2;grid-row:2');
  });

  it('keeps the DescriptionView source contained and gives it the narrow header row', () => {
    const css = stripComments(read('src/content-blueprint.css'), 'src/content-blueprint.css');
    expect(css).toContain('.bp-rdescription-editing{height:auto!important;min-height:180px;overflow:hidden}');
    expect(css).toContain('.bp-dv-source select{width:128px;min-width:0;max-width:128px');
    expect(css).toContain('@container bp-description (max-width:460px)');
    expect(css).toContain('.bp-dv-body:has(.bp-dv-source select) .bp-dv-title');
    expect(css).toContain('.bp-dv-body:has(.bp-dv-source select) .bp-dv-source select{flex:1;width:100%;max-width:none}');
    expect(css).toContain('.bp-dv-property-add .crev-property-picker__list{position:static;width:100%;max-width:none;max-height:160px');
    expect(css).toContain('@container bp-description (max-width:220px)');
  });
});
