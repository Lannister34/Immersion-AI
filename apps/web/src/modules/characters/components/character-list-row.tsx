import type { CharacterSummaryDto } from '@immersion/contracts/characters';
import { Link } from '@tanstack/react-router';

import { apiClient } from '../../../shared/api/app-api-client';
import { avatarColor, avatarInitial } from '../../../shared/lib/avatar';
import { formatRelative } from '../../../shared/lib/format-relative';
import { ChatIcon } from '../../../shared/ui/icons';
import { StartChatError, useStartChat } from '../../chat-start';
import { useCharacterActions } from '../mutations/use-character-actions';
import { characterChatsLabel } from '../view-models/character-chats-label';
import { CharacterDeleteControls } from './character-delete-controls';

interface CharacterListRowProps {
  character: CharacterSummaryDto;
}

export function CharacterListRow({ character }: CharacterListRowProps) {
  const color = avatarColor(character.name);
  const initial = avatarInitial(character.name);
  const actions = useCharacterActions(character);
  const startChat = useStartChat();

  return (
    <tr>
      <td>
        <Link
          className="row gap-8"
          params={{ characterId: character.id }}
          style={{ color: 'inherit', textDecoration: 'none', alignItems: 'center' }}
          to="/characters/$characterId"
        >
          <span
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              flexShrink: 0,
              background: character.avatarUrl
                ? `center / cover no-repeat url("${apiClient.url(character.avatarUrl)}"), ${color}`
                : color,
              display: 'grid',
              placeItems: 'center',
              color: 'white',
              fontSize: 'var(--fz-xs)',
              fontWeight: 600,
            }}
          >
            {character.avatarUrl ? null : initial}
          </span>
          <strong style={{ fontWeight: 600 }}>{character.name}</strong>
        </Link>
      </td>
      <td style={{ fontSize: 'var(--fz-xs)' }}>
        {character.chatCount > 0 ? (
          <Link
            search={{ character: character.name }}
            style={{ color: 'inherit' }}
            title="Показать чаты с этим персонажем"
            to="/chat"
          >
            {characterChatsLabel(character.chatCount)}
            {character.lastChatAt ? ` · ${formatRelative(character.lastChatAt)}` : ''}
          </Link>
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td className="muted mono tnum tbl__secondary" style={{ fontSize: 'var(--fz-xs)' }}>
        {formatRelative(character.updatedAt)}
      </td>
      <td style={{ textAlign: 'right' }}>
        <div className="row gap-4" style={{ justifyContent: 'flex-end', whiteSpace: 'nowrap' }}>
          <button
            className="btn btn--xs btn--primary"
            disabled={startChat.isPending}
            onClick={() => startChat.start({ characterId: character.id })}
            title="Начать новый чат с этим персонажем"
            type="button"
          >
            <ChatIcon size={11} /> {startChat.isPending ? '…' : 'Чат'}
          </button>
          <CharacterDeleteControls actions={actions} />
        </div>
        <div style={{ marginLeft: 'auto', maxWidth: 180 }}>
          <StartChatError message={startChat.errorMessage} />
        </div>
      </td>
    </tr>
  );
}
