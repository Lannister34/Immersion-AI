import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  buildChatReplyPromptPreview,
  type ChatReplyPromptPreviewFixture,
} from '../../../test-support/chat-reply-prompt-preview-fixture';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { toContextStats } from '../view-models/context-stats';
import { ContextMeter } from './context-meter';

const ONLY_LAST_MESSAGE = 'только последнее сообщение';

async function renderMeter(fixture: ChatReplyPromptPreviewFixture) {
  const stats = toContextStats(buildChatReplyPromptPreview(fixture));
  if (!stats) throw new Error('the preview fixture produced no context stats');

  return renderWithProviders(<ContextMeter stats={stats} />);
}

function rowText(label: string): string | null {
  return screen.getByText(label).parentElement?.textContent ?? null;
}

describe('ContextMeter', () => {
  it('shows the world notes share of the system prompt only when the chat sends notes', async () => {
    const { unmount } = await renderMeter({
      budgetStatus: 'fits',
      maxContextLength: 8192,
      maxTokens: 600,
      transcriptMessageCount: 4,
      trimmedMessageCount: 0,
      worldNotesTokens: 1_250,
    });

    fireEvent.click(screen.getByTitle('Подробности о контексте'));
    expect(rowText('из них заметки мира')).toBe(`из них заметки мира${(1_250).toLocaleString('ru-RU')}`);
    unmount();

    await renderMeter({
      budgetStatus: 'fits',
      maxContextLength: 8192,
      maxTokens: 600,
      transcriptMessageCount: 4,
      trimmedMessageCount: 0,
    });
    fireEvent.click(screen.getByTitle('Подробности о контексте'));
    expect(screen.queryByText('из них заметки мира')).toBeNull();
  });

  it('shows without opening that only the last message fits when the reply limit reaches the context', async () => {
    await renderMeter({
      budgetStatus: 'reply-exceeds-context',
      maxContextLength: 32_768,
      maxTokens: 32_768,
      transcriptMessageCount: 1,
      trimmedMessageCount: 39,
    });

    expect(screen.getByText(ONLY_LAST_MESSAGE)).toBeTruthy();
  });

  it('lists the trimmed messages and the reply limit beside the context window', async () => {
    await renderMeter({
      budgetStatus: 'reply-exceeds-context',
      maxContextLength: 32_768,
      maxTokens: 32_768,
      transcriptMessageCount: 1,
      trimmedMessageCount: 39,
    });

    fireEvent.click(screen.getByTitle('Подробности о контексте'));

    expect(rowText('обрезано сообщений')).toBe('обрезано сообщений39');
    expect(rowText('сообщений в промпте')).toBe('сообщений в промпте1');
    expect(rowText('лимит ответа')).toBe(`лимит ответа${(32_768).toLocaleString('ru-RU')}`);
    expect(rowText('окно контекста')).toBe(`окно контекста${(32_768).toLocaleString('ru-RU')}`);
  });

  it('counts trimmed messages without the warning when a valid budget only drops older history', async () => {
    await renderMeter({
      budgetStatus: 'trimmed',
      maxContextLength: 8192,
      maxTokens: 600,
      transcriptMessageCount: 12,
      trimmedMessageCount: 7,
    });

    expect(screen.queryByText(ONLY_LAST_MESSAGE)).toBeNull();

    fireEvent.click(screen.getByTitle('Подробности о контексте'));

    expect(rowText('обрезано сообщений')).toBe('обрезано сообщений7');
  });

  it('measures against the context the model runs with and says the chat context is not applied yet', async () => {
    await renderMeter({
      budgetStatus: 'trimmed',
      contextWindow: { pendingSize: 32_256, size: 8192, source: 'runtime' },
      maxContextLength: 32_256,
      maxTokens: 600,
      transcriptMessageCount: 12,
      trimmedMessageCount: 7,
    });

    const badge = screen.getByText(/не применён/u);
    expect(badge.textContent).toBe(`контекст ${(32_256).toLocaleString('ru-RU')} не применён`);
    expect(badge.getAttribute('title')).toContain('«Применить»');
    expect(screen.getByTitle('Подробности о контексте').textContent).toContain(`/ ${(8192).toLocaleString('ru-RU')} ·`);

    fireEvent.click(screen.getByTitle('Подробности о контексте'));

    expect(rowText('окно контекста')).toBe(`окно контекста${(8192).toLocaleString('ru-RU')} (работает)`);
    expect(rowText('ждёт применения')).toBe(`ждёт применения${(32_256).toLocaleString('ru-RU')}`);
  });

  it('shows nothing pending while the model runs the chat context', async () => {
    await renderMeter({
      budgetStatus: 'fits',
      contextWindow: { pendingSize: null, size: 8192, source: 'runtime' },
      maxContextLength: 8192,
      maxTokens: 600,
      transcriptMessageCount: 3,
      trimmedMessageCount: 0,
    });

    expect(screen.queryByText(/не применён/u)).toBeNull();
  });

  it('names no limit in place of a number and shows the room left for the reply', async () => {
    await renderMeter({
      budgetStatus: 'fits',
      maxContextLength: 32_256,
      maxTokens: 'unlimited',
      replyReservation: 15_744,
      transcriptMessageCount: 4,
      trimmedMessageCount: 0,
    });

    fireEvent.click(screen.getByTitle('Подробности о контексте'));

    expect(rowText('лимит ответа')).toBe('лимит ответабез лимита');
    expect(rowText('место под ответ')).toBe(`место под ответ${(15_744).toLocaleString('ru-RU')}`);
  });

  it('warns without opening when the system prompt and the last message do not fit the budget', async () => {
    await renderMeter({
      budgetStatus: 'system-exceeds-budget',
      maxContextLength: 4096,
      maxTokens: 4000,
      transcriptMessageCount: 1,
      trimmedMessageCount: 10,
    });

    expect(screen.getByText('промпт не помещается')).toBeTruthy();
    expect(screen.queryByText(ONLY_LAST_MESSAGE)).toBeNull();
  });
});
