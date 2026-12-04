import type { ReactNode } from 'react';

import { pluralRu } from '../../../shared/lib/plural';
import { Avatar } from '../../../shared/ui/avatar';
import { toContextGauge } from '../view-models/context-gauge';
import type { ContextStats } from '../view-models/context-stats';

export interface ChatPhoneTitleProps {
  avatarUrl: string | null;
  characterName: string;
  draftStats: ContextStats | undefined;
  editor: ReactNode;
  errorMessage: string | null;
  messageCount: number;
  stats: ContextStats | undefined;
  title: string;
}

interface ContextSummaryProps {
  draftStats: ContextStats | undefined;
  stats: ContextStats | undefined;
}

function ContextSummary({ draftStats, stats }: ContextSummaryProps) {
  const shown = draftStats ?? stats;
  if (!shown) {
    return null;
  }
  const gauge = toContextGauge(shown);
  const needsAttention = gauge.isWarning || shown.pendingContextSize !== null;

  return (
    <span className="chat-phone-title__context" data-warning={needsAttention ? 'true' : 'false'}>
      {' · '}
      {draftStats ? 'с черновиком' : 'контекст'} {gauge.percent}%
    </span>
  );
}

export function ChatPhoneTitle({
  avatarUrl,
  characterName,
  draftStats,
  editor,
  errorMessage,
  messageCount,
  stats,
  title,
}: ChatPhoneTitleProps) {
  if (editor) {
    return <div className="chat-phone-title chat-phone-title--editing">{editor}</div>;
  }

  return (
    <div className="chat-phone-title">
      <Avatar name={characterName} size={32} url={avatarUrl} />
      <div className="chat-phone-title__text">
        <h1 className="chat-phone-title__name">{title}</h1>
        {errorMessage ? (
          <p className="chat-phone-title__error" role="alert">
            {errorMessage}
          </p>
        ) : (
          <p className="chat-phone-title__meta">
            {pluralRu(messageCount, ['сообщение', 'сообщения', 'сообщений'])}
            <ContextSummary draftStats={draftStats} stats={stats} />
          </p>
        )}
      </div>
    </div>
  );
}
