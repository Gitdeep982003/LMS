import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  Lead,
  Property,
  SalesAgent,
  FollowUp,
  SiteVisit,
  Booking,
  UserSession,
  LeadStatus,
  MonthlyStats,
} from '@/types';
import {
  initialProperties,
  initialSiteVisits,
  defaultUserSessions,
} from '@/data/initialData';
import { generateId } from '@/lib/utils';
import { getLocalDateString } from '@/lib/followup-helpers';
import {
  apiListCustomers,
  apiCreateCustomer,
  apiUpdateCustomer,
  apiDeleteCustomer,
  apiAddCustomerNote,
  apiBulkAssignCustomers,
  apiBulkImportCustomers,
} from '@/lib/customers-api';
import {
  apiListAgents,
  apiCreateAgent,
  apiUpdateAgent,
  apiDeleteAgent,
} from '@/lib/agents-api';
import {
  apiListFollowUps,
  apiCreateFollowUp,
  apiUpdateFollowUp,
  apiDeleteFollowUp,
} from '@/lib/followups-api';
import {
  apiListBookings,
  apiCreateBooking,
  apiUpdateBooking,
  apiDeleteBooking,
} from '@/lib/bookings-api';
import {
  reconcileAgentMetrics,
  buildAgentInitialsAvatar,
} from '@/lib/agent-metrics';

const VALID_STAGES: LeadStatus[] = [
  'New',
  'Contacted',
  'Qualified',
  'Site Visit',
  'Negotiation',
  'Won',
  'Lost',
];

function normalizeClientStatus(raw?: string): LeadStatus {
  if (raw && VALID_STAGES.includes(raw as LeadStatus)) return raw as LeadStatus;
  if (raw === 'Follow-up') return 'Contacted';
  if (raw === 'Interested') return 'Qualified';
  if (raw === 'Site Visit Scheduled' || raw === 'Site Visited') return 'Site Visit';
  if (raw === 'Booked' || raw === 'Converted') return 'Won';
  return 'New';
}

function getMonthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

interface LmsState {
  leads: Lead[];
  monthlyStats: MonthlyStats[];
  selectedMonthKey: string; // e.g. '2026-11' or 'ALL'
  isLoadingCustomers: boolean;
  firestoreStatus: 'idle' | 'syncing' | 'connected' | 'error';
  firestoreError: string | null;
  isDbEmpty: boolean;
  isLoadingAgents: boolean;
  agentsStatus: 'idle' | 'syncing' | 'connected' | 'error';
  agentsError: string | null;
  followUpsSelectedMonthKey: string;
  isLoadingFollowUps: boolean;
  followUpsStatus: 'idle' | 'syncing' | 'connected' | 'error';
  followUpsError: string | null;
  bookingsSelectedMonthKey: string;
  isLoadingBookings: boolean;
  bookingsStatus: 'idle' | 'syncing' | 'connected' | 'error';
  bookingsError: string | null;
  properties: Property[];
  agents: SalesAgent[];
  followUps: FollowUp[];
  siteVisits: SiteVisit[];
  bookings: Booking[];
  currentUser: UserSession;

  // UI filter states
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  setSelectedMonthKey: (monthKey: string) => void;
  setFollowUpsSelectedMonthKey: (monthKey: string) => void;
  setBookingsSelectedMonthKey: (monthKey: string) => void;

  // Firestore Sync actions
  fetchCustomersFromDb: (monthKey?: string) => Promise<void>;
  fetchAgentsFromDb: () => Promise<void>;
  fetchFollowUpsFromDb: (monthKey?: string) => Promise<void>;
  fetchBookingsFromDb: (monthKey?: string) => Promise<void>;

  // Actions
  setCurrentUser: (user: UserSession) => void;
  switchUserRole: (roleKey: 'admin' | 'manager' | 'executive') => void;

  // Lead actions (awaitable Firestore-persisted with optimistic rollback on error)
  addLead: (leadData: Partial<Lead>) => Promise<Lead>;
  updateLead: (id: string, updates: Partial<Lead>) => Promise<void>;
  deleteLead: (id: string) => Promise<void>;
  assignLead: (leadId: string, agentId: string, agentName: string) => Promise<void>;
  unassignLead: (leadId: string) => Promise<void>;
  bulkAssignLeads: (leadIds: string[], agentId: string, agentName: string) => Promise<void>;
  addLeadNote: (leadId: string, noteText: string, authorName?: string) => Promise<void>;
  updateLeadStatus: (leadId: string, newStatus: LeadStatus, lostReason?: string) => Promise<void>;
  importLeads: (imported: Partial<Lead>[]) => Promise<number>;

  // Property actions
  addProperty: (propertyData: Partial<Property>) => Property;
  updateProperty: (id: string, updates: Partial<Property>) => void;
  deleteProperty: (id: string) => void;

  // Follow-up actions (awaitable Firestore-persisted with automatic rollback)
  addFollowUp: (followUpData: Partial<FollowUp>) => Promise<FollowUp>;
  updateFollowUp: (id: string, updates: Partial<FollowUp>) => Promise<void>;
  deleteFollowUp: (id: string) => Promise<void>;

  // Site Visit actions
  addSiteVisit: (visitData: Partial<SiteVisit>) => SiteVisit;
  updateSiteVisit: (id: string, updates: Partial<SiteVisit>) => void;
  deleteSiteVisit: (id: string) => void;

  // Booking actions (awaitable Firestore-persisted with automatic rollback)
  addBooking: (bookingData: Partial<Booking>) => Promise<Booking>;
  updateBooking: (id: string, updates: Partial<Booking>) => Promise<void>;
  deleteBooking: (id: string) => Promise<void>;

