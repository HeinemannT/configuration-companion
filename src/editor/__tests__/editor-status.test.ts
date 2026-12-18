// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createEditorStatus, paintEditorStatus } from '../editor-status';

describe('editor action-row status', () => {
  it('renders full and compact cursor representations from one value', () => {
    const status = createEditorStatus();
    paintEditorStatus(status, 12345, 999, null);

    expect(status.querySelector('.editor-status-full')?.textContent).toBe('Ln 12345, Col 999');
    expect(status.querySelector('.editor-status-compact')?.textContent).toBe('12345/999');
    expect(status.classList.contains('editor-status--message')).toBe(false);
  });

  it('keeps transient feedback separate from passive cursor metadata', () => {
    const status = createEditorStatus();
    paintEditorStatus(status, 8, 3, 'Formatted · undo available');

    expect(status.classList.contains('editor-status--message')).toBe(true);
    expect(status.querySelector('.editor-status-message')?.textContent).toBe('Formatted · undo available');
    expect(status.querySelector('.editor-status-message')?.getAttribute('role')).toBe('status');

    paintEditorStatus(status, 8, 3, null);
    expect(status.classList.contains('editor-status--message')).toBe(false);
    expect(status.querySelector('.editor-status-message')?.textContent).toBe('');
  });

  it('both editor windows show "Ln, Col" and the Preview key at any width: the row wraps instead of hiding them', () => {
    const css = readFileSync(join(__dirname, '..', 'editor.css'), 'utf8');
    expect(css).not.toContain('.editor-status:not(.editor-status--message) { display: none; }');
    expect(css).not.toContain('.editor-status-full { display: none; }');
    expect(css).toMatch(/\.editor-actions \{ flex-wrap: wrap;/);
    // The shared row (components.css) hides kbd chips below 760px; the editor's Preview keeps its key.
    expect(css).toContain('.editor-actions .editor-run-preview kbd { display: inline-flex; }');
  });
});
