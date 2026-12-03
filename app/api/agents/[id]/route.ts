import { NextRequest, NextResponse } from 'next/server';
import {
  updateAgentInFirestore,
  deleteAgentFromFirestore,
} from '@/lib/agents-firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const body = await request.json();
    const updates = body?.updates ?? body;

    const updated = await updateAgentInFirestore(context.params.id, updates);
    if (!updated) {
      return NextResponse.json({ ok: false, error: 'Sales team member not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, agent: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update sales team member';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const deleted = await deleteAgentFromFirestore(context.params.id);
    if (!deleted) {
      return NextResponse.json({ ok: false, error: 'Sales team member not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete sales team member';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
