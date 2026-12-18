/**
 * The stored label bundle: only the keys the property mask uses go into
 * storage.local, removing one environment's copy leaves another's read alone,
 * and a failed read is not repeated at once.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChromeStorage } from './chrome-mock';

const A = 'p1@https://a.test/';
const B = 'p2@https://b.test/';

beforeEach(() => { vi.resetModules(); mockChromeStorage(); });

describe('label bundle store', () => {
  it('keeps only field texts and two-part (enum, misc) keys', async () => {
    const store = await import('../label-bundle-store');
    const bundle = {
      'Nameable.name.displayName': 'Name',
      'BusinessTreeObject.description.category': 'General',
      'Risk.owner.description': 'Who owns it',
      'Risk.owner.hintText': 'Pick one',
      'StatusAlgorithm.firstStatus': 'First status',
      'defaultTypes.misc': 'Miscellaneous',
      'web.dialog.confirm.delete.title': 'Delete?',
      'web.messages.error.network.long': 'The network failed',
      'single': 'x',
    };
    const loaded = await store.loadLabelBundle(A, 'en', async () => bundle);
    const kept = ['Nameable.name.displayName', 'BusinessTreeObject.description.category', 'Risk.owner.description', 'Risk.owner.hintText', 'StatusAlgorithm.firstStatus', 'defaultTypes.misc'];
    expect(Object.keys(loaded.labels).sort()).toEqual([...kept].sort());
    const key = `${store.LABEL_BUNDLE_PREFIX}${A}|en`;
    const stored = (await chrome.storage.local.get(key))[key] as { labels: Record<string, string> };
    expect(Object.keys(stored.labels).sort()).toEqual([...kept].sort());
  });

  it('cuts a whole copy stored by an earlier version when it is read', async () => {
    const key = `crev_label_bundle_v1:${A}|en`;
    await chrome.storage.local.set({ [key]: { version: 1, environment: A, lang: 'en', fetchedAt: 1, labels: { 'a.b': 'A', 'web.x.y.z': 'noise' } } });
    const store = await import('../label-bundle-store');
    expect((await store.getLabelBundle(A, 'en'))?.labels).toEqual({ 'a.b': 'A' });
    await new Promise(r => setTimeout(r, 0));
    expect(((await chrome.storage.local.get(key))[key] as { labels: object }).labels).toEqual({ 'a.b': 'A' });
  });

  it('removing one environment’s labels does not drop another environment’s read', async () => {
    const store = await import('../label-bundle-store');
    let finish!: (v: Record<string, string>) => void;
    let started!: () => void;
    const fetching = new Promise<void>(r => { started = r; });
    const reading = store.loadLabelBundle(A, 'en', () => new Promise(r => { finish = r; started(); }));
    await fetching;
    await store.removeLabelBundle(B, 'en');
    store.forgetProfileLabelBundles('p2');
    finish({ 'x.y': 'Y' });
    await expect(reading).resolves.toMatchObject({ source: 'network', labels: { 'x.y': 'Y' } });
    expect(await store.getLabelBundle(A, 'en')).toMatchObject({ labels: { 'x.y': 'Y' } });
  });

  it('removing the same environment drops its read in flight', async () => {
    const store = await import('../label-bundle-store');
    let finish!: (v: Record<string, string>) => void;
    let started!: () => void;
    const fetching = new Promise<void>(r => { started = r; });
    const reading = store.loadLabelBundle(A, 'en', () => new Promise(r => { finish = r; started(); }));
    await fetching;
    await store.removeLabelBundle(A, 'en');
    finish({ 'x.y': 'Y' });
    await expect(reading).rejects.toThrow('dropped');
    expect(await store.getLabelBundle(A, 'en')).toBeNull();
  });

  it('after a failed read, waits briefly before the next ordinary read; a Refresh reads at once', async () => {
    const store = await import('../label-bundle-store');
    let t = 1_000_000;
    const now = () => t;
    const failing = vi.fn(async (): Promise<Record<string, string>> => { throw new Error('offline'); });
    await expect(store.loadLabelBundle(A, 'en', failing, false, now)).rejects.toThrow('offline');
    await expect(store.loadLabelBundle(A, 'en', failing, false, now)).rejects.toThrow('offline');
    expect(failing).toHaveBeenCalledTimes(1);
    await expect(store.loadLabelBundle(A, 'en', failing, true, now)).rejects.toThrow('offline');
    expect(failing).toHaveBeenCalledTimes(2);
    t += store.FAILED_READ_PAUSE_MS + 1;
    const ok = vi.fn(async () => ({ 'a.b': 'A' }));
    await expect(store.loadLabelBundle(A, 'en', ok, false, now)).resolves.toMatchObject({ source: 'network' });
    // Another environment was never paused.
    await expect(store.loadLabelBundle(B, 'en', ok, false, now)).resolves.toMatchObject({ source: 'network' });
  });
});
