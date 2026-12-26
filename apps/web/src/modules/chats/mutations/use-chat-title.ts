import { isApiProblem } from '../../../shared/api/api-error';
import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { useGenerateChatTitle } from '../../generation';
import { useUpdateChatTitle } from './use-update-chat-title';

export interface ChatTitle {
  errorMessage: string | null;
  generate: () => void;
  isGenerating: boolean;
  isRenaming: boolean;
  rename: (title: string) => void;
}

function describeRenameError(error: Error | null): string | null {
  return error ? getApiErrorMessage(error, 'Не удалось переименовать чат.') : null;
}

function describeGenerateError(error: Error | null): string | null {
  if (!error) {
    return null;
  }
  if (isApiProblem(error, 'chat_title_conflict')) {
    return 'Чат уже переименовали вручную — оставили ваш вариант.';
  }
  return getApiErrorMessage(error, 'Не удалось сгенерировать название.');
}

export function useChatTitle(chatId: string): ChatTitle {
  const renameMutation = useUpdateChatTitle(chatId);
  const generateMutation = useGenerateChatTitle(chatId);

  return {
    errorMessage: describeRenameError(renameMutation.error) ?? describeGenerateError(generateMutation.error),
    generate: () => {
      if (!generateMutation.isPending) {
        generateMutation.mutate();
      }
    },
    isGenerating: generateMutation.isPending,
    isRenaming: renameMutation.isPending,
    rename: (title) => renameMutation.mutate({ title }),
  };
}
