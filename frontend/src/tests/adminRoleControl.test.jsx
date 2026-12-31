/**
 * Promoting and demoting administrators.
 *
 * The control existed and worked, but was a 14px shield icon whose only text
 * was a title tooltip — so an admin looking for "how do I make someone an
 * admin" reasonably concluded the feature was missing. A destructive,
 * privilege-granting action should say what it does without being hovered.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const mockAuth = vi.hoisted(() => ({ current: {} }));

vi.mock('../context/AuthProvider', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => mockAuth.current,
}));

import AdminConsole from '../pages/AdminConsole';

const USERS = [
  { id: 1, email: 'admin@library.com', role: 'admin', is_disabled: false, created_at: '2026-01-01', shelf_count: 0, book_count: 0 },
  { id: 3, email: 'plain@library.com', role: 'user', is_disabled: false, created_at: '2026-01-02', shelf_count: 1, book_count: 4 },
  // A second administrator: the signed-in admin gets no control on their own
  // row, so demotion can only be exercised against somebody else.
  { id: 4, email: 'other-admin@library.com', role: 'admin', is_disabled: false, created_at: '2026-01-03', shelf_count: 0, book_count: 0 },
];

beforeEach(() => {
  mockAuth.current = {
    user: { id: 1, email: 'admin@library.com', role: 'admin' },
    isAdmin: true,
    impersonateUser: vi.fn(),
  };

  global.fetch = vi.fn((url, options = {}) => {
    const u = String(url);
    if (u === '/api/settings' && (options.method || 'GET') === 'GET') {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ allow_open_registration: 'false' }) });
    }
    if (u.includes('/orphans')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ count: 0, orphans: [] }) });
    }
    if (u.includes('/api/admin/tokens')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
    }
    if (u.includes('/users') && (options.method || 'GET') === 'GET') {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(USERS) });
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
  });
});

afterEach(() => vi.restoreAllMocks());

const renderConsole = () =>
  render(
    <MemoryRouter>
      <AdminConsole />
    </MemoryRouter>
  );

const manage = async (email) => userEvent.click(await screen.findByRole('button', { name: `Manage ${email}` }));
const calls = (part, method) => fetch.mock.calls.filter(([u, o]) => String(u).includes(part) && (o?.method || 'GET') === method);

describe('Changing a role', () => {
  // getByText matches rendered text only: this control once went unnoticed
  // because its words were in a tooltip.
  it('says in words what it does, for either kind of account', async () => {
    renderConsole();
    await manage('plain@library.com');
    expect(screen.getByText('Make admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await manage('other-admin@library.com');
    expect(screen.getByText('Remove admin')).toBeInTheDocument();
  });

  it('asks first, then saves the new role', async () => {
    renderConsole();
    await manage('plain@library.com');
    await userEvent.click(screen.getByText('Make admin'));
    expect(calls('/role', 'PUT')).toHaveLength(0);
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Make admin' }));
    await waitFor(() => expect(calls('/users/3/role', 'PUT')).toHaveLength(1));
    expect(JSON.parse(calls('/role', 'PUT')[0][1].body)).toEqual({ role: 'admin' });
    expect(await screen.findByText('plain@library.com is now an admin.')).toBeInTheDocument();
  });

  it('does nothing when the answer is no', async () => {
    renderConsole();
    await manage('plain@library.com');
    await userEvent.click(screen.getByText('Make admin'));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(calls('/role', 'PUT')).toHaveLength(0);
  });

  it('offers nothing on your own account', async () => {
    renderConsole();
    await screen.findByRole('button', { name: 'Manage plain@library.com' });
    expect(screen.queryByRole('button', { name: 'Manage admin@library.com' })).not.toBeInTheDocument();
  });
});

describe('Letting people in', () => {
  it('makes an invite link with the code after the #, where servers do not log it', async () => {
    renderConsole();
    const real = fetch.getMockImplementation();
    fetch.mockImplementation((u, o = {}) => (u === '/api/invites' && o.method === 'POST'
      ? Promise.resolve({ ok: true, json: async () => ({ token: 'abc', expires_at: '2027-01-07T00:00:00Z' }) }) : real(u, o)));
    await userEvent.click(await screen.findByRole('button', { name: 'Invite someone' }));
    expect(await screen.findByLabelText('Send them this link')).toHaveValue(`${window.location.origin}/invite#abc`);
  });

  it('hands out a reset link instead of choosing their password', async () => {
    renderConsole();
    const real = fetch.getMockImplementation();
    fetch.mockImplementation((u, o = {}) => (String(u).endsWith('/reset-link')
      ? Promise.resolve({ ok: true, json: async () => ({ token: 'xyz' }) }) : real(u, o)));
    await manage('plain@library.com');
    await userEvent.click(screen.getByText('Make a password reset link'));
    expect(await screen.findByLabelText('Send this to plain@library.com')).toHaveValue(`${window.location.origin}/reset#xyz`);
  });
});
