/**
 * SAVE_PROPERTY is the code save: a window inside a page writes only an
 * object it read (STUDIO_FETCH_CODE for the code windows, the object read for
 * the object window), and only code. Plumbing and plain values are refused
 * before anything is sent (the server writes plumbing such as fullPath).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChromeStorage } from './chrome-mock';

vi.mock('../enrichment', () => ({ invalidateRid: vi.fn(async () => {}), publishIdentity: vi.fn() }));
vi.mock('../code-index-service', () => ({ noteSavedObject: vi.fn(), clearCodeIndex: vi.fn() }));

const RID = '9007199254740993';
const OTHER = '9007199254740995';
const ENV = 'p1@https://bmp.example/demo/';
const EDITOR = { senderKind: 'frame', senderTabId: 7, senderFrameId: 3, senderDocumentId: 'doc-e', senderUrl: 'chrome-extension://abcdef/editor/editor.html#1' };
const OBJECT_WINDOW = { senderKind: 'frame', senderTabId: 7, senderFrameId: 4, senderDocumentId: 'doc-o', senderUrl: 'chrome-extension://abcdef/objectview/window.html#1' };

const LOC = ['CSPROP', 'CSDIALOG'];
const FIELDS = [
  { name: 'fullPath', id: 'fullPath', businessId: 'fullPath', displayName: 'Full path', category: '', sortIndex: 1, type: 'String', locationsWhereVisible: ['TAG'] },
  { name: 'description', id: 'description', businessId: 'description', displayName: 'Description', category: '', sortIndex: 2, type: 'String', editable: true, locationsWhereVisible: LOC },
  { name: 'condition', id: 'condition', businessId: 'condition', displayName: 'Condition', category: '', sortIndex: 3, type: 'CorpoExtendedExpression', editable: true, locationsWhereVisible: LOC },
];

async function harness() {
  vi.resetModules();
  mockChromeStorage();
  const client = {
    serverUrl: 'https://bmp.example/demo/', sessionEpoch: 1,
    saveCodeViaEc: vi.fn(async () => ({ ok: true })),
    saveProperty: vi.fn(async () => ({ ok: true })),
    fetchCodeViaEc: vi.fn(async (_rid: string, props: string[]) => Object.fromEntries(props.map(p => [p, '']))),
    readFullObjects: vi.fn(async (rids: readonly string[]) => ({
      objects: Object.fromEntries(rids.map(r => [r, { rid: r, type: 'ButtonInput', name: 'B', businessId: 'b', props: {}, references: {}, overridden: [] }])),
      errors: {},
    })),
    fetchTypeFieldDescriptions: vi.fn(async () => FIELDS),
    readListItems: vi.fn(async () => []),
  };
  const ctx: any = { client, settings: { activeProfileId: 'p1' }, cache: { get: vi.fn(() => null) }, logActivity: vi.fn(), toast: vi.fn() };
  const { setSwContext } = await import('../sw-context');
  const { getHandler } = await import('../handler-registry');
  (await import('../sender-trust')).resetFrameReads();
  setSwContext(ctx);
  await import('../handlers/ec');
  await import('../handlers/studio');
  const call = async (type: string, msg: Record<string, unknown>, meta: Record<string, unknown>) => {
    const respond = vi.fn();
    await getHandler(type)!({ type, ...msg } as any, respond, { isOneShot: true, ...meta } as any);
    return respond.mock.calls[0]?.[0];
  };
  const save = (property: string, meta: Record<string, unknown> = EDITOR, rid = RID) =>
    call('SAVE_PROPERTY', { rid, objectType: 'ButtonInput', property, value: 'x := 1', environment: ENV }, meta);
  const read = (rid = RID, meta: Record<string, unknown> = EDITOR) =>
    call('STUDIO_FETCH_CODE', { rid, props: ['expression'], environment: ENV }, meta);
  return { client, save, read, call };
}

describe('SAVE_PROPERTY gate', () => {
  beforeEach(() => vi.clearAllMocks());

  it('still saves a code property the editor read', async () => {
    const h = await harness();
    await h.read();
    expect(await h.save('expression')).toEqual({ type: 'SAVE_RESULT', ok: true });
    expect(h.client.saveCodeViaEc).toHaveBeenCalledWith(RID, 'expression', 'x := 1');
  });

  it('refuses a frame that did not read the object', async () => {
    const h = await harness();
    await h.read(OTHER);
    const r = await h.save('expression');
    expect(r).toMatchObject({ ok: false, notSent: true });
    expect(h.client.saveCodeViaEc).not.toHaveBeenCalled();
    // Read by another window: not this one's.
    await h.read(RID, { ...EDITOR, senderFrameId: 9, senderDocumentId: 'doc-z' });
    expect(await h.save('expression')).toMatchObject({ ok: false, notSent: true });
    expect(h.client.saveCodeViaEc).not.toHaveBeenCalled();
  });

  it('refuses plumbing and non-code properties without sending anything', async () => {
    const h = await harness();
    await h.read();
    for (const property of ['fullPath', 'description', 'name', 'useShowExpression', '7000000000000000001']) {
      expect(await h.save(property), property).toMatchObject({ ok: false, notSent: true });
    }
    expect(h.client.saveProperty).not.toHaveBeenCalled();
    expect(h.client.saveCodeViaEc).not.toHaveBeenCalled();
  });

  it('accepts a built-in code field of the object’s own type (the mask’s code route)', async () => {
    const h = await harness();
    const { noteFrameServed } = await import('../sender-trust');
    await noteFrameServed({ tabId: 7, frameId: 4, documentId: 'doc-o', url: OBJECT_WINDOW.senderUrl }, ENV, [RID]);
    // `condition` is not code by its name; its type says CorpoExtendedExpression, editable.
    const answer = await h.call('SAVE_PROPERTY', { rid: RID, objectType: 'ButtonInput', property: 'condition', value: 'x', valueKind: 'code', environment: ENV }, OBJECT_WINDOW);
    expect(answer).toEqual({ type: 'SAVE_RESULT', ok: true });
    expect(h.client.saveCodeViaEc).toHaveBeenCalledWith(RID, 'condition', 'x');
  });

  it('a code window’s read never opens the object writes', async () => {
    const h = await harness();
    await h.read();
    const { frameMayWrite } = await import('../sender-trust');
    const sender = { tabId: 7, frameId: 3, documentId: 'doc-e', url: EDITOR.senderUrl };
    expect(await frameMayWrite(sender, ENV, RID)).toBe(false);
    expect(await frameMayWrite(sender, ENV, RID, ['code'])).toBe(true);
  });
});
