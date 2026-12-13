import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api, type User } from '../api';
import { Field, Problem } from '../ui';

export default function Login() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const client = useQueryClient();
  const submit = useMutation({
    mutationFn: (body: object) => api<User>(`/auth/${mode}`, { method: 'POST', body }),
    onSuccess: (user) => client.setQueryData(['me'], user),
  });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit.mutate(Object.fromEntries(new FormData(event.currentTarget)));
  };
  const registering = mode === 'register';

  return (
    <>
      <h1>City Requests</h1>
      <p>Report a broken street light, a pothole or uncollected waste, and follow it until it is fixed.</p>
      <h2>{registering ? 'Create an account' : 'Sign in'}</h2>
      <form className="stack" onSubmit={onSubmit}>
        {registering && (
          <Field label="Your name" name="name" error={submit.error}>
            <input id="name" name="name" autoComplete="name" required minLength={2} maxLength={80} />
          </Field>
        )}
        <Field label="Email" name="email" error={submit.error}>
          <input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password" name="password" error={submit.error}>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={8}
            maxLength={72}
            autoComplete={registering ? 'new-password' : 'current-password'}
          />
        </Field>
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
