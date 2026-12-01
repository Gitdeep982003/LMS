import { NextRequest, NextResponse } from 'next/server';
import {
  listCustomersFromFirestore,
  createCustomerInFirestore,
} from '@/lib/customers-firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const monthKey = searchParams.get('monthKey') || undefined;
    const activeOnly = searchParams.get('activeOnly') === 'true';
    const cursorId = searchParams.get('cursorId') || undefined;
    const pageSizeParam = Number(searchParams.get('pageSize') || '100');
    const pageSize = Number.isFinite(pageSizeParam) && pageSizeParam > 0 ? Math.min(pageSizeParam, 500) : 100;

    const result = await listCustomersFromFirestore({
      monthKey,
      activeOnly,
      cursorId,
      pageSize,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch customers from Firestore';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const actorName = typeof body?.actorName === 'string' && body.actorName ? body.actorName : 'System';
    const customerInput = body?.customer ?? body;

    if (!customerInput?.name || !customerInput?.mobile) {
      return NextResponse.json(
        { ok: false, error: 'Customer name and mobile number are required.' },
        { status: 400 }
      );
    }

    const created = await createCustomerInFirestore(customerInput, actorName);
    return NextResponse.json({ ok: true, customer: created }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create customer in Firestore';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
