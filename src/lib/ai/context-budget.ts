import type { AiChatTurn } from './types';

/** Conservative application ceiling used only when no input limit is known:
 * a custom endpoint whose catalogue gives no maxInputTokens (it may be a small
 * local model). Built-in providers get per-model budgets from providers.ts. */
export const DEFAULT_CHAT_MAX_INPUT_TOKENS = 32_768;

/** Code, JSON, and EC tokenize more densely than ordinary English. Three
 * characters per token is a deliberately conservative dependency-free
 * estimate; exact billing remains provider telemetry. */
export const ESTIMATED_CHARACTERS_PER_TOKEN = 3;
/** Tool schemas and per-message framing. */
const TOOL_AND_MESSAGE_RESERVE_TOKENS = 4_096;
/** Room the history leaves inside the model's window for the tool results of
 * the turn: about three full read_code pages (code-paging.ts). */
export const TOOL_RESULTS_RESERVE_TOKENS = 48_000;
const TURN_OVERHEAD_CHARACTERS = 32;

export interface ContextBudgetResult {
  history: AiChatTurn[];
  historyTurnsDropped: number;
  estimatedInputCharacters: number;
  inputCharacterBudget: number;
  fixedInputOverBudgetCharacters: number;
}

/**
 * Keep the newest complete conversation suffix that fits the configured model
 * input budget. The system prompt and current user request are never silently
 * truncated. Tool schemas/results use the fixed reserve above; a future exact
 * tokenizer can replace this implementation without changing callers.
 */
export function budgetChatHistory(options: {
  system: string;
  user: string;
  history: readonly AiChatTurn[];
  maxInputTokens?: number;
  maxOutputTokens: number;
  /** The model's input window: the history then also leaves
   *  TOOL_RESULTS_RESERVE_TOKENS of it for the turn's tool results. */
  contextWindowTokens?: number;
}): ContextBudgetResult {
  const maxInputTokens = Math.max(1, options.maxInputTokens ?? DEFAULT_CHAT_MAX_INPUT_TOKENS);
  const usableTokens = Math.max(
    0,
    maxInputTokens - Math.max(0, options.maxOutputTokens) - TOOL_AND_MESSAGE_RESERVE_TOKENS,
  );
  const inputCharacterBudget = usableTokens * ESTIMATED_CHARACTERS_PER_TOKEN;
  // The history (never the current request) also leaves room in the window
  // for the turn's tool results: a quarter of a small window, at most
  // TOOL_RESULTS_RESERVE_TOKENS.
  const window = options.contextWindowTokens;
  const historyCharacterBudget = window !== undefined
    ? Math.min(inputCharacterBudget, Math.max(0,
      window - Math.min(TOOL_RESULTS_RESERVE_TOKENS, Math.floor(window / 4))
      - Math.max(0, options.maxOutputTokens) - TOOL_AND_MESSAGE_RESERVE_TOKENS) * ESTIMATED_CHARACTERS_PER_TOKEN)
    : inputCharacterBudget;
  const fixedCharacters = options.system.length + options.user.length;
  let remaining = Math.max(0, historyCharacterBudget - fixedCharacters);
  const kept: AiChatTurn[] = [];

  for (let index = options.history.length - 1; index >= 0; index--) {
    const turn = options.history[index];
    const cost = turn.text.length + TURN_OVERHEAD_CHARACTERS;
    if (cost > remaining) break;
    kept.unshift(turn);
    remaining -= cost;
  }

  // Never send an assistant reply without the user request it answered.
  while (kept[0]?.role === 'assistant') kept.shift();

  return {
    history: kept,
    historyTurnsDropped: options.history.length - kept.length,
    estimatedInputCharacters: fixedCharacters
      + kept.reduce((sum, turn) => sum + turn.text.length + TURN_OVERHEAD_CHARACTERS, 0),
    inputCharacterBudget,
    fixedInputOverBudgetCharacters: Math.max(0, fixedCharacters - inputCharacterBudget),
  };
}

/**
 * Characters of tool results (and tool-call arguments) the rest of one turn
 * may add before its input exceeds the model's window: the window less the
 * output allowance, the schema/framing reserve and the prepared input. The
 * tool loop spends it call by call (client.ts).
 */
export function toolCharacterBudget(options: {
  contextWindowTokens?: number;
  maxInputTokens?: number;
  maxOutputTokens: number;
  estimatedInputCharacters: number;
}): number {
  const window = options.contextWindowTokens ?? options.maxInputTokens ?? DEFAULT_CHAT_MAX_INPUT_TOKENS;
  const usableTokens = Math.max(0, window - Math.max(0, options.maxOutputTokens) - TOOL_AND_MESSAGE_RESERVE_TOKENS);
  return Math.max(0, usableTokens * ESTIMATED_CHARACTERS_PER_TOKEN - options.estimatedInputCharacters);
}
