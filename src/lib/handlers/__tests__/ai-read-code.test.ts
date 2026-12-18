/**
 * read_code: pages of one source carry its hash, a later page of a changed
 * source is refused, the pages of one turn come from one read, and the
 * source is read only with the vetted code read (the property inside
 * `output(…)`, which returns the stored text without running it).
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockChromeStorage } from '../../__tests__/chrome-mock';
import { createAiToolTurn, executeAiTool } from '../ai-tools';
import { SOURCE_CHANGED_ERROR } from '../../ai/code-paging';
import { buildCodeReadEc } from '../../ec-query-service';
import { findEvaluatingCodeReads } from '../../ec-code-safety';

vi.mock('../../editor', () => ({ openExtendedWindow: vi.fn(), openEditorWindow: vi.fn() }));

const RID = '9007199254740993';

function context(sources: string[]) {
  mockChromeStorage();
  let i = 0;
  const client = {
    fetchCodeViaEc: vi.fn(async (_rid: string, props: string[]) => ({ [props[0]]: sources[Math.min(i++, sources.length - 1)] })),
    executeEc: vi.fn(() => { throw new Error('read_code must not run Extended Code of its own'); }),
  };
  const ctx: any = { client, settings: { activeProfileId: 'p' }, logActivity: vi.fn() };
  return { client, ctx };
}

const call = (input: Record<string, unknown>) => ({ id: 'c', name: 'read_code', input: { ref: RID, refType: 'rid', property: 'expression', ...input } });
const data = (r: { structuredContent?: unknown }) => (r.structuredContent as { data: { sourceHash: string; nextOffset?: number; code: string } }).data;

describe('read_code paging', () => {
  const long = 'row := 1 // filler\n'.repeat(6_000);

  it('reads the source once per turn; every page carries its hash', async () => {
    const { client, ctx } = context([long, long.replace('row', 'ROW')]);
    const turn = createAiToolTurn();
    const first = await executeAiTool(call({}), undefined, undefined, ctx, turn);
    const d1 = data(first);
    expect(d1.nextOffset).toBeDefined();
    const second = await executeAiTool(call({ offset: d1.nextOffset, sourceHash: d1.sourceHash }), undefined, undefined, ctx, turn);
    expect(second.isError).toBe(false);
    expect(data(second).sourceHash).toBe(d1.sourceHash);
    expect(client.fetchCodeViaEc).toHaveBeenCalledTimes(1);
    expect(client.executeEc).not.toHaveBeenCalled();
  });

  it('a later page of a source changed in between says to start again', async () => {
    const { ctx } = context([long, long.replace('row', 'ROW')]);
    const first = await executeAiTool(call({}), undefined, undefined, ctx);
    const d1 = data(first);
    // A new turn (no shared read): the stored source changed meanwhile.
    const again = await executeAiTool(call({ offset: d1.nextOffset, sourceHash: d1.sourceHash }), undefined, undefined, ctx);
    expect(again.isError).toBe(true);
    expect(again.content).toBe(SOURCE_CHANGED_ERROR);
  });
});

describe('read_code never runs the code it reads (locked)', () => {
  it('reads through fetchCodeViaEc, whose script names the property only inside output(…)', () => {
    const src = readFileSync(join(__dirname, '..', 'ai-tools.ts'), 'utf8');
    const body = src.slice(src.indexOf('function storedSource'), src.indexOf('// ── read_type'));
    expect(body).toContain('client.fetchCodeViaEc(');
    expect(body).not.toMatch(/executeEc|runEc|ecPreview|previewEc|userScript|`_o\./);
    for (const prop of ['expression', 'showExpression', 'html', 'javascript', 'css', 'text', 'longText']) {
      const ec = buildCodeReadEc('lookup("1")', [prop]);
      expect(findEvaluatingCodeReads(ec, new Set(['css'])), prop).toEqual([]);
      expect(ec).toContain(`output(_o.${prop}.whenMissing(""))`);
    }
  });
});
