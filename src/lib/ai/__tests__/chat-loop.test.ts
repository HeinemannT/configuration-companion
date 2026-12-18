import { describe, it, expect, vi, afterEach } from 'vitest';
import { CHAT_MAX_OUTPUT_TOKENS, MAX_EMPTY_RESPONSE_RETRIES, MAX_MISSING_PREVIEW_RETRIES, plainToolLimits, streamChat } from '../client';
import type { AiChatEvent } from '../types';
import type { ToolCall, ToolResult } from '../tools';
import type { AiSettings } from '../types';
import { toolSuccess } from '../tool-results';

function layoutToolResult(options: {
  targetRid?: string;
  targetRef?: string;
  placementRid?: string;
  placementRef?: string;
  scope?: 'shared-template' | 'direct-page';
  includeSharedWidget?: boolean;
} = {}): ToolResult {
  const targetRid = options.targetRid ?? '111';
  const targetRef = options.targetRef ?? 't.landing_template';
  const targetBusinessId = targetRef.split('.').at(-1)!;
  const placementRid = options.placementRid ?? '112';
  const placementBusinessId = options.placementRef?.split('.').at(-1);
  const objects = [
    { rid: targetRid, businessId: targetBusinessId, type: 'Scorecard' },
    ...(options.placementRef ? [{ rid: placementRid, businessId: placementBusinessId, type: 'Container' }] : []),
    ...(options.includeSharedWidget ? [{ rid: '818', businessId: 'qa_shared_widget', type: 'ExtendedTable' }] : []),
  ];
  const nodes = [
    ...(options.placementRef ? [{
      rid: placementRid,
      businessId: placementBusinessId!,
      depth: 0,
      kind: 'container' as const,
      type: 'Container',
      name: 'Content',
      columns: { large: 6 },
      storage: 'portal-shared' as const,
      codeSlots: [],
    }] : []),
    ...(options.includeSharedWidget ? [{
      rid: '818',
      businessId: 'qa_shared_widget',
      depth: 1,
      kind: 'widget' as const,
      type: 'ExtendedTable',
      name: 'Shared widget',
      columns: { large: 6 },
      storage: 'page-child' as const,
      codeSlots: ['expression'],
    }] : []),
  ];
  const structuredContent = toolSuccess('read_layout', {
    viewedRid: '222',
    pageOwnerRid: targetRid,
    ...(options.scope !== 'direct-page' ? { pageTemplateRid: targetRid } : {}),
    focusFound: true,
    resultOnly: false,
    tabsets: [],
    totalNodes: nodes.length,
    returnedNodes: nodes.length,
    omittedNodes: 0,
    sourceTruncated: false,
    orphanCount: 0,
    complete: true,
    nodes,
  });
  return {
    content: 'Layout resolved.',
    isError: false,
    structuredContent,
    objects,
  };
}

function referenceTypeResult(): ToolResult {
  return {
    content: 'Type property resolved.',
    isError: false,
    structuredContent: toolSuccess('read_type', {
      requestedType: 'CeRiskAssessment',
      query: 'detail card',
      affordances: { code: false, references: true, flow: false },
      codeSlots: [],
      referenceEdges: ['card'],
      contextFields: [],
      collections: [],
      schema: {
        available: true,
        total: 1,
        returned: 1,
        truncated: false,
        properties: [{
          accessor: 'card',
          label: 'Detail Card',
          configClass: 'ReferenceMethodConfig',
          system: false,
        }],
      },
      optionSets: [],
      complete: true,
    }),
  };
}

function streamBody(parts: string[]) {
  let i = 0;
  const enc = new TextEncoder();
  return { getReader() { return { read: () => Promise.resolve(i < parts.length ? { value: enc.encode(parts[i++]), done: false } : { value: undefined, done: true }) }; } };
}
function okStream(parts: string[]): any { return { ok: true, status: 200, body: streamBody(parts) }; }

const TOOL_TURN = [
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t","name":"read_type"}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"type\\":\\"ButtonInput\\"}"}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];
function toolTurn(type: string, id: string): string[] {
  return TOOL_TURN.map(frame => frame
    .replace('"id":"t"', `"id":"${id}"`)
    .replace('ButtonInput', type));
}
function previewTurn(code: string, id = 'preview'): string[] {
  const encoded = JSON.stringify(JSON.stringify({ code }));
  return [
    `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"${id}","name":"preview_ec"}}\n\n`,
    `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":${encoded}}}\n\n`,
    'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n\n',
  ];
}
function multiToolTurn(count: number): string[] {
  const frames: string[] = [];
  for (let i = 0; i < count; i++) {
    frames.push(
      `event: content_block_start\ndata: {"type":"content_block_start","index":${i},"content_block":{"type":"tool_use","id":"t${i}","name":"read_type"}}\n\n`,
      `event: content_block_delta\ndata: {"type":"content_block_delta","index":${i},"delta":{"type":"input_json_delta","partial_json":"{\\"type\\":\\"Type${i}\\"}"}}\n\n`,
      `event: content_block_stop\ndata: {"type":"content_block_stop","index":${i}}\n\n`,
    );
  }
  frames.push(
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n\n',
  );
  return frames;
}
const TEXT_TURN = [
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Final"}}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n',
];
const OPENAI_TEXT_TURN = [
  'data: {"choices":[{"delta":{"content":"Final"}}]}\n\n',
  'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
  'data: [DONE]\n\n',
];
const CHANGE_TICKET = [
  '```crev-change',
  'summary: Rename the selected object',
  'target: [[object:1]]',
  'operation: update',
  'language: extended',
  '---',
  't.qa.change(name := "Open")',
  '```',
].join('\n');
const TABLE_CHANGE_TICKET = [
  '```crev-change',
  'summary: Use the live risk rows',
  'target: [[object:1]]',
  'operation: update',
  'language: extended',
  '---',
  `t.qa.change(expression := 'root.CeRiskAssessment.children.table(id, name)')`,
  '```',
].join('\n');
function openAiTextTurn(text: string): string[] {
  return [
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
    'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
    'data: [DONE]\n\n',
  ];
}
function openAiTextTurnWithUsage(text: string): string[] {
  return [
    `data: ${JSON.stringify({ model: 'gpt-5.2-2026-08-01', choices: [{ delta: { content: text } }] })}\n\n`,
    'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":123,"completion_tokens":45,"prompt_tokens_details":{"cached_tokens":20},"completion_tokens_details":{"reasoning_tokens":7}}}\n\n',
    'data: [DONE]\n\n',
  ];
}
function openAiSubmitTurn(input: Record<string, unknown>): string[] {
  return [
    `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'submit', type: 'function', function: { name: 'submit_change_ticket', arguments: JSON.stringify(input) } }] } }] })}\n\n`,
    'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
    'data: [DONE]\n\n',
  ];
}
function openAiToolTurn(name: string, input: Record<string, unknown>, id = 'tool'): string[] {
  return [
    `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(input) } }] } }] })}\n\n`,
    'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
    'data: [DONE]\n\n',
  ];
}
function anthropicTextTurn(text: string): string[] {
  return [
    `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })}\n\n`,
    `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })}\n\n`,
    'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n\n',
  ];
}
const OPENAI_EMPTY_TURN = [
  'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
  'data: [DONE]\n\n',
];
const ANTHROPIC_EMPTY_TURN = [
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];
const OPENAI_DSML_ONLY_TURN = [
  'data: {"choices":[{"delta":{"content":"<｜DSML｜tool_calls><｜DSML｜invoke name=\\"read_type\\"><｜DSML｜/invoke><｜DSML｜/tool_calls>"}}]}\n\n',
  'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
  'data: [DONE]\n\n',
];
const OPENAI_THINK_TURN = [
  'data: {"choices":[{"delta":{"content":"<think>private reasoning</think>Visible answer"}}]}\n\n',
  'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
  'data: [DONE]\n\n',
];
const ANTHROPIC_THINK_TURN = [
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"<think>private reasoning</think>Visible answer"}}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n',
];
const ANTHROPIC_NARRATED_TOOL_TURN = [
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text"}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"I will inspect before answering."}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
  ...toolTurn('ButtonInput', 'narrated-tool').map(frame => frame.replace(/"index":0/g, '"index":1')),
];
const OPENAI_NARRATED_TOOL_TURN = [
  'data: {"choices":[{"delta":{"content":"I will inspect before answering.","tool_calls":[{"index":0,"id":"narrated-tool","type":"function","function":{"name":"read_type","arguments":"{\\"type\\":\\"ButtonInput\\"}"}}]}}]}\n\n',
  'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
  'data: [DONE]\n\n',
];

