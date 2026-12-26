import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { EmptyTranscript } from './empty-transcript';

describe('EmptyTranscript', () => {
  it.each([
    ['Лиара', 'Пикник', 'Напишите Лиара первое сообщение — модель ответит в роли персонажа.'],
    [null, 'Пикник', 'Сценарий «Пикник»: напишите первое сообщение или попросите модель открыть сцену.'],
    [null, null, 'Свободный чат: модель отвечает без привязки к персонажу или сценарию.'],
  ])('invites the first message of a chat with character %s and scenario %s', (characterName, scenarioName, hint) => {
    render(
      <EmptyTranscript
        characterName={characterName}
        errorMessage={null}
        isGenerating={false}
        isGenerationBlocked={false}
        isReplyStreaming={false}
        onGenerateFirstMessage={() => undefined}
        scenarioName={scenarioName}
      />,
    );

    expect(screen.getByText(hint)).toBeDefined();
  });
});
