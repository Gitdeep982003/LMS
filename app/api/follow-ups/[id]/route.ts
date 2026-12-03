import { NextRequest, NextResponse } from 'next/server';
import {
  updateFollowUpInFirestore,
  deleteFollowUpFromFirestore,
} from '@/lib/followups-firestore';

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

    const result = await updateFollowUpInFirestore(context.params.id, updates, actorName);
    if (!result) {
      return NextResponse.json({ ok: false, error: 'Follow-up not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update follow-up';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const deleted = await deleteFollowUpFromFirestore(context.params.id);
    if (!deleted) {
      return NextResponse.json({ ok: false, error: 'Follow-up not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete follow-up';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
