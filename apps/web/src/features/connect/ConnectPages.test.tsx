import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthorizePage } from './AuthorizePage';
import { ConnectChatgptPage } from './ConnectChatgptPage';
import { ConnectClaudePage } from './ConnectClaudePage';
import { ConnectPage } from './ConnectPage';

const auth = vi.hoisted(() => ({
  mode: 'cloud' as 'cloud' | 'device',
  state: { status: 'authenticated', user: { email: 'a@b.test' } },
  authedGet: vi.fn(),
  authedSend: vi.fn(),
}));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

const MCP = 'https://pennypeak.mijakforge.com/api/v1/mcp';
const grants = {
  mcpUrl: MCP,
  grants: [
    {
      id: 'g1',
      clientName: 'Claude',
      createdAt: '2026-12-10T10:00:00Z',
      lastUsedAt: null,
      scope: 'write',
    },
  ],
};
const trashed = {
  items: [
    {
      id: 't1',
      kind: 'expense',
      label: 'Lunch',
      deletedBy: 'Claude',
      deletedAt: '2026-12-16T09:00:00Z',
    },
  ],
};
const query =
  '?client_id=c1&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb&code_challenge=x&code_challenge_method=S256&state=s1';

beforeEach(() => {
  auth.mode = 'cloud';
  auth.authedGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/oauth/authorize-info')) return { clientName: 'Claude' };
    if (path === '/oauth/trash') return trashed;
    return grants;
  });
  auth.authedSend.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ConnectPage', () => {
  it('lists connected apps and disconnects one', async () => {
    render(
      <MemoryRouter>
        <ConnectPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Claude')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Connect ChatGPT' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect Claude' }));
    await waitFor(() => expect(auth.authedSend).toHaveBeenCalledWith('DELETE', '/oauth/grants/g1'));
  });

  it('is unavailable when data lives only on the device', () => {
    auth.mode = 'device';
    render(
      <MemoryRouter>
        <ConnectPage />
      </MemoryRouter>,
    );
    expect(screen.getByText(/stored only on this device/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Connect Claude' })).toBeNull();
  });
});

describe('ConnectClaudePage', () => {
  it('opens Claude with the name and address filled in', async () => {
    render(
      <MemoryRouter>
        <ConnectClaudePage />
      </MemoryRouter>,
    );
    const open = await screen.findByRole('link', { name: 'Open Claude' });
    expect(open.getAttribute('href')).toContain('connectorName=PennyPeak');
    expect(open.getAttribute('href')).toContain(encodeURIComponent(MCP));
  });
});

describe('ConnectChatgptPage', () => {
  it('shows the name and the address to copy', async () => {
    render(
      <MemoryRouter>
        <ConnectChatgptPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText(MCP)).toBeTruthy();
    expect(screen.getByText('PennyPeak')).toBeTruthy();
    expect(screen.getByText(/needs Developer mode/)).toBeTruthy();
  });
});

describe('AuthorizePage', () => {
  const renderPage = (search = query) =>
    render(
      <MemoryRouter initialEntries={[`/connect/authorize${search}`]}>
        <AuthorizePage />
      </MemoryRouter>,
    );

  it('shows the app name and signed-in account, and Allow sends the request on', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    auth.authedSend.mockResolvedValue({ redirectTo: 'https://claude.ai/cb?code=abc&state=s1' });
    renderPage();
    expect(await screen.findByText('Claude wants to connect to PennyPeak')).toBeTruthy();
    expect(screen.getByText('Signed in as a@b.test')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Allow read-only access' }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith('POST', '/oauth/authorize', {
        clientId: 'c1',
        redirectUri: 'https://claude.ai/cb',
        codeChallenge: 'x',
        codeChallengeMethod: 'S256',
        state: 's1',
        scope: 'read',
      }),
    );
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://claude.ai/cb?code=abc&state=s1'),
    );
    vi.unstubAllGlobals();
  });

  it('lets the person pick another level, and sends it', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    auth.authedSend.mockResolvedValue({ redirectTo: 'https://claude.ai/cb?code=abc' });
    renderPage();
    await screen.findByText('Claude wants to connect to PennyPeak');
    expect((screen.getByRole('radio', { name: /Read only/ }) as HTMLInputElement).checked).toBe(
      true,
    );
    await userEvent.click(screen.getByRole('radio', { name: /Full access/ }));
    expect(screen.getByText(/Deleted items stay in Trash for 30 days/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Allow full access' }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith(
        'POST',
        '/oauth/authorize',
        expect.objectContaining({ scope: 'full' }),
      ),
    );
    vi.unstubAllGlobals();
  });

  it('Cancel goes back to the app with access_denied', async () => {
    renderPage();
    const cancel = await screen.findByRole('link', { name: 'Cancel' });
    expect(cancel.getAttribute('href')).toBe('https://claude.ai/cb?error=access_denied&state=s1');
  });

  it('refuses an incomplete request and an app the server does not know', async () => {
    renderPage('?client_id=c1');
    expect(await screen.findByRole('alert')).toBeTruthy();
    cleanup();
    auth.authedGet.mockRejectedValue(new Error('bad'));
    renderPage();
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
