import type { SupabaseClient } from '@supabase/supabase-js';
import type { RoomConnector, RoomMessage } from './pageRoom';

/**
 * Online, a page's room is a private Realtime channel named after the page: only people who may change the page can
 * join it or speak in it (the rules are in supabase/migrations/…_liferos_page_rooms.sql). Until that migration has
 * been run, joining is refused and the page is edited as before, its changes reaching the others as they are saved.
 */
export const supabaseRoom =
  (client: SupabaseClient, pageId: string): RoomConnector =>
  (handlers) => {
    const channel = client.channel(`page:${pageId}`, { config: { private: true, broadcast: { self: false, ack: false } } });
    channel.on('broadcast', { event: 'room' }, ({ payload }) => handlers.message(payload as RoomMessage));
    let everUp = false;
    channel.subscribe((status, error) => {
      if (status === 'SUBSCRIBED') {
        everUp = true;
        handlers.up();
      } else if (!everUp && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED')) {
        handlers.failed(error?.message ?? status);
      }
    });
    return {
      send: (message) => void channel.send({ type: 'broadcast', event: 'room', payload: message }),
      close: () => void client.removeChannel(channel),
    };
  };

/** Windows of this browser meeting through a BroadcastChannel: for tests, and for trying live editing without an online account. */
export const localRoom =
  (pageId: string): RoomConnector =>
  (handlers) => {
    const channel = new BroadcastChannel(`liferos-page-room:${pageId}`);
    channel.onmessage = (event) => handlers.message(event.data as RoomMessage);
    setTimeout(() => handlers.up(), 0);
    return { send: (message) => channel.postMessage(message), close: () => channel.close() };
  };

/** Live editing on this computer's own profiles is off unless someone turns it on (the test and the curious do). */
export const localRoomsOn = (): boolean => {
  try {
    return localStorage.getItem('liferos.collab.local') === '1';
  } catch {
    return false;
  }
};

/** Any private room by its topic (a world's chapter or card: world:<world>:<what>), under the same rules' door. */
export const topicRoom =
  (client: SupabaseClient, topic: string): RoomConnector =>
  (handlers) => {
    const channel = client.channel(topic, { config: { private: true, broadcast: { self: false, ack: false } } });
    channel.on('broadcast', { event: 'room' }, ({ payload }) => handlers.message(payload as RoomMessage));
    let everUp = false;
    channel.subscribe((status, error) => {
      if (status === 'SUBSCRIBED') {
        everUp = true;
        handlers.up();
      } else if (!everUp && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED')) {
        handlers.failed(error?.message ?? status);
      }
    });
    return {
      send: (message) => void channel.send({ type: 'broadcast', event: 'room', payload: message }),
      close: () => void client.removeChannel(channel),
    };
  };
