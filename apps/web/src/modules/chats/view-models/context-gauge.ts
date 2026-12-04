import type { ContextStats } from './context-stats';

const WARNING_RATIO = 0.8;

export interface ContextGauge {
  isWarning: boolean;
  percent: number;
}

export function toContextGauge(stats: ContextStats): ContextGauge {
  const ratio = stats.contextWindow > 0 ? Math.min(1, stats.totalTokens / stats.contextWindow) : 0;
  return {
    isWarning: ratio >= WARNING_RATIO || stats.onlyLastMessageFits || stats.promptExceedsBudget,
    percent: Math.round(ratio * 100),
  };
}
