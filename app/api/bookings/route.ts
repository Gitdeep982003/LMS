import { NextRequest, NextResponse } from 'next/server';
import {
  listBookingsFromFirestore,
  createBookingInFirestore,
} from '@/lib/bookings-firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const monthKey = searchParams.get('monthKey') || undefined;
    const bookings = await listBookingsFromFirestore(monthKey);
    return NextResponse.json({ ok: true, bookings });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load bookings from Firestore';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const actorName = typeof body?.actorName === 'string' && body.actorName ? body.actorName : 'System';
    const bookingInput = body?.booking ?? body;

    if (!bookingInput?.customerName || !bookingInput?.propertyId) {
      return NextResponse.json(
        { ok: false, error: 'Customer name and property unit are required.' },
        { status: 400 }
      );
    }

    const result = await createBookingInFirestore(bookingInput, actorName);
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create booking in Firestore';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
