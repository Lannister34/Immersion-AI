export type PromptContextTrimStrategy = 'trim_middle' | 'trim_start';

export interface TrimTranscriptOptions {
  pinnedTailCount: number;
  strategy: PromptContextTrimStrategy;
}

type TranscriptSide = 'head' | 'tail';

function sidesToFill(strategy: PromptContextTrimStrategy): TranscriptSide[] {
  return strategy === 'trim_start' ? ['tail'] : ['head', 'tail'];
}

function pinnedTailStart(tokens: readonly number[], pinnedTailCount: number): number {
  return Math.max(0, tokens.length - pinnedTailCount);
}

export function* takeFittingHistory(
  tokens: readonly number[],
  budget: number,
  { pinnedTailCount, strategy }: TrimTranscriptOptions,
): Generator<number, void, void> {
  const pinnedStart = pinnedTailStart(tokens, pinnedTailCount);
  const sidesWithRoom = sidesToFill(strategy);
  let remaining = tokens.slice(pinnedStart).reduce((left, cost) => left - cost, budget);
  let headEnd = 0;
  let tailStart = pinnedStart;

  while (headEnd < tailStart) {
    const side = sidesWithRoom.shift();
    const index = side === 'head' ? headEnd : tailStart - 1;
    const cost = tokens[index];

    if (side === undefined || cost === undefined) {
      return;
    }

    if (cost > remaining) {
      continue;
    }

    remaining -= cost;
    sidesWithRoom.push(side);

    if (side === 'head') {
      headEnd += 1;
    } else {
      tailStart -= 1;
    }

    yield index;
  }
}

export function trimTranscript(tokens: readonly number[], budget: number, options: TrimTranscriptOptions): number[] {
  const pinnedStart = pinnedTailStart(tokens, options.pinnedTailCount);
  const taken = new Set(takeFittingHistory(tokens, budget, options));

  return [...tokens.keys()].filter((index) => index >= pinnedStart || taken.has(index));
}
