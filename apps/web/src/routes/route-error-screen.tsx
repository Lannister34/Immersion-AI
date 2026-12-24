import { useRouter } from '@tanstack/react-router';

import { getApiErrorMessage } from '../shared/api/get-api-error-message';
import { PlaceholderScreen } from '../shared/ui/placeholder-screen';

interface RouteErrorScreenProps {
  error: unknown;
}

export function RouteErrorScreen({ error }: RouteErrorScreenProps) {
  const router = useRouter();

  return (
    <PlaceholderScreen
      description={getApiErrorMessage(error, 'Экран не открылся из-за ошибки интерфейса.')}
      eyebrow="ошибка"
      title="Не удалось открыть раздел"
    >
      <div className="col">
        <details>
          <summary>Подробности</summary>
          <p className="page__sub">{String(error)}</p>
        </details>
        <div className="row">
          <button className="btn btn--primary" onClick={() => void router.invalidate()} type="button">
            Повторить
          </button>
        </div>
      </div>
    </PlaceholderScreen>
  );
}
