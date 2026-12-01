import { NextRequest, NextResponse } from 'next/server';
import {
  bulkAssignCustomersInFirestore,
  bulkImportCustomersToFirestore,
} from '@/lib/customers-firestore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const actorName = typeof body?.actorName === 'string' && body.actorName ? body.actorName : 'System';

    if (body?.action === 'assign') {
      const { leadIds, agentId, agentName } = body;
      if (!Array.isArray(leadIds) || !agentId || !agentName) {
        return NextResponse.json(
          { ok: false, error: 'leadIds, agentId, and agentName are required for bulk assign.' },
          { status: 400 }
        );
      }
      const customers = await bulkAssignCustomersInFirestore(leadIds, agentId, agentName, actorName);
      return NextResponse.json({ ok: true, customers });
    }

    if (body?.action === 'import') {
      const { items } = body;
      if (!Array.isArray(items) || items.length === 0) {
        return NextResponse.json(
          { ok: false, error: 'items array is required for bulk import.' },
          { status: 400 }
        );
      }
      const customers = await bulkImportCustomersToFirestore(items, actorName);
      return NextResponse.json({ ok: true, customers, count: customers.length }, { status: 201 });
    }

    return NextResponse.json({ ok: false, error: 'Unsupported bulk action.' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Bulk operation failed';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
