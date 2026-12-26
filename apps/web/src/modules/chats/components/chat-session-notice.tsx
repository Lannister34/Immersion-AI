import { Topbar } from '../../../shared/ui/topbar';

export interface ChatSessionNoticeProps {
  crumb: string;
  text: string;
  title: string;
}

export function ChatSessionNotice({ crumb, text, title }: ChatSessionNoticeProps) {
  return (
    <main className="main">
      <Topbar
        crumbs={[
          { label: 'Чаты', to: '/chat' },
          { label: crumb, strong: true },
        ]}
      />
      <div className="empty empty--screen">
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
    </main>
  );
}
