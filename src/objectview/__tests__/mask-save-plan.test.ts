import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FullObject } from '../../lib/object-read';
import { planSave, NOT_EDITABLE } from '../window/save-plan';
import type { CustomEntry, DraftItem } from '../window/draft';
import { mockChromeStorage } from '../../lib/__tests__/chrome-mock';

const RID = '4000000000000000001';
const DEF = '7000000000000000001';

const obj: FullObject = {
  rid: RID, type: 'ButtonInput', name: 'Go', businessId: 'go',
  props: {
    name: { kind: 'text', text: 'Go' },
    headerStyle: { kind: 'text', text: 'INSIDE' },
    expression: { kind: 'code', text: 'x' },
    zzExpression: { kind: 'code', text: 'x' },
    [DEF]: { kind: 'text', text: 'old' },
  },
  references: {}, overridden: [],
};
const custom = (definition: string, valueKind: CustomEntry['valueKind'], value: string, base: string, accessor = definition): CustomEntry =>
  ({ kind: 'custom', definition, accessor, valueKind, value, base });

describe('saving the mask', () => {
  it('built-in and custom values in one custom post, mask code through SAVE_PROPERTY', () => {
    const items: DraftItem[] = [
      { rid: RID, prop: 'headerStyle', entry: custom('headerStyle', 'enum', 'OUTSIDE', 'INSIDE') },
      { rid: RID, prop: DEF, entry: custom(DEF, 'text', 'new', 'old', 'note') },
      { rid: RID, prop: 'expression', entry: { kind: 'value', value: 'y', base: 'x' } },
    ];
    const [plan] = planSave(items, { [RID]: obj }, { maskCode: (rid, prop) => rid === RID && prop === 'expression' });
    expect(plan.rejected).toEqual([]);
    expect(plan.steps.map(s => s.step)).toEqual([
      { route: 'APPLY_CUSTOM_CHANGES', rid: RID, changes: [
        { definition: 'headerStyle', accessor: 'headerStyle', kind: 'enum', value: 'OUTSIDE' },
        { definition: DEF, accessor: 'note', kind: 'text', value: 'new' },
      ] },
      { route: 'SAVE_PROPERTY', rid: RID, objectType: 'ButtonInput', property: 'expression', value: 'y', valueKind: 'code' },
    ]);
    expect(plan.kinds).toEqual({ headerStyle: 'enum', [DEF]: 'text' });
  });

  it('never sends name or ID, a mismatched accessor, or code the mask does not edit, as a built-in value', () => {
    const items: DraftItem[] = [
      { rid: RID, prop: 'name', entry: custom('name', 'text', 'x', 'Go') },
      { rid: RID, prop: 'headerStyle', entry: custom('headerStyle', 'enum', 'NONE', 'INSIDE', 'fullPath') },
      { rid: RID, prop: 'a.b', entry: custom('a.b', 'text', 'x', '') },
      // Code the table's view does not edit and the mask does not offer.
      { rid: RID, prop: 'zzExpression', entry: { kind: 'value', value: 'y', base: 'x' } },
    ];
    const [plan] = planSave(items, { [RID]: obj }, { maskCode: () => false });
    expect(plan.steps).toEqual([]);
    expect(plan.rejected.map(r => r.reason)).toEqual([NOT_EDITABLE, NOT_EDITABLE, NOT_EDITABLE, NOT_EDITABLE]);
  });
});

describe('the stored label bundle', () => {
  beforeEach(() => { vi.resetModules(); mockChromeStorage(); });

  it('is read once, kept dated, refreshed only when asked, and a failed refresh keeps the copy', async () => {
    const store = await import('../../lib/label-bundle-store');
    const fetcher = vi.fn(async () => ({ 'a.b': 'A' }));
    const first = await store.loadLabelBundle('p1@https://x.test/', 'en', fetcher);
    expect(first).toMatchObject({ source: 'network', labels: { 'a.b': 'A' } });
    expect(await store.loadLabelBundle('p1@https://x.test/', 'en', fetcher)).toMatchObject({ source: 'cache' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const stored = (await chrome.storage.local.get(`${store.LABEL_BUNDLE_PREFIX}p1@https://x.test/|en`))[`${store.LABEL_BUNDLE_PREFIX}p1@https://x.test/|en`];
    expect(stored).toMatchObject({ version: 1, environment: 'p1@https://x.test/', lang: 'en', labels: { 'a.b': 'A' } });
    const failing = vi.fn(async (): Promise<Record<string, string>> => { throw new Error('offline'); });
    expect(await store.loadLabelBundle('p1@https://x.test/', 'en', failing, true)).toMatchObject({ source: 'stale-fallback', error: 'offline', labels: { 'a.b': 'A' } });
    await store.removeLabelBundle('p1@https://x.test/', 'en');
    expect(await store.getLabelBundle('p1@https://x.test/', 'en')).toBeNull();
    await expect(store.loadLabelBundle('p1@https://x.test/', 'en', failing)).rejects.toThrow('offline');
  });
});
