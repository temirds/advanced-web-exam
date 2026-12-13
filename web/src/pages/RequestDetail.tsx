import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  api,
  formatDate,
  STATUS_LABEL,
  type Comment,
  type RequestDetail as Detail,
  type Status,
  type User,
} from '../api';
import { useUser } from '../auth';
import { Problem, StatusMark } from '../ui';

const NEXT: Record<Status, { to: Status; label: string }[]> = {
  new: [
    { to: 'in_progress', label: 'Start work' },
    { to: 'rejected', label: 'Reject' },
  ],
  in_progress: [
    { to: 'resolved', label: 'Mark resolved' },
    { to: 'rejected', label: 'Reject' },
  ],
  resolved: [{ to: 'in_progress', label: 'Reopen' }],
  rejected: [],
};

function StaffControls({ request }: { request: Detail }) {
  const user = useUser();
  const client = useQueryClient();
  const change = useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: string; body: object }) =>
      api(`/requests/${request.id}/${path}`, { method, body }),
    onSettled: () => client.invalidateQueries(),
  });
  const people = useQuery({
    queryKey: ['users'],
    queryFn: () => api<User[]>('/users'),
    enabled: user.role === 'admin',
  });
  const assign = (assigneeId: number | null) =>
    change.mutate({ path: 'assignee', method: 'PUT', body: { assigneeId } });
  // The choice is saved with a button: arrowing through a closed list must not assign anyone.
  const [chosen, setChosen] = useState<string>();
  const [reason, setReason] = useState('');
  const selected = chosen ?? String(request.assigneeId ?? '');
  const open = request.status === 'new' || request.status === 'in_progress';
  const mayChangeStatus = user.role === 'admin' || request.assigneeId === user.id;

  return (
    <section aria-labelledby="work">
      <h2 id="work">Work on this request</h2>
      <Problem error={change.error} />
      <div className="actions">
        {open && user.role === 'staff' && request.assigneeId === null && (
          <button type="button" disabled={change.isPending} onClick={() => assign(user.id)}>
            Take this request
          </button>
        )}
        {open && user.role === 'staff' && request.assigneeId === user.id && (
          <button type="button" className="secondary" disabled={change.isPending} onClick={() => assign(null)}>
            Release
          </button>
        )}
        {open && user.role === 'admin' && (
          <>
            <label>
              Assigned to{' '}
              <select value={selected} onChange={(e) => setChosen(e.target.value)}>
                <option value="">Nobody</option>
                {people.data
                  ?.filter((p) => p.role !== 'citizen')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <button
              type="button"
              className="secondary"
              disabled={change.isPending}
              onClick={() => assign(selected ? Number(selected) : null)}
            >
              Assign
            </button>
          </>
        )}
        {mayChangeStatus &&
          NEXT[request.status].map(({ to, label }) => (
            <button
              key={to}
              type="button"
              className={to === 'rejected' ? 'secondary' : ''}
              disabled={change.isPending || (to === 'rejected' && !reason.trim())}
              onClick={() =>
                change.mutate({
                  path: 'status',
                  method: 'PATCH',
                  body: { status: to, note: to === 'rejected' ? reason : undefined },
                })
              }
            >
              {label}
            </button>
          ))}
      </div>
      {mayChangeStatus && open && (
        <div className="stack">
          <label htmlFor="reason">Reason, needed to reject</label>
          <input id="reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      )}
    </section>
  );
}

function Reopen({ id }: { id: number }) {
  const client = useQueryClient();
  const reopen = useMutation({
    mutationFn: () => api(`/requests/${id}/status`, { method: 'PATCH', body: { status: 'in_progress' } }),
    onSettled: () => client.invalidateQueries(),
  });
  return (
    <>
      <Problem error={reopen.error} />
      <button type="button" className="secondary" disabled={reopen.isPending} onClick={() => reopen.mutate()}>
        The problem is back, reopen
      </button>
    </>
  );
}

function Comments({ requestId }: { requestId: number }) {
  const client = useQueryClient();
  const [body, setBody] = useState('');
  const comments = useQuery({
    queryKey: ['comments', requestId],
    queryFn: () => api<Comment[]>(`/requests/${requestId}/comments`),
  });
  const add = useMutation({
    mutationFn: () => api(`/requests/${requestId}/comments`, { method: 'POST', body: { body } }),
    onSuccess: () => {
      setBody('');
      return client.invalidateQueries({ queryKey: ['comments', requestId] });
    },
  });
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    add.mutate();
  };

  return (
    <section aria-labelledby="comments">
      <h2 id="comments">Comments</h2>
      <Problem error={comments.error} retry={() => void comments.refetch()} />
      {comments.data?.length === 0 && <p>No comments yet.</p>}
      <ol className="log">
        {comments.data?.map((c) => (
          <li key={c.id}>
            <strong>{c.author}</strong>{' '}
            <span className="sub">
              {c.role}, {formatDate(c.createdAt)}
            </span>
            <div className="description">{c.body}</div>
          </li>
        ))}
      </ol>
      <form className="stack" onSubmit={onSubmit}>
        <div>
          <label htmlFor="comment">Add a comment</label>
          <textarea id="comment" required maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <Problem error={add.error} />
        <div className="actions">
          <button disabled={add.isPending || !body.trim()}>Post comment</button>
        </div>
      </form>
    </section>
  );
}

export default function RequestDetail() {
  const { id } = useParams();
  const user = useUser();
  const request = useQuery({ queryKey: ['request', id], queryFn: () => api<Detail>(`/requests/${id}`) });

  if (request.isPending) return <p>Loading request…</p>;
  if (!request.data) {
    return (
      <>
        <Problem error={request.error} retry={() => void request.refetch()} />
        <Link to="/">Back to requests</Link>
      </>
    );
  }
  const r = request.data;

  return (
    <article>
      <div className="plate">
        {r.address}
        <small>{r.district} district</small>
      </div>
      <h1>{r.title}</h1>
      <dl className="facts">
        <dt>Number</dt>
        <dd>{r.id}</dd>
        <dt>Status</dt>
        <dd>
          <StatusMark status={r.status} />
        </dd>
        <dt>Category</dt>
        <dd>{r.category}</dd>
        <dt>Reported by</dt>
        <dd>
          {r.author}, {formatDate(r.createdAt)}
        </dd>
        <dt>Assigned to</dt>
        <dd>{r.assignee ?? 'Nobody yet'}</dd>
      </dl>
      <p className="description">{r.description}</p>
      {r.hasPhoto && <img className="photo" src={`/api/requests/${r.id}/photo`} alt={`Photo of: ${r.title}`} />}
      {user.role !== 'citizen' && <StaffControls request={r} />}
      {user.role === 'citizen' && r.status === 'resolved' && <Reopen id={r.id} />}
      <h2>History</h2>
      <ol className="log">
        {r.history.map((h, i) => (
          <li key={i}>
            {!h.from
              ? 'Request created'
              : h.from === h.to
                ? h.note
                : `${STATUS_LABEL[h.from]} to ${STATUS_LABEL[h.to]}`}
            {h.from !== h.to && h.note && `: ${h.note}`}
            <span className="sub">
              , {h.actor}, {formatDate(h.createdAt)}
            </span>
          </li>
        ))}
      </ol>
      <Comments requestId={r.id} />
    </article>
  );
}
