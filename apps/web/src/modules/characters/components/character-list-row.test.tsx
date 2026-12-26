import type { CharacterSummaryDto } from '@immersion/contracts/characters';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { CharacterListRow } from './character-list-row';

const CHARACTER: CharacterSummaryDto = {
  avatarUrl: null,
  chatCount: 0,
  id: 'шкипер.json',
  lastChatAt: null,
  name: 'Шкипер',
  updatedAt: '2026-10-02T09:00:00.000Z',
};

describe('CharacterListRow', () => {
  it('shows why a chat with the character did not start and offers the button again', async () => {
    const commands: unknown[] = [];
    stubFetch().mockImplementation((_input, init) => {
      commands.push(JSON.parse(String(init?.body)));
      return Promise.resolve(
        Response.json({ code: 'character_not_found', message: 'Персонаж не найден.' }, { status: 404 }),
      );
    });
    await renderWithProviders(
      <table>
        <tbody>
          <CharacterListRow character={CHARACTER} />
        </tbody>
      </table>,
    );
    const start = screen.getByTitle<HTMLButtonElement>('Начать новый чат с этим персонажем');

    fireEvent.click(start);

    expect((await screen.findByRole('alert')).textContent).toBe('Персонаж не найден.');
    expect(start.disabled).toBe(false);
    expect(commands).toEqual([{ characterId: CHARACTER.id }]);
  });

  it('links to the chats of the character by its id, not by its name', async () => {
    await renderWithProviders(
      <table>
        <tbody>
          <CharacterListRow character={{ ...CHARACTER, chatCount: 2 }} />
        </tbody>
      </table>,
    );

    const link = screen.getByRole<HTMLAnchorElement>('link', { name: '2 чата' });

    expect(new URL(link.href).search).toBe(`?characterId=${encodeURIComponent(CHARACTER.id)}`);
  });

  it('shows the initial in place of a picture that fails to load', async () => {
    await renderWithProviders(
      <table>
        <tbody>
          <CharacterListRow character={{ ...CHARACTER, avatarUrl: '/api/characters/шкипер.json/avatar' }} />
        </tbody>
      </table>,
    );
    expect(screen.queryByText('Ш')).toBeNull();

    fireEvent.error(screen.getByRole('presentation'));

    expect(screen.getByText('Ш')).toBeDefined();
    expect(screen.queryByRole('presentation')).toBeNull();
  });

  it('reads the name once in the link beside the picture', async () => {
    await renderWithProviders(
      <table>
        <tbody>
          <CharacterListRow character={{ ...CHARACTER, avatarUrl: '/api/characters/шкипер.json/avatar' }} />
        </tbody>
      </table>,
    );

    expect(screen.getByRole('link', { name: 'Шкипер' })).toBeDefined();
  });
});
