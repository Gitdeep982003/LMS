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
import { getLocalDateString } from '@/lib/followup-helpers';
import {
  Booking,
  BookingStatus,
  Lead,
  LeadActivity,
  LeadNote,
  PaymentStatus,
} from '@/types';
import { generateId } from '@/lib/utils';

export const BOOKINGS_COLLECTION = 'bookings';

const VALID_BOOKING_STATUSES: BookingStatus[] = ['Confirmed', 'Under Review', 'Cancelled'];
const VALID_PAYMENT_STATUSES: PaymentStatus[] = ['Pending', 'Partial', 'Completed'];
const VALID_PAYMENT_METHODS: Array<Booking['paymentMethod']> = [
  'Bank Transfer',
  'Cheque',
  'UPI',
  'Demand Draft',
];

function normalizeBookingStatus(raw?: string): BookingStatus {
  return raw && VALID_BOOKING_STATUSES.includes(raw as BookingStatus)
    ? (raw as BookingStatus)
    : 'Confirmed';
}

function normalizePaymentStatus(raw?: string): PaymentStatus {
  return raw && VALID_PAYMENT_STATUSES.includes(raw as PaymentStatus)
    ? (raw as PaymentStatus)
    : 'Completed';
}

function normalizePaymentMethod(raw?: string): Booking['paymentMethod'] {
  return raw && VALID_PAYMENT_METHODS.includes(raw as Booking['paymentMethod'])
    ? (raw as Booking['paymentMethod'])
    : 'Bank Transfer';
}

function mapDocToBooking(docId: string, data: DocumentData): Booking {
  const createdAt = typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString();
  const bookingDate =
    typeof data.bookingDate === 'string' && data.bookingDate
      ? data.bookingDate
      : getLocalDateString();

  return {
    id: docId,
    monthKey: data.monthKey || deriveMonthKey(bookingDate),
    leadId: String(data.leadId || ''),
    customerName: String(data.customerName || 'Customer'),
    customerPhone: String(data.customerPhone || ''),
    customerEmail: String(data.customerEmail || ''),
    propertyId: String(data.propertyId || ''),
    propertyName: String(data.propertyName || 'Property'),
    propertyPrice: Math.max(0, Number(data.propertyPrice) || 0),
    bookingAmount: Math.max(0, Number(data.bookingAmount) || 0),
    paymentStatus: normalizePaymentStatus(data.paymentStatus),
    agentId: String(data.agentId || ''),
    agentName: String(data.agentName || 'Unassigned'),
    bookingDate,
    status: normalizeBookingStatus(data.status),
    agreementNumber: String(data.agreementNumber || `AGR-${docId.replace(/\D/g, '').slice(-6) || '000001'}`),
    paymentMethod: normalizePaymentMethod(data.paymentMethod),
    notes: data.notes ?? null,
    createdAt,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : createdAt,
  };
}

/** Builds a normalized Booking payload ready for Firestore persistence. */
export function buildBookingPayload(input: Partial<Booking>): Booking {
  const now = new Date().toISOString();
  const id = input.id || generateId('BKG');
  const bookingDate = input.bookingDate || getLocalDateString();
  const agreementNumber =
    String(input.agreementNumber || '').trim() || `AGR-${Date.now().toString().slice(-6)}`;

  return {
    id,
    monthKey: input.monthKey || deriveMonthKey(bookingDate),
    leadId: String(input.leadId || '').trim(),
    customerName: String(input.customerName || 'Customer').trim() || 'Customer',
    customerPhone: String(input.customerPhone || '').trim(),
    customerEmail: String(input.customerEmail || '').trim(),
    propertyId: String(input.propertyId || '').trim(),
    propertyName: String(input.propertyName || 'Property').trim() || 'Property',
    propertyPrice: Math.max(0, Number(input.propertyPrice) || 0),
    bookingAmount: Math.max(0, Number(input.bookingAmount) || 0),
    paymentStatus: normalizePaymentStatus(input.paymentStatus),
    agentId: String(input.agentId || '').trim(),
    agentName: String(input.agentName || 'Unassigned').trim() || 'Unassigned',
    bookingDate,
    status: normalizeBookingStatus(input.status),
    agreementNumber,
    paymentMethod: normalizePaymentMethod(input.paymentMethod),
    notes: input.notes ? String(input.notes).trim() : null,
    createdAt: input.createdAt || now,
    updatedAt: input.updatedAt || now,
  };
}

