import { NextRequest, NextResponse } from 'next/server';
import {
  listFollowUpsFromFirestore,
  createFollowUpInFirestore,
} from '@/lib/followups-firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const monthKey = searchParams.get('monthKey') || undefined;
    const followUps = await listFollowUpsFromFirestore(monthKey);
    return NextResponse.json({ ok: true, followUps });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load follow-ups from Firestore';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const actorName = typeof body?.actorName === 'string' && body.actorName ? body.actorName : 'System';
    const followUpInput = body?.followUp ?? body;

    if (!followUpInput?.leadId || !followUpInput?.scheduledDate) {
      return NextResponse.json(
        { ok: false, error: 'Customer lead and scheduled date are required.' },
        { status: 400 }
      );
    }

    const result = await createFollowUpInFirestore(followUpInput, actorName);
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create follow-up in Firestore';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
