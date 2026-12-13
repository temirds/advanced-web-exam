import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, DISTRICTS, formatDate, STATUS_LABEL, type Category, type CityRequest, type Page } from '../api';
import { useUser } from '../auth';
import { Problem, StatusMark } from '../ui';

export default function RequestList() {
  const user = useUser();
  // Filters live in the URL, so a filtered view can be bookmarked and survives "back".
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page') ?? 1);
  const search = params.toString();
  const list = useQuery({
    queryKey: ['requests', search],
    queryFn: () => api<Page<CityRequest>>(`/requests?${search}`),
    placeholderData: keepPreviousData,
  });
  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/categories') });

  const set = (key: string, value: string) => {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        if (key !== 'page') next.delete('page');
        return next;
      },
      { replace: true },
    );
  };
  // The box keeps its own text so that a search is sent after typing pauses, not on every key.
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  const [seen, setSeen] = useState(q);
  if (q !== seen) {
    setSeen(q);
    setText(q);
  }
  useEffect(() => {
    if (text === q) return;
    const timer = setTimeout(() => set('q', text), 300);
    return () => clearTimeout(timer);
  });
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  const filtered = ['q', 'status', 'district', 'category', 'mine', 'overdue'].some((key) => params.has(key));

  return (
    <>
      <h1>{user.role === 'citizen' ? 'Your requests' : 'All requests'}</h1>
      <div className="filters">
        <label>
          Search title or address
          <input type="search" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <label>
          Status
          <select value={params.get('status') ?? ''} onChange={(e) => set('status', e.target.value)}>
            <option value="">Any</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          District
          <select value={params.get('district') ?? ''} onChange={(e) => set('district', e.target.value)}>
            <option value="">Any</option>
            {DISTRICTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label>
          Category
          <select value={params.get('category') ?? ''} onChange={(e) => set('category', e.target.value)}>
            <option value="">Any</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {user.role !== 'citizen' && (
        <label className="check">
          <input
            type="checkbox"
            checked={params.get('overdue') === 'true'}
            onChange={(e) => set('overdue', e.target.checked ? 'true' : '')}
          />
          Only overdue (open for more than 3 days)
        </label>
      )}
      {user.role !== 'citizen' && (
        <label className="check">
          <input
            type="checkbox"
            checked={params.get('mine') === 'true'}
            onChange={(e) => set('mine', e.target.checked ? 'true' : '')}
          />
          Only assigned to me
        </label>
      )}

      <Problem error={list.error} retry={() => void list.refetch()} />
      {list.isPending && <p>Loading requests…</p>}
      {list.data && list.data.items.length === 0 && list.data.total > 0 && (
        <p>
          This page is empty.{' '}
          <button type="button" className="secondary" onClick={() => set('page', '')}>
            Go to the first page
          </button>
        </p>
      )}
      {list.data && list.data.total === 0 && (
        <p>
          {filtered ? 'No requests match these filters.' : 'There are no requests yet.'}{' '}
          {!filtered && user.role === 'citizen' && <Link to="/new">Report the first problem</Link>}
        </p>
      )}
      {list.data && list.data.items.length > 0 && (
        <>
          <table>
            <thead>
              <tr>
                <th>Problem</th>
                <th>Place</th>
                <th>Status</th>
                <th>Reported</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to={`/requests/${r.id}`}>{r.title}</Link>
                    <span className="sub">
                      No. {r.id}, {r.category}
                    </span>
                  </td>
                  <td>
                    {r.address}
                    <span className="sub">{r.district}</span>
                  </td>
                  <td>
                    <StatusMark status={r.status} />
                    <span className="sub">{r.assignee ?? 'Not assigned'}</span>
                  </td>
                  <td>{formatDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="actions" style={{ marginTop: '1rem' }}>
            <button
              type="button"
              className="secondary"
              disabled={page <= 1}
              onClick={() => set('page', String(page - 1))}
            >
              Previous
            </button>
            <span>
              Page {page} of {pages}, {list.data.total} in total
            </span>
            <button
              type="button"
              className="secondary"
              disabled={page >= pages}
              onClick={() => set('page', String(page + 1))}
            >
              Next
            </button>
          </div>
        </>
      )}
    </>
  );
}
