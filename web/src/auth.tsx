import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import { api, ApiError, type User } from './api';

export const UserContext = createContext<User | null>(null);

export function useUser(): User {
  const user = useContext(UserContext);
  if (!user) throw new Error('useUser must be used inside a signed-in page');
  return user;
}

export function useSession() {
  const client = useQueryClient();
  return useQuery({
    queryKey: ['me'],
    queryFn: () =>
      api<User>('/auth/me').catch((error) => {
        if (error instanceof ApiError && error.status === 401) {
          // Cached lists belong to whoever was signed in before.
          client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
          return null;
        }
        throw error;
      }),
  });
}

/** Shows the sign-in page and forgets the previous user's data. client.clear() would not re-render anything. */
export function signedOut(client: QueryClient) {
  client.setQueryData(['me'], null);
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
}

export function useSignOut() {
  const client = useQueryClient();
  return async () => {
    await api('/auth/logout', { method: 'POST' });
    signedOut(client);
  };
}
