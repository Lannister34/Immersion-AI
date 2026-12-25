import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import type { PendingContextApply } from '../mutations/use-pending-context-apply';

export interface PendingContextNoticeProps extends PendingContextApply {
  isDraftSaved: boolean;
  isGenerating: boolean;
  isPreviewFetching: boolean;
}

function formatTokens(value: number): string {
  return value.toLocaleString('ru-RU');
}

function describeContext({ pendingContextSize, phase, runningContextSize }: PendingContextNoticeProps): string {
  const pending = formatTokens(pendingContextSize);
  const running = formatTokens(runningContextSize);

  switch (phase) {
    case 'restarting':
      return `Модель перезапускается с контекстом ${pending} вместо ${running}.`;
    case 'model-down':
      return `Контекст ${pending} не применён.`;
    case 'waiting':
      return `Контекст ${pending} не применён: модель работает с контекстом ${running}, и промпт считается по нему. «Применить» перезапустит модель с новым контекстом.`;
  }
}

function describeBlock(props: PendingContextNoticeProps): string | null {
  if (props.phase === 'restarting') {
    return null;
  }

  if (props.phase === 'model-down') {
    return 'Модель сейчас не готова: применить контекст можно, когда она снова заработает.';
  }

  if (props.isGenerating) {
    return 'Дождитесь окончания генерации: перезапуск модели оборвёт ответ.';
  }

  if (!props.isDraftSaved) {
    return 'Настройки чата ещё не сохранены.';
  }

  return props.isPreviewFetching ? 'Обновляем расчёт контекста…' : null;
}

export function PendingContextNotice(props: PendingContextNoticeProps) {
  const isRestarting = props.phase === 'restarting';
  const block = describeBlock(props);

  return (
    <div className="card col gap-6" role="status" style={{ borderColor: 'var(--warn)', marginBottom: 8, padding: 10 }}>
      <span style={{ fontSize: 'var(--fz-xs)' }}>{describeContext(props)}</span>
      <div className="row gap-8" style={{ alignItems: 'center' }}>
        <button
          className="btn btn--xs btn--ghost-bordered"
          disabled={block !== null || isRestarting}
          onClick={props.apply}
          type="button"
        >
          {isRestarting ? 'Перезапускаем модель…' : 'Применить'}
        </button>
        {block ? (
          <span className="muted" style={{ fontSize: 'var(--fz-2xs)' }}>
            {block}
          </span>
        ) : null}
      </div>
      {props.error ? (
        <span style={{ color: 'var(--danger)', fontSize: 'var(--fz-xs)' }}>
          {getApiErrorMessage(props.error, 'Не удалось применить контекст.')}
        </span>
      ) : null}
    </div>
  );
}
