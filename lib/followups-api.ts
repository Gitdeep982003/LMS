import { requestJson } from '@/lib/api-client';
import { FollowUp, Lead } from '@/types';

export function apiListFollowUps(monthKey?: string) {
  const qs = monthKey && monthKey !== 'ALL' ? `?monthKey=${encodeURIComponent(monthKey)}` : '';
  return requestJson<{ ok: true; followUps: FollowUp[] }>(`/api/follow-ups${qs}`);
}

export function apiCreateFollowUp(followUp: Partial<FollowUp>, actorName: string) {
  return requestJson<{ ok: true; followUp: FollowUp; updatedCustomer: Lead | null }>(
    '/api/follow-ups',
    {
      method: 'POST',
      body: JSON.stringify({ followUp, actorName }),
    }
  );
}

export function apiUpdateFollowUp(
  id: string,
  updates: Partial<FollowUp>,
  actorName: string
) {
  return requestJson<{ ok: true; followUp: FollowUp; updatedCustomer: Lead | null }>(
    `/api/follow-ups/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ updates, actorName }),
    }
  );
}

export function apiDeleteFollowUp(id: string) {
  return requestJson<{ ok: true }>(`/api/follow-ups/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
