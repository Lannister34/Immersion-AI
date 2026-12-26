import type { SettingsOverviewResponse } from '@immersion/contracts/settings';

import { ModelBindingForm } from './model-binding-form';
import { ModelBindingRow } from './model-binding-row';

export interface ModelBindingsCardProps {
  data: SettingsOverviewResponse;
}

export function ModelBindingsCard({ data }: ModelBindingsCardProps) {
  const { sampler } = data;

  return (
    <section className="card settings-card" id="models">
      <div className="between settings-card__head">
        <h2 className="heading heading--card">Model Bindings</h2>
        <span className="note">по умолчанию выбирается активный preset; здесь можно привязать конкретные модели</span>
      </div>
      {sampler.modelBindings.length === 0 ? (
        <div className="note note--large">Привязок пока нет. Добавьте имя файла модели и preset ниже.</div>
      ) : (
        <div className="col gap-6">
          {sampler.modelBindings.map((binding) => (
            <ModelBindingRow binding={binding} key={binding.modelName} presets={sampler.presets} />
          ))}
        </div>
      )}
      <ModelBindingForm sampler={sampler} />
      <div className="note">
        Связь модели с preset переопределяет активный preset, когда runtime сообщает имя загруженной модели.
      </div>
    </section>
  );
}
