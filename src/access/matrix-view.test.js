// @vitest-environment happy-dom
/* global performance, console */
import { expect, it, vi } from 'vitest';
import { mountMatrix, matrixState, phraseHtml, opWords, GRANT_MEANING } from './matrix-view.js';
import { statementSummary } from './statement-model';
import { createMatrixIndex } from './matrix-model';

const c = (Left, Comparison, Right) => ({ Condition: { Left, Comparison, Right } });
const metadata = names => ({ types: Object.fromEntries(names.map(t => [t, { concrete: true, parents: [] }])), references: {} });
const classes = { Scorecard: [], CeRisk: [], CeIssue: [], Note: [] };
const model = {
  roles: [{ rid: '1', id: 'management', name: 'Risk management', parent: '' }, { rid: '2', id: 'owner', name: 'Risk owner', parent: '1' }],
  policies: [{ rid: '9', name: 'Register', enabled: true, content: { Statement: [
    { Subject: ['role:management'], Effect: 'Allow', Action: ['Read'], Resource: c('resource.type', '=', 'CeRisk') },
    { Subject: ['role:owner'], Effect: 'Allow', Action: ['Update'], Resource: { All: [c('resource.type', '=', 'CeRisk'), c('resource.status', '=', 'Open')] } },
    { Subject: '*', Effect: 'Allow', Action: ['Read'], Resource: { HasAccessTo: { Reference: 'resource.owner' } } },
    // Grant-only engine: this matches the owner's Delete on CeRisk but grants and blocks nothing.
    { Subject: ['role:owner'], Effect: 'Deny', Action: ['Delete'], Resource: c('resource.type', '=', 'CeRisk') },
  ] } }],
};
const mount = (state = matrixState(), options = {}) => {
  document.body.innerHTML = '<div id="matrix" style="height:600px"></div>';
  const host = document.querySelector('#matrix');
  const index = createMatrixIndex(options.model ?? model, classes, {}, metadata(Object.keys(classes)));
  const props = { index, state, changed: vi.fn(), canOpen: () => true, openRule: vi.fn(), test: vi.fn(), ...options };
  return { host, state, props, view: mountMatrix(host, props) };
};

const slots = el => [...el.querySelectorAll('.crud-slot')].map(s => s.dataset.shape + (s.classList.contains('secondary') ? '/secondary' : ''));

