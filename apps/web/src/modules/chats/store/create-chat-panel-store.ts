import { create, type StoreApi, type UseBoundStore } from 'zustand';

import { readPreference, writePreference } from '../../../shared/lib/persisted-preference';
import { clampChatPanelWidth, parseChatPanelWidth } from './chat-panel-width';

export type ChatPanelTab = 'model' | 'context';

export interface ChatPanelState {
  close: () => void;
  commitWidth: () => void;
  isOpen: boolean;
  open: (tab: ChatPanelTab) => void;
  setTab: (tab: ChatPanelTab) => void;
  setWidth: (width: number) => void;
  tab: ChatPanelTab;
  width: number;
}

export interface ChatPanelStoreOptions {
  startsOpen: boolean;
  storage: Storage | null;
}

export function createChatPanelStore({
  startsOpen,
  storage,
}: ChatPanelStoreOptions): UseBoundStore<StoreApi<ChatPanelState>> {
  return create<ChatPanelState>((set, get) => ({
    close: () => {
      set({ isOpen: false });
    },
    commitWidth: () => {
      writePreference('immersion.chat-panel-width', String(get().width), storage);
    },
    isOpen: startsOpen,
    open: (tab) => {
      set({ isOpen: true, tab });
    },
    setTab: (tab) => {
      set({ tab });
    },
    setWidth: (width) => {
      set({ width: clampChatPanelWidth(width) });
    },
    tab: 'model',
    width: parseChatPanelWidth(readPreference('immersion.chat-panel-width', storage)),
  }));
}