  // Agent actions (awaitable Firestore-persisted with optimistic rollback on error)
  addAgent: (agentData: Partial<SalesAgent>) => Promise<SalesAgent>;
  updateAgent: (id: string, updates: Partial<SalesAgent>) => Promise<void>;
  deleteAgent: (id: string) => Promise<void>;

  // System actions
  resetDemoData: () => void;
}

export const useLmsStore = create<LmsState>()(
  persist(
    (set, get) => {
      // Shared Firestore sync runner with automatic rollback if DB write fails
      const runStatusSync = async <T>(
        statusKey: 'firestoreStatus' | 'agentsStatus' | 'followUpsStatus' | 'bookingsStatus',
        errorKey: 'firestoreError' | 'agentsError' | 'followUpsError' | 'bookingsError',
        task: Promise<T>,
        rollbackSnapshot?: Partial<LmsState>,
        onSuccessExtra?: Partial<LmsState>
      ): Promise<T> => {
        set({ [statusKey]: 'syncing', [errorKey]: null } as Partial<LmsState>);
        try {
          const result = await task;
          set({
            [statusKey]: 'connected',
            [errorKey]: null,
            ...(onSuccessExtra || {}),
          } as Partial<LmsState>);
          return result;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Firestore sync failed';
          set({
            ...(rollbackSnapshot || {}),
            [statusKey]: 'error',
            [errorKey]: msg,
          } as Partial<LmsState>);
          throw err;
        }
      };

      const runDbSync = <T>(
        task: Promise<T>,
        rollbackSnapshot?: Partial<Pick<LmsState, 'leads' | 'agents' | 'followUps' | 'siteVisits'>>
      ) => runStatusSync('firestoreStatus', 'firestoreError', task, rollbackSnapshot, { isDbEmpty: false });

      const runAgentDbSync = <T>(
        task: Promise<T>,
        rollbackSnapshot?: Partial<Pick<LmsState, 'agents'>>
      ) => runStatusSync('agentsStatus', 'agentsError', task, rollbackSnapshot);

      const runFollowUpDbSync = <T>(
        task: Promise<T>,
        rollbackSnapshot?: Partial<Pick<LmsState, 'followUps' | 'leads' | 'agents'>>
      ) => runStatusSync('followUpsStatus', 'followUpsError', task, rollbackSnapshot);

      const runBookingDbSync = <T>(
        task: Promise<T>,
        rollbackSnapshot?: Partial<Pick<LmsState, 'bookings' | 'properties' | 'leads' | 'agents'>>
      ) => runStatusSync('bookingsStatus', 'bookingsError', task, rollbackSnapshot);

      return {
        leads: [],
        monthlyStats: [],
        selectedMonthKey: 'ALL',
        isLoadingCustomers: false,
        firestoreStatus: 'idle',
        firestoreError: null,
        isDbEmpty: false,
        isLoadingAgents: false,
        agentsStatus: 'idle',
        agentsError: null,
        followUpsSelectedMonthKey: 'ALL',
        isLoadingFollowUps: false,
        followUpsStatus: 'idle',
        followUpsError: null,
        bookingsSelectedMonthKey: 'ALL',
        isLoadingBookings: false,
        bookingsStatus: 'idle',
        bookingsError: null,
        properties: initialProperties,
        agents: [],
        followUps: [],
        siteVisits: initialSiteVisits,
        bookings: [],
        currentUser: defaultUserSessions.admin,
        searchQuery: '',

        setSearchQuery: (query) => set({ searchQuery: query }),
        setSelectedMonthKey: (monthKey) => set({ selectedMonthKey: monthKey }),
        setFollowUpsSelectedMonthKey: (monthKey) => set({ followUpsSelectedMonthKey: monthKey }),
        setBookingsSelectedMonthKey: (monthKey) => set({ bookingsSelectedMonthKey: monthKey }),

        fetchCustomersFromDb: async (monthKey) => {
          const targetMonth = monthKey ?? get().selectedMonthKey ?? 'ALL';
          set({ isLoadingCustomers: true, firestoreStatus: 'syncing', firestoreError: null, selectedMonthKey: targetMonth });
          try {
            const res = await apiListCustomers({ monthKey: targetMonth });
            const hasStats = res.monthlyStats && res.monthlyStats.length > 0;
            const normalized = res.customers.map((c) => ({
              ...c,
              status: normalizeClientStatus(c.status),
              monthKey: c.monthKey || getMonthKey(c.createdAt),
            }));

            set((state) => ({
              leads: normalized,
              agents: reconcileAgentMetrics(state.agents, normalized),
              monthlyStats: res.monthlyStats || [],
              isLoadingCustomers: false,
              firestoreStatus: 'connected',
              firestoreError: null,
              isDbEmpty: normalized.length === 0 && !hasStats,
            }));
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Unable to reach Firestore';
            set({
              leads: [],
              isLoadingCustomers: false,
              firestoreStatus: 'error',
              firestoreError: msg,
            });
          }
        },

        fetchAgentsFromDb: async () => {
          set({ isLoadingAgents: true, agentsStatus: 'syncing', agentsError: null });
          try {
            const res = await apiListAgents();
            set((state) => ({
              agents: reconcileAgentMetrics(res.agents, state.leads),
              isLoadingAgents: false,
              agentsStatus: 'connected',
              agentsError: null,
            }));
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Unable to load sales executives from Firestore';
            set({
              isLoadingAgents: false,
              agentsStatus: 'error',
              agentsError: msg,
            });
          }
        },

        fetchFollowUpsFromDb: async (monthKey) => {
          const targetMonth = monthKey ?? get().followUpsSelectedMonthKey ?? 'ALL';
          set({
            isLoadingFollowUps: true,
            followUpsStatus: 'syncing',
            followUpsError: null,
            followUpsSelectedMonthKey: targetMonth,
          });
          try {
            const res = await apiListFollowUps(targetMonth);
            set({
              followUps: res.followUps,
              isLoadingFollowUps: false,
              followUpsStatus: 'connected',
              followUpsError: null,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Unable to load follow-ups from Firestore';
            set({
              isLoadingFollowUps: false,
              followUpsStatus: 'error',
              followUpsError: msg,
            });
          }
        },

        fetchBookingsFromDb: async (monthKey) => {
          const targetMonth = monthKey ?? get().bookingsSelectedMonthKey ?? 'ALL';
          set({
            isLoadingBookings: true,
            bookingsStatus: 'syncing',
            bookingsError: null,
            bookingsSelectedMonthKey: targetMonth,
          });
          try {
            const res = await apiListBookings(targetMonth);
            const activeBookedPropIds = new Set(
              res.bookings
                .filter((b) => b.status !== 'Cancelled' && b.propertyId)
                .map((b) => b.propertyId)
            );
            set((state) => ({
              bookings: res.bookings,
              properties: state.properties.map((p) =>
                activeBookedPropIds.has(p.id) && p.status === 'Available'
                  ? { ...p, status: 'Booked' as const }
                  : p
              ),
              isLoadingBookings: false,
              bookingsStatus: 'connected',
              bookingsError: null,
            }));
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Unable to load bookings from Firestore';
            set({
              isLoadingBookings: false,
              bookingsStatus: 'error',
              bookingsError: msg,
            });
          }
        },

        setCurrentUser: (user) => set({ currentUser: user }),

        switchUserRole: (roleKey) => {
          const user = defaultUserSessions[roleKey] || defaultUserSessions.admin;
          set({ currentUser: user });
        },

        // Leads
        addLead: async (leadData) => {
          const id = generateId('LMS');
          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const status = normalizeClientStatus(leadData.status || (leadData.assignedAgentId ? 'Contacted' : 'New'));
          const snapshot = { leads: get().leads, agents: get().agents };

          const newLead: Lead = {
            id,
            customerCode: leadData.customerCode || id,
            monthKey: leadData.monthKey || getMonthKey(now),
            name: leadData.name || 'New Lead',
            mobile: leadData.mobile || '+91 90000 00000',
            alternateMobile: leadData.alternateMobile ?? null,
            email: leadData.email || '',
            interestedPropertyId: leadData.interestedPropertyId,
            interestedPropertyName: leadData.interestedPropertyName,
            preferredLocation: leadData.preferredLocation || 'Bengaluru',
            budget: leadData.budget || 5000000,
            propertyType: leadData.propertyType || 'Apartment',
            leadSource: leadData.leadSource || 'Website',
            status,
            lostReason: status === 'Lost' ? (leadData.lostReason ?? null) : null,
            assignedAgentId: leadData.assignedAgentId,
            assignedAgentName: leadData.assignedAgentName,
            assignedAt: leadData.assignedAgentId ? now : null,
            followUpDate: leadData.followUpDate,
            remarks: leadData.remarks || '',
            priority: leadData.priority || 'Medium',
            createdAt: now,
            updatedAt: now,
            createdBy: currentUserName,
            notes: leadData.remarks
              ? [
                {
                  id: `note-${Date.now()}`,
                  text: leadData.remarks,
                  createdAt: now,
                  authorName: currentUserName,
                  stage: status,
                },
              ]
              : [],
            activities: [
              {
                id: `act-${Date.now()}`,
                type: 'status_change',
                description: `Lead created with status: ${status}`,
                timestamp: now,
                userName: currentUserName,
              },
            ],
          };

          set((state) => {
            const nextLeads = [newLead, ...state.leads];
            return {
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });

          const res = await runDbSync(apiCreateCustomer(newLead, currentUserName), snapshot);
          return res.customer;
        },

        updateLead: async (id, updates) => {
          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const snapshot = { leads: get().leads, agents: get().agents };

          set((state) => {
            const prevLead = state.leads.find((l) => l.id === id);
            if (!prevLead) return state;

            const updatedActivities = [...prevLead.activities];
            if (updates.status && updates.status !== prevLead.status) {
              updatedActivities.unshift({
                id: `act-${Date.now()}`,
                type: 'status_change',
                description: `Status changed from ${prevLead.status} to ${updates.status}`,
                timestamp: now,
                userName: currentUserName,
              });
            }

            const hasAgentUpdate = updates.assignedAgentId !== undefined;
            const nextAgentId = hasAgentUpdate
              ? updates.assignedAgentId || undefined
              : prevLead.assignedAgentId;
            const isUnassigning = hasAgentUpdate && !nextAgentId;
            const nextAgentName = isUnassigning
              ? undefined
              : hasAgentUpdate
              ? updates.assignedAgentName || prevLead.assignedAgentName
              : prevLead.assignedAgentName;

            if (hasAgentUpdate && (nextAgentId || '') !== (prevLead.assignedAgentId || '')) {
              updatedActivities.unshift({
                id: `act-${Date.now() + 1}`,
                type: 'assigned',
                description: nextAgentId
                  ? `Reassigned to ${nextAgentName || 'Agent'}`
                  : 'Lead unassigned',
                timestamp: now,
                userName: currentUserName,
              });
            }

            const nextLeads = state.leads.map((l) =>
              l.id === id
                ? {
                  ...l,
                  ...updates,
                  assignedAgentId: nextAgentId,
                  assignedAgentName: nextAgentName,
                  assignedAt: isUnassigning
                    ? null
                    : nextAgentId && nextAgentId !== prevLead.assignedAgentId
                    ? now
                    : l.assignedAt ?? null,
                  status: normalizeClientStatus(updates.status || l.status),
                  updatedAt: now,
                  activities: updatedActivities,
                }
                : l
            );

            return {
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });

          await runDbSync(apiUpdateCustomer(id, updates, currentUserName), snapshot);
        },

        deleteLead: async (id) => {
          const snapshot = {
            leads: get().leads,
            agents: get().agents,
            followUps: get().followUps,
            siteVisits: get().siteVisits,
          };

          set((state) => {
            const nextLeads = state.leads.filter((l) => l.id !== id);
            return {
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
              followUps: state.followUps.filter((f) => f.leadId !== id),
              siteVisits: state.siteVisits.filter((s) => s.leadId !== id),
            };
          });

          await runDbSync(apiDeleteCustomer(id), snapshot);
        },

        assignLead: async (leadId, agentId, agentName) => {
          if (!agentId) {
            return get().unassignLead(leadId);
          }

          const existing = get().leads.find((l) => l.id === leadId);
          if (existing && existing.assignedAgentId === agentId) {
            return;
          }

          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const snapshot = { leads: get().leads, agents: get().agents };

          set((state) => {
            const lead = state.leads.find((l) => l.id === leadId);
            if (!lead) return state;

            const newStatus = normalizeClientStatus(lead.status);
            const updatedActivities = [
              {
                id: `act-${Date.now()}`,
                type: 'assigned' as const,
                description: `Assigned to ${agentName}`,
                timestamp: now,
                userName: currentUserName,
              },
              ...lead.activities,
            ];

            const nextLeads = state.leads.map((l) =>
              l.id === leadId
                ? {
                  ...l,
                  assignedAgentId: agentId,
                  assignedAgentName: agentName,
                  assignedAt: now,
                  status: newStatus,
                  updatedAt: now,
                  activities: updatedActivities,
                }
                : l
            );

            return {
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });

          await runDbSync(
            apiUpdateCustomer(leadId, { assignedAgentId: agentId, assignedAgentName: agentName }, currentUserName),
            snapshot
          );
        },

        unassignLead: async (leadId) => {
          const existing = get().leads.find((l) => l.id === leadId);
          if (!existing || !existing.assignedAgentId) return;

          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const snapshot = { leads: get().leads, agents: get().agents };

          set((state) => {
            const lead = state.leads.find((l) => l.id === leadId);
            if (!lead) return state;

            const nextLeads = state.leads.map((l) =>
              l.id === leadId
                ? {
                  ...l,
                  assignedAgentId: undefined,
                  assignedAgentName: undefined,
                  assignedAt: null,
                  updatedAt: now,
                  activities: [
                    {
                      id: `act-${Date.now()}`,
                      type: 'assigned' as const,
                      description: 'Lead unassigned',
                      timestamp: now,
                      userName: currentUserName,
                    },
                    ...l.activities,
                  ],
                }
                : l
            );

            return {
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });

          await runDbSync(
            apiUpdateCustomer(
              leadId,
              { assignedAgentId: null, assignedAgentName: null },
              currentUserName
            ),
            snapshot
          );
        },

        bulkAssignLeads: async (leadIds, agentId, agentName) => {
          if (leadIds.length === 0) return;

          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const snapshot = { leads: get().leads, agents: get().agents };

          set((state) => {
            const leadIdSet = new Set(leadIds);
            const nextLeads = state.leads.map((l) => {
              if (!leadIdSet.has(l.id)) return l;
              return {
                ...l,
                assignedAgentId: agentId,
                assignedAgentName: agentName,
                assignedAt: now,
                status: normalizeClientStatus(l.status),
                updatedAt: now,
                activities: [
                  {
                    id: `act-${Date.now()}-${l.id}`,
                    type: 'assigned' as const,
                    description: `Assigned in bulk to ${agentName}`,
                    timestamp: now,
                    userName: currentUserName,
                  },
                  ...l.activities,
                ],
              };
            });

            return {
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });

          await runDbSync(apiBulkAssignCustomers(leadIds, agentId, agentName, currentUserName), snapshot);
        },

        addLeadNote: async (leadId, noteText, authorName) => {
          const now = new Date().toISOString();
          const author = authorName || get().currentUser.name;
          const snapshot = { leads: get().leads };

          set((state) => ({
            leads: state.leads.map((l) => {
              if (l.id !== leadId) return l;
              return {
                ...l,
                updatedAt: now,
                notes: [
                  {
                    id: `note-${Date.now()}`,
                    text: noteText,
                    createdAt: now,
                    authorName: author,
                    stage: l.status,
                  },
                  ...l.notes,
                ],
                activities: [
                  {
                    id: `act-${Date.now()}`,
                    type: 'note_added',
                    description: `Note added by ${author}: "${noteText.slice(0, 40)}${noteText.length > 40 ? '...' : ''}"`,
                    timestamp: now,
                    userName: author,
                  },
                  ...l.activities,
                ],
              };
            }),
          }));

          await runDbSync(apiAddCustomerNote(leadId, noteText, author), snapshot);
        },

        updateLeadStatus: async (leadId, newStatus, lostReason) => {
          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const normalizedNext = normalizeClientStatus(newStatus);
          const prevLead = get().leads.find((l) => l.id === leadId);
          if (!prevLead || (prevLead.status === normalizedNext && !lostReason)) return;

          const snapshot = { leads: get().leads, agents: get().agents };

          set((state) => {
            const lead = state.leads.find((l) => l.id === leadId);
            if (!lead) return state;

            const nextLeads = state.leads.map((l) =>
              l.id === leadId
                ? {
                  ...l,
                  status: normalizedNext,
                  lostReason: normalizedNext === 'Lost' ? (lostReason ?? l.lostReason ?? null) : null,
                  updatedAt: now,
                  activities: [
                    {
                      id: `act-${Date.now()}`,
                      type: 'status_change',
                      description: `Status changed to ${normalizedNext}${normalizedNext === 'Lost' && lostReason ? ` (${lostReason})` : ''
                        }`,
                      timestamp: now,
                      userName: currentUserName,
                    },
                    ...l.activities,
                  ],
                }
                : l
            );

            return {
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });

          await runDbSync(
            apiUpdateCustomer(
              leadId,
              {
                status: normalizedNext,
                ...(normalizedNext === 'Lost' && lostReason ? { lostReason } : {}),
              },
              currentUserName
            ),
            snapshot
          );
        },

        importLeads: async (imported) => {
          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const snapshot = { leads: get().leads, agents: get().agents };
          let count = 0;

          const newLeads: Lead[] = imported.map((item, idx) => {
            count++;
            const id = `LMS-${2000 + Math.floor(Math.random() * 8000)}-${idx}`;
            const status = normalizeClientStatus(item.status || 'New');
            return {
              id,
              customerCode: id,
              monthKey: item.monthKey || getMonthKey(now),
              name: item.name || `Imported Lead ${idx + 1}`,
              mobile: item.mobile || '+91 98000 00000',
              alternateMobile: item.alternateMobile ?? null,
              email: item.email || '',
              interestedPropertyName: item.interestedPropertyName || 'General Inquiry',
              preferredLocation: item.preferredLocation || 'Bengaluru',
              budget: item.budget || 5000000,
              propertyType: item.propertyType || 'Apartment',
              leadSource: item.leadSource || 'Website',
              status,
              lostReason: status === 'Lost' ? (item.lostReason ?? null) : null,
              priority: item.priority || 'Medium',
              remarks: item.remarks || 'Imported via spreadsheet batch',
              createdAt: now,
              updatedAt: now,
              createdBy: currentUserName,
              notes: [],
              activities: [
                {
                  id: `act-${Date.now()}-${idx}`,
                  type: 'status_change',
                  description: 'Imported via spreadsheet file',
                  timestamp: now,
                  userName: currentUserName,
                },
              ],
            };
          });

          set((state) => {
            const nextLeads = [...newLeads, ...state.leads];
            return {
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });

          await runDbSync(apiBulkImportCustomers(newLeads, currentUserName), snapshot);
          return count;
        },

        // Properties
        addProperty: (propertyData) => {
          const id = generateId('PROP');
          const newProp: Property = {
            id,
            name: propertyData.name || 'New Property',
            projectName: propertyData.projectName || 'Project',
            type: propertyData.type || 'Apartment',
            location: propertyData.location || 'Bengaluru',
            city: propertyData.city || 'Bengaluru',
            address: propertyData.address || '',
            sqft: propertyData.sqft || 1200,
            price: propertyData.price || 8500000,
            bedrooms: propertyData.bedrooms || 2,
            bathrooms: propertyData.bathrooms || 2,
            description: propertyData.description || '',
            images:
              propertyData.images && propertyData.images.length > 0
                ? propertyData.images
                : ['https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=800&auto=format&fit=crop&q=80'],
            status: propertyData.status || 'Available',
            amenities: propertyData.amenities || ['24/7 Security', 'Power Backup'],
            reraNumber: propertyData.reraNumber,
          };

          set((state) => ({
            properties: [newProp, ...state.properties],
          }));

          return newProp;
        },

        updateProperty: (id, updates) => {
          set((state) => ({
            properties: state.properties.map((p) => (p.id === id ? { ...p, ...updates } : p)),
          }));
        },

        deleteProperty: (id) => {
          set((state) => ({
            properties: state.properties.filter((p) => p.id !== id),
          }));
        },

        // Follow-ups (Firestore-persisted with customer timeline sync)
        addFollowUp: async (data) => {
          const id = generateId('FLP');
          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const scheduledDate = data.scheduledDate || getLocalDateString();
          const snapshot = { followUps: get().followUps, leads: get().leads, agents: get().agents };

          const newFlp: FollowUp = {
            id,
            monthKey: data.monthKey || scheduledDate.slice(0, 7),
            leadId: data.leadId || '',
            leadName: data.leadName || 'Customer',
            propertyName: data.propertyName,
            agentId: data.agentId || '',
            agentName: data.agentName || 'Unassigned',
            scheduledDate,
            scheduledTime: data.scheduledTime || '11:00 AM',
            type: data.type || 'Call',
            status: data.status || 'Pending',
            notes: data.notes || '',
            feedback: data.feedback ?? null,
            nextFollowUpDate: data.nextFollowUpDate ?? null,
            completedAt: data.status === 'Completed' ? now : null,
            createdAt: now,
            updatedAt: now,
          };

          set((state) => {
            const updatedLeads = state.leads.map((l) =>
              l.id === newFlp.leadId
                ? {
                  ...l,
                  followUpDate: newFlp.scheduledDate,
                  status: l.status === 'New' ? ('Contacted' as LeadStatus) : l.status,
                  updatedAt: now,
                  notes: [
                    {
                      id: `note-${Date.now()}`,
                      text: `Follow-up scheduled (${newFlp.type}) for ${newFlp.scheduledDate} ${newFlp.scheduledTime}: ${newFlp.notes}`,
                      createdAt: now,
                      authorName: currentUserName,
                      stage: l.status === 'New' ? ('Contacted' as LeadStatus) : l.status,
                    },
                    ...l.notes,
                  ],
                  activities: [
                    {
                      id: `act-${Date.now()}`,
                      type: 'followup_created',
                      description: `Scheduled ${newFlp.type} follow-up for ${newFlp.scheduledDate} at ${newFlp.scheduledTime}`,
                      timestamp: now,
                      userName: currentUserName,
                    },
                    ...l.activities,
                  ],
                }
                : l
            );

            return {
              followUps: [newFlp, ...state.followUps].sort((a, b) =>
                a.scheduledDate.localeCompare(b.scheduledDate)
              ),
              leads: updatedLeads,
              agents: reconcileAgentMetrics(state.agents, updatedLeads),
            };
          });

          const res = await runFollowUpDbSync(
            apiCreateFollowUp(newFlp, currentUserName),
            snapshot
          );

          set((state) => {
            const nextLeads = res.updatedCustomer
              ? state.leads.map((l) => (l.id === res.updatedCustomer!.id ? res.updatedCustomer! : l))
              : state.leads;
            return {
              followUps: state.followUps
                .map((f) => (f.id === id ? res.followUp : f))
                .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)),
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });

          return res.followUp;
        },

        updateFollowUp: async (id, updates) => {
          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const prevFollowUp = get().followUps.find((f) => f.id === id);
          if (!prevFollowUp) return;

          const snapshot = { followUps: get().followUps, leads: get().leads, agents: get().agents };

          set((state) => {
            const nextScheduledDate = updates.scheduledDate || prevFollowUp.scheduledDate;
            const nextStatus = updates.status || prevFollowUp.status;

            const updatedFollowUps = state.followUps
              .map((f) =>
                f.id === id
                  ? {
                    ...f,
                    ...updates,
                    scheduledDate: nextScheduledDate,
                    monthKey: nextScheduledDate.slice(0, 7),
                    status: nextStatus,
                    completedAt:
                      nextStatus === 'Completed' ? updates.completedAt || f.completedAt || now : null,
                    updatedAt: now,
                  }
                  : f
              )
              .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

            const nextFollowUpDateForLead =
              updates.nextFollowUpDate ||
              (updates.scheduledDate && updates.scheduledDate !== prevFollowUp.scheduledDate
                ? updates.scheduledDate
                : undefined);

            const updatedLeads = nextFollowUpDateForLead && prevFollowUp.leadId
              ? state.leads.map((l) =>
                l.id === prevFollowUp.leadId
                  ? { ...l, followUpDate: nextFollowUpDateForLead, updatedAt: now }
                  : l
              )
              : state.leads;

            return {
              followUps: updatedFollowUps,
              leads: updatedLeads,
            };
          });

          const res = await runFollowUpDbSync(
            apiUpdateFollowUp(id, updates, currentUserName),
            snapshot
          );

          set((state) => {
            const nextLeads = res.updatedCustomer
              ? state.leads.map((l) => (l.id === res.updatedCustomer!.id ? res.updatedCustomer! : l))
              : state.leads;
            return {
              followUps: state.followUps
                .map((f) => (f.id === id ? res.followUp : f))
                .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)),
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });
        },

        deleteFollowUp: async (id) => {
          const snapshot = { followUps: get().followUps };

          set((state) => ({
            followUps: state.followUps.filter((f) => f.id !== id),
          }));

          await runFollowUpDbSync(apiDeleteFollowUp(id), snapshot);
        },

        // Site Visits
        addSiteVisit: (data) => {
          const id = generateId('VISIT');
          const now = new Date().toISOString();
          const newVisit: SiteVisit = {
            id,
            leadId: data.leadId || '',
            leadName: data.leadName || 'Lead',
            propertyId: data.propertyId || '',
            propertyName: data.propertyName || 'Property',
            agentId: data.agentId || get().currentUser.id,
            agentName: data.agentName || get().currentUser.name,
            visitDate: data.visitDate || now.split('T')[0],
            visitTime: data.visitTime || '11:00 AM',
            status: data.status || 'Scheduled',
            remarks: data.remarks || '',
            customerFeedback: data.customerFeedback,
            rating: data.rating,
            createdAt: now,
          };

          set((state) => {
            // Update lead status to Site Visit Scheduled
            const updatedLeads = state.leads.map((l) =>
              l.id === newVisit.leadId
                ? {
                  ...l,
                  status: 'Site Visit' as LeadStatus,
                  interestedPropertyId: newVisit.propertyId,
                  interestedPropertyName: newVisit.propertyName,
                  notes: [
                    {
                      id: `note-${Date.now()}`,
                      text: `Site visit scheduled at ${newVisit.propertyName} for ${newVisit.visitDate} at ${newVisit.visitTime}. ${newVisit.remarks || ''}`,
                      createdAt: now,
                      authorName: newVisit.agentName,
                      stage: 'Site Visit',
                    },
                    ...l.notes,
                  ],
                }
                : l
            );

            return {
              siteVisits: [newVisit, ...state.siteVisits],
              leads: updatedLeads,
            };
          });

          return newVisit;
        },

        updateSiteVisit: (id, updates) => {
          set((state) => {
            const visit = state.siteVisits.find((v) => v.id === id);
            if (!visit) return state;

            let updatedLeads = state.leads;
            if (updates.status === 'Completed' && visit.leadId) {
              updatedLeads = state.leads.map((l) =>
                l.id === visit.leadId ? { ...l, status: 'Site Visit' as LeadStatus } : l
              );
            }

            return {
              siteVisits: state.siteVisits.map((v) => (v.id === id ? { ...v, ...updates } : v)),
              leads: updatedLeads,
            };
          });
        },

        deleteSiteVisit: (id) => {
          set((state) => ({
            siteVisits: state.siteVisits.filter((s) => s.id !== id),
          }));
        },

        // Bookings (Firestore-persisted with customer Won sync & rollback)
        addBooking: async (data) => {
          const id = generateId('BKG');
          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const bookingDate = data.bookingDate || getLocalDateString();
          const agreementNumber =
            data.agreementNumber || `AGR-${Date.now().toString().slice(-6)}`;
          const snapshot = {
            bookings: get().bookings,
            properties: get().properties,
            leads: get().leads,
            agents: get().agents,
          };

          const newBooking: Booking = {
            id,
            monthKey: data.monthKey || bookingDate.slice(0, 7),
            leadId: data.leadId || '',
            customerName: data.customerName || 'Customer',
            customerPhone: data.customerPhone || '',
            customerEmail: data.customerEmail || '',
            propertyId: data.propertyId || '',
            propertyName: data.propertyName || 'Property',
            propertyPrice: Number(data.propertyPrice) || 10000000,
            bookingAmount: Number(data.bookingAmount) || 500000,
            paymentStatus: data.paymentStatus || 'Completed',
            agentId: data.agentId || '',
            agentName: data.agentName || 'Unassigned',
            bookingDate,
            status: data.status || 'Confirmed',
            agreementNumber,
            paymentMethod: data.paymentMethod || 'Bank Transfer',
            notes: data.notes ?? null,
            createdAt: now,
            updatedAt: now,
          };

          set((state) => {
            const updatedProperties =
              newBooking.status !== 'Cancelled' && newBooking.propertyId
                ? state.properties.map((p) =>
                    p.id === newBooking.propertyId ? { ...p, status: 'Booked' as const } : p
                  )
                : state.properties;

            const updatedLeads = state.leads.map((l) =>
              l.id === newBooking.leadId
                ? {
                  ...l,
                  status: newBooking.status !== 'Cancelled' ? ('Won' as LeadStatus) : l.status,
                  updatedAt: now,
                  notes: [
                    {
                      id: `note-${Date.now()}`,
                      text: `Booking ${newBooking.status}! Agreement #${agreementNumber}. Booking Amount: ₹${newBooking.bookingAmount.toLocaleString('en-IN')}`,
                      createdAt: now,
                      authorName: currentUserName,
                      stage: 'Won',
                    },
                    ...l.notes,
                  ],
                  activities: [
                    {
                      id: `act-${Date.now()}`,
                      type: 'booked' as const,
                      description: `Booking #${agreementNumber} (${newBooking.status}) created for ${newBooking.propertyName}`,
                      timestamp: now,
                      userName: currentUserName,
                    },
                    ...l.activities,
                  ],
                }
                : l
            );

            return {
              bookings: [newBooking, ...state.bookings],
              properties: updatedProperties,
              leads: updatedLeads,
              agents: reconcileAgentMetrics(state.agents, updatedLeads),
            };
          });

          const res = await runBookingDbSync(
            apiCreateBooking(newBooking, currentUserName),
            snapshot
          );

          set((state) => {
            const nextLeads = res.updatedCustomer
              ? state.leads.map((l) => (l.id === res.updatedCustomer!.id ? res.updatedCustomer! : l))
              : state.leads;
            return {
              bookings: state.bookings.map((b) => (b.id === id ? res.booking : b)),
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });

          return res.booking;
        },

        updateBooking: async (id, updates) => {
          const now = new Date().toISOString();
          const currentUserName = get().currentUser.name;
          const prevBooking = get().bookings.find((b) => b.id === id);
          if (!prevBooking) return;

          const nextStatus = updates.status || prevBooking.status;
          if (
            prevBooking.status === 'Cancelled' &&
            nextStatus !== 'Cancelled' &&
            prevBooking.propertyId
          ) {
            const prop = get().properties.find((p) => p.id === prevBooking.propertyId);
            const occupiedByOther = get().bookings.some(
              (b) =>
                b.id !== id &&
                b.propertyId === prevBooking.propertyId &&
                b.status !== 'Cancelled'
            );
            if (occupiedByOther || (prop && (prop.status === 'Booked' || prop.status === 'Sold'))) {
              throw new Error(
                `Property "${prevBooking.propertyName}" is already reserved or sold. Cannot reactivate booking.`
              );
            }
          }

          const snapshot = {
            bookings: get().bookings,
            properties: get().properties,
            leads: get().leads,
            agents: get().agents,
          };

          set((state) => {
            const nextBookings = state.bookings.map((b) =>
              b.id === id
                ? {
                  ...b,
                  ...updates,
                  monthKey: (updates.bookingDate || b.bookingDate).slice(0, 7),
                  updatedAt: now,
                }
                : b
            );

            let updatedProperties = state.properties;
            if (updates.status && prevBooking.propertyId) {
              const stillBooked = nextBookings.some(
                (b) => b.propertyId === prevBooking.propertyId && b.status !== 'Cancelled'
              );
              updatedProperties = state.properties.map((p) =>
                p.id === prevBooking.propertyId
                  ? { ...p, status: stillBooked ? ('Booked' as const) : ('Available' as const) }
                  : p
              );
            }

            return {
              bookings: nextBookings,
              properties: updatedProperties,
            };
          });

          const res = await runBookingDbSync(
            apiUpdateBooking(id, updates, currentUserName),
            snapshot
          );

          set((state) => {
            const nextLeads = res.updatedCustomer
              ? state.leads.map((l) => (l.id === res.updatedCustomer!.id ? res.updatedCustomer! : l))
              : state.leads;
            return {
              bookings: state.bookings.map((b) => (b.id === id ? res.booking : b)),
              leads: nextLeads,
              agents: reconcileAgentMetrics(state.agents, nextLeads),
            };
          });
        },

        deleteBooking: async (id) => {
          const currentUserName = get().currentUser.name;
          const booking = get().bookings.find((b) => b.id === id);
          if (!booking) return;

          const snapshot = {
            bookings: get().bookings,
            properties: get().properties,
            leads: get().leads,
            agents: get().agents,
          };

          set((state) => {
            const remaining = state.bookings.filter((b) => b.id !== id);
            const stillBooked = booking.propertyId
              ? remaining.some(
                  (b) => b.propertyId === booking.propertyId && b.status !== 'Cancelled'
                )
              : false;
            const updatedProps = booking.propertyId
              ? state.properties.map((p) =>
                  p.id === booking.propertyId
                    ? { ...p, status: stillBooked ? ('Booked' as const) : ('Available' as const) }
                    : p
                )
              : state.properties;

            return {
              bookings: remaining,
              properties: updatedProps,
            };
          });

          const res = await runBookingDbSync(
            apiDeleteBooking(id, currentUserName),
            snapshot
          );

          if (res.updatedCustomer) {
            set((state) => {
              const nextLeads = state.leads.map((l) =>
                l.id === res.updatedCustomer!.id ? res.updatedCustomer! : l
              );
              return {
                leads: nextLeads,
                agents: reconcileAgentMetrics(state.agents, nextLeads),
              };
            });
          }
        },

        // Agents (Firestore-persisted)
        addAgent: async (data) => {
          const now = new Date().toISOString();
          const id = generateId('AGT');
          const name = String(data.name || 'New Executive').trim() || 'New Executive';
          const snapshot = { agents: get().agents };

          const newAgent: SalesAgent = {
            id,
            name,
            email: String(data.email || '').trim(),
            phone: String(data.phone || '+91 90000 00000').trim(),
            role: data.role || 'Sales Executive',
            avatar: String(data.avatar || '').trim() || buildAgentInitialsAvatar(name),
            activeLeadsCount: 0,
            convertedLeadsCount: 0,
            totalSalesValue: 0,
            status: data.status || 'Active',
            maxLeadCapacity: Math.max(1, Math.round(Number(data.maxLeadCapacity) || 25)),
            department: String(data.department || 'Residential Sales').trim() || 'Residential Sales',
            createdAt: now,
            updatedAt: now,
          };

          set((state) => ({
            agents: reconcileAgentMetrics([...state.agents, newAgent], state.leads).sort((a, b) =>
              a.name.localeCompare(b.name)
            ),
          }));

          const res = await runAgentDbSync(apiCreateAgent(newAgent), snapshot);
          return res.agent;
        },

        updateAgent: async (id, updates) => {
          const now = new Date().toISOString();
          const snapshot = { agents: get().agents };

          set((state) => {
            const nextAgents = state.agents.map((ag) => {
              if (ag.id !== id) return ag;
              const nextName =
                updates.name !== undefined ? String(updates.name).trim() || ag.name : ag.name;
              const hadAutoAvatar = !ag.avatar || ag.avatar.startsWith('data:image/svg+xml');
              const nextAvatar =
                updates.avatar !== undefined
                  ? String(updates.avatar).trim() || buildAgentInitialsAvatar(nextName)
                  : hadAutoAvatar
                  ? buildAgentInitialsAvatar(nextName)
                  : ag.avatar;

              return {
                ...ag,
                ...updates,
                name: nextName,
                avatar: nextAvatar,
                maxLeadCapacity:
                  updates.maxLeadCapacity !== undefined
                    ? Math.max(1, Math.round(Number(updates.maxLeadCapacity) || ag.maxLeadCapacity))
                    : ag.maxLeadCapacity,
                updatedAt: now,
              };
            });

            return {
              agents: reconcileAgentMetrics(nextAgents, state.leads).sort((a, b) =>
                a.name.localeCompare(b.name)
              ),
            };
          });

          await runAgentDbSync(apiUpdateAgent(id, updates), snapshot);
        },

        deleteAgent: async (id) => {
          const snapshot = { agents: get().agents };

          set((state) => ({
            agents: state.agents.filter((ag) => ag.id !== id),
          }));

          await runAgentDbSync(apiDeleteAgent(id), snapshot);
        },

        // Reset Demo Data
        resetDemoData: () => {
          set({
            leads: [],
            properties: initialProperties,
            agents: [],
            followUps: [],
            siteVisits: initialSiteVisits,
            bookings: [],
            currentUser: defaultUserSessions.admin,
            searchQuery: '',
            monthlyStats: [],
            selectedMonthKey: 'ALL',
            agentsStatus: 'idle',
            agentsError: null,
            followUpsSelectedMonthKey: 'ALL',
            followUpsStatus: 'idle',
            followUpsError: null,
            bookingsSelectedMonthKey: 'ALL',
            bookingsStatus: 'idle',
            bookingsError: null,
          });
        },
      };
    },
    {
      name: 'real-estate-lms-storage',
      version: 5,
      migrate: (persistedState: unknown) => {
        const state = (persistedState || {}) as Record<string, unknown>;
        return {
          ...state,
          leads: [],
          monthlyStats: [],
          agents: [],
          followUps: [],
          bookings: [],
        };
      },
      storage: createJSONStorage(() =>
        typeof window !== 'undefined'
          ? window.localStorage
          : {
            getItem: () => null,
            setItem: () => { },
            removeItem: () => { },
          }
      ),
      partialize: (state) => ({
        selectedMonthKey: state.selectedMonthKey,
        followUpsSelectedMonthKey: state.followUpsSelectedMonthKey,
        bookingsSelectedMonthKey: state.bookingsSelectedMonthKey,
        properties: state.properties,
        siteVisits: state.siteVisits,
        currentUser: state.currentUser,
      }),
    }
  )
);
