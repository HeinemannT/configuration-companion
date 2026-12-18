import { describe, expect, it } from 'vitest';
import { budgetChatHistory, toolCharacterBudget, TOOL_RESULTS_RESERVE_TOKENS } from '../context-budget';
import type { AiChatTurn } from '../types';

describe('budgetChatHistory', () => {
  it('keeps a recent complete suffix and drops oldest exchanges first', () => {
    const history: AiChatTurn[] = [
      { role: 'user', text: 'old question '.repeat(400) },
      { role: 'assistant', text: 'old answer '.repeat(400) },
      { role: 'user', text: 'recent question' },
      { role: 'assistant', text: 'recent answer' },
    ];
    const result = budgetChatHistory({
      system: 'system',
      user: 'current',
      history,
      maxInputTokens: 4_500,
      maxOutputTokens: 128,
    });

    expect(result.history).toEqual(history.slice(2));
    expect(result.historyTurnsDropped).toBe(2);
  });

  it('never keeps an assistant turn after dropping its user request', () => {
    const result = budgetChatHistory({
      system: 's',
      user: 'current',
      history: [
        { role: 'user', text: 'x'.repeat(700) },
        { role: 'assistant', text: 'short answer' },
      ],
      maxInputTokens: 4_200,
      maxOutputTokens: 64,
    });

    expect(result.history).toEqual([]);
    expect(result.historyTurnsDropped).toBe(2);
  });

  it('does not truncate the system prompt or current user request', () => {
    const result = budgetChatHistory({
      system: 's'.repeat(5_000),
      user: 'u'.repeat(5_000),
      history: [{ role: 'user', text: 'old' }, { role: 'assistant', text: 'answer' }],
      maxInputTokens: 100,
      maxOutputTokens: 50,
    });

    expect(result.history).toEqual([]);
    expect(result.estimatedInputCharacters).toBe(10_000);
    expect(result.inputCharacterBudget).toBe(0);
    expect(result.fixedInputOverBudgetCharacters).toBe(10_000);
  });

  it('leaves room in the model window for the turn\'s tool results; the request itself is never cut', () => {
    const history: AiChatTurn[] = [
      { role: 'user', text: 'q'.repeat(220_000) },
      { role: 'assistant', text: 'a' },
    ];
    // The history ceiling alone would keep it; a 100K window less its tool reserve does not.
    const plain = budgetChatHistory({ system: 's', user: 'u', history, maxInputTokens: 96_000, maxOutputTokens: 4_096 });
    expect(plain.history).toHaveLength(2);
    const windowed = budgetChatHistory({ system: 's', user: 'u', history, maxInputTokens: 96_000, maxOutputTokens: 4_096, contextWindowTokens: 100_000 });
    expect(windowed.history).toEqual([]);
    expect((100_000 - Math.min(TOOL_RESULTS_RESERVE_TOKENS, 25_000) - 4_096 - 4_096) * 3).toBeLessThan(220_000);
    expect(windowed.fixedInputOverBudgetCharacters).toBe(0);
  });

  it('gives the tool loop the window less output, framing and the prepared input', () => {
    expect(toolCharacterBudget({ contextWindowTokens: 128_000, maxOutputTokens: 4_096, estimatedInputCharacters: 30_000 }))
      .toBe((128_000 - 4_096 - 4_096) * 3 - 30_000);
    expect(toolCharacterBudget({ maxInputTokens: 10_000, maxOutputTokens: 4_096, estimatedInputCharacters: 30_000 })).toBe(0);
  });
});
