export type PromptContextTrimStrategy = 'trim_middle' | 'trim_start';

export interface TrimTranscriptOptions {
  pinnedTailCount: number;
  strategy: PromptContextTrimStrategy;
}

type TranscriptSide = 'head' | 'tail';

function sidesToFill(strategy: PromptContextTrimStrategy): TranscriptSide[] {
  return strategy === 'trim_start' ? ['tail'] : ['head', 'tail'];
}

export function trimTranscript(tokens: readonly number[], budget: number, options: TrimTranscriptOptions): number[] {
  const pinnedStart = Math.max(0, tokens.length - options.pinnedTailCount);
  const sidesWithRoom = sidesToFill(options.strategy);
  let remaining = tokens.slice(pinnedStart).reduce((left, cost) => left - cost, budget);
  let headEnd = 0;
  let tailStart = pinnedStart;

  while (headEnd < tailStart) {
    const side = sidesWithRoom.shift();
    const cost = tokens[side === 'head' ? headEnd : tailStart - 1];

    if (side === undefined || cost === undefined) {
      break;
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
  }

  return [...tokens.keys()].filter((index) => index < headEnd || index >= tailStart);
}
