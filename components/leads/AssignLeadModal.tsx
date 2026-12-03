'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { useLmsStore } from '@/store/useLmsStore';
import { useToast } from '@/components/ui/toast';
import { formatINR } from '@/lib/utils';
import { getAgentUsagePct } from '@/lib/agent-metrics';
import { UserCheck, Users2, AlertTriangle } from 'lucide-react';

interface AssignLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  leadIds: string[];
  onAssigned?: () => void;
}

export function AssignLeadModal({ isOpen, onClose, leadIds, onAssigned }: AssignLeadModalProps) {
  const { agents, assignLead, bulkAssignLeads } = useLmsStore();
  const { success, error } = useToast();
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const stillValid = agents.some((a) => a.id === selectedAgentId);
      if (!stillValid) {
        const preferred =
          agents.find((a) => a.status === 'Active' && a.activeLeadsCount < a.maxLeadCapacity) ||
          agents.find((a) => a.status === 'Active') ||
          agents[0];
        setSelectedAgentId(preferred?.id || '');
      }
    }
  }, [isOpen, agents, selectedAgentId]);

  const selectedAgent = agents.find((a) => a.id === selectedAgentId);

  const handleAssign = async () => {
    if (!selectedAgent) {
      error('Error', 'Please choose an agent');
      return;
    }

    setIsAssigning(true);
    try {
      if (leadIds.length === 1) {
        await assignLead(leadIds[0], selectedAgent.id, selectedAgent.name);
        success('Lead Assigned', `Lead assigned to ${selectedAgent.name} & saved to Firestore.`);
      } else {
        await bulkAssignLeads(leadIds, selectedAgent.id, selectedAgent.name);
        success('Bulk Assigned', `${leadIds.length} leads assigned to ${selectedAgent.name} & saved to Firestore.`);
      }
      onAssigned?.();
      onClose();
    } catch (err) {
      error('Assignment Failed', err instanceof Error ? err.message : 'Unable to save assignment to Firestore.');
    } finally {
      setIsAssigning(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !isAssigning && onClose()}
      title={leadIds.length > 1 ? `Bulk Assign ${leadIds.length} Leads` : 'Assign Lead'}
      description="Allocate customer inquiries to sales executives based on live Firestore workload"
      maxWidth="md"
    >
      <div className="space-y-4">
        {agents.length === 0 ? (
          <div className="p-6 rounded-xl border border-dashed border-[#E5D0A6] bg-[#FAF8F5] text-center space-y-2.5">
            <Users2 className="w-7 h-7 text-[#C59B63] mx-auto" />
            <p className="text-xs font-semibold text-[#0C141F]">No Sales Team Members Found</p>
            <p className="text-[11px] text-stone-500">
              Add your sales executives in Team &amp; Roles before assigning leads.
            </p>
            <Link
              href="/team"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0C141F] text-[#C59B63] text-xs font-semibold border border-[#C59B63]/40"
            >
              Go to Team &amp; Roles
            </Link>
          </div>
        ) : (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Select Sales Executive
            </label>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {agents.map((ag) => {
                const workloadPct = getAgentUsagePct(ag);
                const isSelected = ag.id === selectedAgentId;
                const isUnavailable = ag.status !== 'Active';

                return (
                  <div
                    key={ag.id}
                    onClick={() => setSelectedAgentId(ag.id)}
                    className={`p-3 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                      isSelected
                        ? 'border-[#C59B63] bg-[#FAF5EC]/50 ring-1 ring-[#C59B63]'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={ag.avatar}
                        alt={ag.name}
                        className="w-9 h-9 rounded-full object-cover ring-1 ring-slate-200 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-slate-800 truncate">{ag.name}</p>
                          {isUnavailable && (
                            <span className="text-[9px] font-semibold px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                              {ag.status}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">
                          {ag.role} • {ag.department}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0 ml-2">
                      <span className="text-[11px] font-semibold text-slate-700 block">
                        {ag.activeLeadsCount} / {ag.maxLeadCapacity} Active
                      </span>
                      <div className="w-20 h-1.5 bg-slate-200 rounded-full mt-1 overflow-hidden ml-auto">
                        <div
                          className={`h-full rounded-full ${
                            workloadPct > 80 ? 'bg-rose-500' : workloadPct > 50 ? 'bg-amber-500' : 'bg-emerald-500'
                          }`}
                          style={{ width: `${workloadPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {selectedAgent && (
          <div className="space-y-2">
            {(selectedAgent.status !== 'Active' ||
              selectedAgent.activeLeadsCount >= selectedAgent.maxLeadCapacity) && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>
                  {selectedAgent.status !== 'Active'
                    ? `${selectedAgent.name} is currently marked as "${selectedAgent.status}".`
                    : `${selectedAgent.name} has reached active capacity (${selectedAgent.activeLeadsCount}/${selectedAgent.maxLeadCapacity}).`}
                </span>
              </div>
            )}

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
              <span className="font-semibold text-slate-700 block">Executive Performance Summary</span>
              <div className="grid grid-cols-2 gap-2 text-slate-600 pt-1">
                <div>Converted Deals: <strong className="text-slate-800">{selectedAgent.convertedLeadsCount}</strong></div>
                <div>Sales Volume: <strong className="text-slate-800">{formatINR(selectedAgent.totalSalesValue)}</strong></div>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
          <Button variant="outline" onClick={onClose} disabled={isAssigning}>
            Cancel
          </Button>
          <Button
            onClick={handleAssign}
            isLoading={isAssigning}
            disabled={!selectedAgent || agents.length === 0}
            className="gap-1.5"
          >
            {!isAssigning && <UserCheck className="w-4 h-4" />}
            <span>{isAssigning ? 'Assigning...' : 'Confirm Assignment'}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
