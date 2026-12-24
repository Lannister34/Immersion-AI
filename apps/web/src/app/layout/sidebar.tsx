import { Link, type LinkProps } from '@tanstack/react-router';
import { type ReactNode, useEffect, useRef } from 'react';

import {
  BookIcon,
  ChatIcon,
  ChevronRightIcon,
  CommandIcon,
  EditIcon,
  type IconProps,
  ServerIcon,
  SettingsIcon,
  TheaterIcon,
  UserIcon,
  XIcon,
} from '../../shared/ui/icons';

export type RuntimeBadgeStatus = 'running' | 'stopped' | 'starting' | 'error';

interface RuntimeBadge {
  status: RuntimeBadgeStatus;
  label: string;
  detail?: string | undefined;
}

interface PersonaBadge {
  initial: string;
  name: string;
}

type WorkspacePath = '/chat' | '/characters' | '/scenarios' | '/lorebooks' | '/prompts';

interface SidebarNavItem {
  to: NonNullable<LinkProps['to']>;
  label: string;
  icon: (props: IconProps) => ReactNode;
}

interface WorkspaceNavItem extends SidebarNavItem {
  to: WorkspacePath;
}

interface SidebarLinkProps {
  item: SidebarNavItem;
  count?: number | undefined;
  onNavigate: () => void;
}

function SidebarLink({ item, count, onNavigate }: SidebarLinkProps) {
  const IconComponent = item.icon;
  return (
    <Link activeProps={{ 'aria-current': 'page' }} className="sb__link" onClick={onNavigate} to={item.to}>
      <span className="sb__icon">
        <IconComponent size={16} />
      </span>
      <span className="truncate">{item.label}</span>
      {typeof count === 'number' ? <span className="sb__link__count tnum">{count}</span> : <span />}
    </Link>
  );
}

const workspaceItems: WorkspaceNavItem[] = [
  { to: '/chat', label: 'Чаты', icon: ChatIcon },
  { to: '/characters', label: 'Персонажи', icon: UserIcon },
  { to: '/scenarios', label: 'Сценарии', icon: TheaterIcon },
  { to: '/lorebooks', label: 'Лорбуки', icon: BookIcon },
  { to: '/prompts', label: 'Промпты', icon: CommandIcon },
];

const systemItems: SidebarNavItem[] = [
  { to: '/settings', label: 'Настройки', icon: SettingsIcon },
  { to: '/server', label: 'API / Сервер', icon: ServerIcon },
];

interface SidebarProps {
  isMobileOpen: boolean;
  onMobileClose: () => void;
  runtime: RuntimeBadge;
  persona?: PersonaBadge | undefined;
  workspaceCounts?: Partial<Record<WorkspacePath, number | undefined>> | undefined;
}

const dotClassByStatus: Record<RuntimeBadgeStatus, string> = {
  running: 'dot dot--running',
  stopped: 'dot dot--idle',
  starting: 'dot dot--pulse',
  error: 'dot dot--danger',
};

export function Sidebar({ isMobileOpen, onMobileClose, runtime, persona, workspaceCounts }: SidebarProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isMobileOpen) {
      return;
    }
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    return () => opener?.focus();
  }, [isMobileOpen]);

  return (
    <>
      {isMobileOpen ? (
        <button aria-hidden="true" className="sb-backdrop" onClick={onMobileClose} tabIndex={-1} type="button" />
      ) : null}
      <aside className="sb" data-mobile-open={isMobileOpen ? 'true' : 'false'}>
        <div className="sb__brand">
          <div className="sb__logo">AI</div>
          <div className="sb__brand-name">Immersion</div>
          <span className="sb__brand-meta">v0.4</span>
          <button
            aria-label="Закрыть меню"
            className="btn btn--icon sb__close"
            onClick={onMobileClose}
            ref={closeButtonRef}
            type="button"
          >
            <XIcon size={16} />
          </button>
        </div>

        <div className="sb__section">Воркспейс</div>
        <nav className="sb__nav">
          {workspaceItems.map((item) => (
            <SidebarLink count={workspaceCounts?.[item.to]} item={item} key={item.to} onNavigate={onMobileClose} />
          ))}
        </nav>

        <div className="sb__section">Система</div>
        <nav className="sb__nav">
          {systemItems.map((item) => (
            <SidebarLink item={item} key={item.to} onNavigate={onMobileClose} />
          ))}
        </nav>

        <div className="sb__spacer" />

        <div className="sb__footer">
          <Link className="sb__status" onClick={onMobileClose} title="Открыть /server" to="/server">
            <span className={dotClassByStatus[runtime.status]} />
            <div className="sb__status-text">
              <strong className="truncate">{runtime.label}</strong>
              {runtime.detail ? <span className="truncate">{runtime.detail}</span> : null}
            </div>
            <ChevronRightIcon size={14} />
          </Link>
          {persona ? (
            <Link className="sb__user" onClick={onMobileClose} title="Открыть настройки профиля" to="/settings">
              <div className="sb__avatar">{persona.initial}</div>
              <div className="truncate" style={{ flex: 1, minWidth: 0 }}>
                <div className="truncate" style={{ fontWeight: 600, fontSize: 'var(--fz-sm)' }}>
                  {persona.name}
                </div>
                <div style={{ color: 'var(--muted-dim)', fontSize: 'var(--fz-2xs)' }}>ваш профиль</div>
              </div>
              <EditIcon size={13} />
            </Link>
          ) : null}
        </div>
      </aside>
    </>
  );
}
