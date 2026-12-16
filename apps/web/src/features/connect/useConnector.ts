import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';

export interface ConnectedApp {
  id: string;
  clientName: string;
  createdAt: string;
  lastUsedAt: string | null;
}

interface GrantsResponse {
  mcpUrl: string;
  grants: ConnectedApp[];
}

/** The connected apps and the address to give a chat app. */
export function useConnector() {
  const { authedGet, authedSend } = useAuth();
  const [data, setData] = useState<GrantsResponse | null>(null);
  const [failed, setFailed] = useState(false);

  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let active = true;
    authedGet<GrantsResponse>('/oauth/grants')
      .then((result) => {
        if (!active) return;
        setData(result);
        setFailed(false);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [authedGet, reloads]);

  const load = useCallback(async () => setReloads((n) => n + 1), []);

  const disconnect = useCallback(
    async (id: string) => {
      await authedSend<null>('DELETE', `/oauth/grants/${encodeURIComponent(id)}`);
      await load();
    },
    [authedSend, load],
  );

  return { data, failed, disconnect, reload: load };
}
