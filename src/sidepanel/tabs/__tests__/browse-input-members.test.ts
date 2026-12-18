/**
 * Browse: the current input view shows its members expanded right under its
 * row, each with the first line of its main code and a direct "open code".
 * Members come from READ_INPUT_MEMBERS (an object read), so the 24-object
 * cap of the page listing never hides them.
 *
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InspectorMessage } from '../../../lib/types';
import type { BrowseTree } from '../../../lib/browse-tree';
import type { InputMemberCode } from '../../../lib/input-member-code';
import { S } from '../../state';
import { BrowseTab } from '../browse-tab';

const PAGE = '6927744009323405098';
const VIEW = '7683898943578204097';
const OTHER = '4581723582285400227';
const OLD_CHILD = '6000000000000000009';

const tree: BrowseTree = {
  rootRid: PAGE, crumbs: [], presented: null, fallback: false, posts: 1, ms: 10,
  nodes: [
    { rid: PAGE, parent: null, depth: 0, group: 0, type: 'Scorecard', name: 'Control execution', businessId: 'ce_1', kids: 2 },
    { rid: VIEW, parent: PAGE, depth: 1, group: 0, type: 'InputView', name: 'Submit and review', businessId: 'iv_submit', kids: 1 },
    { rid: OLD_CHILD, parent: VIEW, depth: 2, group: 0, type: 'InputSet', name: 'Submit set', businessId: 'is_submit', kids: 0 },
    { rid: OTHER, parent: PAGE, depth: 1, group: 0, type: 'InputView', name: 'Work status', businessId: 'iv_status', kids: 0 },
  ],
};

const members: InputMemberCode[] = [
  { rid: '1138941640949121023', type: 'TextInput', name: 'Decision reason', businessId: 'in_reason', codeProps: [] },
  { rid: '412538788597869143', type: 'ButtonInput', name: 'Accept record', businessId: 'btn_accept', codeProps: ['expression'],
    main: { prop: 'expression', head: '// accept\n_o.status := "accepted"', lines: 2 } },
  { rid: '5740010739887507614', type: 'ButtonInput', name: 'Submit assessment', businessId: 'btn_submit', parent: '9109933180828661152', codeProps: ['afterExpression'],
    main: { prop: 'afterExpression', head: 'go(_o)', lines: 1 } },
];

function setup() {
  const sent: InspectorMessage[] = [];
  const opened: string[] = [];
  const tab = new BrowseTab(m => { sent.push(m); }, rid => { opened.push(rid); });
  const panel = document.createElement('div');
  panel.className = 'tab-panel active';
  document.body.replaceChildren(panel);
  return { tab, sent, opened, panel, show: () => tab.render(panel) };
}

describe('Browse: members of the current input view', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    S.page = { rid: PAGE };
    S.context = { rid: VIEW, name: 'Submit and review', type: 'InputView', businessId: 'iv_submit' };
    S.connState = { ...S.connState, display: 'connected' };
    S.favoriteEntries = [];
  });
  afterEach(() => vi.useRealTimers());

  it('asks for the members and shows them under the row, each with its code peek', () => {
    const { tab, sent, panel, show } = setup();
    tab.activate();
    tab.handleMessage({ type: 'BROWSE_TREE_DATA', rid: PAGE, environment: 'p@x', ok: true, tree });
    show();
    expect(sent).toContainEqual({ type: 'READ_INPUT_MEMBERS', rid: VIEW });
    expect(panel.querySelector('.bw-memnote')?.textContent).toContain('Reading the members');

    expect(tab.handleMessage({ type: 'INPUT_MEMBERS_DATA', environment: 'p@x', ok: true, rid: VIEW, members })).toBe(true);
    show();
    const rows = [...panel.querySelectorAll<HTMLElement>('.bw-row')];
    const keys = rows.map(r => r.dataset.key);
    const at = keys.indexOf(`t:${VIEW}`);
    // Right under the view's row, before its sibling; the view's own branch gives way.
    expect(keys.slice(at, at + 4)).toEqual([`t:${VIEW}`, 'm:1138941640949121023', 'm:412538788597869143', 'm:5740010739887507614']);
    expect(keys).not.toContain(`t:${OLD_CHILD}`);
    expect(keys).toContain(`t:${OTHER}`);
    const accept = rows.find(r => r.dataset.key === 'm:412538788597869143')!;
    expect(accept.querySelector('.bw-peek')?.textContent).toBe('_o.status := "accepted"');
    expect(rows.find(r => r.dataset.key === 'm:1138941640949121023')!.querySelector('.bw-peek')?.textContent).toBe('No code');
    // A button of a group sits one level deeper.
    expect(rows.find(r => r.dataset.key === 'm:5740010739887507614')!.style.getPropertyValue('--d')).toBe('3');
  });

  it('opens a member\'s code on the right property with one click; the object window stays one button away', () => {
    const { tab, sent, opened, panel, show } = setup();
    tab.activate();
    tab.handleMessage({ type: 'BROWSE_TREE_DATA', rid: PAGE, environment: 'p@x', ok: true, tree });
    show();
    tab.handleMessage({ type: 'INPUT_MEMBERS_DATA', environment: 'p@x', ok: true, rid: VIEW, members });
    show();
    const row = panel.querySelector<HTMLElement>('[data-key="m:412538788597869143"]')!;
    row.querySelector<HTMLElement>('.bw-nm')!.click();
    expect(sent).toContainEqual({ type: 'OPEN_EDITOR', rid: '412538788597869143', property: 'expression' });
    row.querySelector<HTMLElement>('[data-act="open"]')!.click();
    expect(opened).toEqual(['412538788597869143']);
    // No code: the row opens the object window.
    panel.querySelector<HTMLElement>('[data-key="m:1138941640949121023"] .bw-nm')!.click();
    expect(opened).toEqual(['412538788597869143', '1138941640949121023']);
  });

  it('shows the block first when the current input view is not in the listed tree', () => {
    S.context = { rid: '1014207573692786712', name: 'Hidden view', type: 'InputView' };
    const { tab, sent, panel, show } = setup();
    tab.activate();
    tab.handleMessage({ type: 'BROWSE_TREE_DATA', rid: PAGE, environment: 'p@x', ok: true, tree });
    show();
    expect(sent).toContainEqual({ type: 'READ_INPUT_MEMBERS', rid: '1014207573692786712' });
    tab.handleMessage({ type: 'INPUT_MEMBERS_DATA', environment: 'p@x', ok: true, rid: '1014207573692786712', members: members.slice(0, 1) });
    show();
    const first = panel.querySelector<HTMLElement>('.bw-row');
    expect(first?.dataset.key).toBe('m:1138941640949121023');
  });

  it('says so when the members could not be read; asks only once', () => {
    const { tab, sent, panel, show } = setup();
    tab.activate();
    tab.handleMessage({ type: 'BROWSE_TREE_DATA', rid: PAGE, environment: 'p@x', ok: true, tree });
    show();
    tab.handleMessage({ type: 'INPUT_MEMBERS_DATA', environment: 'p@x', ok: false, rid: VIEW, members: [], error: 'x' });
    show();
    show();
    expect(panel.querySelector('.bw-memnote')?.textContent).toContain('could not be read');
    expect(sent.filter(m => m.type === 'READ_INPUT_MEMBERS')).toHaveLength(1);
  });

  it('shows the members under the row also when the view is one the template presents', () => {
    const presentedTree: BrowseTree = {
      ...tree, presented: 'loaded',
      nodes: [
        { rid: PAGE, parent: null, depth: 0, group: 0, type: 'Scorecard', name: 'Control execution', businessId: 'ce_1', kids: 0 },
        { rid: '5500000000000000001', parent: null, depth: 0, group: 1, type: 'ScorecardTemplate', name: 'Control execution', businessId: 'tpl', kids: 2 },
        { rid: VIEW, parent: '5500000000000000001', depth: 1, group: 1, type: 'InputView', name: 'Submit and review', businessId: 'iv_submit', kids: 1 },
        { rid: OTHER, parent: '5500000000000000001', depth: 1, group: 1, type: 'InputView', name: 'Work status', businessId: 'iv_status', kids: 0 },
      ],
    };
    const { tab, panel, show } = setup();
    tab.activate();
    tab.handleMessage({ type: 'BROWSE_TREE_DATA', rid: PAGE, environment: 'p@x', ok: true, tree: presentedTree });
    show();
    tab.handleMessage({ type: 'INPUT_MEMBERS_DATA', environment: 'p@x', ok: true, rid: VIEW, members });
    show();
    const keys = [...panel.querySelectorAll<HTMLElement>('.bw-row')].map(r => r.dataset.key);
    const at = keys.indexOf(`t:${VIEW}`);
    expect(at).toBeGreaterThan(-1);
    expect(keys.slice(at, at + 4)).toEqual([`t:${VIEW}`, 'm:1138941640949121023', 'm:412538788597869143', 'm:5740010739887507614']);
    expect(keys).toContain(`t:${OTHER}`);
  });

  it('any open input view lists its members right under it once read (no input set and button group levels); its branch shows until then', () => {
    S.context = { rid: PAGE, name: 'Control execution', type: 'Scorecard' };
    const GROUP = '9109933180828661152';
    const deep: BrowseTree = {
      ...tree,
      nodes: [
        { rid: PAGE, parent: null, depth: 0, group: 0, type: 'Scorecard', name: 'Control execution', businessId: 'ce_1', kids: 1 },
        { rid: VIEW, parent: PAGE, depth: 1, group: 0, type: 'InputView', name: 'Submit and review', businessId: 'iv_submit', kids: 1 },
        { rid: OLD_CHILD, parent: VIEW, depth: 2, group: 0, type: 'InputSet', name: '', businessId: 'is_submit', kids: 1 },
        { rid: GROUP, parent: OLD_CHILD, depth: 3, group: 0, type: 'ButtonGroup', name: '', businessId: 'bg', kids: 1 },
        { rid: '5740010739887507614', parent: GROUP, depth: 4, group: 0, type: 'ButtonInput', name: '', businessId: 'btn_submit', kids: 0 },
      ],
    };
    const { tab, sent, panel, show } = setup();
    tab.activate();
    tab.handleMessage({ type: 'BROWSE_TREE_DATA', rid: PAGE, environment: 'p@x', ok: true, tree: deep });
    show();
    expect(sent).toContainEqual({ type: 'READ_INPUT_MEMBERS', rid: VIEW });
    expect([...panel.querySelectorAll<HTMLElement>('.bw-row')].map(r => r.dataset.key)).toContain(`t:${OLD_CHILD}`);
    // The answer redraws the tab although the view is not the current position.
    expect(tab.handleMessage({ type: 'INPUT_MEMBERS_DATA', environment: 'p@x', ok: true, rid: VIEW, members })).toBe(true);
    show();
    const rows = [...panel.querySelectorAll<HTMLElement>('.bw-row')];
    const keys = rows.map(r => r.dataset.key);
    expect(keys).toEqual([`t:${PAGE}`, `t:${VIEW}`, 'm:1138941640949121023', 'm:412538788597869143', 'm:5740010739887507614']);
    // Members sit one level below the view (a grouped button one more), not three.
    expect(rows[2].style.getPropertyValue('--d')).toBe('2');
    // The code mark: on members with code only.
    expect(rows[3].querySelector('.bw-cmark')).not.toBeNull();
    expect(rows[2].querySelector('.bw-cmark')).toBeNull();
  });

  it('an unnamed member is named by its ID, else its first code line; never "(unnamed)" when either exists', () => {
    const unnamed: InputMemberCode[] = [
      { rid: '2855576362274067023', type: 'LabelInput', name: '', businessId: '', codeProps: ['expression'],
        main: { prop: 'expression', head: '// status line\n"Completed: " + _o.status', lines: 2 } },
      { rid: '2557272869790985561', type: 'LabelInput', name: '', businessId: 'record_kind_label', codeProps: [] },
    ];
    const { tab, panel, show } = setup();
    tab.activate();
    tab.handleMessage({ type: 'BROWSE_TREE_DATA', rid: PAGE, environment: 'p@x', ok: true, tree });
    show();
    tab.handleMessage({ type: 'INPUT_MEMBERS_DATA', environment: 'p@x', ok: true, rid: VIEW, members: unnamed });
    show();
    const a = panel.querySelector<HTMLElement>('[data-key="m:2855576362274067023"]')!;
    const b = panel.querySelector<HTMLElement>('[data-key="m:2557272869790985561"]')!;
    expect(a.querySelector('.bw-nm')?.textContent).toBe('"Completed: " + _o.status');
    expect(a.querySelector('.bw-peek')).toBeNull();
    expect(b.querySelector('.bw-nm')?.textContent).toBe('record_kind_label');
    expect(b.querySelector('.bw-peek')?.textContent).toBe('No code');
    expect(panel.textContent).not.toContain('(unnamed)');
  });
});
