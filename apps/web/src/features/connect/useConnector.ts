import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import type { ConnectorLevel } from './levels';

export interface ConnectedApp {
  id: string;
  clientName: string;
  createdAt: string;
  lastUsedAt: string | null;
  scope: ConnectorLevel;
}

export interface TrashItem {
  id: string;
  kind: 'expense' | 'income' | 'goal';
  label: string;
  deletedBy: string;
  deletedAt: string;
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
  const [trash, setTrash] = useState<TrashItem[]>([]);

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
    authedGet<{ items: TrashItem[] }>('/oauth/trash')
      .then((result) => active && setTrash(result.items))
      .catch(() => undefined);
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

  const restore = useCallback(
    async (id: string) => {
      await authedSend<unknown>('POST', `/oauth/trash/${encodeURIComponent(id)}/restore`, {});
      await load();
    },
    [authedSend, load],
  );

  return { data, failed, trash, disconnect, restore, reload: load };
}
