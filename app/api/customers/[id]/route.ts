import { NextRequest, NextResponse } from 'next/server';
import {
  getCustomerWithSubcollections,
  updateCustomerInFirestore,
  deleteCustomerFromFirestore,
} from '@/lib/customers-firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const customer = await getCustomerWithSubcollections(context.params.id);
    if (!customer) {
      return NextResponse.json({ ok: false, error: 'Customer not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, customer });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch customer';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const body = await request.json();
    const actorName = typeof body?.actorName === 'string' && body.actorName ? body.actorName : 'System';
    const updates = body?.updates ?? body;

    const updated = await updateCustomerInFirestore(context.params.id, updates, actorName);
    if (!updated) {
      return NextResponse.json({ ok: false, error: 'Customer not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, customer: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update customer';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const deleted = await deleteCustomerFromFirestore(context.params.id);
    if (!deleted) {
      return NextResponse.json({ ok: false, error: 'Customer not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete customer';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
