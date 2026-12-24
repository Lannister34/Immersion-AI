import { NARROW_VIEWPORT_QUERY } from '../../../shared/lib/media-queries';
import { browserStorage } from '../../../shared/lib/persisted-preference';
import { createChatPanelStore } from './create-chat-panel-store';

export const useChatPanelStore = createChatPanelStore({
  startsOpen: !window.matchMedia(NARROW_VIEWPORT_QUERY).matches,
  storage: browserStorage(),
});
