import { useEffect, useState } from 'react';

type CopyOutcome = 'copied' | 'failed';

export interface CopyFeedback {
  copy: (text: string) => Promise<void>;
  label: string | null;
}

const FEEDBACK_DURATION_MS = 2000;

const OUTCOME_LABELS: Record<CopyOutcome, string> = {
  copied: 'Скопировано',
  failed: 'Не удалось скопировать',
};

export function useCopyFeedback(): CopyFeedback {
  const [outcome, setOutcome] = useState<CopyOutcome | null>(null);

  useEffect(() => {
    if (outcome === null) return;
    const timer = setTimeout(() => setOutcome(null), FEEDBACK_DURATION_MS);
    return () => clearTimeout(timer);
  }, [outcome]);

  const copy = async (text: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setOutcome('copied');
    } catch {
      setOutcome('failed');
    }
  };

  return { copy, label: outcome === null ? null : OUTCOME_LABELS[outcome] };
}
