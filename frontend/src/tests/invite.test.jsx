/** Opening an invite, signed out and signed in. */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';

let me;
let invite;
const sent = (url) => fetch.mock.calls.filter(([u]) => u === url).map(([, o]) => JSON.parse(o.body));

beforeEach(() => {
  me = null;
  invite = { invitedBy: 'ann@home.com', shelfName: 'Hall', permission: 'view', canJoin: true };
  window.history.replaceState(null, '', '/invite#code123');
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const reply = (body, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => body });
    if (url === '/api/auth/me') return me ? reply(me) : reply({}, false);
    if (url === '/api/invites/look') return invite ? reply(invite) : reply({ error: 'This invite has been used.' }, false);
    if (url === '/api/invites/join') return reply({ user: { id: 2, email: 'b@home.com', role: 'user' }, bookshelfId: 3 });
    if (url === '/api/auth/login') { me = { id: 2, email: 'b@home.com', role: 'user' }; return reply({ user: me }); }
    if (url === '/api/bookshelves/3') return reply({ id: 3, name: 'Hall', isOwner: false, ownerEmail: 'ann@home.com', accessRole: 'view', books: [] });
    return reply([]);
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe('an invite link', () => {
  it('makes an account and lands on the shelf', async () => {
    render(<App />);
    expect(await screen.findByText(/ann@home.com is sharing this shelf/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Your email'), 'b@home.com');
    await userEvent.type(screen.getByLabelText('Choose a password'), 'long enough pass');
    await userEvent.click(screen.getByRole('button', { name: 'Create my account' }));
    expect(await screen.findByRole('heading', { name: 'Hall', level: 1 })).toBeInTheDocument();
    expect(sent('/api/invites/join')).toEqual([{ token: 'code123', email: 'b@home.com', password: 'long enough pass' }]);
  });

  it('comes back to the invite after signing in with an existing account', async () => {
    render(<App />);
    await userEvent.click(await screen.findByText('I already have an account'));
    await userEvent.type(await screen.findByLabelText('Email'), 'b@home.com');
    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(await screen.findByRole('button', { name: 'Add it to my library' })).toBeInTheDocument();
  });

  it('says why a dead link does not work', async () => {
    invite = null;
    render(<App />);
    expect(await screen.findByText('This invite has been used.')).toBeInTheDocument();
  });
});
