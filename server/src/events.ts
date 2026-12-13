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

export function createHub() {
  const clients = new Set<{ user: User; send: (data: string) => void; end: () => void }>();
  const router = Router();

  router.get('/', (req, res) => {
    const user = currentUser(req);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('retry: 3000\n\n');
    const client = { user, send: (data: string) => res.write(data), end: () => res.end() };
    clients.add(client);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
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
      for (const client of clients) if (canSee(client.user, event)) client.send(data);
    },
    close() {
      for (const client of clients) client.end();
    },
  };
}

export type Hub = ReturnType<typeof createHub>;
