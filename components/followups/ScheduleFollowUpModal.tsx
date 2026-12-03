'use client';

import React, { useState, useEffect } from 'react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { useLmsStore } from '@/store/useLmsStore';
import { useToast } from '@/components/ui/toast';
import { FollowUp, FollowUpType } from '@/types';
import { FOLLOWUP_TIME_SLOTS, getLocalDateString } from '@/lib/followup-helpers';

interface ScheduleFollowUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialLeadId?: string;
  editingFollowUp?: FollowUp | null;
}

export function ScheduleFollowUpModal({
  isOpen,
  onClose,
  initialLeadId,
  editingFollowUp,
}: ScheduleFollowUpModalProps) {
  const { leads, agents, addFollowUp, updateFollowUp, fetchCustomersFromDb } = useLmsStore();
  const { success, error } = useToast();

  const [leadId, setLeadId] = useState(initialLeadId || '');
  const [scheduledDate, setScheduledDate] = useState(getLocalDateString());
  const [scheduledTime, setScheduledTime] = useState<string>('11:30 AM');
  const [type, setType] = useState<FollowUpType>('Call');
  const [agentId, setAgentId] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    if (leads.length === 0) {
      fetchCustomersFromDb('ALL');
    }

    if (editingFollowUp) {
      setLeadId(editingFollowUp.leadId);
      setScheduledDate(editingFollowUp.scheduledDate || getLocalDateString());
      setScheduledTime(editingFollowUp.scheduledTime || '11:30 AM');
      setType(editingFollowUp.type || 'Call');
      setAgentId(editingFollowUp.agentId || '');
      setNotes(editingFollowUp.notes || '');
      return;
    }

    const defaultLeadId = initialLeadId || '';
    setLeadId(defaultLeadId);
    setScheduledDate(getLocalDateString());
    setScheduledTime('11:30 AM');
    setType('Call');
    setNotes('');

    const preselectedLead = defaultLeadId ? leads.find((l) => l.id === defaultLeadId) : undefined;
    const defaultAgentId =
      preselectedLead?.assignedAgentId ||
      agents.find((a) => a.status === 'Active')?.id ||
      agents[0]?.id ||
      '';
    setAgentId(defaultAgentId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialLeadId, editingFollowUp]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadId) {
      error('Validation', 'Please select a customer lead');
      return;
    }
    if (!scheduledDate) {
      error('Validation', 'Please select a follow-up date');
      return;
    }

    const lead = leads.find((l) => l.id === leadId);
    const agent = agents.find((a) => a.id === agentId);

    setIsSubmitting(true);
    try {
      if (editingFollowUp) {
        await updateFollowUp(editingFollowUp.id, {
          scheduledDate,
          scheduledTime,
          type,
          agentId: agent?.id || editingFollowUp.agentId || '',
          agentName: agent?.name || editingFollowUp.agentName || 'Unassigned',
          status: editingFollowUp.status === 'Overdue' ? 'Pending' : editingFollowUp.status,
          notes: notes.trim() || `Follow-up ${type} with customer`,
        });
        success(
          'Follow-up Updated',
          `Rescheduled ${editingFollowUp.leadName} to ${scheduledDate} & saved to Firestore.`
        );
      } else {
        await addFollowUp({
          leadId,
          leadName: lead?.name || 'Customer',
          propertyName: lead?.interestedPropertyName,
          agentId: agent?.id || '',
          agentName: agent?.name || 'Unassigned',
          scheduledDate,
          scheduledTime,
          type,
          status: 'Pending',
          notes: notes.trim() || `Follow-up ${type} with customer`,
        });
        success(
          'Follow-up Scheduled',
          `Follow-up arranged with ${lead?.name || 'customer'} for ${scheduledDate} & saved to Firestore.`
        );
      }

      onClose();
      setNotes('');
    } catch (err) {
      error(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to save follow-up to Firestore.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !isSubmitting && onClose()}
      title={editingFollowUp ? `Reschedule: ${editingFollowUp.leadName}` : 'Schedule Follow-up'}
      description={
        editingFollowUp
          ? 'Update date, time, executive, or agenda in Firestore'
          : 'Plan next interaction with buyer or investor'
      }
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Select Lead</label>
          <select
            value={leadId}
            disabled={!!editingFollowUp || isSubmitting}
            onChange={(e) => {
              setLeadId(e.target.value);
              const lead = leads.find((l) => l.id === e.target.value);
              if (lead?.assignedAgentId) setAgentId(lead.assignedAgentId);
            }}
            required
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none bg-white disabled:bg-slate-50"
          >
            <option value="">
              {leads.length === 0 ? '-- No customer leads loaded --' : '-- Choose Lead --'}
            </option>
            {leads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.customerCode || l.id} - {l.preferredLocation})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Follow-up Date</label>
            <input
              type="date"
              required
              disabled={isSubmitting}
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Time</label>
            <select
              value={scheduledTime}
              disabled={isSubmitting}
              onChange={(e) => setScheduledTime(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none bg-white"
            >
              {FOLLOWUP_TIME_SLOTS.map((slot) => (
                <option key={slot} value={slot}>
                  {slot}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Activity Type</label>
            <select
              value={type}
              disabled={isSubmitting}
              onChange={(e) => setType(e.target.value as FollowUpType)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none bg-white"
            >
              <option value="Call">Phone Call</option>
              <option value="WhatsApp">WhatsApp Chat</option>
              <option value="Meeting">Office Meeting</option>
              <option value="Site Visit">Site Visit</option>
              <option value="Email">Email Follow-up</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Executive</label>
            <select
              value={agentId}
              disabled={isSubmitting}
              onChange={(e) => setAgentId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none bg-white"
            >
              <option value="">Unassigned</option>
              {agents.map((ag) => (
                <option key={ag.id} value={ag.id}>
                  {ag.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Discussion Agenda / Notes</label>
          <textarea
            rows={2}
            disabled={isSubmitting}
            placeholder="e.g. Discuss floor plans, price negotiation, bank loan documentation..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none resize-none"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {isSubmitting
              ? 'Saving...'
              : editingFollowUp
              ? 'Save Changes'
              : 'Schedule'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
