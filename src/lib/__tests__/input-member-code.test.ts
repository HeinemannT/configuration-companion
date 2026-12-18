/**
 * Member code for the page's member badges, the input view's card and Browse:
 * read ONLY through the object read, never through Extended Code (an
 * `_o.expression` read RUNS the script, even in a preview; a button's script
 * changes data).
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { moreCodeText, peekLine, pickMainCodeProp, summarizeMemberCode, MEMBER_CODE_HEAD_LINES } from '../input-member-code';
import { readInputMembers, type MemberReader } from '../handlers/input-members';
import type { FullObject } from '../object-read';

function obj(rid: string, type: string, name: string, props: Record<string, string> = {}): FullObject {
  return {
    rid, type, name, businessId: `${type.toLowerCase()}_${rid.slice(-4)}`,
    props: Object.fromEntries(Object.entries(props).map(([k, text]) => [k, { kind: 'code' as const, text }])),
    references: {}, overridden: [],
  };
}

describe('summarizeMemberCode', () => {
  it('takes a button\'s script as its main code, and counts the rest', () => {
    const script = Array.from({ length: 12 }, (_, i) => `_o.step${i} := ${i}`).join('\n');
    const s = summarizeMemberCode(obj('412538788597869143', 'ButtonInput', 'Accept record', {
      showExpression: '_o.status = "open"',
      expression: script,
      enableExpression: 'true',
    }));
    expect(s.main?.prop).toBe('expression');
    expect(s.main?.lines).toBe(12);
    expect(s.main?.head.split('\n')).toHaveLength(MEMBER_CODE_HEAD_LINES);
    expect(s.codeProps[0]).toBe('expression');
    expect(moreCodeText(s)).toBe('2 more code properties');
  });

  it('takes a label\'s default expression, skips blank code, and peeks past comments', () => {
    const s = summarizeMemberCode(obj('2855576362274067023', 'Label', 'Work status', {
      expression: '   ',
      defaultExpression: '// status line\n\n"Status: " + _o.status',
    }));
    expect(s.main?.prop).toBe('defaultExpression');
    expect(peekLine(s)).toBe('"Status: " + _o.status');
    expect(moreCodeText(s)).toBe('');
  });

  it('has no main code when nothing holds code', () => {
    const s = summarizeMemberCode(obj('1138941640949121023', 'TextInput', 'Decision reason'));
    expect(s.main).toBeUndefined();
    expect(peekLine(s)).toBe('');
  });
});

/** A client whose Extended Code calls fail the test if touched. */
function reader(objects: FullObject[], rows: Array<{ rid: string; parent: string }> = []) {
  const byRid = new Map(objects.map(o => [o.rid, o]));
  const ec = vi.fn(() => { throw new Error('Extended Code must not be used to read member code'); });
  const client = {
    readFullObjects: vi.fn(async (rids: readonly string[]) => ({
      objects: Object.fromEntries(rids.filter(r => byRid.has(r)).map(r => [r, byRid.get(r)!])),
      errors: {},
    })),
    fetchStructureRows: vi.fn(async () => rows),
    executeEc: ec, executeEcScript: ec, ecPreview: ec, executeScript: ec, runEc: ec,
  };
  return { client: client as unknown as MemberReader & typeof client, ec };
}

