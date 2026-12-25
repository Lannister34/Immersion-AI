import type { UpdateSettingsProfileCommand, UpdateSettingsProfileResponse } from '@immersion/contracts/settings';
import { assertWritablePromptTemplate } from '@immersion/domain/prompting';

import type { ProfileSettingsStore } from './profile-settings-store.js';

export interface UpdateSettingsProfileDependencies {
  readonly profileSettings: Pick<ProfileSettingsStore, 'replace'>;
}

export async function updateSettingsProfile(
  command: UpdateSettingsProfileCommand,
  { profileSettings }: UpdateSettingsProfileDependencies,
): Promise<UpdateSettingsProfileResponse> {
  const profile = await profileSettings.replace(
    {
      userName: command.userName.trim(),
      userPersona: command.userPersona,
      systemPromptTemplate: command.systemPromptTemplate,
      responseLanguage: command.responseLanguage,
      streamingEnabled: command.streamingEnabled,
      thinkingEnabled: command.thinkingEnabled,
      messageFormatting: command.messageFormatting,
    },
    {
      assertWritable: (current) =>
        assertWritablePromptTemplate({
          field: 'profile-system-prompt',
          stored: current.systemPromptTemplate,
          template: command.systemPromptTemplate,
        }),
    },
  );

  return { profile };
}
