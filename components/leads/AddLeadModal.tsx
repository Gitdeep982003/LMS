'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { useLmsStore } from '@/store/useLmsStore';
import { useToast } from '@/components/ui/toast';
import { PropertyType, LeadSource, LeadStatus, LeadPriority } from '@/types';
import { ProjectDropdown, DropdownOption } from '@/components/ui/ProjectDropdown';
import {
  parseSpreadsheetFile,
  isSupportedSpreadsheetFile,
  downloadCustomerExcelTemplate,
  ParsedSpreadsheetResult,
} from '@/lib/spreadsheet';
import {
  UserPlus,
  FileSpreadsheet,
  UploadCloud,
  CheckCircle2,
  Info,
  Download,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { cn, formatINR } from '@/lib/utils';

interface AddLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'manual' | 'import';
  initialStatus?: LeadStatus;
}

export function AddLeadModal({
  isOpen,
  onClose,
  initialTab = 'manual',
  initialStatus = 'New',
}: AddLeadModalProps) {
  const { addLead, importLeads, properties, agents } = useLmsStore();
  const { success, error } = useToast();

  const [formData, setFormData] = useState({
    name: '',
    mobile: '',
    email: '',
    interestedPropertyId: '',
    preferredLocation: '',
    budget: '5000000',
    propertyType: 'Apartment' as PropertyType,
    leadSource: 'Website' as LeadSource,
    status: initialStatus,
    priority: 'Medium' as LeadPriority,
    assignedAgentId: '',
    followUpDate: '',
    remarks: '',
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<'manual' | 'import'>(initialTab);
  const [dragActive, setDragActive] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [parsedSheet, setParsedSheet] = useState<ParsedSpreadsheetResult | null>(null);
  const [isParsingSheet, setIsParsingSheet] = useState(false);
  const [isImportingSheet, setIsImportingSheet] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setFormData((prev) => ({ ...prev, status: initialStatus }));
    } else {
      setUploadedFile(null);
      setParsedSheet(null);
      setDragActive(false);
      setIsParsingSheet(false);
      setIsImportingSheet(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }, [isOpen, initialTab, initialStatus]);

  const resetUploadedFile = () => {
    setUploadedFile(null);
    setParsedSheet(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const processSelectedFile = async (file: File) => {
    if (!isSupportedSpreadsheetFile(file.name)) {
      error(
        'Unsupported File Type',
        `"${file.name}" is not supported. Please upload a .csv, .xlsx, or .xls spreadsheet.`
      );
      return;
    }

    setUploadedFile(file);
    setParsedSheet(null);
    setIsParsingSheet(true);

    try {
      const result = await parseSpreadsheetFile(file);
      setParsedSheet(result);
      if (result.leads.length === 0) {
        error(
          'No Valid Rows Found',
          result.warnings[0] ||
            'Could not find customer rows containing a Name or Mobile Number.'
        );
      } else {
        success(
          'Spreadsheet Parsed',
          `Found ${result.leads.length} customer record${result.leads.length === 1 ? '' : 's'} ready to preview.`
        );
      }
    } catch (err: any) {
      resetUploadedFile();
      error(
        'Failed to Read Spreadsheet',
        err?.message || 'Unable to parse file. Please check that it is a valid CSV or Excel workbook.'
      );
    } finally {
      setIsParsingSheet(false);
    }
  };

  const handleDrag = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
      setDragActive(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      await processSelectedFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      await processSelectedFile(e.target.files[0]);
    }
  };

  const handleProcessSheet = async () => {
    if (!uploadedFile || !parsedSheet || parsedSheet.leads.length === 0) {
      error('No Valid Rows', 'Please upload a .csv, .xlsx, or .xls file with valid customer rows first.');
      return;
    }

    setIsImportingSheet(true);
    try {
      const insertedCount = await importLeads(parsedSheet.leads);
      success(
        'Customers Imported',
        `Saved ${insertedCount} customer record${insertedCount === 1 ? '' : 's'} to Firestore.`
      );
      resetUploadedFile();
      onClose();
    } catch (err: any) {
      error(
        'Firestore Import Failed',
        err?.message || 'Could not save imported customers to Firestore. Please retry.'
      );
    } finally {
      setIsImportingSheet(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      error('Validation Error', 'Customer name is required');
      return;
    }
    if (!formData.mobile.trim()) {
      error('Validation Error', 'Mobile number is required');
      return;
    }

    setIsSubmitting(true);

    try {
      const selectedProp = properties.find((p) => p.id === formData.interestedPropertyId);
      const selectedAgent = agents.find((a) => a.id === formData.assignedAgentId);

      await addLead({
        name: formData.name.trim(),
        mobile: formData.mobile.trim(),
        email: formData.email.trim() || `${formData.name.toLowerCase().replace(/\s+/g, '')}@gmail.com`,
        interestedPropertyId: selectedProp?.id,
        interestedPropertyName: selectedProp?.name,
        preferredLocation: formData.preferredLocation.trim() || selectedProp?.location || 'Bengaluru',
        budget: Number(formData.budget) || 5000000,
        propertyType: formData.propertyType,
        leadSource: formData.leadSource,
        status: formData.status,
        priority: formData.priority,
        assignedAgentId: selectedAgent?.id,
        assignedAgentName: selectedAgent?.name,
        followUpDate: formData.followUpDate || undefined,
        remarks: formData.remarks.trim(),
      });

      success('Lead Created', `Lead for ${formData.name.trim()} was saved to Firestore.`);
      onClose();
      // Reset form
      setFormData({
        name: '',
        mobile: '',
        email: '',
        interestedPropertyId: '',
        preferredLocation: '',
        budget: '5000000',
        propertyType: 'Apartment',
        leadSource: 'Website',
        status: initialStatus,
        priority: 'Medium',
        assignedAgentId: '',
        followUpDate: '',
        remarks: '',
      });
    } catch (err: any) {
      error('Save Failed', err?.message || 'Failed to save customer to Firestore. Please retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const propertyOptions: DropdownOption[] = [
    { value: '', label: '-- Select Property (Optional) --', dotColor: 'bg-stone-300' },
    ...properties.map((p) => ({
      value: p.id,
      label: `${p.name} (${p.city} - ₹${(p.price / 100000).toFixed(0)}L)`,
      dotColor: 'bg-[#C59B63]',
    })),
  ];

  const propertyTypeOptions: DropdownOption[] = [
    { value: 'Apartment', label: 'Apartment', dotColor: 'bg-[#C59B63]' },
    { value: 'Villa', label: 'Villa', dotColor: 'bg-[#8C6228]' },
    { value: 'Plot', label: 'Plot', dotColor: 'bg-emerald-600' },
    { value: 'Commercial', label: 'Commercial', dotColor: 'bg-amber-600' },
    { value: 'Penthouse', label: 'Penthouse', dotColor: 'bg-purple-600' },
  ];

  const leadSourceOptions: DropdownOption[] = [
    { value: 'Website', label: 'Website', dotColor: 'bg-[#C59B63]' },
    { value: 'MagicBricks', label: 'MagicBricks', dotColor: 'bg-rose-500' },
    { value: '99acres', label: '99acres', dotColor: 'bg-amber-600' },
    { value: 'Housing.com', label: 'Housing.com', dotColor: 'bg-red-500' },
    { value: 'Referral', label: 'Referral', dotColor: 'bg-emerald-600' },
    { value: 'Google Ads', label: 'Google Ads', dotColor: 'bg-sky-500' },
    { value: 'Walk-in', label: 'Walk-in', dotColor: 'bg-[#0C141F]' },
    { value: 'Facebook Ads', label: 'Facebook Ads', dotColor: 'bg-indigo-600' },
  ];

  const statusOptions: DropdownOption[] = [
    { value: 'New', label: 'New', dotColor: 'bg-[#C59B63]' },
    { value: 'Contacted', label: 'Contacted', dotColor: 'bg-sky-500' },
    { value: 'Qualified', label: 'Qualified', dotColor: 'bg-indigo-500' },
    { value: 'Site Visit', label: 'Site Visit', dotColor: 'bg-purple-500' },
    { value: 'Negotiation', label: 'Negotiation', dotColor: 'bg-amber-500' },
    { value: 'Won', label: 'Won', dotColor: 'bg-emerald-500' },
    { value: 'Lost', label: 'Lost', dotColor: 'bg-rose-500' },
  ];

  const priorityOptions: DropdownOption[] = [
    { value: 'High', label: 'High Priority', dotColor: 'bg-rose-500' },
    { value: 'Medium', label: 'Medium Priority', dotColor: 'bg-amber-500' },
    { value: 'Low', label: 'Normal / Low Priority', dotColor: 'bg-stone-500' },
  ];

  const agentOptions: DropdownOption[] = [
    { value: '', label: '-- Unassigned --', dotColor: 'bg-stone-300' },
    ...agents.map((ag) => ({
      value: ag.id,
      label: `${ag.name} (${ag.role})`,
      dotColor: 'bg-[#C59B63]',
    })),
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add New Lead"
      description="Capture a new real estate buyer inquiry or import lead spreadsheets"
      maxWidth="2xl"
    >
      {/* Mode Switcher: Manual vs Spreadsheet Import */}
      <div className="flex items-center gap-1.5 p-1 bg-[#FAF8F5] border border-[#EAE4D9] rounded-xl mb-4 w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('manual')}
          className={cn(
            'flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
            activeTab === 'manual'
              ? 'bg-[#0C141F] text-[#C59B63] shadow-xs'
              : 'text-stone-600 hover:text-[#0C141F]'
          )}
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>Single Lead Entry</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('import')}
          className={cn(
            'flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
            activeTab === 'import'
              ? 'bg-[#0C141F] text-[#C59B63] shadow-xs'
              : 'text-stone-600 hover:text-[#0C141F]'
          )}
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#C59B63]" />
          <span>Upload Spreadsheet (CSV / Excel)</span>
        </button>
      </div>

      {activeTab === 'manual' ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Row 1: Name & Mobile */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Customer Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                name="name"
                required
                placeholder="e.g. Rahul Deshmukh"
                value={formData.name}
                onChange={handleChange}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mobile Number <span className="text-rose-500">*</span>
              </label>
              <input
                type="tel"
                name="mobile"
                required
                placeholder="e.g. +91 98765 43210"
                value={formData.mobile}
                onChange={handleChange}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none"
              />
            </div>
          </div>

          {/* Row 2: Email & Preferred Location */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                name="email"
                placeholder="e.g. rahul@example.com"
                value={formData.email}
                onChange={handleChange}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Preferred Location</label>
              <input
                type="text"
                name="preferredLocation"
                placeholder="e.g. Whitefield, Bengaluru"
                value={formData.preferredLocation}
                onChange={handleChange}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none"
              />
            </div>
          </div>

          {/* Row 3: Interested Property & Property Type */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Interested Property</label>
              <ProjectDropdown
                value={formData.interestedPropertyId}
                onChange={(val) => setFormData((prev) => ({ ...prev, interestedPropertyId: val }))}
                options={propertyOptions}
                placeholder="Select Property (Optional)"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Property Type</label>
              <ProjectDropdown
                value={formData.propertyType}
                onChange={(val) => setFormData((prev) => ({ ...prev, propertyType: val as PropertyType }))}
                options={propertyTypeOptions}
              />
            </div>
          </div>

          {/* Row 4: Budget (INR) & Lead Source */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Budget (in INR)</label>
              <input
                type="number"
                name="budget"
                step="500000"
                placeholder="e.g. 8500000"
                value={formData.budget}
                onChange={handleChange}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none"
              />
              <span className="text-[11px] text-slate-500 mt-1 block">
                Formatted: ₹{(Number(formData.budget) / 100000 || 0).toFixed(1)} Lakhs
              </span>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Lead Source</label>
              <ProjectDropdown
                value={formData.leadSource}
                onChange={(val) => setFormData((prev) => ({ ...prev, leadSource: val as LeadSource }))}
                options={leadSourceOptions}
              />
            </div>
          </div>

          {/* Row 5: Initial Status & Assigned Agent */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status (Stage)</label>
              <ProjectDropdown
                value={formData.status}
                onChange={(val) => setFormData((prev) => ({ ...prev, status: val as LeadStatus }))}
                options={statusOptions}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
              <ProjectDropdown
                value={formData.priority}
                onChange={(val) => setFormData((prev) => ({ ...prev, priority: val as LeadPriority }))}
                options={priorityOptions}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Assign Sales Executive</label>
              <ProjectDropdown
                value={formData.assignedAgentId}
                onChange={(val) => setFormData((prev) => ({ ...prev, assignedAgentId: val }))}
                options={agentOptions}
                placeholder="Unassigned"
              />
            </div>
          </div>

          {/* Row 6: Follow-up Date */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Next Follow-up Date</label>
            <input
              type="date"
              name="followUpDate"
              value={formData.followUpDate}
              onChange={handleChange}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none"
            />
          </div>

          {/* Row 7: Remarks */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Client Remarks & Requirements</label>
            <textarea
              name="remarks"
              rows={2}
              placeholder="Add initial notes, customer preferences, or key requirements..."
              value={formData.remarks}
              onChange={handleChange}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none resize-none"
            />
          </div>

          {/* Buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              Save Lead
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-4 animate-in fade-in">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={handleFileSelect}
            className="hidden"
          />

          {/* Template & Format Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4D9]">
            <div className="text-[11.5px] text-stone-600">
              Supports <span className="font-semibold text-[#0C141F]">.xlsx, .xls, .csv</span> with Indian budgets like{' '}
              <span className="font-semibold text-[#8C6228]">1.85 Cr</span> or{' '}
              <span className="font-semibold text-[#8C6228]">75 L</span>.
            </div>
            <button
              type="button"
              onClick={downloadCustomerExcelTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-[#FAF5EC] text-[#8C6228] border border-[#E5D0A6] text-xs font-semibold shadow-2xs transition-colors shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#C59B63]" />
              <span>Download Template (.xlsx)</span>
            </button>
          </div>

          {/* Drag & Drop Zone */}
          <div
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            onClick={() => !isImportingSheet && fileInputRef.current?.click()}
            className={cn(
              'border-2 border-dashed rounded-2xl p-6 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-2.5',
              dragActive
                ? 'border-[#C59B63] bg-[#FAF5EC]'
                : uploadedFile && parsedSheet && parsedSheet.leads.length > 0
                ? 'border-emerald-500/60 bg-emerald-50/30'
                : uploadedFile && parsedSheet && parsedSheet.leads.length === 0
                ? 'border-rose-300 bg-rose-50/30'
                : 'border-[#E5D0A6] hover:border-[#C59B63] bg-[#FAF8F5] hover:bg-[#FAF5EC]/70'
            )}
          >
            {isParsingSheet ? (
              <div className="flex flex-col items-center gap-2 py-3">
                <Loader2 className="w-7 h-7 animate-spin text-[#C59B63]" />
                <p className="text-xs font-medium text-[#0C141F]">
                  Reading &quot;{uploadedFile?.name}&quot;...
                </p>
              </div>
            ) : uploadedFile && parsedSheet ? (
              <div className="flex flex-col items-center gap-2 animate-in fade-in">
                <div
                  className={cn(
                    'w-11 h-11 rounded-full flex items-center justify-center shadow-xs',
                    parsedSheet.leads.length > 0
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-rose-100 text-rose-700'
                  )}
                >
                  {parsedSheet.leads.length > 0 ? (
                    <CheckCircle2 className="w-6 h-6" />
                  ) : (
                    <AlertTriangle className="w-6 h-6" />
                  )}
                </div>
                <div>
                  <h4 className="font-poppins font-bold text-sm text-[#0C141F]">
                    {uploadedFile.name}
                  </h4>
                  <p className="text-xs text-stone-600 mt-0.5">
                    {(uploadedFile.size / 1024).toFixed(1)} KB •{' '}
                    <span className="font-semibold text-emerald-700">
                      {parsedSheet.leads.length} valid customer{parsedSheet.leads.length === 1 ? '' : 's'}
                    </span>
                    {parsedSheet.skippedRows > 0 && (
                      <span className="text-amber-700">
                        {' '}
                        • {parsedSheet.skippedRows} skipped
                      </span>
                    )}
                  </p>
                </div>
                {!isImportingSheet && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      resetUploadedFile();
                    }}
                    className="mt-1 text-xs text-rose-600 hover:text-rose-800 font-semibold underline cursor-pointer"
                  >
                    Remove & Choose Another File
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="w-12 h-12 rounded-2xl bg-white border border-[#E5D0A6] text-[#C59B63] flex items-center justify-center shadow-xs">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-poppins font-bold text-sm text-[#0C141F]">
                    Drag & drop your CSV or Excel spreadsheet here
                  </h4>
                  <p className="text-xs text-stone-500 mt-1">
                    Supports Microsoft Excel (<span className="font-semibold text-[#8C6228]">.xlsx, .xls</span>) and Comma-Separated (<span className="font-semibold text-[#8C6228]">.csv</span>)
                  </p>
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="px-2.5 py-0.5 rounded-md bg-white border border-[#EAE4D9] text-[10px] font-bold text-stone-700">.CSV</span>
                  <span className="px-2.5 py-0.5 rounded-md bg-white border border-[#EAE4D9] text-[10px] font-bold text-emerald-800">.XLSX</span>
                  <span className="px-2.5 py-0.5 rounded-md bg-white border border-[#EAE4D9] text-[10px] font-bold text-emerald-800">.XLS</span>
                </div>
                <button
                  type="button"
                  className="mt-1 px-4 py-1.5 rounded-xl bg-[#0C141F] hover:bg-[#16202E] text-[#C59B63] hover:text-[#D4AF77] border border-[#C59B63]/40 text-xs font-semibold shadow-xs transition-all cursor-pointer"
                >
                  Browse Files
                </button>
              </>
            )}
          </div>

          {/* Live Parsed Rows Preview */}
          {parsedSheet && parsedSheet.leads.length > 0 && (
            <div className="rounded-xl border border-[#EAE4D9] overflow-hidden bg-white">
              <div className="px-3.5 py-2 bg-[#FAF5EC] border-b border-[#EAE4D9] flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#0C141F] flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#C59B63]" />
                  Preview ({Math.min(5, parsedSheet.leads.length)} of {parsedSheet.leads.length} ready to import)
                </span>
                <span className="text-stone-500">Target DB: Firestore &quot;customers&quot;</span>
              </div>
              <div className="overflow-x-auto max-h-44">
                <table className="w-full text-left text-[11.5px]">
                  <thead className="bg-[#FAF8F5] text-stone-500 border-b border-[#EAE4D9]">
                    <tr>
                      <th className="px-3 py-1.5 font-semibold">Name</th>
                      <th className="px-3 py-1.5 font-semibold">Mobile</th>
                      <th className="px-3 py-1.5 font-semibold">Location / Project</th>
                      <th className="px-3 py-1.5 font-semibold">Budget</th>
                      <th className="px-3 py-1.5 font-semibold">Stage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {parsedSheet.leads.slice(0, 5).map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#FAF8F5]/70">
                        <td className="px-3 py-1.5 font-medium text-[#0C141F] truncate max-w-[130px]">
                          {row.name}
                        </td>
                        <td className="px-3 py-1.5 text-stone-600 whitespace-nowrap">
                          {row.mobile}
                        </td>
                        <td className="px-3 py-1.5 text-stone-600 truncate max-w-[140px]">
                          {row.interestedPropertyName || row.preferredLocation || 'General'}
                        </td>
                        <td className="px-3 py-1.5 font-medium text-[#8C6228] whitespace-nowrap">
                          {formatINR(row.budget || 5000000)}
                        </td>
                        <td className="px-3 py-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-[#FAF5EC] text-[#8C6228] border border-[#E5D0A6]/70 text-[10px] font-semibold">
                            {row.status || 'New'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Row Warnings or Column Guide */}
          {parsedSheet && parsedSheet.warnings.length > 0 ? (
            <div
              className={cn(
                'p-3 rounded-xl border text-xs flex items-start gap-2.5',
                parsedSheet.leads.length === 0
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-[#FAF5EC]/80 border-[#E5D0A6] text-stone-700'
              )}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div className="space-y-0.5 text-[11px] leading-relaxed">
                <strong className="block">
                  {parsedSheet.leads.length === 0 ? 'Import Validation Issues:' : 'Row Import Notes:'}
                </strong>
                {parsedSheet.warnings.slice(0, 3).map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
                {parsedSheet.warnings.length > 3 && (
                  <p className="text-stone-500">
                    ...and {parsedSheet.warnings.length - 3} more row notice(s).
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="p-3 bg-[#FAF5EC]/80 border border-[#E5D0A6] rounded-xl text-xs flex items-start gap-2.5">
              <Info className="w-4 h-4 text-[#C59B63] shrink-0 mt-0.5" />
              <div className="text-stone-700 leading-relaxed text-[11px]">
                <strong className="text-[#0C141F]">Recognized Column Headers:</strong> Name / Customer Name, Mobile / Phone, Email, Location / City, Project, Budget, Property Type, Source, Status, Priority, Notes.
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isImportingSheet || isParsingSheet}
            >
              Cancel
            </Button>
            <Button
              type="button"
              isLoading={isImportingSheet}
              disabled={!uploadedFile || isParsingSheet || !parsedSheet || parsedSheet.leads.length === 0}
              onClick={handleProcessSheet}
              className="bg-[#0C141F] hover:bg-[#16202E] text-[#C59B63] hover:text-[#D4AF77] border border-[#C59B63]/40"
            >
              {isImportingSheet
                ? 'Saving to Firestore...'
                : parsedSheet && parsedSheet.leads.length > 0
                ? `Import ${parsedSheet.leads.length} Customer${parsedSheet.leads.length === 1 ? '' : 's'}`
                : 'Import Customers'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
