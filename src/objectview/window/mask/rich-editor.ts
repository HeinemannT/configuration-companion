/**
 * The rich text editor of the property mask (a description, a label's
 * default text): formatted editing with a small toolbar (bold, italic,
 * underline, lists, link, heading, paragraph) and a source view of the HTML.
 *
 * What it shows and what it hands back both pass the one sanitiser
 * (lib/rich-text.ts). A value the user did not change is never handed back:
 * Apply without a change, or with a result equal to the sanitised start,
 * counts as Cancel, so stored HTML nobody touched keeps every byte.
 *
 * Keys: the browser's own editing keys (Ctrl+B, Ctrl+I, Ctrl+U), Escape
 * cancels, Ctrl+Enter applies.
 */

import { richLossText, richTextLoss, sanitizeRichText } from '../../../lib/rich-text';
import { attrs, btn as button, el, icon } from '../../../lib/dom';

export interface RichEditorOptions {
  label: string;
  /** The stored HTML (shown sanitised). */
  html: string;
  /** Focus key of the window's focus restore. */
  fk: string;
  /** Stage the edited HTML; returns why it was refused (the editor stays). */
  apply(html: string): string | undefined;
  cancel(): void;
  /** In place in its row (the property mask): no Apply and Cancel buttons;
   *  leaving the editor applies, Esc cancels. */
  inline?: boolean;
}

/** Whether `next` differs from `start` once both are sanitised: the only
 *  case in which the editor hands a value back. */
export function richChanged(start: string, next: string): boolean {
  return sanitizeRichText(start) !== sanitizeRichText(next);
}

/** An editor emptied by the user leaves markup behind (`<br>`, an empty
 *  paragraph): without any text it is the empty value, not that markup. */
export function emptyIfBlank(html: string): string {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content.textContent?.trim() || t.content.querySelector('img, hr') ? html : '';
}

type Cmd = { label: string; glyph: string; run: (area: HTMLElement) => void };

function exec(command: string, value?: string): void {
  // execCommand is the editing API contenteditable offers; it is deprecated
  // in the spec but implemented by every engine the extension runs in.
  document.execCommand(command, false, value);
}

export function richEditor(opts: RichEditorOptions): HTMLElement {
  const start = sanitizeRichText(opts.html);
  const area = attrs(el('div', 'ow-rich-area'), {
    contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': opts.label,
    'data-ed': opts.fk, 'data-fk': `${opts.fk}:ed`, spellcheck: 'true',
  });
  area.innerHTML = start;
  const source = attrs(el('textarea', 'ui-input ow-rich-src') as HTMLTextAreaElement, { 'aria-label': `${opts.label}, HTML`, spellcheck: 'false' });
  source.hidden = true;
  const err = el('div', 'ow-perr', icon('i-warn', 'ic-sm'), el('span', ''));
  err.hidden = true;
  // Stored markup the sanitiser does not keep is named before any edit.
  const lost = richTextLoss(opts.html);
  const loss = lost.length ? el('div', 'ow-rich-loss', icon('i-warn', 'ic-sm'), el('span', '', `${richLossText(lost)}.`)) : '';
  let touched = false;
  let done = false;

  const current = () => emptyIfBlank(sanitizeRichText(source.hidden ? area.innerHTML : source.value));
  const apply = () => {
    if (done) return;
    const html = current();
    if (!touched || !richChanged(start, html)) { done = true; opts.cancel(); return; }
    const refused = opts.apply(html);
    if (refused) {
      err.querySelector('span')!.textContent = `Not saved: ${refused}`;
      err.hidden = false;
      return;
    }
    done = true;
  };
  const cancel = () => { if (done) return; done = true; opts.cancel(); };

  const cmds: Cmd[] = [
    { label: 'Bold', glyph: 'B', run: () => exec('bold') },
    { label: 'Italic', glyph: 'I', run: () => exec('italic') },
    { label: 'Underline', glyph: 'U', run: () => exec('underline') },
    { label: 'Heading', glyph: 'H', run: () => exec('formatBlock', '<h3>') },
    { label: 'Paragraph', glyph: '¶', run: () => exec('formatBlock', '<p>') },
    { label: 'Bulleted list', glyph: '•', run: () => exec('insertUnorderedList') },
    { label: 'Numbered list', glyph: '1.', run: () => exec('insertOrderedList') },
    {
      label: 'Link', glyph: '↗', run: () => {
        const href = window.prompt('Link address (https://…)');
        if (href === null) return;
        if (!href.trim()) exec('unlink');
        else exec('createLink', href.trim());
      },
    },
  ];
  const tools = el('div', 'ow-rich-tools');
  for (const c of cmds) {
    const b = attrs(button('ow-rich-btn', c.label, () => { if (!source.hidden) return; area.focus(); c.run(area); touched = true; }, c.glyph), { 'data-cmd': c.label });
    // The selection in the text stays where it is.
    b.addEventListener('mousedown', e => e.preventDefault());
    tools.append(b);
  }
  const srcBtn = attrs(button('ow-rich-btn ow-rich-srcbtn', 'Show HTML', () => {
    if (source.hidden) {
      source.value = sanitizeRichText(area.innerHTML);
      source.hidden = false;
      area.hidden = true;
      srcBtn.setAttribute('aria-pressed', 'true');
      source.focus();
    } else {
      area.innerHTML = sanitizeRichText(source.value);
      source.hidden = true;
      area.hidden = false;
      srcBtn.setAttribute('aria-pressed', 'false');
      area.focus();
    }
  }, '</>'), { 'aria-pressed': 'false' });
  tools.append(el('span', 'ow-grow'), srcBtn);

  area.addEventListener('input', () => { touched = true; });
  source.addEventListener('input', () => { touched = true; });
  // Pasted content arrives as plain text: no foreign markup enters the value.
  area.addEventListener('paste', e => {
    const text = e.clipboardData?.getData('text/plain');
    if (text === undefined) return;
    e.preventDefault();
    exec('insertText', text);
    touched = true;
  });

  const foot = opts.inline
    ? el('div', 'ow-rich-hint', 'Leaving applies · Esc cancels')
    : el('div', 'ow-pop-f', el('span', 'ow-phint', el('span', '', el('kbd', '', 'Ctrl'), el('kbd', '', 'Enter'), ' apply'), el('span', '', el('kbd', '', 'Esc'), ' cancel')),
      el('span', 'ow-grow'),
      button('ui-btn ghost ow-pop-btn', undefined, cancel, 'Cancel'),
      button('ui-btn primary ow-pop-btn', undefined, apply, 'Apply'));
  const root = attrs(el('div', `ow-rich${opts.inline ? ' inline' : ''}`, loss, tools, area, source, err, foot), {
    role: 'group', 'aria-label': `Edit ${opts.label}`,
  });
  if (opts.inline) {
    root.addEventListener('focusout', e => {
      const next = e.relatedTarget as Node | null;
      if (next && root.contains(next)) return;
      // Leaving applies what changed (a link's address prompt leaves no focus target: wait for it).
      queueMicrotask(() => { if (root.isConnected && !root.contains(document.activeElement)) apply(); });
    });
  }
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); apply(); }
  });
  return root;
}
