import type { CharacterDetailDto } from '@immersion/contracts/characters';
import { IMAGE_UPLOAD_MAX_MEGABYTES } from '@immersion/contracts/fields';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { type ChangeEvent, type DragEvent, useEffect, useRef, useState } from 'react';

import { apiClient } from '../../../shared/api/app-api-client';
import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { IMAGE_UPLOAD_ACCEPT } from '../../../shared/lib/image-upload-accept';
import { findImageUploadRefusal } from '../../../shared/lib/image-upload-refusal';
import { readImageUpload } from '../../../shared/lib/read-image-upload';
import { TrashIcon } from '../../../shared/ui/icons';
import { deleteCharacterAvatar, uploadCharacterAvatar } from '../api/character-avatar';
import { characterDetailQueryKey } from '../queries/character-detail-query';
import { characterListQueryKey } from '../queries/character-list-query';
import { findFirstImageFile } from '../view-models/clipboard-image';
import type { HeldAvatar } from '../view-models/held-avatar';

export interface CharacterAvatarUploaderProps {
  characterId: string | null;
  detail: CharacterDetailDto | null;
  held: HeldAvatar | null;
  locked: boolean;
  onHeldFileChange: (file: File | null) => void;
}

export function CharacterAvatarUploader({
  characterId,
  detail,
  held,
  locked,
  onHeldFileChange,
}: CharacterAvatarUploaderProps) {
  const queryClient = useQueryClient();
  const heldFile = held?.file ?? null;
  const mutationKey = ['characters', 'avatar', characterId];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragActive, setDragActive] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!heldFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(heldFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [heldFile]);

  const invalidateCharacter = async () => {
    if (characterId) {
      await queryClient.invalidateQueries({ queryKey: characterDetailQueryKey(characterId) });
    }
    await queryClient.invalidateQueries({ queryKey: characterListQueryKey });
  };

  const uploadMutation = useMutation({
    mutationKey,
    mutationFn: async (file: File) => {
      if (!characterId) {
        throw new Error('Character is not saved yet.');
      }
      return uploadCharacterAvatar(characterId, await readImageUpload(file));
    },
    onSuccess: invalidateCharacter,
  });

  const deleteMutation = useMutation({
    mutationKey,
    mutationFn: async () => {
      if (!characterId) {
        throw new Error('Character is not saved yet.');
      }
      await deleteCharacterAvatar(characterId);
    },
    onSuccess: invalidateCharacter,
  });

  const isUnsaved = characterId === null;
  const busy = useIsMutating({ mutationKey }) > 0 || locked;

  const submitFile = (file: File) => {
    if (locked || queryClient.isMutating({ mutationKey }) > 0) return;
    const refusal = findImageUploadRefusal(file, { tooLargeMessage: `Файл больше ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ.` });
    setPickError(refusal);
    if (refusal) {
      return;
    }
    if (isUnsaved || heldFile) onHeldFileChange(file);
    if (!isUnsaved) uploadMutation.mutate(file);
  };

  const dropHeldFile = () => {
    uploadMutation.reset();
    onHeldFileChange(null);
  };

  const submitFileRef = useRef(submitFile);
  submitFileRef.current = submitFile;

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) submitFile(file);
  };

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDragActive(true);
  };

  const handleDragLeave = () => {
    setDragActive(false);
  };

  useEffect(() => {
    const submitPastedImage = (event: ClipboardEvent) => {
      const file = findFirstImageFile(event.clipboardData?.files ?? []);

      if (file) {
        event.preventDefault();
        submitFileRef.current(file);
      }
    };

    document.addEventListener('paste', submitPastedImage);

    return () => document.removeEventListener('paste', submitPastedImage);
  }, []);

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files[0];
    if (file) submitFile(file);
  };

  const savedAvatarSrc = detail?.avatarUrl ? apiClient.url(detail.avatarUrl) : null;
  const avatarSrc = heldFile ? previewUrl : savedAvatarSrc;

  const uploadError = uploadMutation.error
    ? getApiErrorMessage(uploadMutation.error, 'Не удалось загрузить аватар.')
    : null;
  const deleteError = deleteMutation.error
    ? getApiErrorMessage(deleteMutation.error, 'Не удалось удалить аватар.')
    : null;
  const errorMessage = pickError ?? uploadError ?? deleteError ?? held?.failure;

  return (
    <>
      <button
        aria-label="Загрузить аватар"
        className={`avatar-picker${avatarSrc ? ' avatar-picker--filled' : ''}${isDragActive ? ' avatar-picker--dragging' : ''}`}
        disabled={busy}
        onClick={() => fileInputRef.current?.click()}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        style={avatarSrc ? { backgroundImage: `url("${avatarSrc}")` } : undefined}
        title={`Нажмите или перетащите файл (PNG, JPEG или WebP, до ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ)`}
        type="button"
      >
        {uploadMutation.isPending ? <span className="muted">Загружаем…</span> : null}
        {!uploadMutation.isPending && !avatarSrc ? <span className="muted">Выбрать файл</span> : null}
      </button>
      <input accept={IMAGE_UPLOAD_ACCEPT} hidden onChange={handleFileChange} ref={fileInputRef} type="file" />
      <div className="note note--small mt-8">
        {isUnsaved && heldFile
          ? 'Аватар загрузится вместе с карточкой.'
          : `Нажмите на квадрат, перетащите файл или вставьте из буфера — PNG, JPEG или WebP до ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ.`}
      </div>
      {heldFile ? (
        <div className="row gap-8 mt-8">
          {isUnsaved ? null : (
            <button className="btn btn--xs" disabled={busy} onClick={() => submitFile(heldFile)} type="button">
              Загрузить ещё раз
            </button>
          )}
          <button className="btn btn--xs" disabled={busy} onClick={dropHeldFile} type="button">
            <TrashIcon size={12} /> Убрать
          </button>
        </div>
      ) : null}
      {!isUnsaved && detail?.avatarUrl ? (
        <button className="btn btn--xs mt-8" disabled={busy} onClick={() => deleteMutation.mutate()} type="button">
          <TrashIcon size={12} /> {deleteMutation.isPending ? 'Удаляем…' : 'Удалить аватар'}
        </button>
      ) : null}
      {errorMessage ? <div className="error-line error-line--small mt-8">{errorMessage}</div> : null}
    </>
  );
}
