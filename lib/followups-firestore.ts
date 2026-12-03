import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  writeBatch,
  Firestore,
  DocumentData,
} from 'firebase/firestore';
import { getFirestoreDb } from '@/lib/firebase';
import {
  CUSTOMERS_COLLECTION,
  deriveMonthKey,
  mapDocToCustomer,
  rebuildMonthlyStats,
  sanitizeForFirestore,
} from '@/lib/customers-firestore';
import {
  FollowUp,
  FollowUpStatus,
  FollowUpType,
  Lead,
  LeadActivity,
  LeadNote,
  LeadStatus,
} from '@/types';
import { generateId } from '@/lib/utils';
import { getLocalDateString } from '@/lib/followup-helpers';

export const FOLLOWUPS_COLLECTION = 'follow_ups';

const VALID_TYPES: FollowUpType[] = ['Call', 'Meeting', 'Site Visit', 'WhatsApp', 'Email'];
const VALID_STATUSES: FollowUpStatus[] = ['Pending', 'Completed', 'Overdue', 'Cancelled'];

function normalizeFollowUpType(raw?: string): FollowUpType {
  return raw && VALID_TYPES.includes(raw as FollowUpType) ? (raw as FollowUpType) : 'Call';
}

function normalizeFollowUpStatus(raw?: string): FollowUpStatus {
  return raw && VALID_STATUSES.includes(raw as FollowUpStatus)
    ? (raw as FollowUpStatus)
    : 'Pending';
}

function mapDocToFollowUp(docId: string, data: DocumentData): FollowUp {
  const createdAt = typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString();
  const scheduledDate =
    typeof data.scheduledDate === 'string' && data.scheduledDate
      ? data.scheduledDate
      : getLocalDateString();

  return {
    id: docId,
    monthKey: data.monthKey || deriveMonthKey(scheduledDate),
    leadId: String(data.leadId || ''),
    leadName: String(data.leadName || 'Customer'),
    propertyName: data.propertyName ? String(data.propertyName) : undefined,
    agentId: String(data.agentId || ''),
    agentName: String(data.agentName || 'Unassigned'),
    scheduledDate,
    scheduledTime: String(data.scheduledTime || '11:00 AM'),
    type: normalizeFollowUpType(data.type),
    status: normalizeFollowUpStatus(data.status),
    notes: String(data.notes || ''),
    feedback: data.feedback ?? null,
    nextFollowUpDate: data.nextFollowUpDate ?? null,
    completedAt: data.completedAt ?? null,
    createdAt,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : createdAt,
  };
}

/** Builds a normalized FollowUp document payload ready for Firestore. */
export function buildFollowUpPayload(input: Partial<FollowUp>): FollowUp {
  const now = new Date().toISOString();
  const id = input.id || generateId('FLP');
  const scheduledDate = input.scheduledDate || getLocalDateString();
  const status = normalizeFollowUpStatus(input.status);
  const type = normalizeFollowUpType(input.type);

  return {
    id,
    monthKey: input.monthKey || deriveMonthKey(scheduledDate),
    leadId: String(input.leadId || '').trim(),
    leadName: String(input.leadName || 'Customer').trim() || 'Customer',
    propertyName: input.propertyName ? String(input.propertyName).trim() : undefined,
    agentId: String(input.agentId || '').trim(),
    agentName: String(input.agentName || 'Unassigned').trim() || 'Unassigned',
    scheduledDate,
    scheduledTime: String(input.scheduledTime || '11:00 AM'),
    type,
    status,
    notes: String(input.notes || `Follow-up ${type} scheduled`).trim(),
    feedback: input.feedback ?? null,
    nextFollowUpDate: input.nextFollowUpDate ?? null,
    completedAt: status === 'Completed' ? input.completedAt || now : null,
    createdAt: input.createdAt || now,
    updatedAt: input.updatedAt || now,
  };
}

async function syncCustomerFollowUpTimeline(
  db: Firestore,
  leadId: string,
  options: {
    followUpDate?: string | null;
    promoteNewToContacted?: boolean;
    noteText?: string;
    activityDescription: string;
    actorName: string;
  }
): Promise<Lead | null> {
  if (!leadId) return null;

  const custRef = doc(db, CUSTOMERS_COLLECTION, leadId);
  const snap = await getDoc(custRef);
  if (!snap.exists()) return null;

  const prev = mapDocToCustomer(snap.id, snap.data());
  const now = new Date().toISOString();
  const nextStatus: LeadStatus =
    options.promoteNewToContacted && prev.status === 'New' ? 'Contacted' : prev.status;

  const newNote: LeadNote | null = options.noteText
    ? {
        id: `note-${Date.now()}`,
        text: options.noteText,
        createdAt: now,
        authorName: options.actorName,
        stage: nextStatus,
      }
    : null;

  const newActivity: LeadActivity = {
    id: `act-${Date.now()}`,
    type: 'followup_created',
    description: options.activityDescription,
    timestamp: now,
    userName: options.actorName,
  };

  const updatedCustomer: Lead = {
    ...prev,
    status: nextStatus,
    followUpDate:
      options.followUpDate !== undefined
        ? options.followUpDate || undefined
        : prev.followUpDate,
    updatedAt: now,
    notes: newNote ? [newNote, ...prev.notes] : prev.notes,
    activities: [newActivity, ...prev.activities],
  };

  const batch = writeBatch(db);
  batch.set(custRef, sanitizeForFirestore(updatedCustomer));
  if (newNote) {
    batch.set(
      doc(db, CUSTOMERS_COLLECTION, leadId, 'notes', newNote.id),
      sanitizeForFirestore(newNote)
    );
  }
  batch.set(
    doc(db, CUSTOMERS_COLLECTION, leadId, 'activities', newActivity.id),
    sanitizeForFirestore(newActivity)
  );
  await batch.commit();

  if (nextStatus !== prev.status) {
    await rebuildMonthlyStats(db, updatedCustomer.monthKey || deriveMonthKey(updatedCustomer.createdAt));
  }

  return updatedCustomer;
}

