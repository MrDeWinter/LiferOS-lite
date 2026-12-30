import { useSyncExternalStore } from 'react';
import type { ChatAgent } from './agents';
import { openWing } from '../settings';

/** The chat that pops open from anywhere: whether it's open, and with whom. */

export type ChatTarget = { kind: 'person'; personId: string } | { kind: 'agent'; agent: ChatAgent };

interface PanelState {
  open: boolean;
  target: ChatTarget | null;
}

let state: PanelState = { open: false, target: null };
const listeners = new Set<() => void>();
const set = (next: PanelState) => {
  state = next;
  listeners.forEach((l) => l());
};

/** Opens the chat (at a conversation, when given). */
export const openChat = (target?: ChatTarget) => set({ open: true, target: target ?? state.target });
export const closeChat = () => set({ ...state, open: false });
export const toggleChat = () => set({ ...state, open: !state.open });
export const chatWith = (target: ChatTarget | null) => set({ ...state, target });

/**
 * Opens a page of The Company (Paperclip keeps its pages in the address bar, /ACQA/agents/…): the address is set
 * first, so the board opens on it, and a board already open follows it (its router listens for popstate).
 */
export function openCompanyPage(path: string) {
  if (`${window.location.pathname}${window.location.search}` !== path) window.history.pushState(null, '', path);
  openWing('company');
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useChatPanel(): PanelState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}
