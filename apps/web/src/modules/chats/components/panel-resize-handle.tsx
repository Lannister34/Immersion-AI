import { usePointerResize } from '../../../shared/hooks/use-pointer-resize';
import { useChatPanelStore } from '../store/chat-panel-store';

export function PanelResizeHandle() {
  const setWidth = useChatPanelStore((state) => state.setWidth);
  const commitWidth = useChatPanelStore((state) => state.commitWidth);
  const startResize = usePointerResize({
    onEnd: commitWidth,
    onMove: (clientX) => setWidth(window.innerWidth - clientX),
  });

  return (
    <span aria-hidden="true" className="rp__resize" onPointerDown={startResize} title="Потянуть, чтобы изменить ширину">
      <span />
      <span />
    </span>
  );
}