describe('readInputMembers (READ_INPUT_MEMBERS)', () => {
  it('reads only the named members its input view holds; forged RIDs are never read', async () => {
    const VIEW = '7683898943578204097';
    const SET = '6000000000000000001';
    const FORGED = '9000000000000000001';
    const { client, ec } = reader([
      obj(VIEW, 'InputView', 'Review'),
      obj('412538788597869143', 'ButtonInput', 'Accept record', { expression: 'save()' }),
      obj('237475262017440115', 'ButtonInput', 'Return for correction', { expression: 'reopen()' }),
      obj('237475262017440999', 'ButtonInput', 'Not asked', { expression: 'x()' }),
      obj(FORGED, 'ButtonInput', 'Elsewhere', { expression: 'secret()' }),
    ], [
      { rid: SET, parent: VIEW },
      { rid: '412538788597869143', parent: SET },
      { rid: '237475262017440115', parent: SET },
      { rid: '237475262017440999', parent: SET },
    ]);
    const answer = await readInputMembers(client, { rid: VIEW, rids: ['412538788597869143', '237475262017440115', FORGED, 'bad'] });
    expect(answer.members.map(m => [m.rid, m.main?.prop])).toEqual([
      ['412538788597869143', 'expression'],
      ['237475262017440115', 'expression'],
    ]);
    expect(answer.refused).toBe(1);
    expect(client.fetchStructureRows).toHaveBeenCalledWith(VIEW, { via: 'inputSet', depth: 2 });
    // The member read names only confirmed members.
    expect(client.readFullObjects).toHaveBeenLastCalledWith(['412538788597869143', '237475262017440115']);
    expect(client.readFullObjects.mock.calls.flat(2)).not.toContain(FORGED);
    expect(ec).not.toHaveBeenCalled();
  });

  it('reads nothing for RIDs without an input view, or of a view that is not one', async () => {
    const { client } = reader([obj('8915779932974873453', 'Scorecard', 'Home'), obj('412538788597869143', 'ButtonInput', 'A')]);
    expect(await readInputMembers(client, { rids: ['412538788597869143'] })).toMatchObject({ members: [], refused: 1, readCount: 0 });
    expect(await readInputMembers(client, { rid: '8915779932974873453', rids: ['412538788597869143'] })).toMatchObject({ members: [], refused: 1 });
    expect(client.readFullObjects.mock.calls.flat(2)).not.toContain('412538788597869143');
  });

  it('lists an input view through its input set, then reads the members once', async () => {
    const VIEW = '7683898943578204097';
    const SET = '6000000000000000001';
    const GROUP = '9109933180828661152';
    const { client, ec } = reader([
      obj(VIEW, 'InputView', 'Submit and review'),
      obj('1138941640949121023', 'TextInput', 'Decision reason'),
      obj(GROUP, 'ButtonGroup', 'Submit and review'),
      obj('5740010739887507614', 'ButtonInput', 'Submit assessment', { expression: 'submit()' }),
    ], [
      { rid: SET, parent: VIEW },
      { rid: '1138941640949121023', parent: SET },
      { rid: GROUP, parent: SET },
      { rid: '5740010739887507614', parent: GROUP },
    ]);
    const answer = await readInputMembers(client, { rid: VIEW });
    expect(client.fetchStructureRows).toHaveBeenCalledWith(VIEW, { via: 'inputSet', depth: 2 });
    expect(answer.setRid).toBe(SET);
    expect(answer.members.map(m => [m.rid, m.parent ?? null])).toEqual([
      ['1138941640949121023', null],
      [GROUP, null],
      ['5740010739887507614', GROUP],
    ]);
    expect(client.readFullObjects).toHaveBeenCalledTimes(2);
    expect(ec).not.toHaveBeenCalled();
  });

  it('lists nothing for a type that holds no members', async () => {
    const { client } = reader([obj('8915779932974873453', 'Scorecard', 'Home')]);
    expect((await readInputMembers(client, { rid: '8915779932974873453' })).members).toEqual([]);
    expect(client.fetchStructureRows).not.toHaveBeenCalled();
  });
});

describe('member code never goes through Extended Code (source lock)', () => {
  const root = join(__dirname, '..', '..');
  const files = [
    'lib/input-member-code.ts',
    'lib/handlers/input-members.ts',
    'lib/input-members.ts',
    'content-input-members.ts',
    'content-member-card.ts',
  ];
  it.each(files)('%s names no Extended Code call', file => {
    const src = readFileSync(join(root, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    expect(src).not.toMatch(/executeEc|ecPreview|EC_PREVIEW|EC_EXECUTE|EC_EVAL|runEc|executeScript|ec-runner|ec-parser|\.expression\b/);
  });
});

describe('main code of a member, one rule', () => {
  it('prefers the type\'s order, then the other code properties', () => {
    const filled = (set: string[]) => (p: string) => set.includes(p);
    // A label's default value before its show condition, whatever order the caller lists them in.
    expect(pickMainCodeProp('Label', ['showExpression', 'defaultExpression'], filled(['showExpression', 'defaultExpression']))).toBe('defaultExpression');
    // A property outside the type's list still counts when nothing preferred holds code.
    expect(pickMainCodeProp('Label', ['tooltipExpression'], filled(['tooltipExpression']))).toBe('tooltipExpression');
    expect(pickMainCodeProp('ButtonInput', ['expression'], filled([]))).toBeUndefined();
  });
});
