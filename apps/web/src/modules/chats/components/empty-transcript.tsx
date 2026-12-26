import { SparkleIcon } from '../../../shared/ui/icons';

export interface EmptyTranscriptProps {
  characterName: string | null;
  errorMessage: string | null;
  isGenerating: boolean;
  isGenerationBlocked: boolean;
  isReplyStreaming: boolean;
  onGenerateFirstMessage: () => void;
  scenarioName: string | null;
}

function openingHint(characterName: string | null, scenarioName: string | null): string {
  if (characterName) {
    return `Напишите ${characterName} первое сообщение — модель ответит в роли персонажа.`;
  }

  if (scenarioName) {
    return `Сценарий «${scenarioName}»: напишите первое сообщение или попросите модель открыть сцену.`;
  }

  return 'Свободный чат: модель отвечает без привязки к персонажу или сценарию.';
}

export function EmptyTranscript({
  characterName,
  errorMessage,
  isGenerating,
  isGenerationBlocked,
  isReplyStreaming,
  onGenerateFirstMessage,
  scenarioName,
}: EmptyTranscriptProps) {
  return (
    <div className="empty">
      <h2>В этом чате пока нет сообщений</h2>
      <p>{openingHint(characterName, scenarioName)}</p>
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
