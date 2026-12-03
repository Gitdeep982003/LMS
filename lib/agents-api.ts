import { requestJson } from '@/lib/api-client';
import { SalesAgent } from '@/types';

export function apiListAgents() {
  return requestJson<{ ok: true; agents: SalesAgent[] }>('/api/agents');
}

export function apiCreateAgent(agent: Partial<SalesAgent>) {
  return requestJson<{ ok: true; agent: SalesAgent }>('/api/agents', {
    method: 'POST',
    body: JSON.stringify({ agent }),
  });
}

export function apiUpdateAgent(id: string, updates: Partial<SalesAgent>) {
  return requestJson<{ ok: true; agent: SalesAgent }>(`/api/agents/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ updates }),
  });
}

export function apiDeleteAgent(id: string) {
  return requestJson<{ ok: true }>(`/api/agents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
