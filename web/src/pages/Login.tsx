import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type User } from '../api';
import { IDLE_NOTICE } from '../IdleGuard';
import { passwordChecks } from '../password';
import { Field, Problem } from '../ui';

export default function Login() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [shown, setShown] = useState(false);
  const client = useQueryClient();
  const [idle] = useState(() => sessionStorage.getItem(IDLE_NOTICE) !== null);
  useEffect(() => sessionStorage.removeItem(IDLE_NOTICE), []);
  const submit = useMutation({
    mutationFn: (body: object) => api<User>(`/auth/${mode}`, { method: 'POST', body }),
    onSuccess: (user) => client.setQueryData(['me'], user),
  });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (registering && password !== repeat) return;
    submit.mutate(Object.fromEntries(new FormData(event.currentTarget)));
  };
  const registering = mode === 'register';

  return (
    <>
      <h1>City Requests</h1>
      {idle && (
        <p className="problem" role="status">
          You were signed out after a period of inactivity. Please sign in again.
        </p>
      )}
      <p>Report a broken street light, a pothole or uncollected waste, and follow it until it is fixed.</p>
      <h2>{registering ? 'Create an account' : 'Sign in'}</h2>
      <form className="stack" onSubmit={onSubmit}>
        {registering && (
          <Field label="Your name" name="name" error={submit.error}>
            <input id="name" name="name" autoComplete="name" required minLength={2} maxLength={80} />
          </Field>
        )}
        <Field label="Email" name="email" error={submit.error}>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="Password" name="password" error={submit.error}>
          <input
            id="password"
            name="password"
            type={shown ? 'text' : 'password'}
            required
            autoComplete={registering ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {registering && (
          <>
            <ul className="rules" aria-label="Password rules">
              {passwordChecks(password, email).map((rule) => (
                <li key={rule.label} className={rule.ok ? 'met' : ''}>
                  {rule.label}
                  <span className="visually-hidden">{rule.ok ? ': done' : ': not yet'}</span>
                </li>
              ))}
            </ul>
            <div>
              <label htmlFor="repeat">Repeat password</label>
              <input
                id="repeat"
                type={shown ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
              />
              {repeat !== '' && repeat !== password && <p className="field-error">The passwords do not match.</p>}
            </div>
          </>
        )}
        <label className="check">
          <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
          Show password
        </label>
        <Problem error={submit.error} />
        <div className="actions">
          <button disabled={submit.isPending}>{registering ? 'Create account' : 'Sign in'}</button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              submit.reset();
              setMode(registering ? 'login' : 'register');
            }}
          >
            {registering ? 'I already have an account' : 'Create an account'}
          </button>
        </div>
      </form>
    </>
  );
}
