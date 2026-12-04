import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildContextStats } from '../../../test-support/context-stats-fixture';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { ChatPhoneTitle, type ChatPhoneTitleProps } from './chat-phone-title';

async function renderTitle(props: Partial<ChatPhoneTitleProps> = {}) {
  return await renderWithProviders(
    <ChatPhoneTitle
      avatarUrl={null}
      characterName="Лиара"
      draftStats={undefined}
      editor={null}
      errorMessage={null}
      messageCount={8}
      stats={buildContextStats({ contextWindow: 8192, totalTokens: 492 })}
      title="Руины на Терции"
      {...props}
    />,
  );
}

function metaLine(): string {
  return (screen.getByText(/сообщени/).textContent ?? '').replace(/\s+/g, ' ');
}

describe('ChatPhoneTitle', () => {
  it('shows the chat title with the message count and how full the context is', async () => {
    await renderTitle();

    expect(screen.getByRole('heading', { name: 'Руины на Терции' })).toBeTruthy();
    expect(metaLine()).toBe('8 сообщений · контекст 6%');
  });

  it('switches to the estimate with the draft while there is one', async () => {
    await renderTitle({ draftStats: buildContextStats({ contextWindow: 8192, totalTokens: 1_640 }) });

    expect(metaLine()).toBe('8 сообщений · с черновиком 20%');
  });

  it.each([
    ['a nearly full window', { totalTokens: 7_000 }],
    ['a reply that leaves room only for the last message', { onlyLastMessageFits: true }],
    ['a context size that is not applied yet', { pendingContextSize: 16_384 }],
  ])('marks the context share for %s', async (_case, overrides) => {
    await renderTitle({ stats: buildContextStats(overrides) });

    expect(screen.getByText(/контекст \d+%/).getAttribute('data-warning')).toBe('true');
  });

  it('shows no context share before the estimate is known', async () => {
    await renderTitle({ stats: undefined });

    expect(metaLine()).toBe('8 сообщений');
  });

  it('shows a rename or delete error in place of the counts', async () => {
    await renderTitle({ errorMessage: 'Не удалось переименовать чат.' });

    expect(screen.getByRole('alert').textContent).toBe('Не удалось переименовать чат.');
    expect(screen.queryByText(/сообщени/)).toBeNull();
  });

  it('gives the whole row to the title editor while renaming', async () => {
    await renderTitle({ editor: <input aria-label="Название чата" autoComplete="off" /> });

    expect(screen.getByRole('textbox', { name: 'Название чата' })).toBeTruthy();
    expect(screen.queryByRole('heading')).toBeNull();
  });
});
