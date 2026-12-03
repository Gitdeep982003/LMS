import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  DocumentData,
} from 'firebase/firestore';
import { getFirestoreDb } from '@/lib/firebase';
import { sanitizeForFirestore } from '@/lib/customers-firestore';
import { buildAgentInitialsAvatar } from '@/lib/agent-metrics';
import { SalesAgent, UserRole } from '@/types';
import { generateId } from '@/lib/utils';

export const AGENTS_COLLECTION = 'agents';

const VALID_ROLES: UserRole[] = ['Admin', 'Sales Manager', 'Sales Executive'];
const VALID_STATUSES: Array<SalesAgent['status']> = ['Active', 'On Leave', 'Inactive'];

function normalizeRole(raw?: string): UserRole {
  return raw && VALID_ROLES.includes(raw as UserRole) ? (raw as UserRole) : 'Sales Executive';
}

function normalizeAgentStatus(raw?: string): SalesAgent['status'] {
  return raw && VALID_STATUSES.includes(raw as SalesAgent['status'])
    ? (raw as SalesAgent['status'])
    : 'Active';
}

function mapDocToAgent(docId: string, data: DocumentData): SalesAgent {
  const name = String(data.name || 'Sales Executive').trim() || 'Sales Executive';
  const createdAt = typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString();
  return {
    id: docId,
    name,
    email: String(data.email || '').trim(),
    phone: String(data.phone || '').trim(),
    role: normalizeRole(data.role),
    avatar: String(data.avatar || '').trim() || buildAgentInitialsAvatar(name),
    activeLeadsCount: Number(data.activeLeadsCount) || 0,
    convertedLeadsCount: Number(data.convertedLeadsCount) || 0,
    totalSalesValue: Number(data.totalSalesValue) || 0,
    status: normalizeAgentStatus(data.status),
    maxLeadCapacity: Math.max(1, Number(data.maxLeadCapacity) || 25),
    department: String(data.department || 'Residential Sales').trim() || 'Residential Sales',
    createdAt,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : createdAt,
  };
}

/** Builds a sanitized SalesAgent document payload for Firestore. */
export function buildAgentPayload(input: Partial<SalesAgent>): SalesAgent {
  const now = new Date().toISOString();
  const id = input.id || generateId('AGT');
  const name = String(input.name || 'New Executive').trim() || 'New Executive';
  const capacity = Math.max(1, Math.round(Number(input.maxLeadCapacity) || 25));

  return {
    id,
    name,
    email: String(input.email || '').trim(),
    phone: String(input.phone || '+91 90000 00000').trim(),
    role: normalizeRole(input.role),
    avatar: String(input.avatar || '').trim() || buildAgentInitialsAvatar(name),
    activeLeadsCount: 0,
    convertedLeadsCount: 0,
    totalSalesValue: 0,
    status: normalizeAgentStatus(input.status),
    maxLeadCapacity: capacity,
    department: String(input.department || 'Residential Sales').trim() || 'Residential Sales',
    createdAt: input.createdAt || now,
    updatedAt: input.updatedAt || now,
  };
}

/** Lists all sales team members from Firestore sorted alphabetically by name. */
export async function listAgentsFromFirestore(): Promise<SalesAgent[]> {
  const db = getFirestoreDb();
  const snap = await getDocs(collection(db, AGENTS_COLLECTION));
  return snap.docs
    .map((d) => mapDocToAgent(d.id, d.data()))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Creates a sales team member document in Firestore. */
export async function createAgentInFirestore(input: Partial<SalesAgent>): Promise<SalesAgent> {
  const db = getFirestoreDb();
  const agent = buildAgentPayload(input);
  await setDoc(doc(db, AGENTS_COLLECTION, agent.id), sanitizeForFirestore(agent));
  return agent;
}

/** Updates an existing sales team member in Firestore. */
export async function updateAgentInFirestore(
  id: string,
  updates: Partial<SalesAgent>
): Promise<SalesAgent | null> {
  const db = getFirestoreDb();
  const docRef = doc(db, AGENTS_COLLECTION, id);
  const existing = await getDoc(docRef);
  if (!existing.exists()) return null;

  const prev = mapDocToAgent(id, existing.data());
  const nextName =
    updates.name !== undefined ? String(updates.name).trim() || prev.name : prev.name;

  const merged: SalesAgent = {
    ...prev,
    ...updates,
    id,
    name: nextName,
    email: updates.email !== undefined ? String(updates.email).trim() : prev.email,
    phone: updates.phone !== undefined ? String(updates.phone).trim() : prev.phone,
    role: updates.role ? normalizeRole(updates.role) : prev.role,
    status: updates.status ? normalizeAgentStatus(updates.status) : prev.status,
    department:
      updates.department !== undefined
        ? String(updates.department).trim() || prev.department
        : prev.department,
    maxLeadCapacity:
      updates.maxLeadCapacity !== undefined
        ? Math.max(1, Math.round(Number(updates.maxLeadCapacity) || prev.maxLeadCapacity))
        : prev.maxLeadCapacity,
    avatar:
      updates.avatar !== undefined
        ? String(updates.avatar).trim() || buildAgentInitialsAvatar(nextName)
        : prev.avatar || buildAgentInitialsAvatar(nextName),
    updatedAt: new Date().toISOString(),
  };

  await setDoc(docRef, sanitizeForFirestore(merged));
  return merged;
}

/** Deletes a sales team member document from Firestore. */
export async function deleteAgentFromFirestore(id: string): Promise<boolean> {
  const db = getFirestoreDb();
  const docRef = doc(db, AGENTS_COLLECTION, id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return false;
  await deleteDoc(docRef);
  return true;
}
