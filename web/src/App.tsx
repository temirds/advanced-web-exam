import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect } from 'react';
import { Link, Navigate, NavLink, Route, Routes } from 'react-router-dom';
import type { User } from './api';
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
    const source = new EventSource('/api/events');
    const refresh = () => {
      for (const key of ['me', 'requests', 'request', 'comments', 'stats']) {
        void client.invalidateQueries({ queryKey: [key] });
      }
    };
    let dropped = false;
    source.onmessage = refresh;
    source.onerror = () => {
      dropped = true;
      // An expired session closes the stream for good; asking "me" again leads to the sign-in page.
      void client.invalidateQueries({ queryKey: ['me'] });
    };
    source.onopen = () => {
      if (dropped) refresh();
      dropped = false;
    };
    return () => source.close();
  }, [client]);
}

function Shell({ user }: { user: User }) {
  const signOut = useSignOut();
  useLiveUpdates();
  return (
    <UserContext.Provider value={user}>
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
      <main>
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