it('puts types down in bands and roles across, with the shared C R U D notation, counts and an honest legend', () => {
  const retry = vi.fn(), more = vi.fn();
  const { host, view } = mount({ ...matrixState(), hideEmpty: false }, { retryEvidence: retry, moreEvidence: more, hasDraftChanges: true, metadataStatus: '1 reference unavailable' });
  expect([...host.querySelectorAll('.mh [data-matrix-role] b')].map(el => el.textContent)).toEqual(['Risk management', 'Risk owner']);
  expect([...host.querySelectorAll('.mb b')].map(el => el.textContent)).toEqual(['Structure', 'Enterprise objects', 'Other types']);
  expect([...host.querySelectorAll('.mr .nm')].map(el => el.textContent)).toEqual(['Any type', 'Scorecard', 'CeIssue', 'CeRisk', 'Note']);
  const owner = host.querySelector('[data-matrix-cell="2"][data-type="CeRisk"]');
  // Filled: on all objects; a plain letter: granted; a dash: not granted. Read comes from the parent
  // role on all objects, more than every user (*) has (only through a related object): not grey.
  expect(slots(owner)).toEqual(['none', 'all', 'condition', 'none']);
  expect(owner.innerText ?? owner.textContent).toMatch(/^– R U –$/);
  expect(owner.querySelector('.crud-slot[title], .mk, sup, .sr-only')).toBeNull();
  // The label names the origin of each operation, and no kind of condition.
  expect(owner.getAttribute('aria-label')).toBe('Risk owner, CeRisk: Create: not granted; Read: on all objects, inherited from Risk management; Update: granted, from this role; Delete: not granted');
  expect(owner.dataset).toMatchObject({ roleId: 'owner', type: 'CeRisk', op: 'All' });
  // HasAccessTo is a known condition, not a "?"; what every user (*) has is grey.
  const issue = host.querySelector('[data-matrix-cell="1"][data-type="CeIssue"]');
  expect(slots(issue)).toEqual(['none', 'condition/secondary', 'none', 'none']);
  expect(issue.getAttribute('aria-label')).toContain('Read: granted, from every user (*)');
  expect(host.querySelector('.mx').innerHTML).not.toMatch(/under a condition/i);
  expect(host.querySelector('.mscroll .crud-slot[data-shape=unknown]')).toBeNull();
  expect(host.querySelector('.mnote')).toBeNull();
  const count = [...host.querySelectorAll('.mb')][1].querySelectorAll('.mc.cnt')[1];
  // A full band says "all"; the exact numbers stay in its label.
  expect(count.textContent).toBe('all');
  expect(count.getAttribute('aria-label')).toBe('Risk owner, Enterprise objects: 2 of 2 types');
  expect(host.querySelector('.mx').dataset).toMatchObject({ lens: 'All', everyUser: 'true', roleCount: '2', shownTypes: '4' });
  // The legend: dark is more than every user (*), grey is what every user has too, then the chip, the dash and "?".
  const legend = host.querySelector('.legend');
  expect([...legend.querySelectorAll(':scope > span:not(.spacer):not(.mfoot)')].map(el => el.textContent))
    .toEqual(['Rmore than every user (*)', 'Revery user (*) has it too', 'Ron all objects, no condition', '–not granted', '?unknown']);
  expect([...legend.querySelectorAll('.crud-slot')].map(el => el.dataset.shape + (el.classList.contains('secondary') ? '/secondary' : '')))
    .toEqual(['condition', 'condition/secondary', 'all', 'none', 'unknown']);
  expect(host.querySelector('.legend').textContent).toContain('Saved policies · Unsaved changes are not included.');
  expect(host.querySelector('.legend').textContent).not.toMatch(/Deny|⊘/);
  host.querySelector('[data-matrix-retry]').click(); expect(retry).toHaveBeenCalledTimes(1);
  host.querySelector('[data-matrix-more]').click(); expect(more).toHaveBeenCalledTimes(1);
  view.destroy();
});

it('uses one short phrase for one operation, drops the Granted by column for one role, and folds bands', () => {
  const { host, state } = mount();
  host.querySelector('[data-matrix-lens="Update"]').click();
  expect(state.lens).toBe('Update');
  expect(host.querySelector('.mx').dataset.opMode).toBe('one');
  // One operation: one short word, dark where the role has more than every user (*).
  const cell = host.querySelector('[data-matrix-cell="2"][data-type="CeRisk"]');
  expect(cell.textContent).toBe('Granted');
  expect(cell.querySelector('.lw.condition:not(.secondary)')).not.toBeNull();
  expect(cell.querySelector('[title]')).toBeNull();
  host.querySelector('[data-matrix-role="2"]').click();
  expect(state.role).toBe('2');
  expect(host.querySelectorAll('.mh [data-matrix-role]')).toHaveLength(1);
  expect(host.querySelector('.mh').textContent).not.toContain('Granted by');
  expect(host.querySelector('.mc.why')).toBeNull();
  host.querySelector('[data-matrix-role-clear]').click();
  expect(state.role).toBe('');
  host.querySelector('[data-matrix-band="Enterprise objects"]').click();
  expect(state.closed).toEqual(['Enterprise objects']);
  expect(host.querySelector('[data-matrix-band="Enterprise objects"]').getAttribute('aria-expanded')).toBe('false');
  expect(host.querySelector('[data-type="CeRisk"]')).toBeNull();
});

