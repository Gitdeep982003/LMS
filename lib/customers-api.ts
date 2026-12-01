import { Lead, MonthlyStats } from '@/types';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface ListCustomersApiResponse {
  ok: true;
  customers: Lead[];
  monthlyStats: MonthlyStats[];
  hasMore: boolean;
  nextCursor: string | null;
}

export function apiListCustomers(params?: { monthKey?: string; activeOnly?: boolean }) {
  const qs = new URLSearchParams();
  if (params?.monthKey) qs.set('monthKey', params.monthKey);
  if (params?.activeOnly) qs.set('activeOnly', 'true');
  const queryStr = qs.toString();
  return requestJson<ListCustomersApiResponse>(`/api/customers${queryStr ? `?${queryStr}` : ''}`);
}

export function apiGetCustomerDetails(id: string) {
  return requestJson<{ ok: true; customer: Lead }>(`/api/customers/${encodeURIComponent(id)}`);
}

export function apiCreateCustomer(customer: Partial<Lead>, actorName: string) {
  return requestJson<{ ok: true; customer: Lead }>('/api/customers', {
    method: 'POST',
    body: JSON.stringify({ customer, actorName }),
  });
}

export function apiUpdateCustomer(id: string, updates: Partial<Lead>, actorName: string) {
  return requestJson<{ ok: true; customer: Lead }>(`/api/customers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ updates, actorName }),
  });
}

export function apiDeleteCustomer(id: string) {
  return requestJson<{ ok: true }>(`/api/customers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function apiAddCustomerNote(id: string, text: string, authorName: string) {
  return requestJson<{ ok: true }>(`/api/customers/${encodeURIComponent(id)}/notes`, {
    method: 'POST',
    body: JSON.stringify({ text, authorName }),
  });
}

export function apiBulkAssignCustomers(
  leadIds: string[],
  agentId: string,
  agentName: string,
  actorName: string
) {
  return requestJson<{ ok: true; customers: Lead[] }>('/api/customers/bulk', {
    method: 'POST',
    body: JSON.stringify({ action: 'assign', leadIds, agentId, agentName, actorName }),
  });
}

export function apiBulkImportCustomers(items: Partial<Lead>[], actorName: string) {
  return requestJson<{ ok: true; customers: Lead[]; count: number }>('/api/customers/bulk', {
    method: 'POST',
    body: JSON.stringify({ action: 'import', items, actorName }),
  });
}