async function syncCustomerBookingTimeline(
  db: Firestore,
  leadId: string,
  options: {
    markWon?: boolean;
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
  const nextStatus = options.markWon ? 'Won' : prev.status;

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
    type: 'booked',
    description: options.activityDescription,
    timestamp: now,
    userName: options.actorName,
  };

  const updatedCustomer: Lead = {
    ...prev,
    status: nextStatus,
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

/** Updates a property doc in Firestore if it exists (safe forward-compatibility before Properties migration). */
async function syncPropertyStatusIfPresent(
  db: Firestore,
  propertyId: string,
  status: 'Available' | 'Booked'
) {
  if (!propertyId) return;
  const propRef = doc(db, 'properties', propertyId);
  const propSnap = await getDoc(propRef);
  if (propSnap.exists()) {
    await setDoc(propRef, { ...propSnap.data(), status, updatedAt: new Date().toISOString() });
  }
}

/** Lists bookings from Firestore (supports monthKey single-field query). */
export async function listBookingsFromFirestore(monthKey?: string): Promise<Booking[]> {
  const db = getFirestoreDb();
  const snap =
    monthKey && monthKey !== 'ALL'
      ? await getDocs(
          query(collection(db, BOOKINGS_COLLECTION), where('monthKey', '==', monthKey))
        )
      : await getDocs(collection(db, BOOKINGS_COLLECTION));

  return snap.docs
    .map((d) => mapDocToBooking(d.id, d.data()))
    .sort((a, b) => {
      const dateCmp = b.bookingDate.localeCompare(a.bookingDate);
      if (dateCmp !== 0) return dateCmp;
      return (
        new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
    });
}

/** Creates a booking in Firestore and marks the linked customer Won. */
export async function createBookingInFirestore(
  input: Partial<Booking>,
  actorName: string
): Promise<{ booking: Booking; updatedCustomer: Lead | null }> {
  const db = getFirestoreDb();
  const booking = buildBookingPayload(input);
  await setDoc(doc(db, BOOKINGS_COLLECTION, booking.id), sanitizeForFirestore(booking));

  const updatedCustomer = await syncCustomerBookingTimeline(db, booking.leadId, {
    markWon: booking.status !== 'Cancelled',
    noteText: `Booking ${booking.status}! Agreement #${booking.agreementNumber} for ${booking.propertyName}. Advance: ₹${booking.bookingAmount.toLocaleString('en-IN')}`,
    activityDescription: `Booking #${booking.agreementNumber} (${booking.status}) created for ${booking.propertyName}`,
    actorName: actorName || booking.agentName,
  });

  if (booking.status !== 'Cancelled') {
    await syncPropertyStatusIfPresent(db, booking.propertyId, 'Booked');
  }

  return { booking, updatedCustomer };
}

/** Updates booking status, payment status, or metadata in Firestore. */
export async function updateBookingInFirestore(
  id: string,
  updates: Partial<Booking>,
  actorName: string
): Promise<{ booking: Booking; updatedCustomer: Lead | null } | null> {
  const db = getFirestoreDb();
  const docRef = doc(db, BOOKINGS_COLLECTION, id);
  const existingSnap = await getDoc(docRef);
  if (!existingSnap.exists()) return null;

  const prev = mapDocToBooking(id, existingSnap.data());
  const now = new Date().toISOString();
  const nextDate = updates.bookingDate || prev.bookingDate;
  const nextStatus = updates.status ? normalizeBookingStatus(updates.status) : prev.status;
  const nextPaymentStatus = updates.paymentStatus
    ? normalizePaymentStatus(updates.paymentStatus)
    : prev.paymentStatus;

  const merged: Booking = {
    ...prev,
    ...updates,
    id,
    bookingDate: nextDate,
    monthKey: deriveMonthKey(nextDate),
    status: nextStatus,
    paymentStatus: nextPaymentStatus,
    paymentMethod: updates.paymentMethod
      ? normalizePaymentMethod(updates.paymentMethod)
      : prev.paymentMethod,
    updatedAt: now,
  };

  await setDoc(docRef, sanitizeForFirestore(merged));

  if (nextStatus !== prev.status) {
    await syncPropertyStatusIfPresent(
      db,
      merged.propertyId,
      nextStatus === 'Cancelled' ? 'Available' : 'Booked'
    );
  }

  let updatedCustomer: Lead | null = null;
  if (merged.leadId) {
    const changes: string[] = [];
    if (nextStatus !== prev.status) {
      changes.push(`status changed to ${nextStatus}`);
    }
    if (nextPaymentStatus !== prev.paymentStatus) {
      changes.push(`payment updated to ${nextPaymentStatus}`);
    }
    if (changes.length > 0) {
      updatedCustomer = await syncCustomerBookingTimeline(db, merged.leadId, {
        markWon: nextStatus !== 'Cancelled' && prev.status === 'Cancelled',
        activityDescription: `Booking #${merged.agreementNumber}: ${changes.join(', ')}`,
        actorName: actorName || merged.agentName,
      });
    }
  }

  return { booking: merged, updatedCustomer };
}

/** Deletes a booking from Firestore and restores property availability if present. */
export async function deleteBookingFromFirestore(
  id: string,
  actorName: string
): Promise<{ propertyId: string; updatedCustomer: Lead | null } | null> {
  const db = getFirestoreDb();
  const docRef = doc(db, BOOKINGS_COLLECTION, id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return null;

  const booking = mapDocToBooking(id, snap.data());
  await deleteDoc(docRef);

  await syncPropertyStatusIfPresent(db, booking.propertyId, 'Available');

  const updatedCustomer = await syncCustomerBookingTimeline(db, booking.leadId, {
    activityDescription: `Deleted booking #${booking.agreementNumber} (${booking.propertyName})`,
    actorName: actorName || booking.agentName,
  });

  return { propertyId: booking.propertyId, updatedCustomer };
}
