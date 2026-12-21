import { problem } from '../../../../platform/http/problem.js';
import { createProblemTable, type ProblemTable, problemFor } from '../../../../platform/http/problem-table.js';
import {
  ChatAttachmentNotFoundError,
  ChatAttachmentsBusyError,
  ChatFileTooLargeError,
  ChatMessageNotFoundError,
  ChatNotFoundError,
  ChatTitleConflictError,
  ChatTranscriptChangedError,
  ChatWorldNotesConflictError,
  ChatWorldNotesUnreadableError,
  InvalidChatAttachmentError,
  InvalidChatFileError,
  InvalidChatGenerationSettingsError,
  MalformedChatFileError,
} from '../../domain/chat-errors.js';

export const chatsProblems: ProblemTable = createProblemTable(
  problemFor(ChatNotFoundError, () => problem(404, 'chat_not_found', 'Чат не найден.')),
  problemFor(ChatMessageNotFoundError, () => problem(404, 'chat_message_not_found', 'Сообщение чата не найдено.')),
  problemFor(InvalidChatGenerationSettingsError, (error) =>
    problem(400, 'invalid_chat_generation_settings', error.message),
  ),
  problemFor(ChatAttachmentNotFoundError, () =>
    problem(404, 'chat_attachment_not_found', 'Вложение не найдено — загрузите изображение заново.'),
  ),
  problemFor(InvalidChatAttachmentError, (error) => problem(400, 'invalid_chat_attachment', error.message)),
  problemFor(InvalidChatFileError, (error) => problem(400, 'invalid_chat_file', error.message)),
  problemFor(ChatFileTooLargeError, (error) => problem(413, 'chat_file_too_large', error.message)),
  problemFor(ChatTitleConflictError, () =>
    problem(409, 'chat_title_conflict', 'Чат переименовали, пока генерировалось название.'),
  ),
  problemFor(ChatWorldNotesConflictError, () =>
    problem(409, 'world_notes_conflict', 'Заметки мира изменились, пока вы их правили.'),
  ),
  problemFor(ChatWorldNotesUnreadableError, () =>
    problem(
      500,
      'world_notes_unreadable',
      'Заметки мира в файле чата повреждены, поэтому они не читаются и не перезаписываются.',
    ),
  ),
  problemFor(MalformedChatFileError, () => problem(500, 'chat_file_malformed', 'Файл чата повреждён и не читается.')),
  problemFor(ChatTranscriptChangedError, () =>
    problem(409, 'chat_transcript_changed', 'Чат изменился во время запроса — ничего не удалено. Повторите попытку.'),
  ),
  problemFor(ChatAttachmentsBusyError, () =>
    problem(
      503,
      'chat_attachments_busy',
      'Не удалось удалить чат: папка с изображениями занята другой программой. Закройте её и повторите.',
    ),
  ),
);
