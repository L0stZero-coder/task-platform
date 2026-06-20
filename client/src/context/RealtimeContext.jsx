import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { API_URL } from '../api.js';
import { useAuth } from './AuthContext.jsx';

const RealtimeContext = createContext(null);
const initialState = {
  connected: false,
  taskRevision: 0,
  notificationRevision: 0,
  scheduleRevision: 0,
  lastTaskEvent: null,
};

function parseEvent(block) {
  let type = 'message';
  const data = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) type = line.slice(6).trim();
    if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  if (!data.length) return null;
  try {
    return { type, data: JSON.parse(data.join('\n')) };
  } catch {
    return null;
  }
}

export function RealtimeProvider({ children }) {
  const { user } = useAuth();
  const [state, setState] = useState(initialState);

  useEffect(() => {
    if (!user) {
      setState(initialState);
      return undefined;
    }

    let active = true;
    let controller;
    let retryTimer;

    function receive(event) {
      if (!event || (event.data.userId && Number(event.data.userId) !== Number(user.id))) return;
      setState((current) => {
        if (event.type === 'tasks.changed') {
          return {
            ...current,
            taskRevision: current.taskRevision + 1,
            notificationRevision: current.notificationRevision + 1,
            lastTaskEvent: event.data,
          };
        }
        if (event.type === 'notifications.changed') {
          return { ...current, notificationRevision: current.notificationRevision + 1 };
        }
        if (event.type === 'schedules.changed') {
          return { ...current, scheduleRevision: current.scheduleRevision + 1 };
        }
        return current;
      });
    }

    async function connect() {
      controller = new AbortController();
      try {
        const token = localStorage.getItem('wye_token');
        if (!token) return;
        const response = await fetch(`${API_URL}/events`, {
          headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok || !response.body) throw new Error(`Live updates unavailable (${response.status}).`);
        if (active) setState((current) => ({ ...current, connected: true }));

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (active) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replaceAll('\r\n', '\n');
          let boundary = buffer.indexOf('\n\n');
          while (boundary >= 0) {
            receive(parseEvent(buffer.slice(0, boundary)));
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf('\n\n');
          }
        }
      } catch (error) {
        if (active && error.name !== 'AbortError') console.warn(error.message);
      } finally {
        if (active) {
          setState((current) => ({ ...current, connected: false }));
          retryTimer = setTimeout(connect, 2_000);
        }
      }
    }

    connect();
    return () => {
      active = false;
      clearTimeout(retryTimer);
      controller?.abort();
    };
  }, [user]);

  const value = useMemo(() => state, [state]);
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime() {
  return useContext(RealtimeContext);
}
