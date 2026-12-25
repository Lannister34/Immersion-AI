import { useState } from 'react';

import { apiClient } from '../api/app-api-client';
import { avatarColor, avatarInitial } from '../lib/avatar';

export type AvatarSize = number | 'card' | 'row';

export interface AvatarProps {
  name: string;
  size: AvatarSize;
  url: string | null;
}

export function Avatar({ name, size, url }: AvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const shownUrl = url === failedUrl ? null : url;
  const isCircle = typeof size === 'number';
  const circleStyle = isCircle ? { fontSize: Math.max(10, Math.round(size * 0.36)), height: size, width: size } : null;
  const isColored = !isCircle || !shownUrl;

  return (
    <span
      className={isCircle ? 'avatar avatar--picture' : `avatar avatar--picture avatar--${size}`}
      style={{ ...circleStyle, background: isColored ? avatarColor(name) : undefined }}
      title={isCircle ? name : undefined}
    >
      {shownUrl ? (
        <img
          alt=""
          className="avatar__image"
          draggable={isCircle}
          onError={() => setFailedUrl(shownUrl)}
          src={apiClient.url(shownUrl)}
        />
      ) : (
        avatarInitial(name)
      )}
    </span>
  );
}
