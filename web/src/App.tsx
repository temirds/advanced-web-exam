import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import type { User } from './api';
import { IdleGuard } from './IdleGuard';
import { UserContext, useSession, useSignOut } from './auth';
import Login from './pages/Login';
import NewRequest from './pages/NewRequest';
import RequestDetail from './pages/RequestDetail';
import RequestList from './pages/RequestList';
import { Problem } from './ui';

// Only staff and admins open this page, so it is loaded on demand.
const Admin = lazy(() => import('./pages/Admin'));

/** Refetches data when the server says something changed, and after the stream reconnects. */
function useLiveUpdates() {
  const client = useQueryClient();
  useEffect(() => {
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let dropped = false;
    const refresh = () => {
      for (const key of ['me', 'requests', 'request', 'comments', 'stats']) {
        void client.invalidateQueries({ queryKey: [key] });
      }
    };
    const connect = () => {
      source = new EventSource('/api/events');
      source.onmessage = refresh;
      source.onopen = () => {
        if (dropped) refresh();
        dropped = false;
      };
      source.onerror = () => {
        dropped = true;
        // Asking "me" again leads to the sign-in page if the session expired.
        void client.invalidateQueries({ queryKey: ['me'] });
        // After an HTTP error (a proxy answering 502) the browser gives up, so start a new stream.
        if (source.readyState === EventSource.CLOSED) {
          clearTimeout(retry);
          retry = setTimeout(connect, 5000);
        }
      };
    };
    connect();
    return () => {
      clearTimeout(retry);
      source.close();
    };
  }, [client]);
}

/** Names the browser tab and moves focus to the new page, as a full page load would. */
function usePageChange() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    const name = pathname === '/new' ? 'Report a problem' : pathname === '/admin' ? 'Summary' : 'Requests';
    document.title = `${pathname.startsWith('/requests/') ? 'Request' : name} - City Requests`;
    if (!first.current) document.getElementById('content')?.focus();
    first.current = false;
  }, [pathname]);
}

function Shell({ user }: { user: User }) {
  const signOut = useSignOut();
  useLiveUpdates();
  usePageChange();
  return (
    <UserContext.Provider value={user}>
      <IdleGuard user={user} />
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header>
        <Link to="/" className="brand">
          City Requests
        </Link>
        <nav aria-label="Main">
          <NavLink to="/" end>
            Requests
          </NavLink>
          {user.role === 'citizen' && <NavLink to="/new">Report a problem</NavLink>}
          {user.role !== 'citizen' && <NavLink to="/admin">{user.role === 'admin' ? 'Manage' : 'Summary'}</NavLink>}
        </nav>
        <span>
          {user.name}, {user.role}
        </span>
        <button type="button" className="secondary" onClick={() => void signOut()}>
          Sign out
        </button>
      </header>
      <main id="content" tabIndex={-1}>
        <Suspense fallback={<p>Loading…</p>}>
          <Routes>
            <Route path="/" element={<RequestList />} />
            <Route path="/new" element={<NewRequest />} />
            <Route path="/requests/:id" element={<RequestDetail />} />
            {user.role !== 'citizen' && <Route path="/admin" element={<Admin />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>
    </UserContext.Provider>
  );
}

export default function App() {
  const session = useSession();
  if (session.isPending) return <main>Loading…</main>;
  if (session.isError && session.data === undefined) {
    return (
      <main>
        <Problem error={session.error} retry={() => void session.refetch()} />
      </main>
    );
  }
  return session.data ? (
    <Shell user={session.data} />
  ) : (
    <main>
      <Login />
    </main>
  );
}
