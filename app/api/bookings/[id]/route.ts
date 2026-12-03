import { NextRequest, NextResponse } from 'next/server';
import {
  updateBookingInFirestore,
  deleteBookingFromFirestore,
} from '@/lib/bookings-firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const body = await request.json();
    const actorName = typeof body?.actorName === 'string' && body.actorName ? body.actorName : 'System';
    const updates = body?.updates ?? body;

    const result = await updateBookingInFirestore(context.params.id, updates, actorName);
    if (!result) {
      return NextResponse.json({ ok: false, error: 'Booking not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update booking';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const { searchParams } = new URL(request.url);
    const actorName = searchParams.get('actorName') || 'System';
    const result = await deleteBookingFromFirestore(context.params.id, actorName);
    if (!result) {
      return NextResponse.json({ ok: false, error: 'Booking not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete booking';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
