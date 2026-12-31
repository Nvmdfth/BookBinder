/**
 * Backups on the Admin page.
 *
 * Worth pinning: a restore needs its typed confirmation, a failing schedule is
 * never shown as fine, and a new access key is displayed once.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AccessKeys from '../components/AccessKeys';
import BackupCard from '../components/BackupCard';

beforeEach(() => {
  global.fetch = vi.fn((url, options = {}) => {
    if (url === '/api/admin/tokens' && (options.method || 'GET') === 'GET') {
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
    }
    if (url === '/api/admin/tokens' && options.method === 'POST') {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ id: 1, name: 'nightly backup', token: 'bb_secretvalue' }),
      });
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
  });
});

afterEach(() => vi.restoreAllMocks());

const FILES = ['03', '02', '01', '00'].map((d) => ({ name: `bookbinder-2026-12-${d}-030000.tar.gz`, size: 2048, at: `2026-12-${d === '00' ? '01' : d}T03:00:00Z` }));
const status = (over) => ({ schedule: 'daily', keep: 14, files: FILES, warning: null, ...over });
const say = vi.fn();
const showCard = (data) => {
  const other = fetch.getMockImplementation();
  fetch.mockImplementation((url, o = {}) => (url === '/api/admin/backups' && (o.method || 'GET') === 'GET'
    ? Promise.resolve({ ok: true, json: async () => data }) : other(url, o)));
  return render(<BackupCard say={say} />);
};
const posts = (part) => fetch.mock.calls.filter(([u, o]) => String(u).includes(part) && o?.method === 'POST');

describe('Scheduled backups', () => {
  it('says when the last one was, and keeps the older ones folded away', async () => {
    showCard(status());
    expect(await screen.findByText(/^Last backup: .*3/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Download the backup/ })).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 4' }));
    expect(screen.getAllByRole('link', { name: /Download the backup/ })).toHaveLength(4);
  });

  it('warns instead of reassuring when they are not working', async () => {
    showCard(status({ warning: 'The last backup did not work: disk full' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('disk full');
    expect(screen.queryByText(/Last backup:/)).not.toBeInTheDocument();
  });

  it('restores only after the word is typed', async () => {
    showCard(status());
    await userEvent.click((await screen.findAllByRole('button', { name: /Go back to the backup/ }))[0]);
    const go = screen.getByRole('button', { name: 'Replace everything' });
    expect(go).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/to confirm/), 'Replace');
    await userEvent.click(go);
    expect(await screen.findByText(/Everything is back/)).toBeInTheDocument();
    expect(posts('/restore').map(([u, o]) => [u, JSON.parse(o.body)])).toEqual([
      [`/api/admin/backups/${FILES[0].name}/restore`, { confirm: 'REPLACE_ALL_DATA' }],
    ]);
  });

  it('restores a file from this device', async () => {
    showCard(status({ files: [] }));
    await screen.findByText('No backups yet.');
    await userEvent.upload(screen.getByLabelText('Backup file'), new File(['x'], 'old.dump'));
    await userEvent.type(screen.getByLabelText(/to confirm/), 'replace');
    await userEvent.click(screen.getByRole('button', { name: 'Replace everything' }));
    await waitFor(() => expect(posts('/api/admin/restore')).toHaveLength(1));
    const { body } = posts('/api/admin/restore')[0][1];
    expect([body.get('file').name, body.get('confirm')]).toEqual(['old.dump', 'REPLACE_ALL_DATA']);
  });
});

describe('Token minting', () => {
  it('shows a new token once and not in the list afterwards', async () => {
    render(<AccessKeys />);

    await userEvent.type(screen.getByLabelText(/what is it for/i), 'nightly backup');
    await userEvent.click(screen.getByRole('button', { name: /make a key/i, hidden: true }));

    expect(await screen.findByText('bb_secretvalue')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /i have saved it/i, hidden: true }));

    await waitFor(() => expect(screen.queryByText('bb_secretvalue')).not.toBeInTheDocument());
  });
});

describe('Token revocation', () => {
  it('disables the revoke button while the request is in flight, so a double-click cannot 404 after success', async () => {
    let resolveDelete;
    global.fetch = vi.fn((url, options = {}) => {
      if (url === '/api/admin/tokens' && (options.method || 'GET') === 'GET') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([
            { id: 1, name: 'nightly backup', last_used_at: null, created_at: '2026-01-01' },
          ]),
        });
      }
      if (url === '/api/admin/tokens/1' && options.method === 'DELETE') {
        return new Promise((resolve) => { resolveDelete = resolve; });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    render(<AccessKeys />);

    const revokeButton = await screen.findByRole('button', { name: /cancel the key for nightly backup/i, hidden: true });
    await userEvent.click(revokeButton);

    // The first click's DELETE is still pending: the button must already be
    // disabled so a second click cannot fire a request against a token the
    // first request is in the middle of revoking.
    expect(revokeButton).toBeDisabled();

    resolveDelete({ ok: true, json: () => Promise.resolve({ message: 'API token revoked.' }) });
    await waitFor(() => expect(revokeButton).not.toBeDisabled());
  });

  it('surfaces an error and keeps the token listed when the API returns 404', async () => {
    // A 404 (per the documented DELETE contract) must not read as success:
    // the token stays in the list and the failure is shown, not swallowed.
    global.fetch = vi.fn((url, options = {}) => {
      if (url === '/api/admin/tokens' && (options.method || 'GET') === 'GET') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([
            { id: 1, name: 'nightly backup', last_used_at: null, created_at: '2026-01-01' },
          ]),
        });
      }
      if (url === '/api/admin/tokens/1' && options.method === 'DELETE') {
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'Not found' }) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    render(<AccessKeys />);

    const revokeButton = await screen.findByRole('button', { name: /cancel the key for nightly backup/i, hidden: true });
    await userEvent.click(revokeButton);

    expect(await screen.findByText(/could not cancel the key/i)).toBeInTheDocument();
    expect(screen.getByText('nightly backup')).toBeInTheDocument();
  });
});

describe('Copy token feedback (M10)', () => {
  it('reports a failed clipboard write instead of leaving it an unhandled rejection', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });

    render(<AccessKeys />);
    await userEvent.type(screen.getByLabelText(/what is it for/i), 'nightly backup');
    await userEvent.click(screen.getByRole('button', { name: /make a key/i, hidden: true }));
    await screen.findByText('bb_secretvalue');

    await userEvent.click(screen.getByRole('button', { name: /^copy$/i, hidden: true }));

    expect(await screen.findByText(/could not copy it/i)).toBeInTheDocument();
  });

  it('reports when the Clipboard API is unavailable (non-secure context)', async () => {
    Object.assign(navigator, { clipboard: undefined });

    render(<AccessKeys />);
    await userEvent.type(screen.getByLabelText(/what is it for/i), 'nightly backup');
    await userEvent.click(screen.getByRole('button', { name: /make a key/i, hidden: true }));
    await screen.findByText('bb_secretvalue');

    await userEvent.click(screen.getByRole('button', { name: /^copy$/i, hidden: true }));

    expect(await screen.findByText(/copying is not available here/i)).toBeInTheDocument();
  });
});

describe('API endpoint reference', () => {
  it('shows the pull endpoint with the bearer header an automation needs', async () => {
    render(<AccessKeys />);

    expect(await screen.findByText(/GET .*\/api\/admin\/backup/)).toBeInTheDocument();
    // Both examples carry it — pulling and pushing use the same credential.
    expect(screen.getAllByText(/Authorization: Bearer bb_/)).toHaveLength(2);
  });

  it('shows the push endpoint with both required multipart fields', async () => {
    render(<AccessKeys />);

    expect(await screen.findByText(/POST .*\/api\/admin\/restore/)).toBeInTheDocument();
    // Without the confirm field the endpoint 400s, so a reference that omits it
    // would send the reader straight into a failure.
    expect(screen.getByText(/confirm=REPLACE_ALL_DATA/)).toBeInTheDocument();
    expect(screen.getByText(/file=@/)).toBeInTheDocument();
  });

  it('uses the host the admin is actually on, so the examples are runnable as shown', async () => {
    render(<AccessKeys />);

    const pull = await screen.findByText(/GET .*\/api\/admin\/backup/);
    expect(pull.textContent).toContain(window.location.origin);
  });
});
