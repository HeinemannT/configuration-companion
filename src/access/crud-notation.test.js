// @vitest-environment happy-dom
// The shared C R U D notation: four fixed slots, one mark and one label each.
import { expect, it } from 'vitest';
import { crudNotation, crudNotationHtml, crudSlotLabel, crudSlots, CRUD_LEGEND } from './crud-notation';

it('says each slot in words: granted, on all objects, not granted, with where it comes from', () => {
  expect(crudSlotLabel('Read', 'all')).toBe('Read: on all objects');
  expect(crudSlotLabel('Update', 'condition')).toBe('Update: granted');
  expect(crudSlotLabel('Create', 'none')).toBe('Create: not granted');
  expect(crudSlotLabel('Delete', 'named')).toBe('Delete: named, grants nothing here');
  expect(crudSlotLabel('Read', 'unknown')).toBe('Read: unknown');
  expect(crudSlotLabel('Read', 'condition', 'from every user (*)')).toBe('Read: granted, from every user (*)');
  // Not granted has no origin.
  expect(crudSlotLabel('Read', 'none', 'from every user (*)')).toBe('Read: not granted');
  expect(CRUD_LEGEND).not.toMatch(/—/);
});

it('builds four slots in C R U D order whose text reads as one line, with no screen-reader-only copy', () => {
  const el = crudNotation({ Read: 'all', Update: 'condition', Delete: { shape: 'all', secondary: true, origin: 'inherited from Viewer' } });
  const slots = [...el.querySelectorAll('.crud-slot')];
  expect(slots.map(s => [s.dataset.op, s.dataset.shape, s.textContent])).toEqual([
    ['Create', 'none', '–'], ['Read', 'all', 'R'], ['Update', 'condition', 'U'], ['Delete', 'all', 'D']]);
  expect(el.textContent).toBe('– R U D');
  expect(slots.map(s => s.getAttribute('role'))).toEqual(['img', 'img', 'img', 'img']);
  expect(slots.map(s => s.getAttribute('aria-label'))).toEqual(['Create: not granted', 'Read: on all objects', 'Update: granted', 'Delete: on all objects, inherited from Viewer']);
  expect(slots.map(s => s.classList.contains('secondary'))).toEqual([false, false, false, true]);
  expect(el.querySelector('.sr-only, [aria-hidden]')).toBeNull();
  // Without a label the wrapper has no role; with one it is a named group.
  expect(el.getAttribute('role')).toBeNull();
  const named = crudNotation({}, { label: 'Can', className: 'ops' });
  expect([named.getAttribute('role'), named.getAttribute('aria-label'), named.className]).toEqual(['group', 'Can', 'crud ops']);
});

it('marks all four slots secondary from the options, but never an empty one', () => {
  const html = crudNotationHtml(crudSlots(['Read', 'Delete'], 'condition'), { secondary: true, origin: 'from every user (*)' });
  const holder = document.createElement('div'); holder.innerHTML = html;
  expect([...holder.querySelectorAll('.crud-slot.secondary')].map(s => s.dataset.op)).toEqual(['Read', 'Delete']);
  expect(holder.querySelector('[data-op="Read"]').title).toBe('Read: granted, from every user (*)');
  expect(crudSlots(['Update'])).toEqual({ Create: 'none', Read: 'none', Update: 'all', Delete: 'none' });
});

it('escapes the words it is given', () => {
  expect(crudNotationHtml({ Read: { shape: 'all', origin: 'inherited from <b>' } })).toContain('inherited from &lt;b&gt;');
});

it('draws a grant as a plain letter and only "all objects" as a chip: no box marks a condition', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync('src/access/crud-notation.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).not.toMatch(/box-shadow|outline/);
  expect(css).not.toMatch(/data-shape=condition/);
  expect(css).toMatch(/\.crud-slot\[data-shape=all\] \{ background: var\(--text-secondary\)/);
  expect(css).toMatch(/\.crud-slot\.secondary \{ color: var\(--text-helper\)/);
  expect(CRUD_LEGEND).not.toMatch(/under a condition|outlined/i);
});
