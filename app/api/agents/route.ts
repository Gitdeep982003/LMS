import { NextRequest, NextResponse } from 'next/server';
import {
  listAgentsFromFirestore,
  createAgentInFirestore,
} from '@/lib/agents-firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const agents = await listAgentsFromFirestore();
    return NextResponse.json({ ok: true, agents });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch sales team from Firestore';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const agentInput = body?.agent ?? body;

    if (!agentInput?.name || !agentInput?.email) {
      return NextResponse.json(
        { ok: false, error: 'Executive name and email are required.' },
        { status: 400 }
      );
    }

    const created = await createAgentInFirestore(agentInput);
    return NextResponse.json({ ok: true, agent: created }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create sales team member in Firestore';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