it('keeps "?" for a statement that cannot be read, with the reason, and leaves a condition as a letter', () => {
  const gapModel = { ...model, policies: [{ rid: '8', name: 'Gap', enabled: true, content: { Statement: [
    { Subject: ['role:management'], Effect: 'Allow', Action: ['Read'], Resource: c('resource.linkedTo', '=', 'Scorecard:missing') },
  ] } }] };
  const { host } = mount({ ...matrixState(), hideEmpty: false }, { model: gapModel });
  expect(slots(host.querySelector('[data-matrix-cell="1"][data-type="CeRisk"]'))).toEqual(['none', 'unknown', 'none', 'none']);
  expect(host.querySelector('[data-matrix-cell="1"][data-type="CeRisk"] [data-shape=unknown]').textContent).toBe('?');
  expect(host.querySelector('.mnote').textContent).toBe('? means Companion could not read or load what it needs to tell. Select the cell for the reason.');
  expect([...host.querySelectorAll('.mb')][1].querySelectorAll('.mc.cnt')[0].textContent).toBe('? of 2');
  host.querySelector('[data-matrix-cell="1"][data-type="CeRisk"]').click();
  const side = host.querySelector('.mside');
  expect(side.textContent).toContain('Why here: a referenced object is not loaded.');
  expect(side.textContent).toContain('Unknown: Companion could not read or load what it needs to tell.');
  expect([...side.querySelectorAll('.wy')].find(w => w.querySelector('.wh b').textContent === 'Read').querySelector('.st2').textContent).toBe('Unknown');
});

it('words one operation as a short phrase and as a label with its origin', () => {
  const role = { name: 'Viewer' };
  // A phrase never lists kinds of condition: "Granted" or "All objects", grey where every user has it too.
  expect(phraseHtml({ mark: 'granted', origin: { via: 'own', secondary: false } })).toBe('<span class="lw all">All objects</span>');
  expect(phraseHtml({ mark: 'inherited', origin: { via: 'parent', role, secondary: true } })).toBe('<span class="lw all secondary">All objects</span>');
  expect(phraseHtml({ mark: 'conditional', origin: { via: 'everyone', secondary: true } })).toBe('<span class="lw condition secondary">Granted</span>');
  expect(phraseHtml({ mark: 'conditional', origin: { via: 'own', secondary: false } })).toBe('<span class="lw condition">Granted</span>');
  expect(phraseHtml({ mark: 'unresolved', origin: null })).toBe('<span class="lw unknown">?</span>');
  expect(phraseHtml({ mark: 'none', origin: null })).toBe('');
  expect(opWords('Update', { mark: 'conditional', origin: { via: 'parent', role } })).toBe('Update: granted, inherited from Viewer');
  expect(opWords('Update', { mark: 'conditional', origin: { via: 'own', shared: true } })).toBe('Update: granted, from this role, every user (*) has it too');
  expect(opWords('Read', { mark: 'granted', origin: { via: 'everyone' } })).toBe('Read: on all objects, from every user (*)');
  expect(opWords('Create', { mark: 'none', origin: null })).toBe('Create: not granted');
  expect(opWords('Delete', { mark: 'unresolved', origin: null })).toBe('Delete: unknown');
});

it('renders a cell matched only by a Deny statement as not granted, with no Deny mark or rule', () => {
  const { host } = mount({ ...matrixState(), hideEmpty: false, lens: 'Delete' });
  const cell = host.querySelector('[data-matrix-cell="2"][data-type="CeRisk"]');
  expect(cell.getAttribute('aria-label')).toBe('Risk owner, CeRisk: Delete: not granted');
  expect(cell.querySelector('.lw')).toBeNull();
  expect(cell.textContent).toBe('');
  cell.click();
  const side = host.querySelector('.mside');
  const del = [...side.querySelectorAll('.wy')].find(w => w.querySelector('.wh b').textContent === 'Delete');
  // Not granted: one closed line, nothing to open.
  expect(del.querySelector('.st2').textContent).toBe('Not granted');
  expect(del.tagName).toBe('DIV');
  expect(del.querySelector('[data-matrix-open]')).toBeNull();
  expect(side.textContent).not.toContain('Deny');
});

