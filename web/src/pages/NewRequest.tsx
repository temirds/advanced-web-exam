import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, DISTRICTS, type Category, type CityRequest } from '../api';
import { Field, Problem } from '../ui';

export default function NewRequest() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [photoError, setPhotoError] = useState('');
  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/categories') });
  const create = useMutation({
    mutationFn: (body: FormData) => api<CityRequest>('/requests', { method: 'POST', body }),
    onSuccess: (created) => {
      void client.invalidateQueries({ queryKey: ['requests'] });
      navigate(`/requests/${created.id}`);
    },
  });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const photo = data.get('photo');
    if (photo instanceof File) {
      if (photo.size === 0) data.delete('photo');
      else if (photo.size > 2 * 1024 * 1024) return setPhotoError('Photo must be 2 MB or smaller');
    }
    setPhotoError('');
    create.mutate(data);
  };

  return (
    <>
      <h1>Report a problem</h1>
      <Problem error={categories.error} retry={() => void categories.refetch()} />
      <form className="stack" onSubmit={onSubmit}>
        <Field label="What is wrong" name="title" error={create.error}>
          <input id="title" name="title" required minLength={5} maxLength={120} />
        </Field>
        <Field label="Category" name="categoryId" error={create.error}>
          <select id="categoryId" name="categoryId" required defaultValue="">
            <option value="" disabled>
              Choose a category
            </option>
            {categories.data
              ?.filter((c) => c.active)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Street and house number" name="address" error={create.error}>
          <input id="address" name="address" required minLength={3} maxLength={200} />
        </Field>
        <Field label="District" name="district" error={create.error}>
          <select id="district" name="district" required defaultValue="">
            <option value="" disabled>
              Choose a district
            </option>
            {DISTRICTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </Field>
        <Field label="Details" name="description" error={create.error}>
          <textarea id="description" name="description" required minLength={10} maxLength={2000} />
        </Field>
        <div>
          <label htmlFor="photo">Photo (optional)</label>
          <input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" />
          <p className="hint">JPEG, PNG or WebP, up to 2 MB.</p>
          {photoError && (
            <p className="field-error" role="alert">
              {photoError}
            </p>
          )}
        </div>
        <Problem error={create.error} />
        <div className="actions">
          <button disabled={create.isPending}>{create.isPending ? 'Sending…' : 'Send request'}</button>
        </div>
      </form>
    </>
  );
}
