import { NextRequest, NextResponse } from 'next/server';
import { addCustomerNoteInFirestore } from '@/lib/customers-firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const body = await request.json();
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    const authorName = typeof body?.authorName === 'string' && body.authorName ? body.authorName : 'System';

    if (!text) {
      return NextResponse.json({ ok: false, error: 'Note text is required.' }, { status: 400 });
    }

    const result = await addCustomerNoteInFirestore(context.params.id, text, authorName);
    if (!result) {
      return NextResponse.json({ ok: false, error: 'Customer not found' }, { status: 404 });
    }

    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to add note';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
