import { Router } from 'express';
import { currentUser, type User } from './auth.js';
import { HttpError } from './errors.js';

export interface RequestEvent {
  type: 'created' | 'updated' | 'commented';
  requestId: number;
  authorId: number;
}

/** Same rule as reading a request: citizens only hear about their own. */
export function canSee(user: User, event: { authorId: number }): boolean {
  return user.role !== 'citizen' || user.id === event.authorId;
}

type Client = { user: User; current: () => Promise<User | null>; send: (data: string) => void; end: () => void };

// Each stream holds memory and causes session queries, so their number is bounded.
export const STREAMS_PER_USER = 5;
const STREAMS_TOTAL = 500;

/** `current` re-reads the session, so a stream stops when it expires, is signed out or the role changes. */
export function createHub(current: (tokenHash: string) => Promise<User | null>) {
  const clients = new Set<Client>();
  const router = Router();

  router.get('/', (req, res) => {
    const user = currentUser(req);
    const { tokenHash } = req.session!;
    const mine = [...clients].filter((client) => client.user.id === user.id);
    if (mine.length >= STREAMS_PER_USER) {
      // Drop the oldest, typically a forgotten tab; it reconnects if it is still in use.
      mine[0]!.end();
      clients.delete(mine[0]!);
    } else if (clients.size >= STREAMS_TOTAL) {
      throw new HttpError(503, 'too_many_streams', 'Live updates are busy, try again later');
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    res.on('error', () => res.end());
    const write = (data: string) => {
      if (!res.writableEnded) res.write(data);
    };
    write('retry: 3000\n\n');
    const client = { user, current: () => current(tokenHash), send: write, end: () => void res.end() };
    clients.add(client);
    const ping = setInterval(async () => {
      if (await client.current().catch(() => null)) write(': ping\n\n');
      else res.end();
    }, 10_000);
    // Close after a while so the browser reconnects and the session is checked again.
    const expiry = setTimeout(() => res.end(), 10 * 60 * 1000);
    res.on('close', () => {
      clearInterval(ping);
      clearTimeout(expiry);
      clients.delete(client);
    });
  });

  return {
    router,
    publish(event: RequestEvent) {
      const data = `data: ${JSON.stringify({ type: event.type, requestId: event.requestId })}\n\n`;
      for (const client of clients) {
        // Skip streams that could not see this anyway before spending a query on them.
        if (!canSee(client.user, event)) continue;
        client
          .current()
          .then((user) => {
            if (!user) client.end();
            else if (canSee(user, event)) client.send(data);
          })
          .catch((error) => console.error('Live event not delivered:', error.message));
      }
    },
    close() {
      for (const client of clients) client.end();
    },
  };
}

export type Hub = ReturnType<typeof createHub>;
