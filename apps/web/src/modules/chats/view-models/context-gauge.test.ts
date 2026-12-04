import { describe, expect, it } from 'vitest';

import { buildContextStats } from '../../../test-support/context-stats-fixture';
import { toContextGauge } from './context-gauge';

describe('toContextGauge', () => {
  it('rounds the share of the context window the prompt fills', () => {
    expect(toContextGauge(buildContextStats({ contextWindow: 8192, totalTokens: 492 }))).toEqual({
      isWarning: false,
      percent: 6,
    });
  });

  it('warns from 80% of the window and caps the share at 100%', () => {
    expect(toContextGauge(buildContextStats({ contextWindow: 1000, totalTokens: 799 })).isWarning).toBe(false);
    expect(toContextGauge(buildContextStats({ contextWindow: 1000, totalTokens: 800 })).isWarning).toBe(true);
    expect(toContextGauge(buildContextStats({ contextWindow: 1000, totalTokens: 5000 })).percent).toBe(100);
  });

  it('warns when only the last message fits or the prompt exceeds the budget, however small the share', () => {
    expect(toContextGauge(buildContextStats({ onlyLastMessageFits: true })).isWarning).toBe(true);
    expect(toContextGauge(buildContextStats({ promptExceedsBudget: true })).isWarning).toBe(true);
  });

  it('shows an empty gauge for an unlimited window', () => {
    expect(toContextGauge(buildContextStats({ contextWindow: 0, totalTokens: 900 }))).toEqual({
      isWarning: false,
      percent: 0,
    });
  });
});
