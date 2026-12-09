import { describe, expect, it } from 'vitest';
import { capList, changedFields, moreLabel, stateMark, statusSentence, testTabName } from './draft-state';

describe('saved or draft', () => {
  it('always has one state mark: the server when clean, the count when not', () => {
    expect(stateMark('DEV QA', 0)).toEqual({ state: 'saved', text: 'Saved on DEV QA' });
    expect(stateMark('DEV QA', 1)).toEqual({ state: 'draft', text: 'Draft: 1 unsaved change' });
    expect(stateMark('DEV QA', 3)).toEqual({ state: 'draft', text: 'Draft: 3 unsaved changes' });
  });
  it('says in one stable sentence what the screen shows', () => {
    expect(statusSentence('DEV QA', '21:01', 0)).toBe('Showing saved policies on DEV QA, loaded 21:01');
    expect(statusSentence('DEV QA', '21:01', 2)).toBe('Showing a draft (2 unsaved changes). Matrix and Test use saved policies.');
    expect(statusSentence('DEV QA', '21:01', 1)).toBe('Showing a draft (1 unsaved change). Matrix and Test use saved policies.');
  });
});

describe('long value lists', () => {
  it('shows six values and "+N more" until opened', () => {
    expect(capList(6)).toEqual({ shown: 6, more: 0 });
    expect(capList(7)).toEqual({ shown: 6, more: 1 });
    expect(capList(14)).toEqual({ shown: 6, more: 8 });
    expect(capList(14, true)).toEqual({ shown: 14, more: 0 });
    expect(capList(0)).toEqual({ shown: 0, more: 0 });
    expect(moreLabel(8)).toBe('+8 more');
  });
});

describe('test tab names', () => {
  it('names the tab after what is tested', () => {
    expect(testTabName({ action: 'Read', objectName: 'Administration', type: 'Organisation' })).toBe('Test: Administration');
    expect(testTabName({ action: 'Read', type: 'Organisation' })).toBe('Test: Organisation');
    expect(testTabName({ action: 'Create', objectName: 'Administration', type: 'CeRisk' })).toBe('Test: Create CeRisk');
    expect(testTabName({ action: 'Create' })).toBe('Test: Create');
    expect(testTabName({})).toBe('Access test');
  });
});

describe('changed fields of a statement', () => {
  it('maps each changed part (policy-diff statementParts) to the field that shows it', () => {
    expect([...changedFields([])]).toEqual([]);
    expect([...changedFields([{ field: 'actions' }])]).toEqual(['can']);
    expect([...changedFields([{ field: 'action-tokens' }])]).toEqual(['can']);
    expect([...changedFields([{ field: 'subjects' }])]).toEqual(['who']);
    expect([...changedFields([{ field: 'resource' }])]).toEqual(['on']);
    expect([...changedFields([{ field: 'effect' }])]).toEqual(['effect']);
    expect([...changedFields([{ field: 'other', keys: ['description'] }])]).toEqual(['note']);
    expect([...changedFields([{ field: 'other', keys: ['_comment'] }])]).toEqual(['note']);
    // A changed unknown property is kept and shown in JSON, not as a field.
    expect([...changedFields([{ field: 'other', keys: ['X-Keep'] }])]).toEqual([]);
  });
});