const settings: AiSettings = { provider: 'anthropic', model: 'claude-opus-4-8', keys: {} };

/** fetch mock: tool_use whenever tools are offered, text otherwise. */
function toolThenText() {
  let turn = 0;
  return vi.fn((_u: string, init: any) => {
    const body = JSON.parse(init.body);
    const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
    turn++;
    return Promise.resolve(okStream(hasTools ? toolTurn(`ButtonInput${turn}`, `t${turn}`) : TEXT_TURN));
  });
}

afterEach(() => { vi.restoreAllMocks(); });

import { CHANGE_PREVIEW_SATISFIED_NOTE, CONTEXT_FULL_NOTE, MAX_TOOL_CALLS, MAX_TOOL_LOOP_MS, MAX_TOOL_ROUNDS, TOOL_BUDGET_EXHAUSTED_NOTE } from '../tools';
import { readCodePage } from '../code-paging';

describe('streamChat tool loop', () => {
  it('applies the hard chat output cap to Anthropic', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(okStream(TEXT_TURN));
    }));

    await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: () => {}, executeTool: vi.fn() });

    expect(bodies[0].max_tokens).toBe(CHAT_MAX_OUTPUT_TOKENS);
  });

  it('applies the hard chat output cap with the provider-specific OpenAI field', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(okStream(OPENAI_TEXT_TURN));
    }));
    const openAiSettings: AiSettings = { provider: 'openai', model: 'gpt-5.2', keys: {} };

    await streamChat({ settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: () => {}, executeTool: vi.fn() });

    expect(bodies[0].max_completion_tokens).toBe(CHAT_MAX_OUTPUT_TOKENS);
    expect(bodies[0].max_tokens).toBeUndefined();
  });

  it('retries one empty OpenAI-compatible turn without rerunning tools', async () => {
    let turn = 0;
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      turn++;
      return Promise.resolve(okStream(turn === 1 ? OPENAI_EMPTY_TURN : OPENAI_TEXT_TURN));
    }));
    const events: AiChatEvent[] = [];
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };

    const metrics = await streamChat({
      settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'go',
      onEvent: event => events.push(event), executeTool: vi.fn(),
    });

    expect(bodies).toHaveLength(2);
    expect(JSON.stringify(bodies[1].messages)).toContain('previous response was malformed, truncated, or empty');
    expect(bodies[1].messages.filter((message: any) => message.role === 'assistant')).toHaveLength(0);
    expect(metrics?.modelRetries).toBe(1);
    expect(events).toContainEqual({ kind: 'text-delta', delta: 'Final' });
    expect(events.at(-1)).toEqual({ kind: 'done' });
  });

  it('recovers when two empty OpenAI-compatible turns are followed by an answer', async () => {
    let turn = 0;
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(turn++ < 2 ? OPENAI_EMPTY_TURN : OPENAI_TEXT_TURN))));
    const events: AiChatEvent[] = [];
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };

    const metrics = await streamChat({
      settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'go',
      onEvent: event => events.push(event), executeTool: vi.fn(),
    });

    expect(metrics?.modelRetries).toBe(2);
    expect(events).toContainEqual({ kind: 'text-delta', delta: 'Final' });
  });

  it('applies the same bounded empty-response recovery to Anthropic', async () => {
    let turn = 0;
    const events: AiChatEvent[] = [];
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(
      turn++ === 0 ? ANTHROPIC_EMPTY_TURN : anthropicTextTurn('Recovered'),
    ))));

    const metrics = await streamChat({
      settings, apiKey: 'k', system: 'S', history: [], text: 'Explain this object.',
      onEvent: event => events.push(event), executeTool: vi.fn(),
    });

    expect(metrics?.modelRetries).toBe(1);
    expect(events).toContainEqual({ kind: 'text-delta', delta: 'Recovered' });
  });

  it('reports an error after the bounded empty-response retries', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(OPENAI_EMPTY_TURN))));
    const events: AiChatEvent[] = [];
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };

    const metrics = await streamChat({
      settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'go',
      onEvent: event => events.push(event), executeTool: vi.fn(),
    });

    expect(metrics).toMatchObject({
      terminalOutcome: 'error',
      terminalPhase: 'provider',
      terminalError: `The model returned no usable answer ${MAX_EMPTY_RESPONSE_RETRIES + 1} times. Try the request again.`,
      providerRequests: MAX_EMPTY_RESPONSE_RETRIES + 1,
      modelRetries: MAX_EMPTY_RESPONSE_RETRIES,
    });
    expect(events.at(-1)).toEqual({
      kind: 'error',
      message: `The model returned no usable answer ${MAX_EMPTY_RESPONSE_RETRIES + 1} times. Try the request again.`,
    });
    expect(events.some(event => event.kind === 'done')).toBe(false);
  });

  it('automatically Previews the exact final Change Ticket without another model turn', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(okStream(openAiTextTurn(CHANGE_TICKET)));
    }));
    const events: AiChatEvent[] = [];
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };
    const executeTool = vi.fn(async (_call: ToolCall): Promise<ToolResult> => ({ content: 'EC preview OK', isError: false }));

    const metrics = await streamChat({
      settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'Change this object.',
      onEvent: event => events.push(event), executeTool,
    });

    expect(bodies).toHaveLength(1);
    expect(bodies[0].tools.map((tool: { function: { name: string } }) => tool.function.name)).toContain('submit_change_ticket');
    const submitTool = bodies[0].tools.find((tool: { function: { name: string } }) => tool.function.name === 'submit_change_ticket');
    expect(submitTool.function.parameters.properties.summary.description).toContain('under 140 characters');
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(executeTool).toHaveBeenCalledWith(expect.objectContaining({
      name: 'preview_ec', input: { code: 't.qa.change(name := "Open")' },
    }), undefined);
    expect(metrics).toMatchObject({ modelRetries: 0, automaticToolCalls: 1, toolCallsExecuted: 1 });
    expect(metrics?.tools).toEqual([expect.objectContaining({ name: 'preview_ec', origin: 'pipeline', ok: true })]);
    expect(events.filter(event => event.kind === 'text-delta')).toEqual([{ kind: 'text-delta', delta: CHANGE_TICKET }]);
  });

  it('lets resolved evaluator cases disable prefetch and hide discovery tools without hiding the terminal tool', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(okStream(openAiTextTurn('The supplied context is sufficient.')));
    }));
    const executeTool = vi.fn();

    await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} },
      apiKey: 'k',
      system: 'S',
      history: [],
      text: 'Explain the supplied configuration.',
      pageRid: '222',
      simpleChangePrefetch: false,
      toolPolicy: { initialTools: false },
      onEvent: () => {},
      executeTool,
    });

    expect(bodies).toHaveLength(1);
    expect(bodies[0].tools.map((tool: { function: { name: string } }) => tool.function.name))
      .toEqual(['submit_change_ticket']);
    expect(executeTool).not.toHaveBeenCalled();
  });

  it('never lets plain limits raise the production call or time ceilings', async () => {
    expect(plainToolLimits({ maxToolCalls: 1_000, maxLoopMs: 10 * 60_000 })).toEqual({ maxToolCalls: MAX_TOOL_CALLS, maxLoopMs: MAX_TOOL_LOOP_MS });
    expect(plainToolLimits({ maxToolCalls: 3, maxLoopMs: 1_000 })).toEqual({ maxToolCalls: 3, maxLoopMs: 1_000 });
    expect(plainToolLimits({ maxToolCalls: Number.POSITIVE_INFINITY, maxLoopMs: Number.NaN })).toEqual({ maxToolCalls: MAX_TOOL_CALLS, maxLoopMs: MAX_TOOL_LOOP_MS });
    // Through the loop: a model asking for one call after another stops at the production ceiling.
    let turn = 0;
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      turn++;
      const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
      return Promise.resolve(okStream(hasTools ? openAiToolTurn('read_code', { ref: '1', property: 'expression', offset: turn }, `t${turn}`) : openAiTextTurn('Done.')));
    }));
    const executeTool = vi.fn(async (call: ToolCall): Promise<ToolResult> => ({ content: `page ${String(call.input.offset)}`, isError: false }));
    const metrics = await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} },
      apiKey: 'k', system: 'S', history: [], text: 'Read.', simpleChangePrefetch: false,
      toolPolicy: { initialTools: true, plainLimits: { maxToolCalls: 1_000, maxLoopMs: 10 * 60_000 } },
      onEvent: () => {}, executeTool,
    });
    expect(executeTool).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
    expect(metrics.limitReason).toBe('calls');
  });

  it('lets an evaluation offer a smaller tool surface with plain limits through the same loop', async () => {
    const bodies: any[] = [];
    let turn = 0;
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      turn++;
      // Seven serial read calls: past the production round limit (6).
      return Promise.resolve(okStream(turn <= 7
        ? openAiToolTurn('read_code', { ref: '1', property: 'expression', offset: turn }, `t${turn}`)
        : openAiTextTurn('Done.')));
    }));
    const executeTool = vi.fn(async (call: { input: Record<string, unknown> }): Promise<ToolResult> => ({
      content: `page ${String(call.input.offset)}`, isError: false,
    }));

    const metrics = await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} },
      apiKey: 'k', system: 'S', history: [], text: 'Read it all.',
      simpleChangePrefetch: false,
      toolPolicy: {
        initialTools: true,
        modelTools: ['preview_ec', 'read_code'],
        toolDescriptions: { preview_ec: 'Run read-only Extended Code.' },
        noForcedToolChoice: true,
        plainLimits: { maxToolCalls: 20, maxLoopMs: 60_000 },
      },
      onEvent: () => {}, executeTool,
    });

    const names = bodies[0].tools.map((tool: { function: { name: string } }) => tool.function.name);
    expect(names).toEqual(['read_code', 'preview_ec', 'submit_change_ticket']);
    expect(bodies[0].tools.find((tool: any) => tool.function.name === 'preview_ec').function.description)
      .toMatch(/^Run read-only Extended Code\. Returns log/);
    expect(bodies.every(body => body.tool_choice === undefined || body.tool_choice === 'auto')).toBe(true);
    expect(executeTool).toHaveBeenCalledTimes(7);
    expect(metrics.limitReason).toBeUndefined();
    expect(metrics.budgetExhausted).toBe(false);
  });

  it('recognizes and Previews a Change Ticket from a vague prompt without keyword classification', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(openAiTextTurn(CHANGE_TICKET)))));
    const events: AiChatEvent[] = [];
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'EC preview OK', isError: false }));

    const metrics = await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} },
      apiKey: 'k', system: 'S', history: [], text: 'I want this different.',
      onEvent: event => events.push(event), executeTool,
    });

    expect(executeTool).toHaveBeenCalledWith(expect.objectContaining({ name: 'preview_ec' }), undefined);
    expect(metrics).toMatchObject({ automaticToolCalls: 1 });
    expect(events).toContainEqual({ kind: 'text-delta', delta: CHANGE_TICKET });
  });

  it('hands the production final Preview capability directly to the Change Ticket card', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(openAiTextTurn(CHANGE_TICKET)))));
    const events: AiChatEvent[] = [];
    const executeTool = vi.fn();
    const executeChangePreview = vi.fn(async (): Promise<ToolResult & { previewId: string }> => ({
      content: '1 change', isError: false, previewId: 'preview-1',
    }));
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };

    await streamChat({
      settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'Change this object.',
      onEvent: event => events.push(event), executeTool, executeChangePreview,
    });

    expect(executeTool).not.toHaveBeenCalled();
    expect(executeChangePreview).toHaveBeenCalledWith({
      code: 't.qa.change(name := "Open")', targetRid: '1',
    }, undefined);
    expect(events).toContainEqual({
      kind: 'change-preview-ready',
      code: 't.qa.change(name := "Open")',
      resultText: '1 change',
      previewId: 'preview-1',
    });
  });

  it('accepts useful ordinary text without forcing a response-mode retry', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      if (bodies.length === 1) return Promise.resolve(okStream(openAiTextTurn('not a ticket')));
      return Promise.resolve(okStream(openAiSubmitTurn({
        summary: 'Rename the selected object', target: '[[object:1]]', operation: 'update',
        code: 't.qa.change(name := "Open")',
      })));
    }));
    const events: AiChatEvent[] = [];
    const executeTool = vi.fn(async (_call: ToolCall): Promise<ToolResult> => ({ content: 'Preview succeeded', isError: false }));
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };

    await streamChat({
      settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'Rename this object.',
      onEvent: event => events.push(event), executeTool,
    });

    expect(bodies).toHaveLength(1);
    expect(Array.isArray(bodies[0].tools)).toBe(true);
    expect(executeTool).not.toHaveBeenCalled();
    expect(events).toContainEqual({ kind: 'text-delta', delta: 'not a ticket' });
  });

  it('performs one Preview repair then preserves the final failed Change Ticket card', async () => {
    const repaired = {
      summary: 'Rename the selected object with the repaired field', target: '[[object:1]]', operation: 'update',
      code: 't.qa.change(name := "Closed")',
    };
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(okStream(bodies.length === 1
        ? openAiSubmitTurn({
          summary: 'Rename the selected object', target: '[[object:1]]', operation: 'update',
          code: 't.qa.change(name := "Open")',
        })
        : openAiSubmitTurn(repaired)));
    }));
    const events: AiChatEvent[] = [];
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'line 1: unknown property name', isError: true }));

    const metrics = await streamChat({
      settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'Change this object.',
      onEvent: event => events.push(event), executeTool,
    });

    expect(metrics).toMatchObject({
      providerRequests: 2,
      modelRetries: 1,
      previewRepairRetries: 1,
      automaticToolCalls: 2,
      toolErrors: 2,
      previewAttempts: [
        {
          code: 't.qa.change(name := "Open")',
          resultText: 'line 1: unknown property name',
          ok: false,
          operation: 'update',
          target: '[[object:1]]',
          line: 1,
        },
        {
          code: repaired.code,
          resultText: 'line 1: unknown property name',
          ok: false,
          operation: 'update',
          target: '[[object:1]]',
          line: 1,
        },
      ],
    });
    expect(bodies).toHaveLength(MAX_MISSING_PREVIEW_RETRIES + 1);
    expect(executeTool).toHaveBeenCalledTimes(MAX_MISSING_PREVIEW_RETRIES + 1);
    expect(JSON.stringify(bodies[1].messages)).toContain('unknown property name');
    expect(JSON.stringify(bodies[1].messages)).toContain('<preview-failure>');
    expect(JSON.stringify(bodies[1].messages)).toContain('attemptedCode');
    expect(events).toContainEqual({
      kind: 'change-preview-failed',
      code: repaired.code,
      resultText: 'line 1: unknown property name',
    });
    expect(events).toContainEqual({ kind: 'text-delta', delta: expect.stringContaining(repaired.code) });
    expect(events.at(-1)).toEqual({ kind: 'done' });
  });

  it('retains partial provider, Preview, code, and error evidence when repair times out', async () => {
    const controller = new AbortController();
    const timeout = new DOMException('deadline reached', 'TimeoutError');
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      if (bodies.length === 1) {
        return Promise.resolve(okStream(openAiSubmitTurn({
          summary: 'Hide Latest Bulletin',
          target: '[[object:9041180456064325212]]',
          operation: 'update',
          code: 'lookup("9041180456064325212").change(visible := FALSE)',
        })));
      }
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(timeout), { once: true });
        queueMicrotask(() => controller.abort(timeout));
      });
    }));
    const events: AiChatEvent[] = [];
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({
      content: 'line 1: unknown property visible',
      isError: true,
    }));

    const metrics = await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} },
      apiKey: 'k', system: 'S', history: [], text: 'Hide Latest Bulletin.',
      onEvent: event => events.push(event), executeTool, signal: controller.signal,
    });

    expect(metrics).toMatchObject({
      terminalOutcome: 'timeout',
      terminalPhase: 'provider',
      terminalError: 'deadline reached',
      providerRequests: 2,
      modelRetries: 1,
      previewRepairRetries: 1,
      automaticToolCalls: 1,
      toolErrors: 1,
      previewAttempts: [{
        code: 'lookup("9041180456064325212").change(visible := FALSE)',
        resultText: 'line 1: unknown property visible',
        ok: false,
        operation: 'update',
        target: '[[object:9041180456064325212]]',
        line: 1,
      }],
    });
    expect(metrics.tools).toEqual([
      expect.objectContaining({
        name: 'preview_ec',
        origin: 'pipeline',
        summary: 'preview_ec (1 line)',
        input: { code: 'lookup("9041180456064325212").change(visible := FALSE)' },
        result: expect.stringContaining('unknown property visible'),
        error: 'line 1: unknown property visible',
      }),
    ]);
    expect(JSON.parse(metrics.tools[0]!.result)).toMatchObject({
      tool: 'preview_ec', status: 'error', error: { message: 'line 1: unknown property visible' },
    });
    expect(JSON.stringify(bodies[1].messages)).toContain('attemptedCode');
    expect(events.at(-1)).toEqual({ kind: 'error', message: 'deadline reached' });
    expect(events.some(event => event.kind === 'done')).toBe(false);
  });

  it('preserves the failed ticket when the single repair response is empty', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(okStream(bodies.length === 1
        ? openAiSubmitTurn({
          summary: 'Hide Latest Bulletin',
          target: '[[object:9041180456064325212]]',
          operation: 'update',
          code: 'visibility := NOVISIBLE',
        })
        : openAiTextTurn('')));
    }));
    const events: AiChatEvent[] = [];
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({
      content: 'line 1: Missing value for NOVISIBLE',
      isError: true,
    }));

    const metrics = await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} },
      apiKey: 'k', system: 'S', history: [], text: 'Hide Latest Bulletin.',
      onEvent: event => events.push(event), executeTool,
    });

    expect(metrics).toMatchObject({
      providerRequests: 2,
      modelRetries: 1,
      emptyResponseRetries: 1,
      previewRepairRetries: 1,
      automaticToolCalls: 1,
      terminalOutcome: 'change',
    });
    expect(bodies).toHaveLength(2);
    expect(events).toContainEqual({
      kind: 'change-preview-failed',
      code: 'visibility := NOVISIBLE',
      resultText: 'line 1: Missing value for NOVISIBLE',
    });
    expect(events).toContainEqual({ kind: 'text-delta', delta: expect.stringContaining('visibility := NOVISIBLE') });
    expect(events.at(-1)).toEqual({ kind: 'done' });
  });

  it('treats a structured terminal submission as the final provider action', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(okStream(openAiSubmitTurn({
        summary: 'Rename the selected object', target: '[[object:1]]', operation: 'update',
        code: 't.qa.change(name := "Open")',
      })));
    }));
    const events: AiChatEvent[] = [];
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'Preview succeeded', isError: false }));

    await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} }, apiKey: 'k', system: 'S', history: [],
      text: 'Rename this object.', onEvent: event => events.push(event), executeTool,
    });

    expect(bodies).toHaveLength(1);
    expect(bodies[0].tools.map((tool: any) => tool.function.name)).toContain('submit_change_ticket');
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(events).toContainEqual({ kind: 'text-delta', delta: CHANGE_TICKET });
  });

  it('records provider token usage and timing on a completed chat turn', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(openAiTextTurnWithUsage('Final')))));

    const metrics = await streamChat({
      settings: { provider: 'openai', model: 'gpt-5.2', keys: {} }, apiKey: 'k', system: 'S', history: [],
      text: 'Explain this setting.', onEvent: () => {}, executeTool: vi.fn(),
    });

    expect(metrics).toMatchObject({
      requestedModel: 'gpt-5.2',
      resolvedModels: ['gpt-5.2-2026-08-01'],
      providerRequests: 1,
      inputTokens: 123,
      cachedInputTokens: 20,
      outputTokens: 45,
      reasoningTokens: 7,
    });
    expect(metrics?.durationMs).toBeGreaterThanOrEqual(0);
    expect(metrics?.providerDurationMs).toBeGreaterThanOrEqual(0);
    expect(metrics?.providerFirstByteMs).toBeGreaterThanOrEqual(0);
    expect(metrics?.providerFirstOutputMs).toBeGreaterThanOrEqual(0);
  });

  it('records DeepSeek cache-hit counters when it omits OpenAI token details', async () => {
    const turn = [
      ...openAiTextTurn('Final').slice(0, 1),
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_cache_hit_tokens":80,"prompt_cache_miss_tokens":20,"completion_tokens":5}}\n\n',
      'data: [DONE]\n\n',
    ];
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(turn))));

    const metrics = await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} },
      apiKey: 'k', system: 'S', history: [], text: 'Explain this setting.',
      onEvent: () => {}, executeTool: vi.fn(),
    });

    expect(metrics).toMatchObject({ inputTokens: 100, cachedInputTokens: 80, outputTokens: 5 });
  });

  it('leaves table implementation quality to Preview and evaluation instead of a keyword gate', async () => {
    const wrong = CHANGE_TICKET
      .replace('Rename the selected object', 'Add a risk table')
      .replace('operation: update', 'operation: create')
      .replace('t.qa.change(name := "Open")', '_page.add(CustomVisualization, name := "Risk table")');
    const corrected = wrong.replace('CustomVisualization', 'ExtendedTable');
    let turn = 0;
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(okStream(openAiTextTurn(turn++ === 0 ? wrong : corrected)));
    }));
    const executeTool = vi.fn(async (_call: ToolCall): Promise<ToolResult> => ({ content: 'Preview succeeded', isError: false }));
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };

    await streamChat({
      settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'Add a risk table here.',
      onEvent: () => {}, executeTool,
    });

    expect(bodies).toHaveLength(1);
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(executeTool.mock.calls[0]![0].input.code).toContain('CustomVisualization');
  });

  it('passes discovered collection guidance to the model without hard-rejecting a different expression', async () => {
    const wrong = TABLE_CHANGE_TICKET.replace('root.CeRiskAssessment.children', '_page.descendants()');
    const corrected = {
      summary: 'Use the live risk rows',
      target: '[[object:1]]',
      operation: 'update',
      code: 't.qa.change(expression := \'root.CeRiskAssessment.children.table(id, name)\')',
    };
    let turn = 0;
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(okStream(turn++ === 0 ? openAiTextTurn(wrong) : openAiSubmitTurn(corrected)));
    }));
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'Preview succeeded', isError: false }));
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };

    await streamChat({
      settings: openAiSettings,
      apiKey: 'k',
      system: 'CeRiskAssessment live schema: collection root.CeRiskAssessment.children;',
      history: [],
      text: 'Change this table to show the live risks.',
      onEvent: () => {},
      executeTool,
    });

    expect(bodies).toHaveLength(1);
    expect(executeTool).toHaveBeenCalledTimes(1);
  });

  it('gives the model structural ownership and placement facts without a private route map', async () => {
    const wrong = CHANGE_TICKET
      .replace('Rename the selected object', 'Add a reviewer note. This affects the shared template, not the viewed instance.')
      .replace('operation: update', 'operation: create')
      .replace('t.qa.change(name := "Open")', '_page.add(TextElement, id := "qa_note", text := "<p>Review.</p>")');
    const corrected = {
      summary: 'Add a reviewer note. This affects the shared template, not the viewed instance.',
      target: '[[object:111]]',
      operation: 'create',
      code: 't.landing_template.add(TextElement, id := "qa_note", text := "<p>Review.</p>", container := t.landing_content)',
    };
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      const response = bodies.length === 1
        ? openAiToolTurn('read_layout', { pageRid: '222' }, 'layout')
        : bodies.length === 2
          ? openAiTextTurn(wrong.replace('[[object:1]]', '[[object:111]]'))
          : openAiSubmitTurn(corrected);
      return Promise.resolve(okStream(response));
    }));
    const executeTool = vi.fn(async (call: ToolCall): Promise<ToolResult> => {
      if (call.name === 'read_layout') return layoutToolResult({ placementRef: 't.landing_content' });
      if (String(call.input.code).startsWith('_page.')) {
        return { content: 'Use the verified mutation reference t.landing_template', isError: true };
      }
      return { content: 'Preview succeeded', isError: false };
    });
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };

    await streamChat({
      settings: openAiSettings,
      apiKey: 'k',
      system: 'S',
      history: [],
      text: 'Add a reviewer note here.',
      onEvent: () => {},
      executeTool,
    });

    expect(bodies).toHaveLength(3);
    const evidenceTurn = JSON.stringify(bodies[1].messages);
    expect(evidenceTurn).toContain('\\"pageTemplateRid\\":\\"111\\"');
    expect(evidenceTurn).toContain('\\"kind\\":\\"container\\"');
    const terminalSchema = JSON.stringify(bodies[2].tools);
    expect(terminalSchema).not.toMatch(/route map|mutationRef|scope=shared-template/);
    expect(executeTool.mock.calls.filter(([call]) => call.name === 'preview_ec')).toHaveLength(2);
    expect(executeTool.mock.calls.at(-1)?.[0].input.code).toContain('t.landing_template.add');
  });

  it('does not constrain an explicit off-page target after unrelated layout discovery', async () => {
    const outsideRoute = {
      summary: 'Add a reviewer note.',
      target: '[[object:999]]',
      operation: 'create',
      code: 't.unrelated.add(TextElement, id := "qa_note", text := "<p>Review.</p>")',
    };
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      const response = bodies.length === 1
        ? openAiToolTurn('read_layout', { pageRid: '222' }, 'layout')
        : openAiSubmitTurn(outsideRoute);
      return Promise.resolve(okStream(response));
    }));
    const executeTool = vi.fn(async (call: ToolCall): Promise<ToolResult> => call.name === 'read_layout'
      ? layoutToolResult({ placementRef: 't.landing_content' })
      : { content: 'Preview succeeded', isError: false });

    await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} },
      apiKey: 'k',
      system: 'S',
      history: [],
      text: 'Add a reviewer note here.',
      onEvent: () => {},
      executeTool,
    });

    expect(bodies).toHaveLength(2);
    expect(executeTool.mock.calls.filter(([call]) => call.name === 'preview_ec')).toHaveLength(1);
    expect(executeTool.mock.calls.at(-1)?.[0].input.code).toContain('t.unrelated.add');
  });

  it('replaces an unsolicited instance-override offer with a concise scope fact', async () => {
    const noisy = {
      summary: 'Add a reviewer note to the shared template. An instance-level override is available on request.',
      target: '[[object:111]]',
      operation: 'create',
      code: 't.landing_template.add(TextElement, id := "qa_note", text := "<p>Review.</p>", container := t.landing_content)',
    };
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      const response = bodies.length === 1
        ? openAiToolTurn('read_layout', { pageRid: '222' }, 'layout')
        : openAiSubmitTurn(noisy);
      return Promise.resolve(okStream(response));
    }));
    const executeTool = vi.fn(async (call: ToolCall): Promise<ToolResult> => call.name === 'read_layout'
      ? layoutToolResult({ placementRef: 't.landing_content' })
      : { content: 'Preview succeeded', isError: false });

    await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} },
      apiKey: 'k',
      system: 'S',
      history: [],
      text: 'Add a reviewer note here.',
      onEvent: () => {},
      executeTool,
    });

    expect(JSON.stringify(bodies.at(-1)?.tools)).not.toMatch(/instance-only|local override/i);
    expect(executeTool.mock.calls.filter(([call]) => call.name === 'preview_ec')).toHaveLength(1);
  });

  it('keeps direct-page summary guidance tied to the selected target when the layout also contains shared widgets', async () => {
    const wrong = {
      summary: 'Add a reviewer note to the page-owner Scorecard.',
      target: '[[object:777]]',
      operation: 'create',
      code: 't.qa_direct_page.add(TextElement, id := "qa_note", text := "<p>Review.</p>", container := t.qa_content)',
    };
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      const response = bodies.length === 1
        ? openAiToolTurn('read_layout', { pageRid: '777' }, 'layout')
        : openAiSubmitTurn(wrong);
      return Promise.resolve(okStream(response));
    }));
    const executeTool = vi.fn(async (call: ToolCall): Promise<ToolResult> => call.name === 'read_layout'
      ? layoutToolResult({
        targetRid: '777',
        targetRef: 't.qa_direct_page',
        placementRef: 't.qa_content',
        scope: 'direct-page',
        includeSharedWidget: true,
      })
      : { content: 'Preview succeeded', isError: false });

    await streamChat({
      settings: { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} },
      apiKey: 'k',
      system: 'S',
      history: [],
      text: 'Add a reviewer note here.',
      onEvent: () => {},
      executeTool,
    });

    const submitBody = bodies.at(-1);
    const submitMessages = JSON.stringify(submitBody?.messages);
    expect(submitMessages).toContain('\\"pageOwnerRid\\":\\"777\\"');
    expect(submitMessages).toContain('\\"rid\\":\\"818\\"');
    const submitSchema = JSON.stringify(submitBody?.tools);
    expect(submitSchema).not.toMatch(/direct-page|shared-template target|route map/);
    expect(submitSchema).toContain('Name visible objects, not internal fields');
    expect(executeTool.mock.calls.filter(([call]) => call.name === 'preview_ec')).toHaveLength(1);
  });

  it('automatically Previews Anthropic Change Tickets too', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(anthropicTextTurn(CHANGE_TICKET)))));
    const events: AiChatEvent[] = [];
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'EC preview OK', isError: false }));

    const metrics = await streamChat({
      settings, apiKey: 'k', system: 'S', history: [], text: 'Change this object.',
      onEvent: event => events.push(event), executeTool,
    });

    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(metrics).toMatchObject({ automaticToolCalls: 1, toolCallsExecuted: 1 });
    expect(events.filter(event => event.kind === 'text-delta')).toEqual([{ kind: 'text-delta', delta: CHANGE_TICKET }]);
  });

  it('retries when OpenAI-compatible raw text contains only scrubbed tool markup', async () => {
    let turn = 0;
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(turn++ === 0 ? OPENAI_DSML_ONLY_TURN : OPENAI_TEXT_TURN))));
    const events: AiChatEvent[] = [];
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };

    const metrics = await streamChat({
      settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'go',
      onEvent: event => events.push(event), executeTool: vi.fn(),
    });

    expect(metrics?.modelRetries).toBe(1);
    expect(events.filter(event => event.kind === 'text-delta')).toEqual([{ kind: 'text-delta', delta: 'Final' }]);
    expect(JSON.stringify(events)).not.toContain('DSML');
  });

  it('does not emit Anthropic narration from an intermediate tool turn', async () => {
    let round = 0;
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const hasTools = Array.isArray(JSON.parse(init.body).tools) && JSON.parse(init.body).tools.length > 0;
      return Promise.resolve(okStream(hasTools && round++ === 0 ? ANTHROPIC_NARRATED_TOOL_TURN : TEXT_TURN));
    }));
    const events: AiChatEvent[] = [];

    await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: event => events.push(event), executeTool: vi.fn(async () => ({ content: 'ok', isError: false })) });

    expect(events.filter(event => event.kind === 'text-delta')).toEqual([{ kind: 'text-delta', delta: 'Final' }]);
    expect(JSON.stringify(events)).not.toContain('I will inspect');
  });

  it('does not emit OpenAI-compatible narration from an intermediate tool turn', async () => {
    let round = 0;
    const bodies: any[] = [];
    const openAiSettings: AiSettings = { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} };
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
      return Promise.resolve(okStream(hasTools && round++ === 0 ? OPENAI_NARRATED_TOOL_TURN : OPENAI_TEXT_TURN));
    }));
    const events: AiChatEvent[] = [];

    await streamChat({ settings: openAiSettings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: event => events.push(event), executeTool: vi.fn(async () => ({ content: 'ok', isError: false })) });

    expect(events.filter(event => event.kind === 'text-delta')).toEqual([{ kind: 'text-delta', delta: 'Final' }]);
    expect(JSON.stringify(events)).not.toContain('I will inspect');
    // Discovery turns use the provider default (parallel calls allowed).
    expect(bodies[0].parallel_tool_calls).toBeUndefined();
  });

  it.each([
    ['Anthropic', settings, ANTHROPIC_THINK_TURN],
    ['OpenAI-compatible', { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} } as AiSettings, OPENAI_THINK_TURN],
  ])('strips final %s reasoning while retaining the answer', async (_dialect, dialectSettings, finalTurn) => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(finalTurn))));
    const events: AiChatEvent[] = [];

    await streamChat({ settings: dialectSettings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: event => events.push(event), executeTool: vi.fn() });

    expect(events).toContainEqual({ kind: 'text-delta', delta: 'Visible answer' });
    expect(JSON.stringify(events)).not.toContain('think');
    expect(JSON.stringify(events)).not.toContain('private reasoning');
  });

  it.each([
    ['Anthropic', settings, TEXT_TURN],
    ['OpenAI-compatible', { provider: 'deepseek', model: 'deepseek-v4-flash', keys: {} } as AiSettings, OPENAI_TEXT_TURN],
  ])('emits a clean final %s answer unchanged', async (_dialect, dialectSettings, finalTurn) => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(finalTurn))));
    const events: AiChatEvent[] = [];

    await streamChat({ settings: dialectSettings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: event => events.push(event), executeTool: vi.fn() });

    expect(events).toContainEqual({ kind: 'text-delta', delta: 'Final' });
  });

  it('keeps a custom model limit when it is below the chat ceiling', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(okStream(OPENAI_TEXT_TURN));
    }));
    const customSettings: AiSettings = {
      provider: 'custom', model: 'small', keys: {},
      customProvider: {
        name: 'Custom', vendor: 'Vendor', apiType: 'openai',
        models: [{ id: 'small', name: 'Small', url: 'https://ai.example.test/v1', toolCalling: true, maxOutputTokens: 768, maxTokensParam: 'max_tokens' }],
      },
    };

    await streamChat({ settings: customSettings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: () => {}, executeTool: vi.fn() });

    expect(bodies[0].max_tokens).toBe(768);
  });

  it('spends a small context window on tool results, cuts the page to fit, then stops with a note', async () => {
    const bodies: any[] = [];
    let turn = 0;
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      turn++;
      const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
      return Promise.resolve(okStream(hasTools
        ? openAiToolTurn('read_code', { ref: '1', property: 'expression', offset: (turn - 1) * 40_000 }, `t${turn}`)
        : openAiTextTurn('Done.')));
    }));
    const source = 'x := 1 // filler\n'.repeat(30_000);
    const executeTool = vi.fn(async (call: ToolCall): Promise<ToolResult> => {
      const page = readCodePage({ objectRid: '1', property: 'expression', language: 'extended', source, offset: Number(call.input.offset) });
      if ('error' in page) return { content: page.error, isError: true };
      return { content: 'page', isError: false, structuredContent: toolSuccess('read_code', page) };
    });
    const customSettings: AiSettings = {
      provider: 'custom', model: 'small', keys: {},
      customProvider: {
        name: 'Custom', vendor: 'Vendor', apiType: 'openai',
        models: [{ id: 'small', name: 'Small', url: 'https://ai.example.test/v1', toolCalling: true, maxInputTokens: 32_000, maxTokensParam: 'max_tokens' }],
      },
    };

    const metrics = await streamChat({ settings: customSettings, apiKey: 'k', system: 'S', history: [], text: 'Read it all.', simpleChangePrefetch: false, onEvent: () => {}, executeTool });

    // Room: (32,000 − 4,096 output − 4,096 framing) tokens × 3 characters, less the request.
    const room = (32_000 - CHAT_MAX_OUTPUT_TOKENS - 4_096) * 3;
    const spent = metrics.tools.reduce((sum, tool) => sum + tool.result.length + JSON.stringify(tool.input).length, 0);
    expect(spent).toBeLessThanOrEqual(room);
    expect(metrics.limitReason).toBe('context');
    expect(executeTool.mock.calls.length).toBeLessThan(MAX_TOOL_ROUNDS);
    // A later page was cut to the room left and still says how to continue.
    const cut = metrics.tools.map(tool => JSON.parse(tool.result).data).find((data: any) => data && data.reachedEnd === false && data.code.length < 40_000);
    expect(cut?.nextOffset).toBeDefined();
    const final = bodies.at(-1);
    expect(final.tools).toBeUndefined();
    expect(JSON.stringify(final.messages)).toContain(CONTEXT_FULL_NOTE);
  });

  it('caps serial plans at MAX_TOOL_ROUNDS, then forces a tools-off final answer', async () => {
    vi.stubGlobal('fetch', toolThenText());
    const events: AiChatEvent[] = [];
    let toolCount = 0;
    const executeTool = vi.fn(async (): Promise<ToolResult> => {
      toolCount++;
      return { content: `distinct evidence ${toolCount}`, isError: false };
    });

    await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: e => events.push(e), executeTool });

    expect(toolCount).toBe(MAX_TOOL_ROUNDS);
    expect(events.filter(e => e.kind === 'tool-start')).toHaveLength(MAX_TOOL_ROUNDS);
    expect(events.filter(e => e.kind === 'tool-end')).toHaveLength(MAX_TOOL_ROUNDS);
    expect(events.at(-1)).toEqual({ kind: 'done' });
    // The forced final turn streamed text.
    expect(events.some(e => e.kind === 'text-delta' && e.delta === 'Final')).toBe(true);
  });

  it('appends the tool-budget note on the forced final turn (and only then)', async () => {
    let turn = 0;
    const bodies: any[] = [];
    const fetchMock = vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
      turn++;
      return Promise.resolve(okStream(hasTools ? toolTurn(`ButtonInput${turn}`, `t${turn}`) : TEXT_TURN));
    });
    vi.stubGlobal('fetch', fetchMock);
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'ok', isError: false }));
    await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: () => {}, executeTool });

    // The last request is the forced tools-off turn: no tools, and the note is
    // present in its message array (folded into the last user turn for Anthropic).
    const final = bodies.at(-1);
    expect(final.tools).toBeUndefined();
    const flat = JSON.stringify(final.messages);
    expect(flat).toContain(TOOL_BUDGET_EXHAUSTED_NOTE);
    // Tool-bearing turns before the cap must NOT carry the note.
    const withTools = bodies.filter(b => Array.isArray(b.tools) && b.tools.length > 0);
    for (const b of withTools) expect(JSON.stringify(b.messages)).not.toContain(TOOL_BUDGET_EXHAUSTED_NOTE);
  });

  it('lets the model end a simple find while keeping the catalog available', async () => {
    const searchTurn = [
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"find","name":"search_objects"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"query\\":\\"Risk Register\\"}"}}\n\n',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ];
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      return Promise.resolve(okStream(bodies.length === 1 ? searchTurn : TEXT_TURN));
    }));
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: '[[object:7011]]', isError: false }));

    const metrics = await streamChat({
      settings, apiKey: 'k', system: 'S', history: [], text: 'Find the Risk Register.',
      onEvent: () => {}, executeTool,
    });

    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(bodies).toHaveLength(2);
    expect(Array.isArray(bodies[1].tools)).toBe(true);
    expect(metrics).toMatchObject({ toolCallsExecuted: 1, budgetExhausted: false });
  });

  it('keeps read_layout and follow-up tools available after a complete result', async () => {
    const layoutTurn = [
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"layout","name":"read_layout"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"pageRid\\":1}"}}\n\n',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ];
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      return Promise.resolve(okStream(bodies.length === 1 ? layoutTurn : TEXT_TURN));
    }));
    const executeTool = vi.fn(async (): Promise<ToolResult> => layoutToolResult());

    await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'Add an open-risks table here.', onEvent: () => {}, executeTool });

    expect(executeTool).toHaveBeenCalledWith(expect.objectContaining({ input: { pageRid: '1' } }), undefined);
    expect(bodies[1].tools.map((tool: any) => tool.name)).toEqual(expect.arrayContaining(['read_layout', 'read_type', 'read_code']));
  });

  it('lets the model finalize a placement change after layout resolves the target', async () => {
    const layoutTurn = [
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"layout","name":"read_layout"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"pageRid\\":\\"1\\"}"}}\n\n',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ];
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      return Promise.resolve(okStream(bodies.length === 1 ? layoutTurn : anthropicTextTurn(CHANGE_TICKET)));
    }));
    const executeTool = vi.fn(async (): Promise<ToolResult> => layoutToolResult({
      targetRid: '1',
      targetRef: 't.qa',
      scope: 'direct-page',
      placementRef: 't.landing_content',
    }));

    await streamChat({
      settings, apiKey: 'k', system: 'S', history: [], text: 'Add a reviewer note here.',
      onEvent: () => {}, executeTool,
    });

    expect(bodies).toHaveLength(2);
    expect(Array.isArray(bodies[1].tools)).toBe(true);
    expect(JSON.stringify(bodies[1].messages)).not.toContain('enough verified layout evidence');
  });

  it('keeps property discovery and current-value tools available after a matched accessor', async () => {
    const propertyTurn = [
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"type","name":"read_type"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"type\\":\\"CeRiskAssessment\\",\\"query\\":\\"detail card\\"}"}}\n\n',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ];
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      return Promise.resolve(okStream(bodies.length === 1 ? propertyTurn : TEXT_TURN));
    }));
    const executeTool = vi.fn(async (): Promise<ToolResult> => referenceTypeResult());

    await streamChat({
      settings, apiKey: 'k', system: 'S', history: [], text: 'Change the detail card back to Default card.',
      onEvent: () => {}, executeTool,
    });

    const remaining = bodies[1].tools.map((tool: any) => tool.name);
    expect(remaining).toEqual(expect.arrayContaining(['read_type', 'read_object', 'search_objects']));
    // Discovery turns allow parallel read-only calls.
    expect(bodies[1].tool_choice).toEqual({ type: 'auto' });
  });

  it('ends discovery after a state-changing Preview but still Previews the final exact ticket', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      const toolNames = Array.isArray(body.tools) ? body.tools.map((tool: any) => tool.name) : [];
      return Promise.resolve(okStream(toolNames.includes('preview_ec')
        ? previewTurn('t.qa_table.change(disableSearch := TRUE)')
        : anthropicTextTurn(CHANGE_TICKET)));
    }));
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'EC preview OK', isError: false }));

    const metrics = await streamChat({
      settings, apiKey: 'k', system: 'S', history: [], text: 'Change this table.',
      onEvent: () => {}, executeTool,
    });

    expect(executeTool).toHaveBeenCalledTimes(2);
    expect(bodies).toHaveLength(2);
    expect(bodies[1].tools).toBeUndefined();
    expect(JSON.stringify(bodies[1].messages)).toContain(CHANGE_PREVIEW_SATISFIED_NOTE);
    expect(metrics).toMatchObject({ toolCallsExecuted: 2, automaticToolCalls: 1, budgetExhausted: false });
  });

  it('keeps terminal submission available while the pipeline validates the final table ticket', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      return Promise.resolve(okStream(anthropicTextTurn(TABLE_CHANGE_TICKET)));
    }));
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'EC preview OK', isError: false }));

    await streamChat({
      settings, apiKey: 'k', system: 'S', history: [], text: 'Change this table expression.',
      onEvent: () => {}, executeTool,
    });

    expect(bodies).toHaveLength(1);
    expect((bodies[0].tools ?? []).map((tool: { name: string }) => tool.name)).toContain('submit_change_ticket');
    expect(executeTool).toHaveBeenCalledTimes(1);
  });

  it('automatically Previews the exact final table ticket', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      return Promise.resolve(okStream(anthropicTextTurn(TABLE_CHANGE_TICKET)));
    }));
    const executeTool = vi.fn(async (_call: ToolCall): Promise<ToolResult> => ({ content: 'EC preview OK', isError: false }));

    const metrics = await streamChat({
      settings, apiKey: 'k', system: 'S', history: [], text: 'Change this table expression.',
      onEvent: () => {}, executeTool,
    });

    expect(bodies).toHaveLength(1);
    expect((bodies[0].tools ?? []).map((tool: { name: string }) => tool.name)).toContain('submit_change_ticket');
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(executeTool.mock.calls[0][0].input.code).toContain(`t.qa.change(expression := 'root.CeRiskAssessment`);
    expect(metrics).toMatchObject({ modelRetries: 0, toolCallsExecuted: 1, automaticToolCalls: 1 });
  });

  it('never executes more than the budget when one provider turn requests a large batch', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
      return Promise.resolve(okStream(hasTools ? multiToolTurn(MAX_TOOL_CALLS + 3) : TEXT_TURN));
    }));
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'ok', isError: false }));

    await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: () => {}, executeTool });

    expect(executeTool).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
  });

  it('stops immediately when the model answers with no tools', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(okStream(TEXT_TURN))));
    const events: AiChatEvent[] = [];
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'ok', isError: false }));
    await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: e => events.push(e), executeTool });
    expect(executeTool).not.toHaveBeenCalled();
    expect(events.at(-1)).toEqual({ kind: 'done' });
  });

  it('executes identical backend calls but stops a stagnant loop early', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const body = JSON.parse(init.body);
      const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
      return Promise.resolve(okStream(hasTools ? TOOL_TURN : TEXT_TURN));
    }));
    const events: AiChatEvent[] = [];
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'same result', isError: false }));

    const metrics = await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: e => events.push(e), executeTool });

    expect(executeTool).toHaveBeenCalledTimes(3);
    expect(events.filter(e => e.kind === 'tool-start')).toHaveLength(3);
    expect(events.filter(e => e.kind === 'tool-end')).toHaveLength(3);
    expect(events.at(-1)).toEqual({ kind: 'done' });
    expect(metrics).toMatchObject({
      limitReason: 'stagnation',
      tools: [
        { name: 'read_type', ok: true, duplicate: false },
        { name: 'read_type', ok: true, duplicate: true },
        { name: 'read_type', ok: true, duplicate: true },
      ],
    });
  });

  it('resets stagnation after a new successful result, then cuts off only after two later duplicate rounds', async () => {
    let turn = 0;
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const hasTools = Array.isArray(JSON.parse(init.body).tools) && JSON.parse(init.body).tools.length > 0;
      if (!hasTools) return Promise.resolve(okStream(TEXT_TURN));
      turn++;
      const type = turn < 3 ? 'ButtonInput' : 'Scorecard';
      return Promise.resolve(okStream(toolTurn(type, `t${turn}`)));
    }));
    const executeTool = vi.fn(async (call: { input: Record<string, unknown> }): Promise<ToolResult> => ({
      content: String(call.input.type),
      isError: false,
    }));

    const metrics = await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: () => {}, executeTool });

    expect(executeTool).toHaveBeenCalledTimes(5);
    expect(metrics).toMatchObject({
      toolRounds: 5,
      toolCallsExecuted: 5,
      duplicateCalls: 3,
      limitReason: 'stagnation',
      tools: [
        { name: 'read_type', duplicate: false },
        { name: 'read_type', duplicate: true },
        { name: 'read_type', duplicate: false },
        { name: 'read_type', duplicate: true },
        { name: 'read_type', duplicate: true },
      ],
    });
  });

  it('records unchanged repeated calls and lets them consume the normal tool budget', async () => {
    let turn = 0;
    vi.stubGlobal('fetch', vi.fn((_u: string, init: any) => {
      const hasTools = Array.isArray(JSON.parse(init.body).tools);
      if (!hasTools) return Promise.resolve(okStream(TEXT_TURN));
      turn++;
      if (turn === 1) return Promise.resolve(okStream(
        multiToolTurn(MAX_TOOL_CALLS).map(frame => frame.replace(/Type\d+/g, 'ButtonInput')),
      ));
      if (turn === 2) return Promise.resolve(okStream(toolTurn('Scorecard', 'distinct')));
      return Promise.resolve(okStream(TEXT_TURN));
    }));
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'ok', isError: false }));

    const metrics = await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: () => {}, executeTool });

    expect(executeTool).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
    expect(metrics).toMatchObject({
      toolRounds: 1,
      toolCallsRequested: MAX_TOOL_CALLS,
      toolCallsExecuted: MAX_TOOL_CALLS,
      duplicateCalls: MAX_TOOL_CALLS - 1,
      toolErrors: 0,
      budgetExhausted: true,
      limitReason: 'calls',
    });
  });

  it('cancels mid-loop: aborting during a tool halts the loop with no done event', async () => {
    vi.stubGlobal('fetch', toolThenText());
    const controller = new AbortController();
    const events: AiChatEvent[] = [];
    let toolCount = 0;
    const executeTool = vi.fn(async (): Promise<ToolResult> => {
      toolCount++;
      controller.abort(); // cancel after the first tool runs
      return { content: 'ok', isError: false };
    });

    await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: e => events.push(e), executeTool, signal: controller.signal });

    expect(toolCount).toBe(1);
    expect(events.some(e => e.kind === 'done')).toBe(false);
    expect(events.some(e => e.kind === 'error')).toBe(false);
  });

  it('surfaces a provider failure as an error event', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('boom') })));
    const events: AiChatEvent[] = [];
    const executeTool = vi.fn(async (): Promise<ToolResult> => ({ content: 'ok', isError: false }));
    await streamChat({ settings, apiKey: 'k', system: 'S', history: [], text: 'go', onEvent: e => events.push(e), executeTool });
    expect(events.some(e => e.kind === 'error')).toBe(true);
    expect(events.some(e => e.kind === 'done')).toBe(false);
  });
});
