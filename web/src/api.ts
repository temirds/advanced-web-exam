export type Role = 'citizen' | 'staff' | 'admin';
export type Status = 'new' | 'in_progress' | 'resolved' | 'rejected';
export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
  idleSeconds: number;
  expiresIn: number;
}
export interface Category {
  id: number;
  name: string;
  active: boolean;
}
export interface CityRequest {
  id: number;
  title: string;
  description: string;
  address: string;
  district: string;
  status: Status;
  categoryId: number;
  category: string;
  authorId: number;
  author: string;
  assigneeId: number | null;
  assignee: string | null;
  hasPhoto: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface RequestDetail extends CityRequest {
  history: { from: Status | null; to: Status; note: string | null; actor: string; createdAt: string }[];
}
export interface Comment {
  id: number;
  body: string;
  author: string;
  role: Role;
  createdAt: string;
}
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface Stats {
  byStatus: { status: Status; count: number }[];
  byCategory: { category: string; count: number }[];
  avgResolutionHours: number | null;
  medianResponseHours: number | null;
  unassignedOverDay: number;
  overdue: number;
}

export const STATUS_LABEL: Record<Status, string> = {
  new: 'New',
  in_progress: 'In progress',
  resolved: 'Resolved',
  rejected: 'Rejected',
};
export const DISTRICTS = ['Almaly', 'Alatau', 'Auezov', 'Bostandyk', 'Medeu', 'Nauryzbai', 'Turksib', 'Zhetysu'];

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** One place for all requests: JSON in, JSON out, server errors turned into ApiError. */
export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const { body, method = 'GET' } = options;
  const isForm = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const fields: Record<string, string> = {};
    for (const d of data?.error?.details ?? []) fields[d.field] = d.message;
    throw new ApiError(response.status, data?.error?.message ?? 'The server did not respond correctly.', fields);
  }
  return data as T;
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