it('explains a selected cell by operation, with inherited-via and actions', () => {
  const { host, state, props } = mount();
  host.querySelector('[data-matrix-cell="2"][data-type="CeRisk"]').click();
  expect(state.selected).toEqual({ role: '2', type: 'CeRisk' });
  expect(host.querySelector('.mc.cell.on [data-matrix-cell="2"]')).not.toBeNull();
  const side = host.querySelector('.mside');
  // The head: the role, then what it is about, then the IDs on one line.
  expect(side.querySelector('.pn b').textContent).toBe('Risk owner');
  expect(side.querySelector('.pn .pt').textContent).toBe('on CeRisk');
  expect([...side.querySelectorAll('.pn .ids code')].map(c => c.textContent)).toEqual(['owner', 'CeRisk']);
  expect(side.dataset).toMatchObject({ roleId: 'owner', type: 'CeRisk', op: 'All' });
  const wy = name => [...side.querySelectorAll('.wy')].find(w => w.querySelector('.wh b').textContent === name);
  // All mode: every granted operation open; one not granted is a closed line of its own.
  expect([...side.querySelectorAll('.wy')].map(w => [w.dataset.operation, w.tagName, w.open === true])).toEqual([['Create', 'DIV', false], ['Read', 'DETAILS', true], ['Update', 'DETAILS', true], ['Delete', 'DIV', false]]);
  // A section head is one line: slot, operation, a status of at most three words.
  expect([...side.querySelectorAll('.wy .st2')].map(el => el.textContent)).toEqual(['Not granted', 'On all objects', 'Granted', 'Not granted']);
  expect(wy('Update').querySelector('.crud-slot[data-shape=condition]')).not.toBeNull();
  // A statement row: the policy and its number, then what that statement applies to. The whole row opens it.
  const own = wy('Update').querySelector('.wg[data-via=own]');
  expect(own.querySelector('.wgh').textContent).toBe('This role');
  const row = own.querySelector('.wr');
  expect([row.querySelector('.wr-t').textContent, row.querySelector('.wr-s').textContent]).toEqual(['Register #2', statementSummary(model.policies[0].content.Statement[1], model.roles).resource.text]);
  expect(row.textContent).not.toContain('Open');
  expect(row.querySelector('.wr-i svg')).not.toBeNull();
  // Grouped by origin: the parent first, every user (*) last and closed, with a count.
  expect([...wy('Read').querySelectorAll('.wb > .wg')].map(g => g.querySelector('.wgh').textContent)).toEqual(['From Risk management', 'Every user (*)1']);
  const everyone = wy('Read').querySelector('details.wg[data-via=everyone]');
  expect(everyone.open).toBe(false);
  expect(side.querySelector(':scope > .qt').textContent).toBe(GRANT_MEANING);
  expect(side.textContent).not.toMatch(/under a condition/i);
  // Nothing here is unreadable, so there is no "Why here" reason.
  expect(side.textContent).not.toContain('Why here');
  host.querySelector('[data-matrix-open="9"][data-statement="1"]').click();
  expect(props.openRule).toHaveBeenCalledWith('9', 1);
  const op = host.querySelector('select[data-matrix-action]'); op.value = 'Update'; op.dispatchEvent(new Event('change', { bubbles: true }));
  host.querySelector('[data-matrix-test]').click();
  expect(props.test).toHaveBeenCalledWith({ role: '2', type: 'CeRisk' }, 'Update');
});

