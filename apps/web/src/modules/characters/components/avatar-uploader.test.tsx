import type { CharacterDetailDto } from '@immersion/contracts/characters';
import { IMAGE_UPLOAD_MAX_BYTES, IMAGE_UPLOAD_MAX_MEGABYTES } from '@immersion/contracts/fields';
import { act, createEvent, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { stubObjectUrls } from '../../../test-support/stub-object-urls';
import { CharacterAvatarUploader, type CharacterAvatarUploaderProps } from './avatar-uploader';

const DETAIL: CharacterDetailDto = {
  avatarUrl: null,
  createdAt: null,
  description: '',
  exampleDialogue: '',
  firstMessage: '',
  id: 'shkiper.json',
  name: 'Шкипер',
  personality: '',
  scenario: '',
  systemPrompt: '',
  tags: [],
  updatedAt: '2026-11-13T09:00:00.000Z',
};
const FIRST = new File(['один'], 'one.png', { type: 'image/png' });
const SECOND = new File(['два'], 'two.png', { type: 'image/png' });

const SAVED_CARD: CharacterAvatarUploaderProps = {
  characterId: DETAIL.id,
  detail: DETAIL,
  held: null,
  locked: false,
  onHeldFileChange: () => {},
};

interface AvatarServer {
  finishUpload: (() => void) | null;
  uploads: number;
}

function holdUploads(): AvatarServer {
  const server: AvatarServer = { finishUpload: null, uploads: 0 };
  stubFetch().mockImplementation(() => {
    server.uploads += 1;
    return new Promise<Response>((resolve) => {
      server.finishUpload = () => resolve(Response.json({ character: DETAIL }));
    });
  });
  stubObjectUrls();
  return server;
}

function paste(file: File) {
  const event = createEvent.paste(document.body);
  Object.defineProperty(event, 'clipboardData', { value: { files: [file] } });
  fireEvent(document.body, event);
}

describe('CharacterAvatarUploader', () => {
  it('a paste while an upload runs starts no second upload, also after the editor was left and opened again', async () => {
    const server = holdUploads();
    const first = await renderWithProviders(<CharacterAvatarUploader {...SAVED_CARD} />);
    paste(FIRST);
    paste(SECOND);
    await waitFor(() => expect(server.uploads).toBe(1));
    first.unmount();
    await renderWithProviders(<CharacterAvatarUploader {...SAVED_CARD} />, { queryClient: first.queryClient });

    paste(SECOND);

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Загрузить аватар' }).disabled).toBe(true);
    await act(async () => server.finishUpload?.());
    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Загрузить аватар' }).disabled).toBe(false),
    );
    expect(server.uploads).toBe(1);
    paste(SECOND);
    await waitFor(() => expect(server.uploads).toBe(2));
  });

  it('an oversize file is rejected before upload', async () => {
    const server = holdUploads();
    await renderWithProviders(<CharacterAvatarUploader {...SAVED_CARD} />);

    paste(new File([new Uint8Array(IMAGE_UPLOAD_MAX_BYTES + 1)], 'big.png', { type: 'image/png' }));

    expect(await screen.findByText(`Файл больше ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ.`)).toBeDefined();
    expect(server.uploads).toBe(0);
  });

  it('ignores every way to change the picture while the card is being created with it', async () => {
    const server = holdUploads();
    const onHeldFileChange = vi.fn<CharacterAvatarUploaderProps['onHeldFileChange']>();
    await renderWithProviders(
      <CharacterAvatarUploader
        characterId={null}
        detail={null}
        held={{ failure: null, file: FIRST }}
        locked
        onHeldFileChange={onHeldFileChange}
      />,
    );

    paste(SECOND);
    fireEvent.drop(screen.getByRole('button', { name: 'Загрузить аватар' }), { dataTransfer: { files: [SECOND] } });
    fireEvent.click(screen.getByRole('button', { name: 'Убрать' }));

    expect(onHeldFileChange).not.toHaveBeenCalled();
    expect(server.uploads).toBe(0);
  });

  it('holds the replacement of a picture that failed to load and uploads it', async () => {
    const server = holdUploads();
    const onHeldFileChange = vi.fn<CharacterAvatarUploaderProps['onHeldFileChange']>();
    await renderWithProviders(
      <CharacterAvatarUploader
        {...SAVED_CARD}
        held={{ failure: 'Файл повреждён.', file: FIRST }}
        onHeldFileChange={onHeldFileChange}
      />,
    );
    expect(screen.getByText('Файл повреждён.')).toBeDefined();

    paste(SECOND);

    await waitFor(() => expect(server.uploads).toBe(1));
    expect(onHeldFileChange.mock.calls).toEqual([[SECOND]]);
  });
});
