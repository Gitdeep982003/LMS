'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  CalendarClock,
  Plus,
  Search,
  Phone,
  MessageSquare,
  Calendar,
  Clock,
  AlertCircle,
  User,
  Edit,
  Trash2,
  CalendarDays,
  Table as TableIcon,
  Mail,
  RefreshCw,
  AlertTriangle,
  Loader2,
  XCircle,
} from 'lucide-react';
import { useLmsStore } from '@/store/useLmsStore';
import { useToast } from '@/components/ui/toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/utils';
import {
  FOLLOWUP_TIME_SLOTS,
  getCurrentMonthKey,
  getEffectiveFollowUpStatus,
  getLocalDateString,
  isFollowUpDueToday,
  isFollowUpOverdue,
  isFollowUpUpcoming,
} from '@/lib/followup-helpers';
import { ScheduleFollowUpModal } from '@/components/followups/ScheduleFollowUpModal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Modal } from '@/components/ui/modal';
import { FollowUp, FollowUpStatus, FollowUpType } from '@/types';

function formatMonthLabel(mk: string): string {
  if (mk === 'ALL') return 'All Time';
  const [yr, mo] = mk.split('-').map(Number);
  if (!yr || !mo) return mk;
  return new Date(yr, mo - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
}

function FollowUpTypeBadge({ type }: { type: FollowUpType }) {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF5EC] text-stone-700 border border-[#EAE4D9] font-medium text-[11px]">
      {type === 'Call' && <Phone className="w-3 h-3 text-emerald-600" />}
      {type === 'WhatsApp' && <MessageSquare className="w-3 h-3 text-green-600" />}
      {type === 'Meeting' && <User className="w-3 h-3 text-[#C59B63]" />}
      {type === 'Site Visit' && <Calendar className="w-3 h-3 text-[#8C6228]" />}
      {type === 'Email' && <Mail className="w-3 h-3 text-stone-600" />}
      <span>{type}</span>
    </span>
  );
}

