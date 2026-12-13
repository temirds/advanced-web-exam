import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, type User } from './api';
import { signedOut } from './auth';

const WARNING_SECONDS = 20;
export const IDLE_NOTICE = 'signedOutIdle';

/**
 * Reports that the person is using the page, warns shortly before the idle limit and leaves the page when the
 * server has ended the session. The server decides; this only keeps the screen in step with it.
 */
export function IdleGuard({ user }: { user: User }) {
  const client = useQueryClient();
  const [left, setLeft] = useState<number>();
  const stay = useRef(() => {});

  useEffect(() => {
    // Refresh often enough that steady use never reaches the limit.
    const every = Math.min(10_000, (user.idleSeconds * 1000) / 4);
    let deadline = Date.now() + user.expiresIn * 1000;
    let sent = Date.now();
    let checking = false;

    const end = () => {
      sessionStorage.setItem(IDLE_NOTICE, '1');
      signedOut(client);
    };
    const report = async () => {
      sent = Date.now();
      try {
        await api('/auth/activity', { method: 'POST' });
        deadline = sent + user.idleSeconds * 1000;
        setLeft(undefined);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) end();
      }
    };
    const onActivity = () => {
      const warning = deadline - Date.now() <= WARNING_SECONDS * 1000;
      if (Date.now() - sent >= (warning ? 1000 : every)) void report();
    };
    stay.current = () => void report();

    const timer = setInterval(async () => {
      const seconds = Math.ceil((deadline - Date.now()) / 1000);
      if (seconds > WARNING_SECONDS) return setLeft(undefined);
      setLeft(Math.max(0, seconds));
      if (checking || (seconds > 0 && seconds % 5 !== 0)) return;
      // Another tab may have extended the session, so ask before warning further or leaving.
      checking = true;
      try {
        const me = await api<User>('/auth/me');
        deadline = Date.now() + me.expiresIn * 1000;
      } catch (error) {
        // Once time is up, an unreachable server must not leave personal data on an unattended screen.
        if ((error instanceof ApiError && error.status === 401) || Date.now() >= deadline) end();
      }
      checking = false;
    }, 1000);

    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];
    events.forEach((name) => window.addEventListener(name, onActivity, { passive: true }));
    return () => {
      clearInterval(timer);
      events.forEach((name) => window.removeEventListener(name, onActivity));
    };
  }, [client, user.idleSeconds, user.expiresIn]);

  if (left === undefined) return null;
  return (
    <div className="idle" role="alertdialog" aria-label="Session about to end">
      <span>You will be signed out in {left} seconds because nothing is happening.</span>
      <button type="button" onClick={() => stay.current()}>
        Stay signed in
      </button>
    </div>
  );
}
