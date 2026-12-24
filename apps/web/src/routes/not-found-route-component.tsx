import { PlaceholderScreen } from '../shared/ui/placeholder-screen';

export function NotFoundRouteComponent() {
  return (
    <PlaceholderScreen
      description="Проверьте адрес или вернитесь в доступные разделы приложения."
      eyebrow="маршрут"
      title="Страница не найдена"
    />
  );
}
