import { useEffect, useRef, useState } from 'react';

import { ChevronDownIcon } from '../../../shared/ui/icons';
import { formatContextEstimate } from '../view-models/context-estimate';
import type { ContextStats } from '../view-models/context-stats';

export interface ContextMeterProps {
  stats: ContextStats;
}

const ONLY_LAST_MESSAGE_HINT =
  'Лимит ответа не меньше окна контекста: история переписки не помещается в промпт. Уменьшите лимит ответа или увеличьте окно контекста.';

const PROMPT_EXCEEDS_BUDGET_HINT =
  'Системный промпт и последнее сообщение не помещаются в бюджет промпта. С заданным лимитом ответа генерация будет отклонена: уменьшите лимит ответа или системный промпт, выберите «Без лимита» или увеличьте окно контекста.';

function formatNumber(value: number): string {
  return value.toLocaleString('ru-RU');
}

function formatReplyLimit(limit: ContextStats['replyLimit']): string {
  return limit === 'unlimited' ? 'без лимита' : formatNumber(limit);
}

interface PendingContextBadgeProps {
  pendingContextSize: number;
  runningContextSize: number;
}

function PendingContextBadge({ pendingContextSize, runningContextSize }: PendingContextBadgeProps) {
  const hint = `Модель работает с контекстом ${formatNumber(runningContextSize)}, а в настройках чата ${formatNumber(pendingContextSize)}. Пока изменение не применено, промпт считается по окну ${formatNumber(runningContextSize)}. Нажмите «Применить» во вкладке «Модель», чтобы перезапустить модель с новым контекстом.`;

  return (
    <span className="pill pill--warn mt-4" title={hint}>
      контекст {formatNumber(pendingContextSize)} не применён
    </span>
  );
}

function PromptExceedsBudgetBadge() {
  return (
    <span className="pill pill--warn mt-4" title={PROMPT_EXCEEDS_BUDGET_HINT}>
      промпт не помещается
    </span>
  );
}

function OnlyLastMessageBadge() {
  return (
    <span className="pill pill--warn mt-4" title={ONLY_LAST_MESSAGE_HINT}>
      только последнее сообщение
    </span>
  );
}

export function ContextMeter({ stats }: ContextMeterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const ratio = stats.contextWindow > 0 ? Math.min(1, stats.totalTokens / stats.contextWindow) : 0;
  const percent = Math.round(ratio * 100);
  const isApproximate = stats.tokenCountMethod === 'approximate';
  const rows: [string, string][] = [
    ['системный промпт', formatNumber(stats.systemTokens)],
    ...(stats.worldNotesTokens > 0
      ? [['из них заметки мира', formatNumber(stats.worldNotesTokens)] satisfies [string, string]]
      : []),
    ['переписка', formatNumber(stats.transcriptTokens)],
    ['сообщений в промпте', formatNumber(stats.messageCount)],
    ['обрезано сообщений', formatNumber(stats.trimmedMessageCount)],
  ];
  const tailRows: [string, string][] = [
    [
      'окно контекста',
      stats.contextWindow > 0
        ? `${formatNumber(stats.contextWindow)}${stats.windowFromRuntime ? ' (работает)' : ''}`
        : 'не ограничено',
    ],
    ...(stats.pendingContextSize !== null
      ? [['ждёт применения', formatNumber(stats.pendingContextSize)] satisfies [string, string]]
      : []),
    ['лимит ответа', formatReplyLimit(stats.replyLimit)],
    ['место под ответ', formatNumber(stats.replyReservation)],
    ['предустановка', stats.presetName ?? '—'],
    ['подсчёт', isApproximate ? 'приблизительный' : 'точный'],
  ];

  return (
    <div className="context-meter" ref={rootRef}>
      <button
        className="tokenbtn"
        data-open={isOpen ? 'true' : 'false'}
        onClick={() => setIsOpen((current) => !current)}
        title="Подробности о контексте"
        type="button"
      >
        <span>
          <span className="between" style={{ fontSize: 'var(--fz-2xs)' }}>
            <span className="muted">Контекст</span>
            <span className="mono tnum muted">
              {formatContextEstimate(stats)} · {percent}%
            </span>
          </span>
          <span className="tokenbar__track" style={{ display: 'block', marginTop: 4 }}>
            <span
              className={
                ratio >= 0.8 || stats.onlyLastMessageFits || stats.promptExceedsBudget
                  ? 'tokenbar__fill tokenbar__fill--warn'
                  : 'tokenbar__fill'
              }
              style={{ display: 'block', width: `${percent}%` }}
            />
          </span>
          {stats.onlyLastMessageFits ? <OnlyLastMessageBadge /> : null}
          {stats.promptExceedsBudget ? <PromptExceedsBudgetBadge /> : null}
          {stats.pendingContextSize !== null ? (
            <PendingContextBadge
              pendingContextSize={stats.pendingContextSize}
              runningContextSize={stats.contextWindow}
            />
          ) : null}
        </span>
        <ChevronDownIcon className="chevron" size={12} />
      </button>
      {isOpen ? (
        <div className="chat-stats col gap-6">
          {rows.map(([label, value]) => (
            <div className="between" key={label} style={{ fontSize: 'var(--fz-xs)' }}>
              <span className="muted">{label}</span>
              <span className="mono tnum">{value}</span>
            </div>
          ))}
          <div style={{ borderTop: '1px solid var(--hairline)', margin: '2px 0' }} />
          {tailRows.map(([label, value]) => (
            <div className="between" key={label} style={{ fontSize: 'var(--fz-xs)' }}>
              <span className="muted">{label}</span>
              <span className="mono tnum truncate" style={{ marginLeft: 8 }}>
                {value}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
