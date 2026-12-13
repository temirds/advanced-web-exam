import { Router } from 'express';
import { currentUser, type User } from './auth.js';

export interface RequestEvent {
  type: 'created' | 'updated' | 'commented';
  requestId: number;
  authorId: number;
}

/** Same rule as reading a request: citizens only hear about their own. */
export function canSee(user: User, event: { authorId: number }): boolean {
  return user.role !== 'citizen' || user.id === event.authorId;
}

type Client = { current: () => Promise<User | null>; send: (data: string) => void; end: () => void };

/** `current` re-reads the session, so a stream stops when it expires, is signed out or the role changes. */
export function createHub(current: (tokenHash: string) => Promise<User | null>) {
  const clients = new Set<Client>();
  const router = Router();

  router.get('/', (req, res) => {
    currentUser(req);
    const { tokenHash } = req.session!;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('retry: 3000\n\n');
    const client = { current: () => current(tokenHash), send: (data: string) => res.write(data), end: () => res.end() };
    clients.add(client);
    const ping = setInterval(async () => {
      if (await client.current().catch(() => null)) res.write(': ping\n\n');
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
