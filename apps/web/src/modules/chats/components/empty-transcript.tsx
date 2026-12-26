import { SparkleIcon } from '../../../shared/ui/icons';

export interface EmptyTranscriptProps {
  characterName: string | null;
  errorMessage: string | null;
  isGenerating: boolean;
  isGenerationBlocked: boolean;
  isReplyStreaming: boolean;
  onGenerateFirstMessage: () => void;
}

export function EmptyTranscript({
  characterName,
  errorMessage,
  isGenerating,
  isGenerationBlocked,
  isReplyStreaming,
  onGenerateFirstMessage,
}: EmptyTranscriptProps) {
  return (
    <div className="empty">
      <h2>В этом чате пока нет сообщений</h2>
      <p>
        {characterName
          ? `Напишите ${characterName} первое сообщение — модель ответит в роли персонажа.`
          : 'Свободный чат: модель отвечает без привязки к персонажу или сценарию.'}
      </p>
      {!isReplyStreaming ? (
        <>
          <button
            className="btn mt-12"
            disabled={isGenerating || isGenerationBlocked}
            onClick={() => onGenerateFirstMessage()}
            type="button"
          >
            <SparkleIcon size={14} /> {isGenerating ? 'Генерируем…' : 'Сгенерировать первое сообщение'}
          </button>
          {errorMessage ? <p className="empty__error">{errorMessage}</p> : null}
        </>
      ) : null}
    </div>
  );
}
