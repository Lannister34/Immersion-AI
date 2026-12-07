import type { UserSettingsDocument } from './user-settings-document.js';

export const DEFAULT_USER_NAME = 'User';

export interface GetProfileUserNameDependencies {
  readonly userSettings: Pick<UserSettingsDocument, 'read'>;
}

export function getProfileUserName({ userSettings }: GetProfileUserNameDependencies): string {
  const candidate = userSettings.read().userName;
  const trimmed = typeof candidate === 'string' ? candidate.trim() : '';

  return trimmed.length > 0 ? trimmed : DEFAULT_USER_NAME;
}
