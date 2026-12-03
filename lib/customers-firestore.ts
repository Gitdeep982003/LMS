import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  writeBatch,
  Firestore,
  DocumentData,
} from 'firebase/firestore';
import { getFirestoreDb } from '@/lib/firebase';
import { Lead, LeadActivity, LeadNote, LeadStatus, MonthlyStats } from '@/types';
import { generateId } from '@/lib/utils';

export const CUSTOMERS_COLLECTION = 'customers';
export const MONTHLY_STATS_COLLECTION = 'monthly_stats';

const ALL_STAGES: LeadStatus[] = [
  'New',
  'Contacted',
  'Qualified',
  'Site Visit',
  'Negotiation',
  'Won',
  'Lost',
];

/** Extracts "YYYY-MM" from an ISO timestamp or date string, defaulting to current month. */
export function deriveMonthKey(dateInput?: string): string {
  if (dateInput && /^\d{4}-\d{2}/.test(dateInput)) {
    return dateInput.slice(0, 7);
  }
  const d = dateInput ? new Date(dateInput) : new Date();
  if (isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Normalizes any legacy stage labels into the 7 standardized lifecycle stages. */
export function normalizeStatus(rawStatus?: string): LeadStatus {
  if (!rawStatus) return 'New';
  if (ALL_STAGES.includes(rawStatus as LeadStatus)) {
    return rawStatus as LeadStatus;
  }
  switch (rawStatus) {
    case 'Assigned':
      return 'New';
    case 'Follow-up':
      return 'Contacted';
    case 'Interested':
      return 'Qualified';
    case 'Site Visit Scheduled':
    case 'Site Visited':
      return 'Site Visit';
    case 'Booked':
    case 'Converted':
      return 'Won';
    default:
      return 'New';
  }
}

/** Recursively replaces undefined with null so Firestore never throws on undefined fields. */
export function sanitizeForFirestore<T>(value: T): T {
  if (value === undefined) {
    return null as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      cleaned[k] = v === undefined ? null : sanitizeForFirestore(v);
    }
    return cleaned as T;
  }
  return value;
}

function buildEmptyStageCounts(): Record<LeadStatus, number> {
  return {
    New: 0,
    Contacted: 0,
    Qualified: 0,
    'Site Visit': 0,
    Negotiation: 0,
    Won: 0,
    Lost: 0,
  };
}

export function mapDocToCustomer(docId: string, data: DocumentData): Lead {
  const createdAt = typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString();
  const status = normalizeStatus(data.status);
  return {
    id: docId,
    customerCode: data.customerCode || docId,
    monthKey: data.monthKey || deriveMonthKey(createdAt),
    name: data.name || 'Unnamed Customer',
    mobile: data.mobile || '',
    alternateMobile: data.alternateMobile ?? null,
    email: data.email || '',
    interestedPropertyId: data.interestedPropertyId || undefined,
    interestedPropertyName: data.interestedPropertyName || undefined,
    preferredLocation: data.preferredLocation || 'Bengaluru',
    budget: Number(data.budget) || 0,
    propertyType: data.propertyType || 'Apartment',
    leadSource: data.leadSource || 'Website',
    status,
    lostReason: data.lostReason ?? null,
    assignedAgentId: data.assignedAgentId || undefined,
    assignedAgentName: data.assignedAgentName || undefined,
    assignedAt: data.assignedAt ?? null,
    followUpDate: data.followUpDate || undefined,
    remarks: data.remarks || '',
    priority: data.priority || 'Medium',
    createdAt,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : createdAt,
    createdBy: data.createdBy || 'System',
    notes: Array.isArray(data.notes) ? data.notes : [],
    activities: Array.isArray(data.activities) ? data.activities : [],
  };
}

/** Rebuilds the single-doc monthly_stats/{monthKey} summary from that month's customers. */
export async function rebuildMonthlyStats(db: Firestore, monthKey: string): Promise<MonthlyStats> {
  const q = query(collection(db, CUSTOMERS_COLLECTION), where('monthKey', '==', monthKey));
  const snap = await getDocs(q);
  const byStage = buildEmptyStageCounts();
  let totalLeads = 0;
  let unassignedCount = 0;
  let totalBudgetValue = 0;
  let bookedValue = 0;

  snap.forEach((docSnap) => {
    const c = mapDocToCustomer(docSnap.id, docSnap.data());
    totalLeads++;
    byStage[c.status] = (byStage[c.status] || 0) + 1;
    if (!c.assignedAgentId) unassignedCount++;
    totalBudgetValue += c.budget;
    if (c.status === 'Won') bookedValue += c.budget;
  });

  const stats: MonthlyStats = {
    monthKey,
    totalLeads,
    unassignedCount,
    totalBudgetValue,
    bookedValue,
    byStage,
    updatedAt: new Date().toISOString(),
  };

  await setDoc(doc(db, MONTHLY_STATS_COLLECTION, monthKey), stats);
  return stats;
}

export interface ListCustomersOptions {
  monthKey?: string; // "2026-11" or "ALL"
  activeOnly?: boolean;
  pageSize?: number;
  cursorId?: string;
}

export interface ListCustomersResult {
  customers: Lead[];
  monthlyStats: MonthlyStats[];
  hasMore: boolean;
  nextCursor: string | null;
}

/**
 * Fetches customers partitioned by monthKey (cost-efficient month read) or paginated across all months.
 */
export async function listCustomersFromFirestore(
  options: ListCustomersOptions = {}
): Promise<ListCustomersResult> {
  const db = getFirestoreDb();
  const { monthKey, activeOnly, pageSize = 100, cursorId } = options;

  let customers: Lead[] = [];
  let hasMore = false;
  let nextCursor: string | null = null;

  if (monthKey && monthKey !== 'ALL') {
    // Single-field equality query uses Firestore's automatic single-field index (zero manual indexes needed)
    const q = query(collection(db, CUSTOMERS_COLLECTION), where('monthKey', '==', monthKey));
    const snap = await getDocs(q);
    customers = snap.docs
      .map((d) => mapDocToCustomer(d.id, d.data()))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } else if (activeOnly) {
    const q = query(
      collection(db, CUSTOMERS_COLLECTION),
      where('status', 'not-in', ['Won', 'Lost'])
    );
    const snap = await getDocs(q);
    customers = snap.docs
      .map((d) => mapDocToCustomer(d.id, d.data()))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } else {
    const constraints: Parameters<typeof query>[1][] = [orderBy('createdAt', 'desc')];
    if (cursorId) {
      const cursorSnap = await getDoc(doc(db, CUSTOMERS_COLLECTION, cursorId));
      if (cursorSnap.exists()) {
        constraints.push(startAfter(cursorSnap));
      }
    }
    constraints.push(limit(pageSize + 1));

    const q = query(collection(db, CUSTOMERS_COLLECTION), ...constraints);
    const snap = await getDocs(q);
    const docs = snap.docs;
    hasMore = docs.length > pageSize;
    const pageDocs = hasMore ? docs.slice(0, pageSize) : docs;
    customers = pageDocs.map((d) => mapDocToCustomer(d.id, d.data()));
    nextCursor = hasMore && pageDocs.length > 0 ? pageDocs[pageDocs.length - 1].id : null;
  }

  // Also load compact monthly_stats summary docs (1 doc per month)
  const statsSnap = await getDocs(collection(db, MONTHLY_STATS_COLLECTION));
  const monthlyStats = statsSnap.docs
    .map((d) => d.data() as MonthlyStats)
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey));

  return { customers, monthlyStats, hasMore, nextCursor };
}

