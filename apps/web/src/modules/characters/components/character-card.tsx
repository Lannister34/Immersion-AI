import type { CharacterSummaryDto } from '@immersion/contracts/characters';
import { Link } from '@tanstack/react-router';

import { formatRelative } from '../../../shared/lib/format-relative';
import { Avatar } from '../../../shared/ui/avatar';
import { ChatIcon } from '../../../shared/ui/icons';
import { StartChatError, useStartChat } from '../../chat-start';
import { characterChatsLabel } from '../view-models/character-chats-label';
import { CharacterDeleteControl } from './character-delete-control';

interface CharacterCardProps {
  character: CharacterSummaryDto;
}

export function CharacterCard({ character }: CharacterCardProps) {
  const startChat = useStartChat();

  return (
    <div className="card card-hover char-card">
      <Link
        aria-label={`Открыть карточку: ${character.name}`}
        className="char-card__link"
        params={{ characterId: character.id }}
        to="/characters/$characterId"
      />
      <div className="char-card__picture">
        <Avatar name={character.name} size="card" url={character.avatarUrl} />
        <div className="char-card__actions">
          <CharacterDeleteControl characterId={character.id} variant="overlay" />
        </div>
      </div>
      <div className="char-card__info">
        <strong className="truncate char-card__name" title={character.id}>
          {character.name}
        </strong>
        <div className="char-card__summary">
          {character.chatCount > 0 ? (
            <Link
              className="muted char-card__chats"
              search={{ character: character.name }}
              title="Показать чаты с этим персонажем"
              to="/chat"
            >
              {characterChatsLabel(character.chatCount)}
              {character.lastChatAt ? ` · ${formatRelative(character.lastChatAt)}` : ''}
            </Link>
          ) : (
            <span className="muted">Чатов пока нет</span>
          )}
        </div>
      </div>
      <div className="char-card__foot">
        <div className="between">
          <span className="muted mono char-card__date">{formatRelative(character.updatedAt)}</span>
          <button
            className="btn btn--xs btn--primary char-card__start"
            disabled={startChat.isPending}
            onClick={() => startChat.start({ characterId: character.id })}
            title="Начать новый чат с этим персонажем"
            type="button"
          >
            <ChatIcon size={11} /> {startChat.isPending ? '…' : 'Чат'}
          </button>
        </div>
        <StartChatError message={startChat.errorMessage} />
      </div>
    </div>
  );
}
