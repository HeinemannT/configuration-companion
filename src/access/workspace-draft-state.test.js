// @vitest-environment happy-dom
// Saved or draft where people look: the top bar's state mark, the status bar sentence,
// "Unsaved" beside the record's ID, a change dot on a changed field, "Draft:" on Reads as,
// the JSON tab's quiet button; the open statement's rows and the tab list.
import { expect, it, vi } from 'vitest';
import html from './access.html?raw';
import { mountWorkspace } from './workspace.js';
import { clarityFixture } from './__fixtures__/clarity.js';

function setup(adjust = () => {}) {
  document.body.innerHTML = html.split('<body>')[1].split('</body>')[0].replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  window.history.replaceState(null, ''); localStorage.clear();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  const fixture = clarityFixture();
  adjust(fixture);
  let saved;
  const api = vi.fn(async request => {
    if (request.operation === 'schema') return fixture.classes[request.type] || [];
    if (request.operation === 'search') return [fixture.object];
    return [];
  });
  const workspace = mountWorkspace({ snapshot: fixture.snapshot, api, notice: vi.fn(), busy: () => {}, persist: async read => { saved = read(); } });
  const $ = selector => document.querySelector(selector), $$ = selector => [...document.querySelectorAll(selector)];
  const tick = async () => { await new Promise(resolve => setTimeout(resolve, 0)); await workspace.flush(); };
  const click = async selector => { await vi.waitFor(() => expect($(selector), selector).not.toBeNull()); $(selector).click(); await tick(); };
  return { ...fixture, workspace, $, $$, tick, click, stored: () => saved.model };
}

it('always shows one state mark: saved on the server when clean, the draft count with Review when not', async () => {
  const { snapshot, $, click } = setup();
  const policy = snapshot.model.policies[0];
  await click(`[data-open="${policy.rid}"]`);
  await click('[data-view="rules"]');
  expect($('#pending-review').hidden).toBe(false);
  expect($('#pending-review').dataset.state).toBe('saved');
  expect($('#pending-review').textContent).toBe('Saved on Interaction QA');
  expect($('#pending-review [data-command="review"]')).toBeNull();
  expect($('#saved-scope').textContent).toMatch(/^Showing saved policies on Interaction QA, loaded \d\d?:\d\d( [AP]M)?$/);
  expect($('#editor').dataset.workspaceState).toBe('saved');
  expect($('.record-header').dataset.recordState).toBe('saved');
  expect($('.record-header .record-state').hidden).toBe(true);
  // Below 1240 px the details pane is a drawer: open it.
  await click('.context-toggle[data-command="context-panel"]');
  expect($('#context-panel .qt.big').textContent).not.toMatch(/^Draft:/);
  // Tick Update: the workspace, the record, the field and Reads as all say draft.
  await click('#st-detail input[data-action="Update"]');
  expect($('#pending-review').dataset.state).toBe('draft');
  expect($('#pending-review b').textContent).toBe('Draft: 1 unsaved change');
  expect($('#pending-review [data-command="review"]')).not.toBeNull();
  expect($('#saved-scope').textContent).toBe('Showing a draft (1 unsaved change). Matrix and Test use saved policies.');
  expect($('#editor').dataset.workspaceState).toBe('draft');
  expect($('.record-header').dataset.recordState).toBe('draft');
  expect($('.record-header .record-state').hidden).toBe(false);
  expect($('.record-header .record-state').textContent).toBe('Unsaved');
  expect($('#xr-can .change-dot')).not.toBeNull();
  expect([...document.querySelectorAll('#st-detail .change-dot')]).toHaveLength(1);
  expect($('#context-panel .qt.big').textContent).toMatch(/^Draft: /);
});

it('keeps the open statement short: no Allow row, a quiet Add note, the note row only with a note', async () => {
  const { snapshot, $, click } = setup(({ snapshot }) => {
    snapshot.model.policies[0].content.Statement[1].description = 'Kept for the audit';
  });
  const policy = snapshot.model.policies[0];
  await click(`[data-open="${policy.rid}"]`);
  await click('[data-view="rules"]');
  expect($('#st-detail #xr-effect')).toBeNull();
  expect($('#st-detail').textContent).not.toContain('Note');
  expect($('#st-detail .note-add').textContent).toBe('Add note');
  // The Deny statement shows its effect and its note; its summary row has the note behind an icon.
  await click('[data-command="select-statement"][data-index="1"]');
  expect($('#st-detail #xr-effect').textContent).toBe('Effect');
  expect($('#st-detail .note-text').textContent).toBe('Kept for the audit');
  expect($('#st-detail .note-add')).toBeNull();
  expect($('.st.sel .st-note').title).toBe('Kept for the audit');
  expect($('.st.sel .res').textContent).not.toContain('audit');
});

it('shows the value user as a token that turns into its text field on click', async () => {
  const { snapshot, $, click } = setup(({ snapshot }) => {
    snapshot.model.policies[0].content.Statement[0].Resource.All.push({ Condition: { Left: 'resource.owners', Comparison: '=', Right: 'user' } });
  });
  await click(`[data-open="${snapshot.model.policies[0].rid}"]`);
  await click('[data-view="rules"]');
  const token = $('#st-detail .token-chip');
  expect(token.textContent).toBe('Current useruser');
  expect(token.closest('.condition-value-slot').querySelector('.condition-value').hidden).toBe(true);
  await click('#st-detail .token-chip');
  const field = $('#st-detail .condition-value-slot .condition-value');
  expect(field.hidden).toBe(false);
  expect(field.value).toBe('user');
  expect($('#st-detail .token-chip').hidden).toBe(true);
});

it('makes Keep as unsaved change a quiet button until the JSON text differs', async () => {
  const { snapshot, $, click } = setup();
  await click(`[data-open="${snapshot.model.policies[0].rid}"]`);
  await click('[data-view="json"]');
  const keep = $('[data-command="apply-json"]');
  expect(keep.classList.contains('primary')).toBe(false);
  expect(keep.textContent).toBe('Keep as unsaved change');
});

it('lists every open tab behind one button, with Close others', async () => {
  const { snapshot, $, $$, click } = setup();
  expect($('[data-command="tabs-list"]').hidden).toBe(true);
  await click('[data-open="9000000000000000001"]');
  await click(`[data-open="${snapshot.model.policies[0].rid}"]`);
  expect($('[data-command="tabs-list"]').hidden).toBe(false);
  await click('[data-command="tabs-list"]');
  const items = $$('#menu [data-command="tabs-list-open"]');
  expect(items.map(i => i.textContent)).toEqual(['Risk review', 'Risk review access']);
  expect(items.map(i => i.getAttribute('aria-checked'))).toEqual(['false', 'true']);
  await click('#menu [data-command="tabs-list-open"]');
  expect($('#tabs [role="tab"][aria-selected="true"]').textContent).toContain('Risk review');
  await click('[data-command="tabs-list"]');
  await click('#menu [data-command="tabs-close-others"]');
  expect($$('#tabs [role="tab"]').map(t => t.dataset.tabKey)).toEqual(['role:9000000000000000001']);
});