it('keeps keyboard focus in the grid and on filters across rerenders, and restores an older saved state', () => {
  const old = { roleQ: '', typeQ: '', filters: ['Read'], sections: [], hideEmpty: false, unresolved: false, sort: 'name', selected: null, collapsed: false, width: 296,
    scroll: [0, 0], inspectorScroll: 0, closed: ['9:0'], json: [], action: 'Read', focus: '' };
  const { host, state } = mount(old);
  expect(state.lens).toBe('All');
  expect(state.closed).toEqual([]);
  const first = host.querySelector('[data-matrix-cell="1"][data-type="Scorecard"]');
  first.focus();
  first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  expect(document.activeElement.dataset.gridKey).toBe('2|Scorecard');
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  expect(document.activeElement.dataset.gridKey).toBe('band|Enterprise objects');
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  expect(document.activeElement.dataset.gridKey).toBe('1|CeIssue');
  const search = host.querySelector('[data-matrix-input="typeQ"]');
  search.focus(); search.value = 'Ce'; search.dispatchEvent(new Event('input', { bubbles: true }));
  expect(document.activeElement).toBe(host.querySelector('[data-matrix-input="typeQ"]'));
  // The Any type row is pinned: it applies to every type, so the search does not hide it.
  expect([...host.querySelectorAll('.mr .nm')].map(el => el.textContent)).toEqual(['Any type', 'CeIssue', 'CeRisk']);
});

it('renders only the visible rows of a large catalogue', () => {
  const many = Object.fromEntries(Array.from({ length: 620 }, (_, i) => ['CeType' + String(i).padStart(3, '0'), []]));
  const roles = Array.from({ length: 25 }, (_, i) => ({ rid: String(100 + i), id: 'r' + i, name: 'Role ' + i, parent: '' }));
  const big = { roles, policies: [{ rid: 'p', enabled: true, content: { Statement: roles.map((r, i) => ({ Subject: ['role:' + r.id], Effect: 'Allow', Action: ['Read'], Resource: c('resource.type', '=', 'CeType' + String(i * 20).padStart(3, '0')) })) } }] };
  document.body.innerHTML = '<div id="matrix"></div>';
  const host = document.querySelector('#matrix');
  const index = createMatrixIndex(big, many, {}, metadata(Object.keys(many)));
  const started = performance.now();
  mountMatrix(host, { index, state: { ...matrixState(), hideEmpty: false }, changed: vi.fn(), canOpen: () => true, openRule: vi.fn(), test: vi.fn() });
  const elapsed = performance.now() - started;
  expect(host.querySelectorAll('.mr').length).toBeLessThan(80);
  expect(host.querySelector('.mbody').style.height).toBe(34 + 620 * 28 + 'px');
  console.info(`[matrix bench] first render of 620 types x 25 roles in happy-dom: ${elapsed.toFixed(1)} ms`);
  // The row count above is the guard. The time is a coarse backstop only: about 0.9 s alone,
  // but 2 s was exceeded on Linux when the whole suite ran beside it.
  expect(elapsed).toBeLessThan(6000);
});

it('clears the panel when its cell leaves the grid and explains an empty grid', () => {
  const { host, state } = mount({ ...matrixState(), hideEmpty: false });
  host.querySelector('[data-matrix-cell="2"][data-type="CeRisk"]').click();
  host.querySelector('[data-matrix-role="1"]').click();
  expect(state.selected).toBeNull();
  expect(host.querySelector('.mside').textContent).toContain('Select a cell');
  host.querySelector('[data-matrix-role-clear]').click();
  const check = host.querySelector('[data-matrix-empty]'); check.checked = true; check.dispatchEvent(new Event('change', { bubbles: true }));
  host.querySelector('[data-matrix-lens="Delete"]').click();
  expect(host.querySelector('.mempty').textContent).toBe('No statement names a type for the shown roles under Delete. Show all types');
  // Band label and counts agree: no rows shown, no role count claims one.
  expect(host.querySelector('[data-matrix-band="Enterprise objects"] .ct').textContent).toBe('0 of 2 types shown');
  expect([...host.querySelectorAll('.mb .mc.cnt')].map(el => el.textContent)).toEqual(['0 of 1', '0 of 1', '0 of 2', '0 of 2', '0 of 1', '0 of 1']);
  host.querySelector('[data-matrix-show-empty]').click();
  expect(state.hideEmpty).toBe(false);
  expect(host.querySelectorAll('.mr').length).toBeGreaterThan(0);
  // A search that finds nothing says so, and nothing else.
  const search = host.querySelector('[data-matrix-input="typeQ"]'); search.value = 'Zebra'; search.dispatchEvent(new Event('input', { bubbles: true }));
  expect(host.querySelector('.mempty').textContent).toBe("No type matches 'Zebra'.");
});