/**
 * Fetches full customer document plus notes & activities subcollections for the Details Drawer.
 */
export async function getCustomerWithSubcollections(id: string): Promise<Lead | null> {
  const db = getFirestoreDb();
  const docSnap = await getDoc(doc(db, CUSTOMERS_COLLECTION, id));
  if (!docSnap.exists()) return null;

  const customer = mapDocToCustomer(docSnap.id, docSnap.data());

  const [notesSnap, actsSnap] = await Promise.all([
    getDocs(collection(db, CUSTOMERS_COLLECTION, id, 'notes')),
    getDocs(collection(db, CUSTOMERS_COLLECTION, id, 'activities')),
  ]);

  if (!notesSnap.empty) {
    customer.notes = notesSnap.docs
      .map((d) => d.data() as LeadNote)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }
  if (!actsSnap.empty) {
    customer.activities = actsSnap.docs
      .map((d) => d.data() as LeadActivity)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  return customer;
}

/** Builds a normalized Customer/Lead object ready for Firestore & UI state. */
export function buildCustomerPayload(input: Partial<Lead>, actorName: string): Lead {
  const now = new Date().toISOString();
  const id = input.id || generateId('LMS');
  const createdAt = input.createdAt || now;
  const status = normalizeStatus(input.status || (input.assignedAgentId ? 'Contacted' : 'New'));
  const monthKey = input.monthKey || deriveMonthKey(createdAt);

  const initialNotes: LeadNote[] =
    input.notes && input.notes.length > 0
      ? input.notes
      : input.remarks
        ? [
            {
              id: `note-${Date.now()}`,
              text: input.remarks,
              createdAt,
              authorName: actorName,
              stage: status,
            },
          ]
        : [];

  const initialActivities: LeadActivity[] =
    input.activities && input.activities.length > 0
      ? input.activities
      : [
          {
            id: `act-${Date.now()}`,
            type: 'status_change',
            description: `Customer record created with stage: ${status}`,
            timestamp: createdAt,
            userName: actorName,
          },
        ];

  return {
    id,
    customerCode: input.customerCode || id,
    monthKey,
    name: input.name?.trim() || 'New Customer',
    mobile: input.mobile?.trim() || '+91 90000 00000',
    alternateMobile: input.alternateMobile ?? null,
    email: input.email?.trim() || '',
    interestedPropertyId: input.interestedPropertyId || undefined,
    interestedPropertyName: input.interestedPropertyName || undefined,
    preferredLocation: input.preferredLocation?.trim() || 'Bengaluru',
    budget: Number(input.budget) || 5000000,
    propertyType: input.propertyType || 'Apartment',
    leadSource: input.leadSource || 'Website',
    status,
    lostReason: status === 'Lost' ? (input.lostReason ?? 'Not specified') : null,
    assignedAgentId: input.assignedAgentId || undefined,
    assignedAgentName: input.assignedAgentName || undefined,
    assignedAt: input.assignedAgentId ? (input.assignedAt || now) : null,
    followUpDate: input.followUpDate || undefined,
    remarks: input.remarks?.trim() || '',
    priority: input.priority || 'Medium',
    createdAt,
    updatedAt: input.updatedAt || now,
    createdBy: input.createdBy || actorName,
    notes: initialNotes,
    activities: initialActivities,
  };
}

/** Creates a single customer document, writes subcollection records, and refreshes monthly_stats. */
export async function createCustomerInFirestore(
  input: Partial<Lead>,
  actorName: string
): Promise<Lead> {
  const db = getFirestoreDb();
  const customer = buildCustomerPayload(input, actorName);
  const payload = sanitizeForFirestore(customer);

  const batch = writeBatch(db);
  batch.set(doc(db, CUSTOMERS_COLLECTION, customer.id), payload);

  for (const note of customer.notes) {
    batch.set(doc(db, CUSTOMERS_COLLECTION, customer.id, 'notes', note.id), sanitizeForFirestore(note));
  }
  for (const act of customer.activities) {
    batch.set(doc(db, CUSTOMERS_COLLECTION, customer.id, 'activities', act.id), sanitizeForFirestore(act));
  }

  await batch.commit();
  await rebuildMonthlyStats(db, customer.monthKey!);

  return customer;
}

/** Updates a customer document, writes audit activity if status/assignment changed, and updates monthly_stats. */
export async function updateCustomerInFirestore(
  id: string,
  updates: Partial<Lead>,
  actorName: string
): Promise<Lead | null> {
  const db = getFirestoreDb();
  const docRef = doc(db, CUSTOMERS_COLLECTION, id);
  const existingSnap = await getDoc(docRef);
  if (!existingSnap.exists()) return null;

  const prev = mapDocToCustomer(id, existingSnap.data());
  const now = new Date().toISOString();
  const nextStatus = updates.status ? normalizeStatus(updates.status) : prev.status;

  const newActivities: LeadActivity[] = [];
  if (updates.status && nextStatus !== prev.status) {
    newActivities.push({
      id: `act-${Date.now()}`,
      type: 'status_change',
      description: `Stage updated from ${prev.status} to ${nextStatus}${
        nextStatus === 'Lost' && updates.lostReason ? ` (${updates.lostReason})` : ''
      }`,
      timestamp: now,
      userName: actorName,
    });
  }
  const hasAgentUpdate = updates.assignedAgentId !== undefined;
  const nextAgentId = hasAgentUpdate
    ? updates.assignedAgentId
      ? String(updates.assignedAgentId).trim()
      : undefined
    : prev.assignedAgentId;
  const isUnassigning = hasAgentUpdate && !nextAgentId;
  const nextAgentName = isUnassigning
    ? undefined
    : hasAgentUpdate
    ? updates.assignedAgentName || prev.assignedAgentName
    : prev.assignedAgentName;
  const agentChanged = hasAgentUpdate && (nextAgentId || '') !== (prev.assignedAgentId || '');

  if (agentChanged) {
    newActivities.push({
      id: `act-${Date.now() + 1}`,
      type: 'assigned',
      description: nextAgentId
        ? `Assigned to ${nextAgentName || 'Sales Executive'}`
        : 'Lead unassigned',
      timestamp: now,
      userName: actorName,
    });
  }

  const merged: Lead = {
    ...prev,
    ...updates,
    status: nextStatus,
    assignedAgentId: nextAgentId,
    assignedAgentName: nextAgentName,
    lostReason: nextStatus === 'Lost' ? (updates.lostReason ?? prev.lostReason ?? null) : null,
    assignedAt: isUnassigning
      ? null
      : nextAgentId && nextAgentId !== prev.assignedAgentId
      ? now
      : prev.assignedAt ?? null,
    updatedAt: now,
    activities: [...newActivities, ...prev.activities],
  };

  await setDoc(docRef, sanitizeForFirestore(merged));

  for (const act of newActivities) {
    await setDoc(doc(db, CUSTOMERS_COLLECTION, id, 'activities', act.id), sanitizeForFirestore(act));
  }

  await rebuildMonthlyStats(db, merged.monthKey || deriveMonthKey(merged.createdAt));
  return merged;
}

/** Deletes a customer document along with its subcollections and updates monthly_stats. */
export async function deleteCustomerFromFirestore(id: string): Promise<boolean> {
  const db = getFirestoreDb();
  const docRef = doc(db, CUSTOMERS_COLLECTION, id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return false;

  const customer = mapDocToCustomer(id, snap.data());
  const [notesSnap, actsSnap] = await Promise.all([
    getDocs(collection(db, CUSTOMERS_COLLECTION, id, 'notes')),
    getDocs(collection(db, CUSTOMERS_COLLECTION, id, 'activities')),
  ]);

  const batch = writeBatch(db);
  notesSnap.forEach((d) => batch.delete(d.ref));
  actsSnap.forEach((d) => batch.delete(d.ref));
  batch.delete(docRef);
  await batch.commit();

  await rebuildMonthlyStats(db, customer.monthKey || deriveMonthKey(customer.createdAt));
  return true;
}

/** Appends a note to both the customer document and the notes/activities subcollections. */
export async function addCustomerNoteInFirestore(
  id: string,
  noteText: string,
  authorName: string
): Promise<{ note: LeadNote; activity: LeadActivity } | null> {
  const db = getFirestoreDb();
  const docRef = doc(db, CUSTOMERS_COLLECTION, id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return null;

  const prev = mapDocToCustomer(id, snap.data());
  const now = new Date().toISOString();

  const note: LeadNote = {
    id: `note-${Date.now()}`,
    text: noteText,
    createdAt: now,
    authorName,
    stage: prev.status,
  };

  const activity: LeadActivity = {
    id: `act-${Date.now()}`,
    type: 'note_added',
    description: `Note added by ${authorName}: "${noteText.slice(0, 45)}${noteText.length > 45 ? '...' : ''}"`,
    timestamp: now,
    userName: authorName,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, CUSTOMERS_COLLECTION, id, 'notes', note.id), sanitizeForFirestore(note));
  batch.set(doc(db, CUSTOMERS_COLLECTION, id, 'activities', activity.id), sanitizeForFirestore(activity));
  batch.update(
    docRef,
    sanitizeForFirestore({
      updatedAt: now,
      notes: [note, ...prev.notes],
      activities: [activity, ...prev.activities],
    })
  );
  await batch.commit();

  return { note, activity };
}

/** Bulk assigns selected customers in Firestore batches and updates monthly_stats. */
export async function bulkAssignCustomersInFirestore(
  leadIds: string[],
  agentId: string,
  agentName: string,
  actorName: string
): Promise<Lead[]> {
  if (leadIds.length === 0) return [];

  const db = getFirestoreDb();
  const now = new Date().toISOString();
  const affectedMonths = new Set<string>();
  const updatedCustomers: Lead[] = [];

  const CHUNK_SIZE = 200; // 200 leads * 2 writes each = 400 ops (< 500 Firestore batch limit)
  for (let i = 0; i < leadIds.length; i += CHUNK_SIZE) {
    const chunkIds = leadIds.slice(i, i + CHUNK_SIZE);
    const snapshots = await Promise.all(
      chunkIds.map((id) => getDoc(doc(db, CUSTOMERS_COLLECTION, id)))
    );

    const batch = writeBatch(db);
    snapshots.forEach((snap, idx) => {
      if (!snap.exists()) return;
      const prev = mapDocToCustomer(snap.id, snap.data());
      const monthKey = prev.monthKey || deriveMonthKey(prev.createdAt);
      affectedMonths.add(monthKey);

      const activity: LeadActivity = {
        id: `act-${Date.now()}-${i + idx}`,
        type: 'assigned',
        description: `Assigned to ${agentName}`,
        timestamp: now,
        userName: actorName,
      };

      const updated: Lead = {
        ...prev,
        assignedAgentId: agentId,
        assignedAgentName: agentName,
        assignedAt: now,
        updatedAt: now,
        activities: [activity, ...prev.activities],
      };

      batch.set(doc(db, CUSTOMERS_COLLECTION, prev.id), sanitizeForFirestore(updated));
      batch.set(
        doc(db, CUSTOMERS_COLLECTION, prev.id, 'activities', activity.id),
        sanitizeForFirestore(activity)
      );
      updatedCustomers.push(updated);
    });

    await batch.commit();
  }

  await Promise.all(Array.from(affectedMonths).map((mk) => rebuildMonthlyStats(db, mk)));

  return updatedCustomers;
}

/** Bulk imports customers into Firestore (chunked under 450 ops per batch) and updates monthly_stats. */
export async function bulkImportCustomersToFirestore(
  items: Partial<Lead>[],
  actorName: string
): Promise<Lead[]> {
  const db = getFirestoreDb();
  const built = items.map((item, idx) =>
    buildCustomerPayload(
      {
        ...item,
        id: item.id || `LMS-${2000 + Math.floor(Math.random() * 8000)}-${idx}`,
      },
      actorName
    )
  );

  const affectedMonths = new Set<string>();
  const CHUNK_SIZE = 400;

  for (let i = 0; i < built.length; i += CHUNK_SIZE) {
    const chunk = built.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const c of chunk) {
      affectedMonths.add(c.monthKey || deriveMonthKey(c.createdAt));
      batch.set(doc(db, CUSTOMERS_COLLECTION, c.id), sanitizeForFirestore(c));
    }
    await batch.commit();
  }

  await Promise.all(Array.from(affectedMonths).map((mk) => rebuildMonthlyStats(db, mk)));
  return built;
}
