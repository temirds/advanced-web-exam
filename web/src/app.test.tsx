// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { UserContext } from './auth';
import Login from './pages/Login';
import RequestList from './pages/RequestList';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const show = (page: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext.Provider
        value={{ id: 1, name: 'A', email: 'a@example.com', role: 'citizen', idleSeconds: 60, expiresIn: 60 }}
      >
        <MemoryRouter>{page}</MemoryRouter>
      </UserContext.Provider>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows the server message next to the field that failed', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      json(
        { error: { message: 'Some fields are invalid', details: [{ field: 'email', message: 'Invalid email' }] } },
        400,
      ),
    ),
  );
  show(<Login />);
  await userEvent.type(screen.getByLabelText('Email'), 'a@b.kz');
  await userEvent.type(screen.getByLabelText('Password'), 'long-password');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByText('Invalid email')).toBeTruthy();
});

it('invites a citizen with no requests to report the first one', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      json(url.startsWith('/api/requests') ? { items: [], total: 0, page: 1, pageSize: 20 } : []),
    ),
  );
  show(<RequestList />);
  expect(await screen.findByRole('link', { name: 'Report the first problem' })).toBeTruthy();
});

it('shows an error with a retry button when the list cannot be loaded', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('offline');
    }),
  );
  show(<RequestList />);
  expect(await screen.findByText(/Cannot reach the server/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});