it('says that statements on any type still apply when no statement names a matching type, and counts by the same rule', () => {
  // Read on CeRisk for management; every user (*) can Read through a related object on any type.
  const { host } = mount({ ...matrixState(), lens: 'Read', typeQ: 'issue' });
  expect([...host.querySelectorAll('.mr .nm')].map(el => el.textContent)).toEqual(['Any type']);
  expect(host.querySelector('.mempty').textContent).toBe('No statement names a matching type for the shown roles under Read. Statements on any type still apply. Show all matching types');
  expect(host.querySelector('[data-matrix-band="Enterprise objects"] .ct').textContent).toBe('0 of 1 matching types shown');
  expect([...host.querySelectorAll('.mb .mc.cnt')].map(el => el.textContent)).toEqual(['0 of 1', '0 of 1']);
  host.querySelector('[data-matrix-show-empty]').click();
  // Every type: the cell shows what every user (*) grants, and the count counts it.
  expect([...host.querySelectorAll('.mb .mc.cnt')].map(el => el.textContent)).toEqual(['all', 'all']);
  expect(host.querySelector('[data-matrix-cell="1"][data-type="CeIssue"]').textContent).toBe('Granted');
});

it('leaves every user (*) out when its toggle is off, keeping the Any type row', () => {
  const { host, state } = mount({ ...matrixState(), hideEmpty: false });
  const check = host.querySelector('[data-matrix-every-user]');
  expect(check.checked).toBe(true);
  expect(check.closest('label').textContent).toBe('Every user (*)');
  expect(host.querySelector('[data-matrix-empty]').closest('label').textContent).toBe('Only types a statement names');
  check.checked = false; check.dispatchEvent(new Event('change', { bubbles: true }));
  expect(state.everyUser).toBe(false);
  expect(host.querySelector('.mx').dataset.everyUser).toBe('false');
  // Management's CeIssue Read came only from every user (*).
  expect(slots(host.querySelector('[data-matrix-cell="1"][data-type="CeIssue"]'))).toEqual(['none', 'none', 'none', 'none']);
  // Inherited from the parent role stays; with every user (*) left out nothing is grey.
  expect(slots(host.querySelector('[data-matrix-cell="2"][data-type="CeRisk"]'))).toEqual(['none', 'all', 'condition', 'none']);
  expect([...host.querySelectorAll('.legend > span:not(.spacer):not(.mfoot)')].map(el => el.textContent)[0]).toBe('Rgranted');
  expect(host.querySelector('.mr.any')).not.toBeNull();
  // The pane still lists the statements for every user (*), marked as left out.
  host.querySelector('[data-matrix-cell="1"][data-type="CeIssue"]').click();
  const read = [...host.querySelectorAll('.mside .wy')].find(w => w.dataset.operation === 'Read');
  expect(read.querySelector('.st2').textContent).toBe('Not granted');
  expect(read.open).toBe(false);
  expect(read.querySelector('details.wg[data-via=everyone] .wgh').textContent).toBe('Every user (*), left out1');
});

