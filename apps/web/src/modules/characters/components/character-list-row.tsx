import type { CharacterSummaryDto } from '@immersion/contracts/characters';
import { Link } from '@tanstack/react-router';

import { formatRelative } from '../../../shared/lib/format-relative';
import { Avatar } from '../../../shared/ui/avatar';
import { ChatIcon } from '../../../shared/ui/icons';
import { StartChatError, useStartChat } from '../../chat-start';
import { characterChatsLabel } from '../view-models/character-chats-label';
import { CharacterDeleteControl } from './character-delete-control';

interface CharacterListRowProps {
  character: CharacterSummaryDto;
}

export function CharacterListRow({ character }: CharacterListRowProps) {
  const startChat = useStartChat();

  return (
    <tr>
      <td>
        <Link className="row gap-8" params={{ characterId: character.id }} to="/characters/$characterId">
          <Avatar name={character.name} size="row" url={character.avatarUrl} />
          <strong className="char-row__name">{character.name}</strong>
        </Link>
      </td>
      <td className="char-row__chats">
        {character.chatCount > 0 ? (
          <Link search={{ characterId: character.id }} title="Показать чаты с этим персонажем" to="/chat">
            {characterChatsLabel(character.chatCount)}
            {character.lastChatAt ? ` · ${formatRelative(character.lastChatAt)}` : ''}
          </Link>
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td className="muted mono tnum tbl__secondary char-row__date">{formatRelative(character.updatedAt)}</td>
      <td className="char-row__actions">
        <div className="row gap-4 char-row__buttons">
          <button
            className="btn btn--xs btn--primary"
            disabled={startChat.isPending}
            onClick={() => startChat.start({ characterId: character.id })}
            title="Начать новый чат с этим персонажем"
            type="button"
          >
            <ChatIcon size={11} /> {startChat.isPending ? '…' : 'Чат'}
          </button>
          <CharacterDeleteControl characterId={character.id} variant="row" />
        </div>
        <div className="char-row__error">
          <StartChatError message={startChat.errorMessage} />
        </div>
      </td>
    </tr>
  );
}
