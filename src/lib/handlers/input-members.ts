/**
 * READ_INPUT_MEMBERS — the members of an input view or input set with their
 * main code, for the page's member badges and the input view's card (content
 * script) and Browse's member rows (side panel). Read-only.
 *
 *  - `rid` (an input view, input set or button group): one structure
 *    listing (an input view's `inputSet`, then two levels), then ONE batched
 *    object read of the listed members.
 *  - `rid` and `rids` (the page knows the members from React): the same
 *    listing, and only the given RIDs the listing holds are read. The page
 *    reports its members through a DOM event any page script can send, so a
 *    RID the worker cannot confirm as a member of that view is never read.
 *  - `rids` without `rid`: refused (nothing to confirm them against).
 *
 * A page (one document of a tab) may have at most PAGE_VIEW_LISTINGS views
 * listed and PAGE_MEMBER_RIDS members read; past that it is refused.
 *
 * Code comes from the object read only (lib/input-member-code.ts): no
 * Extended Code reads a code property here.
 */

import { register } from '../handler-registry';
import { ctxOf } from '../sw-context';
import { environmentToken, environmentMatches, ENVIRONMENT_CHANGED_ERROR } from '../environment';
import { errorMessage } from '../logger';
import { isRidShaped } from '../rid-shape';
import { summarizeMemberCode, type InputMemberCode } from '../input-member-code';
import type { FullObject } from '../object-read';
import type { StructureRule, StructureRows } from '../object-structure';

/** Members per request: an input set rarely holds more than a few dozen. */
export const MAX_MEMBER_RIDS = 100;

/** The two reads this needs, so tests can stand in for the client. */
export interface MemberReader {
  readFullObjects(rids: readonly string[], signal?: AbortSignal): Promise<{ objects: Record<string, FullObject>; errors: Record<string, string> }>;
  fetchStructureRows(rid: string, rule: StructureRule, signal?: AbortSignal): Promise<StructureRows>;
}

/** The listing rule from the start object's type. */
function ruleFor(type: string): StructureRule | null {
  if (type === 'InputView') return { via: 'inputSet', depth: 2 };
  if (type === 'InputSet') return { depth: 2 };
  if (type === 'ButtonGroup') return { depth: 1 };
  return null;
}

export interface MemberAnswer {
  members: InputMemberCode[];
  /** The input set listed (an input view's `inputSet`). */
  setRid?: string;
  errors: Record<string, string>;
  /** How many objects the member read asked for. */
  readCount: number;
  /** Given RIDs that are not members of the view (never read). */
  refused?: number;
}

/** The read itself, independent of messaging. `maxRids` bounds the member
 *  read (the page's remaining budget). */
export async function readInputMembers(
  reader: MemberReader,
  start: { rid?: string; rids?: readonly string[] },
  opts: { maxRids?: number } = {},
): Promise<MemberAnswer> {
  const given = start.rids ? new Set(start.rids.filter(isRidShaped)) : undefined;
  const rid = start.rid;
  if (!rid || !isRidShaped(rid)) return { members: [], errors: {}, readCount: 0, ...(given?.size ? { refused: given.size } : {}) };
  const root = (await reader.readFullObjects([rid])).objects[rid];
  const rule = root ? ruleFor(root.type) : null;
  if (!root || !rule) return { members: [], errors: {}, readCount: 0, ...(given?.size ? { refused: given.size } : {}) };
  const rows = await reader.fetchStructureRows(rid, rule);
  // An input view's first row is its input set (its parent is the view).
  const setRid = rule.via ? rows.find(r => r.parent === rid)?.rid : undefined;
  let memberRows = rows.filter(r => r.rid !== rid && r.rid !== setRid);
  let refused = 0;
  if (given) {
    // Only the view's own members: a RID the listing does not hold is refused.
    const listed = new Set(memberRows.map(r => r.rid));
    for (const r of given) if (!listed.has(r)) refused++;
    memberRows = memberRows.filter(r => given.has(r.rid));
  }
  memberRows = memberRows.slice(0, Math.max(0, Math.min(MAX_MEMBER_RIDS, opts.maxRids ?? MAX_MEMBER_RIDS)));
  const extra = { ...(setRid ? { setRid } : {}), ...(refused ? { refused } : {}) };
  if (!memberRows.length) return { members: [], ...extra, errors: {}, readCount: 0 };
  const { objects, errors } = await reader.readFullObjects(memberRows.map(r => r.rid));
  const members = memberRows
    .filter(r => objects[r.rid])
    .map(r => summarizeMemberCode(objects[r.rid], r.parent === rid || r.parent === setRid ? undefined : r.parent));
  return { members, ...extra, errors, readCount: memberRows.length };
}

/** Per page document: at most this many views listed and members read. */
export const PAGE_VIEW_LISTINGS = 100;
export const PAGE_MEMBER_RIDS = 1_000;
const PAGE_KEYS = 64;
const pageBudgets = new Map<string, { views: number; rids: number }>();

/** The budget of the page that sent a request (content scripts only; the
 *  side panel is the extension's own page and is not counted). */
function pageBudget(tabId: number | undefined, documentId: string | undefined): { views: number; rids: number } {
  const key = `${tabId ?? '-'}|${documentId ?? 'tab'}`;
  let b = pageBudgets.get(key);
  if (!b) {
    b = { views: PAGE_VIEW_LISTINGS, rids: PAGE_MEMBER_RIDS };
    pageBudgets.set(key, b);
    while (pageBudgets.size > PAGE_KEYS) pageBudgets.delete(pageBudgets.keys().next().value!);
  }
  return b;
}

/** Test hook. */
export function resetPageBudgets(): void { pageBudgets.clear(); }

register('READ_INPUT_MEMBERS', async (msg, respond, meta) => {
  const ctx = ctxOf(meta);
  const environment = environmentToken(ctx);
  const reply = (r: { ok: boolean; members?: InputMemberCode[]; setRid?: string; error?: string }) =>
    respond({ type: 'INPUT_MEMBERS_DATA', environment, ...(msg.rid ? { rid: msg.rid } : {}), members: [], ...r });
  if (!ctx.client) { reply({ ok: false, error: 'Not connected to BMP' }); return; }
  if (Array.isArray(msg.rids) && typeof msg.rid !== 'string') { reply({ ok: false, error: 'Members are read only with their input view' }); return; }
  const budget = meta.senderKind === 'content' ? pageBudget(meta.senderTabId, meta.senderDocumentId) : undefined;
  if (budget && (budget.views <= 0 || budget.rids <= 0)) { reply({ ok: false, error: 'This page has read its share of members' }); return; }
  if (budget) budget.views--;
  try {
    const answer = await readInputMembers(ctx.client, {
      ...(typeof msg.rid === 'string' ? { rid: msg.rid } : {}),
      ...(Array.isArray(msg.rids) ? { rids: msg.rids.filter((r): r is string => typeof r === 'string').slice(0, MAX_MEMBER_RIDS) } : {}),
    }, budget ? { maxRids: budget.rids } : {});
    if (budget) budget.rids -= answer.readCount;
    if (!environmentMatches(ctxOf(meta), environment)) { reply({ ok: false, error: ENVIRONMENT_CHANGED_ERROR }); return; }
    reply({ ok: true, members: answer.members, ...(answer.setRid ? { setRid: answer.setRid } : {}) });
  } catch (e) {
    reply({ ok: false, error: errorMessage(e) });
  }
});
