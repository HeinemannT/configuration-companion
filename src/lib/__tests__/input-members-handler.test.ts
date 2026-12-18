/**
 * READ_INPUT_MEMBERS from a page: members are named by a DOM event any page
 * script can send. The worker reads only members it confirms through the
 * view's own structure, never RIDs alone, and only so many per page.
 */
import { describe, expect, it, vi } from 'vitest';
import { mockChromeStorage } from './chrome-mock';

const VIEW = '7683898943578204097';
const SET = '6000000000000000001';
const MEMBER = '412538788597869143';
const PAGE = { senderKind: 'content', senderTabId: 4, senderDocumentId: 'doc-1' };

async function harness() {
  vi.resetModules();
  mockChromeStorage();
  const objects: Record<string, unknown> = {
    [VIEW]: { rid: VIEW, type: 'InputView', name: 'V', businessId: 'v', props: {}, references: {}, overridden: [] },
    [MEMBER]: { rid: MEMBER, type: 'ButtonInput', name: 'B', businessId: 'b', props: { expression: { kind: 'code', text: 'save()' } }, references: {}, overridden: [] },
  };
  const client = {
    serverUrl: 'https://bmp.example/demo/',
    readFullObjects: vi.fn(async (rids: readonly string[]) => ({ objects: Object.fromEntries(rids.filter(r => objects[r]).map(r => [r, objects[r]])), errors: {} })),
    fetchStructureRows: vi.fn(async () => [{ rid: SET, parent: VIEW }, { rid: MEMBER, parent: SET }]),
  };
  const ctx: any = { client, settings: { activeProfileId: 'p1' }, cache: { get: vi.fn(() => null) }, logActivity: vi.fn() };
  const { setSwContext } = await import('../sw-context');
  const { getHandler } = await import('../handler-registry');
  setSwContext(ctx);
  const mod = await import('../handlers/input-members');
  mod.resetPageBudgets();
  const send = async (msg: Record<string, unknown>, meta: Record<string, unknown> = PAGE) => {
    const respond = vi.fn();
    await getHandler('READ_INPUT_MEMBERS')!({ type: 'READ_INPUT_MEMBERS', ...msg } as any, respond, { isOneShot: true, ...meta } as any);
    return respond.mock.calls[0][0];
  };
  return { client, send, mod };
}

describe('READ_INPUT_MEMBERS handler', () => {
  it('refuses RIDs without their input view; reads nothing', async () => {
    const h = await harness();
    expect(await h.send({ rids: [MEMBER] })).toMatchObject({ ok: false, members: [] });
    expect(h.client.readFullObjects).not.toHaveBeenCalled();
  });

  it('real members still resolve with their view', async () => {
    const h = await harness();
    const r = await h.send({ rid: VIEW, rids: [MEMBER, '9000000000000000001'] });
    expect(r.ok).toBe(true);
    expect(r.members.map((m: { rid: string }) => m.rid)).toEqual([MEMBER]);
  });

  it('caps the views listed per page document', async () => {
    const h = await harness();
    for (let i = 0; i < h.mod.PAGE_VIEW_LISTINGS; i++) expect((await h.send({ rid: VIEW })).ok).toBe(true);
    expect(await h.send({ rid: VIEW })).toMatchObject({ ok: false });
    // Another document (a reload) has its own budget; the side panel none.
    expect((await h.send({ rid: VIEW }, { ...PAGE, senderDocumentId: 'doc-2' })).ok).toBe(true);
    expect((await h.send({ rid: VIEW }, { senderKind: 'extension' })).ok).toBe(true);
  });
});
