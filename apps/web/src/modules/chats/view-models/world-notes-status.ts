import type { ChatWorldNotesDto } from '@immersion/contracts/chats';
import type { WorldNotesUpdateStatusDto } from '@immersion/contracts/generation';

const TIME_FORMAT = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  month: 'short',
});

function formatUpdatedAt(updatedAt: string): string | null {
  const date = new Date(updatedAt);
  return Number.isNaN(date.getTime()) ? null : TIME_FORMAT.format(date);
}

export function worldNotesStatusText(
  notes: ChatWorldNotesDto,
  update: WorldNotesUpdateStatusDto | null = null,
): string {
  if (!notes.enabled) return 'Выключены — модель не ведёт заметки в этом чате.';
  if (update?.state === 'queued' || update?.state === 'running') return 'Модель обновляет заметки…';
  if (update?.state === 'failed') return `Не удалось обновить: ${update.error ?? 'причина неизвестна.'}`;
  if (notes.updatedBy === null || notes.updatedAt === null) {
    return 'Пока пусто — модель запишет мир после первого ответа.';
  }
  const author = notes.updatedBy === 'user' ? 'Изменены вами' : 'Обновлены моделью';
  const time = formatUpdatedAt(notes.updatedAt);
  return time ? `${author} · ${time}` : author;
}
