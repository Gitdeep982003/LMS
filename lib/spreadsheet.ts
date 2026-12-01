import * as XLSX from 'xlsx';
import { Lead, LeadPriority, LeadSource, LeadStatus, PropertyType } from '@/types';

export interface ParsedSpreadsheetResult {
  leads: Partial<Lead>[];
  totalRows: number;
  skippedRows: number;
  warnings: string[];
}

function normalizeHeaderKey(key: string): string {
  return String(key || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Parses currency strings like "₹1.85 Cr", "85 Lakhs", "1,50,00,000", or numbers into INR. */
export function parseBudgetINR(raw: unknown): number {
  if (typeof raw === 'number' && !isNaN(raw)) {
    return raw > 0 ? Math.round(raw) : 5000000;
  }
  const str = String(raw || '').trim().toLowerCase();
  if (!str) return 5000000;

  const numMatch = str.replace(/,/g, '').match(/[\d.]+/);
  if (!numMatch) return 5000000;
  const num = parseFloat(numMatch[0]);
  if (isNaN(num) || num <= 0) return 5000000;

  if (str.includes('cr')) return Math.round(num * 10000000);
  if (str.includes('lakh') || str.includes('lac') || /\bl\b/.test(str) || /\d\s*l\b/.test(str)) {
    return Math.round(num * 100000);
  }
  return Math.round(num);
}

function normalizePropertyType(raw: unknown): PropertyType {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('villa')) return 'Villa';
  if (s.includes('plot') || s.includes('land')) return 'Plot';
  if (s.includes('comm') || s.includes('office') || s.includes('shop')) return 'Commercial';
  if (s.includes('pent')) return 'Penthouse';
  return 'Apartment';
}

function normalizeLeadSource(raw: unknown): LeadSource {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('magic')) return 'MagicBricks';
  if (s.includes('99')) return '99acres';
  if (s.includes('housing')) return 'Housing.com';
  if (s.includes('ref')) return 'Referral';
  if (s.includes('google')) return 'Google Ads';
  if (s.includes('walk')) return 'Walk-in';
  if (s.includes('face') || s.includes('fb') || s.includes('meta') || s.includes('insta')) return 'Facebook Ads';
  return 'Website';
}

function normalizeStage(raw: unknown): LeadStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s === 'new' || s === 'assigned') return 'New';
  if (
    s.includes('lost') ||
    s.includes('drop') ||
    s.includes('not interest') ||
    s.includes('uninterest') ||
    s.includes('cancel') ||
    s.includes('reject')
  ) {
    return 'Lost';
  }
  if (s.includes('contact') || s.includes('follow')) return 'Contacted';
  if (s.includes('qualif') || s.includes('interest')) return 'Qualified';
  if (s.includes('visit')) return 'Site Visit';
  if (s.includes('negot')) return 'Negotiation';
  if (s.includes('won') || s.includes('book') || s.includes('convert') || s.includes('close')) return 'Won';
  return 'New';
}

function normalizePriority(raw: unknown): LeadPriority {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('high') || s.includes('hot') || s.includes('urgent')) return 'High';
  if (s.includes('low') || s.includes('normal') || s.includes('cold')) return 'Low';
  return 'Medium';
}

function formatExcelDate(raw: unknown): string | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'number') {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const ddmmyyyy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (ddmmyyyy) {
    return `${ddmmyyyy[3]}-${ddmmyyyy[2].padStart(2, '0')}-${ddmmyyyy[1].padStart(2, '0')}`;
  }
  return undefined;
}

const FIELD_ALIASES: Record<string, keyof Lead | 'altPhone'> = {
  name: 'name',
  customername: 'name',
  buyername: 'name',
  clientname: 'name',
  leadname: 'name',
  fullname: 'name',
  mobile: 'mobile',
  mobilenumber: 'mobile',
  phone: 'mobile',
  phonenumber: 'mobile',
  contact: 'mobile',
  contactnumber: 'mobile',
  whatsapp: 'mobile',
  alternatemobile: 'altPhone',
  altmobile: 'altPhone',
  altphone: 'altPhone',
  secondaryphone: 'altPhone',
  email: 'email',
  emailaddress: 'email',
  mail: 'email',
  interestedproperty: 'interestedPropertyName',
  interestedpropertyname: 'interestedPropertyName',
  property: 'interestedPropertyName',
  project: 'interestedPropertyName',
  projectname: 'interestedPropertyName',
  preferredlocation: 'preferredLocation',
  location: 'preferredLocation',
  area: 'preferredLocation',
  city: 'preferredLocation',
  budget: 'budget',
  budgetinr: 'budget',
  price: 'budget',
  amount: 'budget',
  propertytype: 'propertyType',
  type: 'propertyType',
  unittype: 'propertyType',
  leadsource: 'leadSource',
  source: 'leadSource',
  channel: 'leadSource',
  portal: 'leadSource',
  leadstatus: 'status',
  status: 'status',
  stage: 'status',
  priority: 'priority',
  urgency: 'priority',
  followupdate: 'followUpDate',
  followup: 'followUpDate',
  nextfollowupdate: 'followUpDate',
  nextfollowup: 'followUpDate',
  remarks: 'remarks',
  notes: 'remarks',
  note: 'remarks',
  comments: 'remarks',
  description: 'remarks',
  lostreason: 'lostReason',
  lossreason: 'lostReason',
};

export function isSupportedSpreadsheetFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return lower.endsWith('.csv') || lower.endsWith('.xlsx') || lower.endsWith('.xls');
}

/**
 * Parses an ArrayBuffer from .csv, .xlsx, or .xls into validated Lead payloads.
 */
export function parseSpreadsheetBuffer(buffer: ArrayBuffer, fileName: string): ParsedSpreadsheetResult {
  if (!isSupportedSpreadsheetFile(fileName)) {
    throw new Error('Unsupported file format. Please upload a .CSV, .XLSX, or .XLS file.');
  }

  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { leads: [], totalRows: 0, skippedRows: 0, warnings: ['Workbook has no sheets.'] };
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: true,
  });

  if (rawObjects.length === 0) {
    return { leads: [], totalRows: 0, skippedRows: 0, warnings: ['No data rows found in sheet.'] };
  }

  const leads: Partial<Lead>[] = [];
  const warnings: string[] = [];
  let skippedRows = 0;

  rawObjects.forEach((rowObj, idx) => {
    const mapped: Record<string, unknown> = {};
    for (const [rawHeader, val] of Object.entries(rowObj)) {
      const norm = normalizeHeaderKey(rawHeader);
      const targetField = FIELD_ALIASES[norm];
      if (targetField && mapped[targetField] === undefined) {
        mapped[targetField] = val;
      }
    }

    const name = String(mapped.name || '').trim();
    const mobile = String(mapped.mobile || '').trim();

    if (!name && !mobile) {
      skippedRows++;
      return;
    }

    if (!name || !mobile) {
      skippedRows++;
      warnings.push(`Row ${idx + 2}: skipped because either Name or Mobile is missing.`);
      return;
    }

    const status = normalizeStage(mapped.status);

    leads.push({
      name,
      mobile,
      alternateMobile: mapped.altPhone ? String(mapped.altPhone).trim() : null,
      email: String(mapped.email || '').trim(),
      interestedPropertyName: String(mapped.interestedPropertyName || '').trim() || undefined,
      preferredLocation: String(mapped.preferredLocation || '').trim() || 'Bengaluru',
      budget: parseBudgetINR(mapped.budget),
      propertyType: normalizePropertyType(mapped.propertyType),
      leadSource: normalizeLeadSource(mapped.leadSource),
      status,
      lostReason: status === 'Lost' && mapped.lostReason ? String(mapped.lostReason).trim() : null,
      priority: normalizePriority(mapped.priority),
      followUpDate: formatExcelDate(mapped.followUpDate),
      remarks: String(mapped.remarks || '').trim() || `Imported from ${fileName}`,
    });
  });

  return {
    leads,
    totalRows: rawObjects.length,
    skippedRows,
    warnings,
  };
}

export async function parseSpreadsheetFile(file: File): Promise<ParsedSpreadsheetResult> {
  const buffer = await file.arrayBuffer();
  return parseSpreadsheetBuffer(buffer, file.name);
}

/** Downloads a clean sample .xlsx template matching Kalaivani LMS customer fields. */
export function downloadCustomerExcelTemplate() {
  const sampleRows = [
    {
      'Customer Name': 'Rajesh Sharma',
      'Mobile Number': '+91 98204 88311',
      'Alternate Mobile': '',
      'Email Address': 'rajesh.sharma@example.com',
      'Interested Property': 'The Prestige Boulevard 3BHK',
      'Preferred Location': 'Whitefield, Bengaluru',
      'Property Type': 'Apartment',
      'Budget (INR)': 18500000,
      'Lead Source': 'MagicBricks',
      'Stage': 'New',
      'Priority': 'High',
      'Follow Up Date': '2026-11-30',
      'Remarks': 'Looking for higher floor 3BHK apartment',
    },
    {
      'Customer Name': 'Meera Krishnan',
      'Mobile Number': '+91 98401 44552',
      'Alternate Mobile': '+91 98401 44553',
      'Email Address': 'meera.k@example.com',
      'Interested Property': 'Sobha Verdure Royal Villa',
      'Preferred Location': 'Sarjapur Road, Bengaluru',
      'Property Type': 'Villa',
      'Budget (INR)': 45000000,
      'Lead Source': 'Website',
      'Stage': 'Qualified',
      'Priority': 'Medium',
      'Follow Up Date': '2026-12-02',
      'Remarks': 'Loan pre-approved, family site visit planned',
    },
  ];

  const worksheet = XLSX.utils.json_to_sheet(sampleRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Customers');
  XLSX.writeFile(workbook, 'Kalaivani_Customer_Import_Template.xlsx');
}
