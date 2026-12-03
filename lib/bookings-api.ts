import { requestJson } from '@/lib/api-client';
import { Booking, Lead } from '@/types';

export function apiListBookings(monthKey?: string) {
  const qs = monthKey && monthKey !== 'ALL' ? `?monthKey=${encodeURIComponent(monthKey)}` : '';
  return requestJson<{ ok: true; bookings: Booking[] }>(`/api/bookings${qs}`);
}

export function apiCreateBooking(booking: Partial<Booking>, actorName: string) {
  return requestJson<{ ok: true; booking: Booking; updatedCustomer: Lead | null }>(
    '/api/bookings',
    {
      method: 'POST',
      body: JSON.stringify({ booking, actorName }),
    }
  );
}

export function apiUpdateBooking(
  id: string,
  updates: Partial<Booking>,
  actorName: string
) {
  return requestJson<{ ok: true; booking: Booking; updatedCustomer: Lead | null }>(
    `/api/bookings/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ updates, actorName }),
    }
  );
}

export function apiDeleteBooking(id: string, actorName: string) {
  return requestJson<{ ok: true; propertyId: string; updatedCustomer: Lead | null }>(
    `/api/bookings/${encodeURIComponent(id)}?actorName=${encodeURIComponent(actorName)}`,
    {
      method: 'DELETE',
    }
  );
}