it('opens the pane at the operation chosen in Show, others closed', () => {
  const { host } = mount({ ...matrixState(), lens: 'Update', hideEmpty: false });
  host.querySelector('[data-matrix-cell="2"][data-type="CeRisk"]').click();
  const side = host.querySelector('.mside');
  expect(side.dataset.op).toBe('Update');
  expect([...side.querySelectorAll('.wy')].map(w => [w.dataset.operation, w.open === true])).toEqual([['Create', false], ['Read', false], ['Update', true], ['Delete', false]]);
});

it('opens "Roles that can <operation> <type>" from a type row header', () => {
  const { host, state } = mount({ ...matrixState(), lens: 'Read', hideEmpty: false });
  host.querySelector('[data-matrix-type="CeRisk"]').click();
  expect(state.typeSel).toBe('CeRisk');
  let side = host.querySelector('.mside');
  expect(side.querySelector('.pn b').textContent).toBe('Roles that can read CeRisk');
  const all = side.querySelector('.wy[data-shape=all]');
  expect([all.querySelector('.wh b').textContent, all.querySelector('.st2').textContent]).toEqual(['On all objects', '2 roles']);
  expect([...all.querySelectorAll('.wr')].map(el => el.textContent)).toEqual(['Risk managementfrom this role', 'Risk ownerinherited from Risk management']);
  expect(host.querySelector('.mr.rowsel').dataset.type).toBe('CeRisk');
  // All mode: the pane picks the operation itself.
  host.querySelector('[data-matrix-lens="All"]').click();
  host.querySelector('[data-matrix-rowop="Update"]').click();
  side = host.querySelector('.mside');
  expect(side.querySelector('.pn b').textContent).toBe('Roles that can update CeRisk');
  expect(side.querySelector('.wy[data-shape=condition] .wh b').textContent).toBe('Granted');
  expect([...side.querySelectorAll('.wy[data-shape=condition] .wr .pl')].map(el => el.textContent)).toEqual(['Risk owner']);
  // A role in the list selects its cell.
  side.querySelector('.wy[data-shape=condition] .wr').click();
  expect(state.selected).toEqual({ role: '2', type: 'CeRisk' });
  expect(state.typeSel).toBe('');
});

it('shows BMP\'s type name with the class ID beside it and finds a type by either', () => {
  const { host } = mount({ ...matrixState(), hideEmpty: false, typeQ: 'risk register' }, { typeNames: { CeRisk: 'CE Risk Register' } });
  const head = host.querySelector('[data-matrix-type="CeRisk"]');
  expect(head.querySelector('.tn').textContent).toBe('CE Risk Register');
  expect(head.querySelector('code').textContent).toBe('CeRisk');
  expect([...host.querySelectorAll('.mr:not(.any)')].map(r => r.dataset.type)).toEqual(['CeRisk']);
  host.querySelector('[data-matrix-cell="2"][data-type="CeRisk"]').click();
  expect(host.querySelector('.mside .pn b').textContent).toBe('Risk owner');
  expect(host.querySelector('.mside .pn .pt').textContent).toBe('on CE Risk Register');
  expect([...host.querySelectorAll('.mside .ids code')].map(c => c.textContent)).toEqual(['owner', 'CeRisk']);
});
it('closes the details pane from its own close button, and tests the shown operation', () => {
  const { host, state } = mount({ ...matrixState(), hideEmpty: false });
  host.querySelector('[data-matrix-lens="Update"]').click();
  expect(state.action).toBe('Update');
  host.querySelector('[data-matrix-cell="2"][data-type="CeRisk"]').click();
  expect(host.querySelector('.mside [data-matrix-action] option[selected]').value).toBe('Update');
  host.querySelector('.mside [data-matrix-close]').click();
  expect(state.selected).toBeNull();
  expect(host.querySelector('.mside .ch')).toBeNull();
  host.querySelector('.mr [data-matrix-type="CeRisk"]').click();
  expect(host.querySelector('.mside .ch')).not.toBeNull();
  host.querySelector('.mside [data-matrix-close]').click();
  expect(state.typeSel).toBe('');
});
