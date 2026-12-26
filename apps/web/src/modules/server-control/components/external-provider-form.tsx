import {
  type PatchProviderSettingsCommand,
  type ProviderSettingsSnapshot,
  type ProviderType,
  ProviderTypeSchema,
} from '@immersion/contracts/providers';
import { useState } from 'react';

import { Field } from '../../../shared/ui/field';
import { ProviderConnectionForm } from './provider-connection-form';

export interface ExternalProviderFormProps {
  isSaving: boolean;
  onSave: (command: PatchProviderSettingsCommand) => Promise<ProviderSettingsSnapshot>;
  snapshot: ProviderSettingsSnapshot;
}

export function ExternalProviderForm({ isSaving, onSave, snapshot }: ExternalProviderFormProps) {
  const [selectedProvider, setSelectedProvider] = useState<ProviderType>(snapshot.activeProvider);
  const isActive = selectedProvider === snapshot.activeProvider;

  return (
    <section className="card settings-card">
      <div className="between">
        <h2 className="heading heading--card">Внешний API</h2>
        <span className="note">{isActive ? 'активный провайдер' : 'переключим на этого при сохранении'}</span>
      </div>
      <div className="col gap-12">
        <Field id="provider-type" label="Провайдер">
          <select
            autoComplete="off"
            className="input"
            disabled={isSaving}
            id="provider-type"
            onChange={(event) => setSelectedProvider(ProviderTypeSchema.parse(event.currentTarget.value))}
            value={selectedProvider}
          >
            {snapshot.providerDefinitions.map((entry) => (
              <option key={entry.type} value={entry.type}>
                {entry.label}
              </option>
            ))}
          </select>
        </Field>
        <ProviderConnectionForm
          config={snapshot.providerConfigs[selectedProvider]}
          definition={snapshot.providerDefinitions.find((entry) => entry.type === selectedProvider)}
          isActive={isActive}
          isSaving={isSaving}
          key={selectedProvider}
          onCancel={() => setSelectedProvider(snapshot.activeProvider)}
          onSave={onSave}
          provider={selectedProvider}
        />
      </div>
    </section>
  );
}
