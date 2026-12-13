import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { api, STATUS_LABEL, type Category, type Role, type Stats, type User } from '../api';
import { useUser } from '../auth';
import { Problem } from '../ui';

function Bars({ rows }: { rows: { label: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  if (!rows.length) return <p>Nothing to count yet.</p>;
  return (
    <div>
      {rows.map((r) => (
        <div className="bar" key={r.label}>
          <span>{r.label}</span>
          <span>
            <span className="fill" style={{ width: `${(r.count / max) * 100}%` }} />
          </span>
          <span>{r.count}</span>
        </div>
      ))}
    </div>
  );
}

function Categories() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ['categories'] });
  const list = useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/categories') });
  const add = useMutation({
    mutationFn: (name: string) => api('/categories', { method: 'POST', body: { name } }),
    onSuccess: refresh,
  });
  const toggle = useMutation({
    mutationFn: (c: Category) => api(`/categories/${c.id}`, { method: 'PATCH', body: { active: !c.active } }),
    onSuccess: refresh,
  });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    add.mutate(String(new FormData(form).get('name')), { onSuccess: () => form.reset() });
  };

  return (
    <section aria-labelledby="categories">
      <h2 id="categories">Categories</h2>
      <Problem error={list.error ?? add.error ?? toggle.error} />
      <table>
        <tbody>
          {list.data?.map((c) => (
            <tr key={c.id}>
              <td>{c.name}</td>
              <td>{c.active ? 'In use' : 'Hidden'}</td>
              <td>
                <button type="button" className="secondary" onClick={() => toggle.mutate(c)}>
                  {c.active ? 'Hide' : 'Restore'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="stack" onSubmit={onSubmit} style={{ marginTop: '1rem' }}>
        <div>
          <label htmlFor="category">New category</label>
          <input id="category" name="name" required minLength={2} maxLength={60} />
        </div>
        <div className="actions">
          <button disabled={add.isPending}>Add category</button>
        </div>
      </form>
    </section>
  );
}

function People() {
  const me = useUser();
  const client = useQueryClient();
  const list = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/users') });
  const change = useMutation({
    mutationFn: ({ id, role }: { id: number; role: Role }) =>
      api(`/users/${id}/role`, { method: 'PATCH', body: { role } }),
    onSettled: () => client.invalidateQueries({ queryKey: ['users'] }),
  });

  return (
    <section aria-labelledby="people">
      <h2 id="people">People and roles</h2>
      <Problem error={list.error ?? change.error} />
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
          </tr>
        </thead>
        <tbody>
          {list.data?.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td>
              <td>{u.email}</td>
              <td>
                <select
                  aria-label={`Role of ${u.name}`}
                  value={u.role}
                  disabled={u.id === me.id}
                  onChange={(e) => change.mutate({ id: u.id, role: e.target.value as Role })}
                >
                  <option value="citizen">citizen</option>
                  <option value="staff">staff</option>
                  <option value="admin">admin</option>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function Admin() {
  const user = useUser();
  const stats = useQuery({ queryKey: ['stats'], queryFn: () => api<Stats>('/stats') });

  return (
    <>
      <h1>Summary</h1>
      <Problem error={stats.error} retry={() => void stats.refetch()} />
      {stats.isPending && <p>Loading summary…</p>}
      {stats.data && (
        <>
          <p>
            {stats.data.avgResolutionHours === null
              ? 'No request has been resolved yet.'
              : `On average a request is resolved in ${stats.data.avgResolutionHours} hours.`}
          </p>
          <h2>By status</h2>
          <Bars rows={stats.data.byStatus.map((s) => ({ label: STATUS_LABEL[s.status], count: s.count }))} />
          <h2>By category</h2>
          <Bars rows={stats.data.byCategory.map((c) => ({ label: c.category, count: c.count }))} />
        </>
      )}
      {user.role === 'admin' && (
        <>
          <Categories />
          <People />
        </>
      )}
    </>
  );
}
