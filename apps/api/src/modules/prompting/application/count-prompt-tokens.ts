import type { TokenCountMethod } from '@immersion/contracts/generation';
import {
  type ContextBudgetSettings,
  findUncountedParts,
  type PromptPartKind,
  resolveContextWindowSize,
} from '@immersion/domain/prompting';

import { EXACT_COUNT_LIMIT, TOKEN_COUNT_WINDOW } from './token-count-limits.js';
import { estimateTokensHeuristic, type TokenCounter, type TokenCountOptions } from './token-counter.js';

export interface CountablePromptPart {
  imageTokens: number;
  kind: PromptPartKind;
  text: string;
}

export interface CountablePrompt {
  parts: readonly CountablePromptPart[];
  worldNotesSection: string | null;
}

export interface PromptTokenCounts {
  method: TokenCountMethod;
  partTokens: number[];
  worldNotesTokens: number;
}

function estimatePartTokens({ imageTokens, text }: CountablePromptPart): number {
  return estimateTokensHeuristic(text) + imageTokens;
}

export function estimatePromptTokens({ parts, worldNotesSection }: CountablePrompt): PromptTokenCounts {
  return {
    method: 'approximate',
    partTokens: parts.map(estimatePartTokens),
    worldNotesTokens: worldNotesSection === null ? 0 : estimateTokensHeuristic(worldNotesSection),
  };
}

export async function countPromptTokens(
  prompt: CountablePrompt,
  settings: ContextBudgetSettings,
  tokenCounter: TokenCounter,
  options: TokenCountOptions = {},
): Promise<PromptTokenCounts> {
  const estimate = estimatePromptTokens(prompt);

  if (resolveContextWindowSize(settings.maxContextLength, settings.serverContextSize) === 0) {
    return estimate;
  }

  const { parts, worldNotesSection } = prompt;
  const partialCounts = parts.map(({ imageTokens, kind }) => ({ counted: false, kind, tokens: imageTokens }));
  const worldNotes = await tokenCounter.countTokens(worldNotesSection === null ? [] : [worldNotesSection], options);
  let { method } = worldNotes;
  let exactCountsLeft = EXACT_COUNT_LIMIT;

  while (method === 'exact') {
    const window = findUncountedParts(partialCounts, settings, TOKEN_COUNT_WINDOW).slice(0, exactCountsLeft);

    if (window.length === 0) {
      break;
    }

    const result = await tokenCounter.countTokens(
      window.map((index) => parts[index]?.text ?? ''),
      options,
    );

    for (const [position, index] of window.entries()) {
      const part = partialCounts[index];
      const count = result.counts[position];

      if (part !== undefined && count !== undefined) {
        part.tokens += count;
        part.counted = true;
      }
    }

    method = result.method;
    exactCountsLeft -= window.length;
  }

  const isUncountedPartReachable = findUncountedParts(partialCounts, settings, 1).length > 0;

  return {
    method: isUncountedPartReachable ? 'approximate' : method,
    partTokens: estimate.partTokens.map((estimated, index) => {
      const part = partialCounts[index];

      return part?.counted ? part.tokens : estimated;
    }),
    worldNotesTokens: worldNotesSection === null ? 0 : (worldNotes.counts[0] ?? estimate.worldNotesTokens),
  };
}
