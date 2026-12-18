// @vitest-environment happy-dom
/**
 * `.expression` reads as a quiet link on every surface (dotted, the link
 * colour), never as an error underline, and says on hover what reading it
 * does (audit r21b, second round, item 3).
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { EXPRESSION_READ_HINT, renderCodeLine } from '../code-view';
import { codeRefLinks } from '../code-ref-links';

const root = join(__dirname, '..', '..');
describe('.expression', () => {
  it('static code: the token has the hover text', () => {
    const host = document.createElement('div');
    host.append(...renderCodeLine('_x := t.risk_score.expression'));
    expect(host.querySelector('.s-expr')?.getAttribute('title')).toBe(EXPRESSION_READ_HINT);
    expect(EXPRESSION_READ_HINT).toBe('Reading this runs the stored code');
  });

  it('every stylesheet draws it dotted in the link colour, not as a red underline', () => {
    const ui = readFileSync(join(root, 'styles', 'ui.css'), 'utf8');
    const overlay = readFileSync(join(root, 'content-overlay.css'), 'utf8');
    const theme = readFileSync(join(root, 'editor-core', 'theme.ts'), 'utf8');
    const tokens = readFileSync(join(root, 'styles', 'tokens.css'), 'utf8');
    expect(ui).toMatch(/\.s-expr \{[^}]*underline dotted/);
    expect(overlay).toMatch(/#crev-tooltip \.s-expr \{[^}]*underline dotted/);
    expect(theme).toMatch(/special\(tags\.propertyName\)[^}]*'underline dotted'/);
    const light = tokens.slice(tokens.indexOf('--ec-idspace: #13697a'));
    expect(light).toMatch(/--ec-expr:\s+#13697a/);
  });

  it('the editor gives it the same hover text', () => {
    const { extension } = codeRefLinks({ open: vi.fn() });
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new EditorView({ state: EditorState.create({ doc: '_x := t.risk_score.expression', extensions: [extension] }), parent });
    const marked = [...view.dom.querySelectorAll<HTMLElement>('[title]')].find(e => e.textContent === 'expression');
    expect(marked?.getAttribute('title')).toBe(EXPRESSION_READ_HINT);
    view.destroy();
  });
});
