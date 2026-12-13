import { cloneElement, isValidElement, type ReactNode } from 'react';
import { ApiError, STATUS_LABEL, type Status } from './api';

export const StatusMark = ({ status }: { status: Status }) => (
  <span className={`status ${status}`}>{STATUS_LABEL[status]}</span>
);

export function Problem({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null;
  return (
    <div className="problem" role="alert">
      {error instanceof Error ? error.message : 'Something went wrong.'}{' '}
      {retry && (
        <button type="button" className="secondary" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

type Aria = { 'aria-invalid'?: boolean; 'aria-describedby'?: string };

export function Field({
  label,
  name,
  error,
  children,
}: {
  label: string;
  name: string;
  error?: unknown;
  children: ReactNode;
}) {
  const message = error instanceof ApiError ? error.fields[name] : undefined;
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      {message && isValidElement<Aria>(children)
        ? cloneElement(children, { 'aria-invalid': true, 'aria-describedby': `${name}-error` })
        : children}
      {message && (
        <p className="field-error" id={`${name}-error`} role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