/** Lists follow-ups from Firestore (supports monthKey partition filter without composite index). */
export async function listFollowUpsFromFirestore(monthKey?: string): Promise<FollowUp[]> {
  const db = getFirestoreDb();
  const snap =
    monthKey && monthKey !== 'ALL'
      ? await getDocs(
          query(collection(db, FOLLOWUPS_COLLECTION), where('monthKey', '==', monthKey))
        )
      : await getDocs(collection(db, FOLLOWUPS_COLLECTION));

  return snap.docs
    .map((d) => mapDocToFollowUp(d.id, d.data()))
    .sort((a, b) => {
      const dateCmp = a.scheduledDate.localeCompare(b.scheduledDate);
      if (dateCmp !== 0) return dateCmp;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
}

/** Creates a follow-up in Firestore and syncs the linked customer record. */
export async function createFollowUpInFirestore(
  input: Partial<FollowUp>,
  actorName: string
): Promise<{ followUp: FollowUp; updatedCustomer: Lead | null }> {
  const db = getFirestoreDb();
  const followUp = buildFollowUpPayload(input);
  await setDoc(doc(db, FOLLOWUPS_COLLECTION, followUp.id), sanitizeForFirestore(followUp));

  const updatedCustomer = await syncCustomerFollowUpTimeline(db, followUp.leadId, {
    followUpDate: followUp.scheduledDate,
    promoteNewToContacted: true,
    noteText: `Follow-up scheduled (${followUp.type}) for ${followUp.scheduledDate} ${followUp.scheduledTime}: ${followUp.notes}`,
    activityDescription: `Scheduled ${followUp.type} follow-up for ${followUp.scheduledDate} at ${followUp.scheduledTime}`,
    actorName: actorName || followUp.agentName,
  });

  return { followUp, updatedCustomer };
}

/** Updates a follow-up (complete, reschedule, cancel) in Firestore and syncs customer timeline. */
export async function updateFollowUpInFirestore(
  id: string,
  updates: Partial<FollowUp>,
  actorName: string
): Promise<{ followUp: FollowUp; updatedCustomer: Lead | null } | null> {
  const db = getFirestoreDb();
  const docRef = doc(db, FOLLOWUPS_COLLECTION, id);
  const existingSnap = await getDoc(docRef);
  if (!existingSnap.exists()) return null;

  const prev = mapDocToFollowUp(id, existingSnap.data());
  const now = new Date().toISOString();
  const nextScheduledDate = updates.scheduledDate || prev.scheduledDate;
  const nextStatus = updates.status ? normalizeFollowUpStatus(updates.status) : prev.status;

  const merged: FollowUp = {
    ...prev,
    ...updates,
    id,
    scheduledDate: nextScheduledDate,
    monthKey: deriveMonthKey(nextScheduledDate),
    type: updates.type ? normalizeFollowUpType(updates.type) : prev.type,
    status: nextStatus,
    feedback: updates.feedback !== undefined ? updates.feedback : prev.feedback ?? null,
    nextFollowUpDate:
      updates.nextFollowUpDate !== undefined ? updates.nextFollowUpDate : prev.nextFollowUpDate ?? null,
    completedAt:
      nextStatus === 'Completed'
        ? updates.completedAt || prev.completedAt || now
        : null,
    updatedAt: now,
  };

  await setDoc(docRef, sanitizeForFirestore(merged));

  let updatedCustomer: Lead | null = null;
  if (merged.leadId) {
    if (nextStatus === 'Completed' && prev.status !== 'Completed') {
      const feedbackNote = merged.feedback
        ? `Follow-up completed (${merged.type}): ${merged.feedback}`
        : `Follow-up completed (${merged.type})`;
      updatedCustomer = await syncCustomerFollowUpTimeline(db, merged.leadId, {
        followUpDate: merged.nextFollowUpDate || undefined,
        noteText: feedbackNote,
        activityDescription: feedbackNote,
        actorName: actorName || merged.agentName,
      });
    } else if (nextStatus === 'Cancelled' && prev.status !== 'Cancelled') {
      updatedCustomer = await syncCustomerFollowUpTimeline(db, merged.leadId, {
        activityDescription: `Cancelled ${merged.type} follow-up originally set for ${prev.scheduledDate}`,
        actorName: actorName || merged.agentName,
      });
    } else if (
      updates.scheduledDate &&
      updates.scheduledDate !== prev.scheduledDate &&
      nextStatus !== 'Completed'
    ) {
      updatedCustomer = await syncCustomerFollowUpTimeline(db, merged.leadId, {
        followUpDate: merged.scheduledDate,
        activityDescription: `Rescheduled ${merged.type} follow-up to ${merged.scheduledDate} at ${merged.scheduledTime}`,
        actorName: actorName || merged.agentName,
      });
    }
  }

  return { followUp: merged, updatedCustomer };
}

/** Deletes a follow-up document from Firestore. */
export async function deleteFollowUpFromFirestore(id: string): Promise<boolean> {
  const db = getFirestoreDb();
  const docRef = doc(db, FOLLOWUPS_COLLECTION, id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return false;
  await deleteDoc(docRef);
  return true;
}