function FollowUpStatusBadge({ status }: { status: FollowUpStatus }) {
  const badgeStyle =
    status === 'Completed'
      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
      : status === 'Overdue'
      ? 'bg-rose-50 text-rose-700 border border-rose-200'
      : status === 'Cancelled'
      ? 'bg-stone-100 text-stone-500 border border-stone-200'
      : 'bg-[#FAF5EC] text-[#8C6228] border border-[#EAE4D9]';

  return (
    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${badgeStyle}`}>
      {status}
    </span>
  );
}

export default function FollowUpsPage() {
  const {
    followUps,
    agents,
    addFollowUp,
    updateFollowUp,
    deleteFollowUp,
    fetchFollowUpsFromDb,
    fetchCustomersFromDb,
    fetchAgentsFromDb,
    followUpsSelectedMonthKey,
    setFollowUpsSelectedMonthKey,
    isLoadingFollowUps,
    followUpsStatus,
    followUpsError,
  } = useLmsStore();
  const { success, error } = useToast();

  useEffect(() => {
    fetchFollowUpsFromDb(followUpsSelectedMonthKey);
    fetchAgentsFromDb();
    fetchCustomersFromDb('ALL');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [activeTab, setActiveTab] = useState<'today' | 'overdue' | 'upcoming' | 'all'>('today');
  const [viewMode, setViewMode] = useState<'table' | 'calendar'>('table');
  const [search, setSearch] = useState('');
  const [agentFilter, setAgentFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');

  // Modals
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingFollowUp, setEditingFollowUp] = useState<FollowUp | null>(null);
  const [completingFollowUp, setCompletingFollowUp] = useState<FollowUp | null>(null);
  const [completionFeedback, setCompletionFeedback] = useState('');
  const [scheduleNext, setScheduleNext] = useState(false);
  const [nextDate, setNextDate] = useState('');
  const [nextTime, setNextTime] = useState<string>('11:30 AM');
  const [nextType, setNextType] = useState<FollowUpType>('Call');
  const [isCompleting, setIsCompleting] = useState(false);
  const [deletingFollowUp, setDeletingFollowUp] = useState<FollowUp | null>(null);

  const todayStr = getLocalDateString();

  // Month options derived from recent calendar months + existing records
  const monthOptions = useMemo(() => {
    const keys = new Set<string>();
    const now = new Date();
    for (let i = -2; i < 6; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      keys.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    keys.add(getCurrentMonthKey());
    followUps.forEach((f) => {
      if (f.monthKey) keys.add(f.monthKey);
    });
    return ['ALL', ...Array.from(keys).sort().reverse()];
  }, [followUps]);

  const handleMonthChange = (mk: string) => {
    setFollowUpsSelectedMonthKey(mk);
    fetchFollowUpsFromDb(mk);
  };

  // Counts using accurate local calendar & open-status checks
  const todayCount = followUps.filter((f) => isFollowUpDueToday(f, todayStr)).length;
  const overdueCount = followUps.filter((f) => isFollowUpOverdue(f, todayStr)).length;
  const upcomingCount = followUps.filter((f) => isFollowUpUpcoming(f, todayStr)).length;

  const filteredFollowUps = useMemo(() => {
    return followUps.filter((f) => {
      if (activeTab === 'today') {
        if (!isFollowUpDueToday(f, todayStr)) return false;
      } else if (activeTab === 'overdue') {
        if (!isFollowUpOverdue(f, todayStr)) return false;
      } else if (activeTab === 'upcoming') {
        if (!isFollowUpUpcoming(f, todayStr)) return false;
      }

      if (agentFilter !== 'ALL' && f.agentId !== agentFilter) return false;
      if (typeFilter !== 'ALL' && f.type !== typeFilter) return false;

      if (search) {
        const query = search.toLowerCase();
        const matches =
          f.leadName.toLowerCase().includes(query) ||
          f.agentName.toLowerCase().includes(query) ||
          (f.propertyName && f.propertyName.toLowerCase().includes(query)) ||
          f.notes.toLowerCase().includes(query);
        if (!matches) return false;
      }

      return true;
    });
  }, [followUps, activeTab, agentFilter, typeFilter, search, todayStr]);

  const openCompletionModal = (f: FollowUp) => {
    setCompletingFollowUp(f);
    setCompletionFeedback('');
    setScheduleNext(false);
    setNextDate('');
    setNextTime('11:30 AM');
    setNextType('Call');
  };

  const handleMarkCompleted = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingFollowUp || isCompleting) return;

    if (scheduleNext && !nextDate) {
      error('Validation', 'Please pick a date for the next follow-up.');
      return;
    }

    const feedback = completionFeedback.trim() || 'Completed as scheduled.';
    setIsCompleting(true);
    try {
      await updateFollowUp(completingFollowUp.id, {
        status: 'Completed',
        feedback,
        nextFollowUpDate: scheduleNext && nextDate ? nextDate : null,
      });

      if (scheduleNext && nextDate && completingFollowUp.leadId) {
        await addFollowUp({
          leadId: completingFollowUp.leadId,
          leadName: completingFollowUp.leadName,
          propertyName: completingFollowUp.propertyName,
          agentId: completingFollowUp.agentId,
          agentName: completingFollowUp.agentName,
          scheduledDate: nextDate,
          scheduledTime: nextTime,
          type: nextType,
          status: 'Pending',
          notes: `Follow-up after ${completingFollowUp.type}: ${feedback}`,
        });
      }

      success(
        'Follow-up Completed',
        scheduleNext && nextDate
          ? `Marked done for ${completingFollowUp.leadName} & next follow-up scheduled for ${nextDate}.`
          : `Marked done for ${completingFollowUp.leadName} & saved to Firestore.`
      );
      setCompletingFollowUp(null);
      setCompletionFeedback('');
      setScheduleNext(false);
      setNextDate('');
    } catch (err) {
      error(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to save completion to Firestore.'
      );
    } finally {
      setIsCompleting(false);
    }
  };

  const handleCancelFollowUp = async (f: FollowUp) => {
    try {
      await updateFollowUp(f.id, { status: 'Cancelled' });
      success('Cancelled', `Follow-up for ${f.leadName} marked as Cancelled.`);
    } catch (err) {
      error(
        'Update Failed',
        err instanceof Error ? err.message : 'Unable to cancel follow-up in Firestore.'
      );
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingFollowUp) return;
    const target = deletingFollowUp;
    try {
      await deleteFollowUp(target.id);
      success('Deleted', `Follow-up for ${target.leadName} removed from Firestore.`);
      setDeletingFollowUp(null);
    } catch (err) {
      error(
        'Delete Failed',
        err instanceof Error ? err.message : 'Unable to remove follow-up from Firestore.'
      );
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-poppins font-bold text-[#0C141F] tracking-tight flex items-center gap-2.5">
            <CalendarClock className="w-6 h-6 text-[#C59B63]" />
            <span>Sales Follow-up Tracker</span>
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
            Log client calls, meetings, WhatsApp follow-ups, and negotiation updates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Month Partition Selector */}
          <select
            value={followUpsSelectedMonthKey}
            onChange={(e) => handleMonthChange(e.target.value)}
            disabled={isLoadingFollowUps}
            className="h-9 px-3 text-xs font-semibold rounded-xl border border-[#E5D0A6] bg-[#FAF5EC] text-[#0C141F] focus:border-[#C59B63] outline-none cursor-pointer"
            title="Filter follow-ups by Month Partition"
          >
            {monthOptions.map((mk) => (
              <option key={mk} value={mk}>
                Month: {formatMonthLabel(mk)}
              </option>
            ))}
          </select>

          <div className="flex items-center p-1 bg-[#F2EDE4] rounded-xl border border-[#EAE4D9]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                viewMode === 'table' ? 'bg-white shadow-xs text-[#8C6228]' : 'text-stone-500'
              }`}
              title="Table View"
            >
              <TableIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                viewMode === 'calendar' ? 'bg-white shadow-xs text-[#8C6228]' : 'text-stone-500'
              }`}
              title="Card Grouping"
            >
              <CalendarDays className="w-4 h-4" />
            </button>
          </div>

          <Button
            size="sm"
            onClick={() => {
              setEditingFollowUp(null);
              setIsAddOpen(true);
            }}
            className="gap-1.5 text-xs shadow-sm bg-[#0C141F] text-[#C59B63] hover:bg-[#16202E] border border-[#C59B63]/30"
          >
            <Plus className="w-4 h-4" />
            <span>Schedule Follow-up</span>
          </Button>
        </div>
      </div>

      {/* Firestore Sync Error Banner */}
      {followUpsStatus === 'error' && followUpsError && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-rose-50/80 border border-rose-200 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              <strong>Follow-ups Sync Notice:</strong> {followUpsError}
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => fetchFollowUpsFromDb(followUpsSelectedMonthKey)}
            className="gap-1.5 text-xs border-rose-300 text-rose-800 hover:bg-rose-100 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Sync</span>
          </Button>
        </div>
      )}

      {/* Tabs and Quick Counters */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('today')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'today'
              ? 'bg-[#0C141F] text-[#C59B63] border border-[#C59B63]/30 shadow-sm'
              : 'bg-white border border-[#EAE4D9] text-stone-600 hover:bg-[#FAF8F5]'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Today&apos;s Follow-ups</span>
          <span
            className={`px-1.5 py-0.2 rounded-full text-[10px] ${
              activeTab === 'today' ? 'bg-[#C59B63]/20 text-[#C59B63]' : 'bg-[#FAF5EC] text-stone-700'
            }`}
          >
            {todayCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('overdue')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'overdue'
              ? 'bg-rose-700 text-white shadow-sm'
              : 'bg-white border border-[#EAE4D9] text-stone-600 hover:bg-[#FAF8F5]'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5" />
          <span>Overdue Tasks</span>
          <span
            className={`px-1.5 py-0.2 rounded-full text-[10px] ${
              activeTab === 'overdue' ? 'bg-white/20' : 'bg-rose-100 text-rose-700'
            }`}
          >
            {overdueCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('upcoming')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'upcoming'
              ? 'bg-[#8C6228] text-white shadow-sm'
              : 'bg-white border border-[#EAE4D9] text-stone-600 hover:bg-[#FAF8F5]'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>Upcoming Schedule</span>
          <span
            className={`px-1.5 py-0.2 rounded-full text-[10px] ${
              activeTab === 'upcoming' ? 'bg-white/20' : 'bg-[#FAF5EC] text-stone-700'
            }`}
          >
            {upcomingCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('all')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'all'
              ? 'bg-[#16202E] text-[#C59B63] border border-[#C59B63]/30 shadow-xs'
              : 'bg-white border border-[#EAE4D9] text-stone-600 hover:bg-[#FAF8F5]'
          }`}
        >
          <span>All Records ({followUps.length})</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <Card className="border-[#EAE4D9] bg-white">
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
              <input
                type="text"
                placeholder="Search by customer, agent, property..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#EAE4D9] focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none bg-[#FAF8F5]/50"
              />
            </div>

            <div>
              <select
                value={agentFilter}
                onChange={(e) => setAgentFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#EAE4D9] focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none bg-white font-medium text-[#0C141F]"
              >
                <option value="ALL">All Executives</option>
                {agents.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#EAE4D9] focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none bg-white font-medium text-[#0C141F]"
              >
                <option value="ALL">All Interaction Types</option>
                <option value="Call">Phone Call</option>
                <option value="Meeting">Meeting</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Site Visit">Site Visit</option>
                <option value="Email">Email</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Loading State */}
      {isLoadingFollowUps && followUps.length === 0 ? (
        <Card className="border-[#EAE4D9] bg-white">
          <CardContent className="p-12 flex items-center justify-center gap-2 text-xs text-stone-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#C59B63]" />
            <span>Loading follow-ups from Firestore...</span>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Table Mode */}
          {viewMode === 'table' && (
            <Card className="border-[#EAE4D9] bg-white">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#EAE4D9] bg-[#FAF5EC]/60 text-stone-600 font-poppins font-semibold uppercase tracking-wider text-[11px]">
                        <th className="py-3 px-4">Scheduled Date &amp; Time</th>
                        <th className="py-3 px-3">Customer Lead</th>
                        <th className="py-3 px-3">Type</th>
                        <th className="py-3 px-3">Discussion Notes</th>
                        <th className="py-3 px-3">Assigned Agent</th>
                        <th className="py-3 px-3">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE4D9]/60">
                      {filteredFollowUps.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-stone-400">
                            <div className="flex flex-col items-center gap-2">
                              <span>No follow-ups found in this view.</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFollowUp(null);
                                  setIsAddOpen(true);
                                }}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#8C6228] hover:text-[#C59B63] underline cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Schedule Follow-up</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        filteredFollowUps.map((f) => {
                          const effectiveStatus = getEffectiveFollowUpStatus(f, todayStr);
                          const isClosed =
                            effectiveStatus === 'Completed' || effectiveStatus === 'Cancelled';

                          return (
                            <tr key={f.id} className="hover:bg-[#FAF8F5] transition-colors">
                              <td className="py-3 px-4">
                                <span className="font-bold text-[#0C141F] block">
                                  {formatDate(f.scheduledDate)}
                                </span>
                                <span className="text-[11px] text-[#8C6228] font-medium">
                                  {f.scheduledTime}
                                </span>
                              </td>
                              <td className="py-3 px-3">
                                <p className="font-poppins font-semibold text-[#0C141F]">{f.leadName}</p>
                                <p className="text-[11px] text-[#8C6228] truncate max-w-[180px]">
                                  {f.propertyName || 'Inquiry'}
                                </p>
                              </td>
                              <td className="py-3 px-3">
                                <FollowUpTypeBadge type={f.type} />
                              </td>
                              <td className="py-3 px-3 text-stone-700 max-w-[230px]">
                                <p className="truncate font-medium">{f.notes}</p>
                                {f.feedback && (
                                  <p className="text-[11px] text-emerald-700 truncate">
                                    ✓ {f.feedback}
                                  </p>
                                )}
                                {f.nextFollowUpDate && (
                                  <p className="text-[10px] text-[#8C6228]">
                                    Next call: {formatDate(f.nextFollowUpDate)}
                                  </p>
                                )}
                              </td>
                              <td className="py-3 px-3 text-stone-700 font-medium">{f.agentName}</td>
                              <td className="py-3 px-3">
                                <FollowUpStatusBadge status={effectiveStatus} />
                              </td>
                              <td className="py-3 px-4 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  {!isClosed && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openCompletionModal(f)}
                                        className="px-2 py-1 rounded bg-[#FAF5EC] text-[#8C6228] hover:bg-[#F2EDE4] border border-[#EAE4D9] font-semibold text-[11px] cursor-pointer"
                                      >
                                        Mark Done
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingFollowUp(f);
                                          setIsAddOpen(true);
                                        }}
                                        className="p-1 rounded text-stone-400 hover:text-[#8C6228] cursor-pointer"
                                        title="Reschedule / Edit"
                                      >
                                        <Edit className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleCancelFollowUp(f)}
                                        className="p-1 rounded text-stone-400 hover:text-amber-700 cursor-pointer"
                                        title="Cancel Follow-up"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setDeletingFollowUp(f)}
                                    className="p-1 rounded text-stone-400 hover:text-rose-600 cursor-pointer"
                                    title="Delete"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Calendar / Card View Mode */}
          {viewMode === 'calendar' && (
            filteredFollowUps.length === 0 ? (
              <Card className="border-dashed border-2 border-[#E5D0A6] bg-[#FAF8F5]">
                <CardContent className="p-10 text-center space-y-2 text-xs text-stone-500">
                  <CalendarClock className="w-7 h-7 text-[#C59B63] mx-auto" />
                  <p className="font-medium text-[#0C141F]">No follow-ups in this view</p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFollowUp(null);
                      setIsAddOpen(true);
                    }}
                    className="inline-flex items-center gap-1 font-semibold text-[#8C6228] hover:text-[#C59B63] underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Schedule Follow-up</span>
                  </button>
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredFollowUps.map((f) => {
                  const effectiveStatus = getEffectiveFollowUpStatus(f, todayStr);
                  const isClosed =
                    effectiveStatus === 'Completed' || effectiveStatus === 'Cancelled';

                  return (
                    <Card
                      key={f.id}
                      className="p-4 space-y-3 border-[#EAE4D9] bg-white hover:border-[#C59B63]/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-xs text-[#8C6228] bg-[#FAF5EC] border border-[#EAE4D9] px-2 py-0.5 rounded">
                          {formatDate(f.scheduledDate)} at {f.scheduledTime}
                        </span>
                        <FollowUpStatusBadge status={effectiveStatus} />
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="font-poppins font-bold text-[#0C141F] text-sm">
                            {f.leadName}
                          </h4>
                          <p className="text-xs text-stone-500">
                            {f.propertyName || 'General Inquiry'}
                          </p>
                        </div>
                        <FollowUpTypeBadge type={f.type} />
                      </div>

                      <div className="text-xs text-stone-700 bg-[#FAF8F5] p-2.5 rounded-lg border border-[#EAE4D9] space-y-1">
                        <p>{f.notes}</p>
                        {f.feedback && (
                          <p className="text-[11px] text-emerald-700 font-medium">
                            ✓ Outcome: {f.feedback}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[#EAE4D9] text-xs">
                        <span className="text-stone-500">
                          Agent: <strong>{f.agentName}</strong>
                        </span>
                        <div className="flex items-center gap-2">
                          {!isClosed && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFollowUp(f);
                                  setIsAddOpen(true);
                                }}
                                className="text-stone-500 hover:text-[#8C6228] font-medium cursor-pointer"
                              >
                                Reschedule
                              </button>
                              <button
                                type="button"
                                onClick={() => openCompletionModal(f)}
                                className="text-[#8C6228] font-semibold hover:text-[#C59B63] hover:underline cursor-pointer"
                              >
                                Complete &rarr;
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeletingFollowUp(f)}
                            className="p-1 rounded text-stone-400 hover:text-rose-600 cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )
          )}
        </>
      )}

      {/* Complete Follow-up Modal */}
      {completingFollowUp && (
        <Modal
          isOpen={!!completingFollowUp}
          onClose={() => !isCompleting && setCompletingFollowUp(null)}
          title={`Log Outcome: ${completingFollowUp.leadName}`}
          description="Record customer response in Firestore and optionally schedule next follow-up"
          maxWidth="md"
        >
          <form onSubmit={handleMarkCompleted} className="space-y-4">
            <div className="p-3 bg-[#FAF8F5] border border-[#EAE4D9] rounded-xl text-xs space-y-1">
              <p>
                <strong>Scheduled Task:</strong> {completingFollowUp.notes}
              </p>
              <p>
                <strong>Executive:</strong> {completingFollowUp.agentName}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Customer Feedback &amp; Outcome
              </label>
              <textarea
                rows={3}
                required
                disabled={isCompleting}
                value={completionFeedback}
                onChange={(e) => setCompletionFeedback(e.target.value)}
                placeholder="e.g. Client liked 3BHK layout, requested Saturday site visit with family..."
                className="w-full p-2.5 text-xs rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none resize-none"
              />
            </div>

            {/* Optional Follow-on Scheduling */}
            <div className="p-3 rounded-xl border border-[#EAE4D9] bg-[#FAF5EC]/50 space-y-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#0C141F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={scheduleNext}
                  disabled={isCompleting}
                  onChange={(e) => {
                    setScheduleNext(e.target.checked);
                    if (e.target.checked && !nextDate) {
                      setNextDate(getLocalDateString());
                    }
                  }}
                  className="rounded border-[#C59B63] text-[#C59B63] focus:ring-[#C59B63]"
                />
                <span>Schedule next follow-up automatically</span>
              </label>

              {scheduleNext && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] font-semibold text-stone-600 mb-1">
                      Next Date
                    </label>
                    <input
                      type="date"
                      required
                      disabled={isCompleting}
                      value={nextDate}
                      onChange={(e) => setNextDate(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-[#EAE4D9] bg-white focus:border-[#C59B63] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-stone-600 mb-1">
                      Time
                    </label>
                    <select
                      value={nextTime}
                      disabled={isCompleting}
                      onChange={(e) => setNextTime(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-[#EAE4D9] bg-white focus:border-[#C59B63] outline-none"
                    >
                      {FOLLOWUP_TIME_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-stone-600 mb-1">
                      Type
                    </label>
                    <select
                      value={nextType}
                      disabled={isCompleting}
                      onChange={(e) => setNextType(e.target.value as FollowUpType)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-[#EAE4D9] bg-white focus:border-[#C59B63] outline-none"
                    >
                      <option value="Call">Call</option>
                      <option value="WhatsApp">WhatsApp</option>
                      <option value="Meeting">Meeting</option>
                      <option value="Site Visit">Site Visit</option>
                      <option value="Email">Email</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCompletingFollowUp(null)}
                disabled={isCompleting}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="emerald" isLoading={isCompleting}>
                {isCompleting ? 'Saving...' : 'Save & Mark Completed'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Schedule / Reschedule Follow-up Modal */}
      <ScheduleFollowUpModal
        isOpen={isAddOpen}
        onClose={() => {
          setIsAddOpen(false);
          setEditingFollowUp(null);
        }}
        editingFollowUp={editingFollowUp}
      />

      <ConfirmDialog
        isOpen={!!deletingFollowUp}
        onClose={() => setDeletingFollowUp(null)}
        onConfirm={handleDeleteConfirm}
        title="Remove Follow-up Task?"
        message={`Are you sure you want to remove this follow-up for "${deletingFollowUp?.leadName}"?`}
        confirmText="Delete"
      />
    </div>
  );
}
