import * as XLSX from 'xlsx';
import type {
  GenderSection,
  Member,
  MembershipPlan,
  MemberStatus,
  ReferralSource,
} from '../types/ragnos';
import {
  extractKuwaitLocalDigits,
  formatCsvCell,
  getNextNumericCode,
  isValidKuwaitPhone,
  normalizeCivilIdInput,
  normalizeKuwaitPhone,
} from './gymCalculations';

export type MemberExportFormat = 'xlsx' | 'csv' | 'sql' | 'json' | 'xml' | 'tsv';
export type MemberImportMode = 'skip_duplicates' | 'upsert';

export interface ParsedImportRow {
  rowIndex: number;
  member: Member;
  isDuplicate: boolean;
  matchedExistingId?: string;
  warnings: string[];
}

export interface MemberImportParseResult {
  detectedFormat: string;
  totalParsed: number;
  rows: ParsedImportRow[];
  skippedRows: Array<{ rowIndex: number; reason: string }>;
}

const VALID_STATUSES: MemberStatus[] = ['active', 'expired', 'frozen', 'cancelled'];
const VALID_REFERRALS: ReferralSource[] = [
  'instagram',
  'snapchat',
  'tiktok',
  'google_maps',
  'friend_referral',
  'walk_in',
  'promotion',
  'other',
];

function canonicalKey(key: string): string {
  return key
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_."'`[\]]+/g, '');
}

function addDaysIso(isoDate: string, days: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(isoDate)
    ? new Date(`${isoDate}T00:00:00Z`)
    : new Date();
  base.setUTCDate(base.getUTCDate() + Math.max(0, days));
  return base.toISOString().slice(0, 10);
}

function normalizeDateValue(raw: unknown, fallbackIso: string): string {
  if (raw === null || raw === undefined || raw === '') return fallbackIso;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    // Excel serial date
    const utcDays = Math.floor(raw - 25569);
    const dt = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  const isoMatch = str.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    // Assume DD/MM/YYYY for Kuwait/Oracle unless second > 12
    const day = second > 12 ? dmyMatch[2] : dmyMatch[1];
    const month = second > 12 ? dmyMatch[1] : dmyMatch[2];
    if (first <= 31 && second <= 31) {
      return `${dmyMatch[3]}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    }
  }
  return fallbackIso;
}

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripCsvFormulaPrefix(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return value.startsWith("'") && /^[=+\-@\t\r]/.test(value.slice(1)) ? value.slice(1) : value;
}

function sanitizeImportedRowObject(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = Object.create(null);
  for (const [k, v] of Object.entries(raw)) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) continue;
    clean[k] = stripCsvFormulaPrefix(v);
  }
  return clean;
}

function sanitizeJsonDeep(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sanitizeJsonDeep);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = Object.create(null);
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (FORBIDDEN_PROTO_KEYS.has(k)) continue;
      out[k] = sanitizeJsonDeep(v);
    }
    return out;
  }
  return val;
}

function pickField(normMap: Record<string, unknown>, aliases: string[]): string {
  for (const alias of aliases) {
    const val = normMap[alias];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

function resolveGender(raw: string): GenderSection {
  const v = raw.trim().toLowerCase();
  if (
    v === 'women' ||
    v === 'woman' ||
    v === 'female' ||
    v === 'f' ||
    v.includes('سيدات') ||
    v.includes('أنثى') ||
    v.includes('انثى')
  ) {
    return 'women';
  }
  return 'men';
}

function resolveStatus(raw: string, endDate: string, todayIso: string): MemberStatus {
  const v = raw.trim().toLowerCase() as MemberStatus;
  if (VALID_STATUSES.includes(v)) return v;
  if (v.includes('freeze') || v.includes('frozen') || v.includes('مجمد')) return 'frozen';
  if (v.includes('cancel') || v.includes('ملغ')) return 'cancelled';
  if (v.includes('expir') || v.includes('منته')) return 'expired';
  if (v.includes('act') || v.includes('نشط')) return 'active';
  return endDate < todayIso ? 'expired' : 'active';
}

function resolveReferral(raw: string): ReferralSource {
  const v = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (VALID_REFERRALS.includes(v as ReferralSource)) return v as ReferralSource;
  if (v.includes('insta')) return 'instagram';
  if (v.includes('snap')) return 'snapchat';
  if (v.includes('tik')) return 'tiktok';
  if (v.includes('google') || v.includes('map')) return 'google_maps';
  if (v.includes('friend') || v.includes('refer')) return 'friend_referral';
  if (v.includes('promo') || v.includes('offer') || v.includes('ad')) return 'promotion';
  if (v.includes('walk')) return 'walk_in';
  return 'walk_in';
}

function resolvePlan(
  rawPlanIdOrName: string,
  plans: MembershipPlan[]
): MembershipPlan | undefined {
  const fallback = plans.find((p) => p.isActive) ?? plans[0];
  if (!rawPlanIdOrName) return fallback;
  const target = rawPlanIdOrName.trim().toLowerCase();
  return (
    plans.find((p) => p.id.toLowerCase() === target) ||
    plans.find(
      (p) =>
        p.nameEn.toLowerCase() === target ||
        p.nameAr.toLowerCase() === target ||
        p.nameEn.toLowerCase().includes(target)
    ) ||
    fallback
  );
}

/**
 * Splits a CSV/TSV/delimited text into records while respecting RFC-4180 quotes.
 */
export function parseDelimitedText(text: string, forcedDelimiter?: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstNonEmpty = clean.split('\n').find((l) => l.trim().length > 0) ?? '';
  if (!firstNonEmpty) return [];

  const delimiter =
    forcedDelimiter ??
    (firstNonEmpty.includes('\t')
      ? '\t'
      : firstNonEmpty.includes(';') && !firstNonEmpty.includes(',')
        ? ';'
        : firstNonEmpty.includes('|') && !firstNonEmpty.includes(',')
          ? '|'
          : ',');

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c !== '')) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }
  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c !== '')) rows.push(currentRow);

  if (rows.length < 2) return [];
  const headers = rows[0];
  return rows.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
}

function splitSqlValuesList(valuesRaw: string): string[] {
  const result: string[] = [];
  let curr = '';
  let inSingle = false;
  let parenDepth = 0;

  for (let i = 0; i < valuesRaw.length; i++) {
    const ch = valuesRaw[i];
    if (inSingle) {
      if (ch === "'" && valuesRaw[i + 1] === "'") {
        curr += "''";
        i++;
      } else if (ch === "'") {
        inSingle = false;
        curr += ch;
      } else {
        curr += ch;
      }
    } else {
      if (ch === "'" || (ch === 'N' && valuesRaw[i + 1] === "'") || (ch === 'n' && valuesRaw[i + 1] === "'")) {
        if (ch !== "'") i++;
        inSingle = true;
        curr += "'";
      } else if (ch === '(') {
        parenDepth++;
        curr += ch;
      } else if (ch === ')') {
        parenDepth = Math.max(0, parenDepth - 1);
        curr += ch;
      } else if (ch === ',' && parenDepth === 0) {
        result.push(curr.trim());
        curr = '';
      } else {
        curr += ch;
      }
    }
  }
  if (curr.trim() !== '') result.push(curr.trim());
  return result;
}

function decodeSqlLiteral(token: string): string {
  const trimmed = token.trim();
  if (/^null$/i.test(trimmed)) return '';
  // Oracle TO_DATE('2026-01-15', 'YYYY-MM-DD') or DATE '2026-01-15'
  const toDateMatch = trimmed.match(/^(?:TO_DATE|TO_TIMESTAMP)\s*\(\s*'([^']+)'/i);
  if (toDateMatch) return toDateMatch[1];
  const dateLitMatch = trimmed.match(/^DATE\s*'([^']+)'/i);
  if (dateLitMatch) return dateLitMatch[1];

  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

const DEFAULT_ORACLE_MEMBER_COLUMNS = [
  'id',
  'member_code',
  'full_name_en',
  'full_name_ar',
  'phone',
  'civil_id',
  'civil_id_photo_url',
  'dob',
  'occupation',
  'address',
  'nationality',
  'gender',
  'emergency_contact',
  'photo_url',
  'plan_id',
  'start_date',
  'end_date',
  'status',
  'freeze_days_used',
  'frozen_at',
  'assigned_trainer_id',
  'zkteco_pin',
  'face_enrolled',
  'face_enrolled_at',
  'referral_source',
  'referral_details',
  'created_at',
];

/**
 * Parses Oracle / SQL INSERT INTO [schema.]members (...) VALUES (...); statements.
 */
export function parseOracleSqlInserts(sqlText: string): Record<string, string>[] {
  const records: Record<string, string>[] = [];
  // Match INSERT INTO ... VALUES (...) even across multiple lines
  const regex =
    /INSERT\s+INTO\s+(?:["`\[]?[\w$]+["`\]]?\.)?["`\[]?(?:members|gym_members|tbl_members|[\w$]*member[\w$]*)["`\]]?\s*(?:\(([^)]+)\))?\s*VALUES\s*\(([\s\S]*?)\)\s*;/gi;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(sqlText)) !== null) {
    if (records.length > MAX_IMPORT_ROWS) break;
    const colsRaw = match[1];
    const valsRaw = match[2];
    const cols = colsRaw
      ? colsRaw.split(',').map((c) => c.trim().replace(/^["`\[]|["`\]]$/g, ''))
      : DEFAULT_ORACLE_MEMBER_COLUMNS;
    const vals = splitSqlValuesList(valsRaw).map(decodeSqlLiteral);
    const row: Record<string, string> = {};
    cols.forEach((col, idx) => {
      if (!FORBIDDEN_PROTO_KEYS.has(col)) row[col] = vals[idx] ?? '';
    });
    records.push(row);
  }
  return records;
}

/**
 * Parses Oracle SQL Developer XML (<ROWSET><ROW>...</ROW></ROWSET>) or generic member XML.
 */
export function parseXmlMemberRows(xmlText: string): Record<string, string>[] {
  const records: Record<string, string>[] = [];
  const rowRegex = /<(ROW|MEMBER|RECORD)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const fieldRegex = /<([A-Za-z0-9_:-]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;

  const decodeXml = (s: string) =>
    s
      .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .trim();

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(xmlText)) !== null) {
    if (records.length > MAX_IMPORT_ROWS) break;
    const inner = rowMatch[2];
    const row: Record<string, string> = {};
    let fieldMatch: RegExpExecArray | null;
    fieldRegex.lastIndex = 0;
    while ((fieldMatch = fieldRegex.exec(inner)) !== null) {
      if (!FORBIDDEN_PROTO_KEYS.has(fieldMatch[1])) {
        row[fieldMatch[1]] = decodeXml(fieldMatch[2]);
      }
    }
    if (Object.keys(row).length > 0) records.push(row);
  }
  return records;
}

/**
 * Parses JSON backup payloads (array, Oracle ORDS {items}, {members}, {data}, {rows}).
 */
export function parseJsonMemberRows(jsonText: string): Record<string, unknown>[] {
  const parsed = sanitizeJsonDeep(JSON.parse(jsonText.replace(/^\uFEFF/, '')));
  if (Array.isArray(parsed)) return parsed as Record<string, unknown>[];
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    for (const key of ['members', 'items', 'data', 'rows', 'records']) {
      if (Array.isArray(obj[key])) return obj[key] as Record<string, unknown>[];
    }
  }
  return [];
}

/**
 * Converts arbitrary raw row objects into normalized Member import preview rows.
 */
export function normalizeImportedMemberRows(
  rawRows: Record<string, unknown>[],
  context: {
    existingMembers: Member[];
    plans: MembershipPlan[];
    todayIso: string;
  }
): MemberImportParseResult['rows'] {
  const usedCodes = context.existingMembers.map((m) => m.memberCode);
  const previewRows: ParsedImportRow[] = [];

  rawRows.slice(0, 5000).forEach((rawOrig, idx) => {
    const raw = sanitizeImportedRowObject(rawOrig);
    const normMap: Record<string, unknown> = Object.create(null);
    for (const [k, v] of Object.entries(raw)) {
      const ck = canonicalKey(k);
      if (FORBIDDEN_PROTO_KEYS.has(ck)) continue;
      normMap[ck] = v;
    }

    const fullNameEn = pickField(normMap, [
      'fullnameen',
      'nameen',
      'fullname',
      'membername',
      'customername',
      'englishname',
      'name',
      'الاسم',
    ]);
    const fullNameAr =
      pickField(normMap, ['fullnamear', 'namear', 'arabicname', 'الاسمعربي']) || fullNameEn;

    if (!fullNameEn && !fullNameAr) {
      return;
    }

    const rawCode = pickField(normMap, [
      'membercode',
      'code',
      'memberno',
      'membershipno',
      'memberid',
      'zktecopin',
      'رقم العضوية',
      'رقمالعضوية',
    ]);
    const numericDigits = rawCode.replace(/\D/g, '');
    const rawId = pickField(normMap, ['id']);

    const rawPhone = pickField(normMap, [
      'phone',
      'mobile',
      'phonenumber',
      'mobileno',
      'tel',
      'contact',
      'الهاتف',
    ]);
    const cleanPhone = rawPhone ? normalizeKuwaitPhone(rawPhone) : '+965 00000000';

    const rawCivilId = pickField(normMap, ['civilid', 'nationalid', 'idnumber', 'الرقمالمدني']);
    const cleanCivilId = normalizeCivilIdInput(rawCivilId);

    const rawEmergency = pickField(normMap, ['emergencycontact', 'emergencyphone', 'emergency']);
    const cleanEmergency =
      rawEmergency && isValidKuwaitPhone(rawEmergency)
        ? normalizeKuwaitPhone(rawEmergency)
        : cleanPhone;

    const planValue = pickField(normMap, ['planid', 'plan', 'planname', 'plannameen', 'membershipplan', 'package']);
    const admissionOnly = Object.hasOwn(normMap, 'planid') && !planValue;
    const chosenPlan = admissionOnly ? undefined : resolvePlan(planValue, context.plans);
    const startDate = normalizeDateValue(
      normMap.startdate ?? normMap.joindate ?? normMap.joinedat ?? normMap.createdat,
      context.todayIso
    );
    const endDateRaw = normMap.enddate ?? normMap.expirydate ?? normMap.expiresat ?? normMap.validuntil;
    const endDate = endDateRaw
      ? normalizeDateValue(endDateRaw, addDaysIso(startDate, chosenPlan?.durationDays ?? 30))
      : admissionOnly ? startDate : addDaysIso(startDate, chosenPlan?.durationDays ?? 30);

    const gender = resolveGender(pickField(normMap, ['gender', 'sex', 'section', 'القسم']));
    const status = resolveStatus(pickField(normMap, ['status', 'state', 'membershipstatus']), endDate, context.todayIso);

    const phoneDigits = extractKuwaitLocalDigits(cleanPhone);
    const candidateCode = numericDigits || '';

    const matchedExisting = context.existingMembers.find((ex) => {
      if (rawId && ex.id === rawId) return true;
      if (candidateCode && ex.memberCode === candidateCode) return true;
      if (cleanCivilId.length === 12 && ex.civilId === cleanCivilId) return true;
      if (
        phoneDigits.length === 8 &&
        phoneDigits !== '00000000' &&
        extractKuwaitLocalDigits(ex.phone) === phoneDigits
      ) {
        return true;
      }
      return false;
    });

    const assignedCode =
      matchedExisting?.memberCode ||
      (candidateCode && !usedCodes.includes(candidateCode)
        ? candidateCode
        : getNextNumericCode(usedCodes, 1001));

    if (!usedCodes.includes(assignedCode)) {
      usedCodes.push(assignedCode);
    }

    const warnings: string[] = [];
    if (cleanCivilId.length !== 12) warnings.push('Civil ID < 12 digits');
    if (!isValidKuwaitPhone(cleanPhone) || phoneDigits === '00000000') warnings.push('Check Phone');

    const referralSource = resolveReferral(
      pickField(normMap, ['referralsource', 'hearabout', 'source', 'referral'])
    );
    const referralDetails = pickField(normMap, ['referraldetails', 'referralnote', 'notes']);

    const member: Member = {
      id: matchedExisting?.id || rawId || `mem-imp-${Date.now()}-${idx}`,
      memberCode: assignedCode,
      fullNameEn: fullNameEn || fullNameAr,
      fullNameAr: fullNameAr || fullNameEn,
      phone: cleanPhone,
      civilId: cleanCivilId,
      dob: pickField(normMap, ['dob', 'dateofbirth', 'birthdate']) || undefined,
      occupation: pickField(normMap, ['occupation', 'job']) || undefined,
      address: pickField(normMap, ['address', 'area', 'location']) || 'Kuwait',
      nationality: pickField(normMap, ['nationality', 'country']) || 'Kuwaiti',
      gender,
      emergencyContact: cleanEmergency,
      referralSource,
      referralDetails: referralDetails || undefined,
      planId: admissionOnly ? '' : chosenPlan?.id ?? context.plans[0]?.id ?? 'plan-spec-1m-1w',
      startDate,
      endDate,
      status: admissionOnly && status !== 'cancelled' ? 'expired' : status,
      freezeDaysUsed: Number(pickField(normMap, ['freezedaysused', 'freezedays'])) || 0,
      zktecoPin: assignedCode,
      faceEnrolled: true,
      faceEnrolledAt: context.todayIso,
      createdAt: normalizeDateValue(normMap.createdat, context.todayIso),
    };

    previewRows.push({
      rowIndex: idx + 1,
      member,
      isDuplicate: Boolean(matchedExisting),
      matchedExistingId: matchedExisting?.id,
      warnings,
    });
  });

  return previewRows;
}

/**
 * Parses an uploaded File (Excel, CSV, TSV, Oracle SQL dump, JSON, XML, or TXT).
 */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 5000;

export async function parseMemberImportFile(
  file: File,
  context: {
    existingMembers: Member[];
    plans: MembershipPlan[];
    todayIso: string;
  }
): Promise<MemberImportParseResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error('Import file exceeds 5 MB maximum size limit.');
  }
  const name = file.name.toLowerCase();
  let detectedFormat = 'Spreadsheet / Text';
  let rawRows: Record<string, unknown>[] = [];

  if (/\.(xlsx|xls|xlsm|xlsb|ods)$/i.test(name)) {
    detectedFormat = 'Excel Workbook';
    const buf = await file.arrayBuffer();
    const workbook = XLSX.read(buf, {
      type: 'array',
      cellDates: true,
      cellFormula: false,
      cellHTML: false,
      cellStyles: false,
      sheetRows: MAX_IMPORT_ROWS + 2,
    });
    const firstSheetName = workbook.SheetNames.find(
      (s) => XLSX.utils.sheet_to_json(workbook.Sheets[s]).length > 0
    ) ?? workbook.SheetNames[0];
    if (firstSheetName) {
      rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
        workbook.Sheets[firstSheetName],
        { defval: '' }
      );
    }
  } else {
    const text = await file.text();
    const trimmed = text.replace(/^\uFEFF/, '').trim();

    if (/\.json$/i.test(name) || trimmed.startsWith('[') || trimmed.startsWith('{')) {
      detectedFormat = 'JSON';
      rawRows = parseJsonMemberRows(trimmed);
    } else if (/\.xml$/i.test(name) || trimmed.startsWith('<')) {
      detectedFormat = 'XML';
      rawRows = parseXmlMemberRows(trimmed);
    } else if (/\.sql$/i.test(name) || /INSERT\s+INTO/i.test(trimmed)) {
      detectedFormat = 'Oracle SQL Backup';
      rawRows = parseOracleSqlInserts(trimmed);
    } else if (/\.tsv$/i.test(name)) {
      detectedFormat = 'TSV';
      rawRows = parseDelimitedText(text, '\t');
    } else if (/\.csv$/i.test(name)) {
      detectedFormat = 'CSV';
      rawRows = parseDelimitedText(text);
    } else {
      // Fallback: inspect content first, or try XLSX binary read if unrecognized
      const delimited = parseDelimitedText(text);
      if (delimited.length > 0) {
        detectedFormat = 'Delimited Text';
        rawRows = delimited;
      } else {
        const buf = await file.arrayBuffer();
        const workbook = XLSX.read(buf, {
          type: 'array',
          cellDates: true,
          cellFormula: false,
          cellHTML: false,
          cellStyles: false,
          sheetRows: MAX_IMPORT_ROWS + 2,
        });
        const sheetName = workbook.SheetNames[0];
        if (sheetName) {
          detectedFormat = 'Spreadsheet';
          rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], {
            defval: '',
          });
        }
      }
    }
  }

  if (rawRows.length > MAX_IMPORT_ROWS) {
    throw new Error(`Import file contains ${rawRows.length} rows, exceeding the ${MAX_IMPORT_ROWS} row limit.`);
  }

  const normalized = normalizeImportedMemberRows(rawRows, context);
  const skippedRows: Array<{ rowIndex: number; reason: string }> = [];
  if (rawRows.length > normalized.length) {
    skippedRows.push({
      rowIndex: 0,
      reason: `${rawRows.length - normalized.length} empty row(s) without member name skipped`,
    });
  }

  return {
    detectedFormat,
    totalParsed: rawRows.length,
    rows: normalized,
    skippedRows,
  };
}

function escapeSqlStr(val: string | undefined): string {
  if (!val) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function escapeXmlStr(val: string | undefined): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildMembersExportPayload(
  members: Member[],
  plans: MembershipPlan[],
  format: MemberExportFormat
): { filename: string; mimeType: string; content: string | Uint8Array } {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const planNameById = new Map(plans.map((p) => [p.id, p.nameEn]));

  const flatRows = members.map((m) => ({
    ID: m.id,
    MEMBER_CODE: m.memberCode,
    FULL_NAME_EN: m.fullNameEn,
    FULL_NAME_AR: m.fullNameAr,
    PHONE: m.phone,
    CIVIL_ID: m.civilId ?? '',
    GENDER: m.gender,
    NATIONALITY: m.nationality,
    ADDRESS: m.address,
    EMERGENCY_CONTACT: m.emergencyContact,
    DOB: m.dob ?? '',
    OCCUPATION: m.occupation ?? '',
    PLAN_ID: m.planId,
    PLAN_NAME: planNameById.get(m.planId) ?? m.planId,
    START_DATE: m.startDate,
    END_DATE: m.endDate,
    STATUS: m.status,
    FREEZE_DAYS_USED: m.freezeDaysUsed,
    REFERRAL_SOURCE: m.referralSource ?? 'walk_in',
    REFERRAL_DETAILS: m.referralDetails ?? '',
    CREATED_AT: m.createdAt,
  }));

  if (format === 'xlsx') {
    const ws = XLSX.utils.json_to_sheet(flatRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Members');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    return {
      filename: `ragnos-members-${dateStamp}.xlsx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      content: new Uint8Array(out),
    };
  }

  if (format === 'csv' || format === 'tsv') {
    const sep = format === 'tsv' ? '\t' : ',';
    const headers = Object.keys(flatRows[0] ?? {
      ID: '',
      MEMBER_CODE: '',
      FULL_NAME_EN: '',
      FULL_NAME_AR: '',
      PHONE: '',
      CIVIL_ID: '',
      GENDER: '',
      NATIONALITY: '',
      ADDRESS: '',
      EMERGENCY_CONTACT: '',
      DOB: '',
      OCCUPATION: '',
      PLAN_ID: '',
      PLAN_NAME: '',
      START_DATE: '',
      END_DATE: '',
      STATUS: '',
      FREEZE_DAYS_USED: '',
      REFERRAL_SOURCE: '',
      REFERRAL_DETAILS: '',
      CREATED_AT: '',
    });
    const lines = [
      headers.join(sep),
      ...flatRows.map((row) =>
        headers
          .map((h) => {
            const val = String((row as Record<string, unknown>)[h] ?? '');
            if (sep === ',') return formatCsvCell(val);
            const cleaned = val.replace(/[\t\r\n]+/g, ' ');
            return /^[=+\-@\t\r]/.test(cleaned) ? `'${cleaned}` : cleaned;
          })
          .join(sep)
      ),
    ];
    return {
      filename: `ragnos-members-${dateStamp}.${format}`,
      mimeType: format === 'tsv' ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8',
      content: `\uFEFF${lines.join('\r\n')}`,
    };
  }

  if (format === 'sql') {
    const statements = [
      `-- Ragnos GymOS Members Oracle 26ai SQL Export (${dateStamp})`,
      `-- Total Records: ${members.length}`,
      `SET DEFINE OFF;`,
      '',
      ...members.map(
        (m) =>
          `INSERT INTO members (id, member_code, full_name_en, full_name_ar, phone, civil_id, dob, occupation, address, nationality, gender, emergency_contact, plan_id, start_date, end_date, status, freeze_days_used, zkteco_pin, face_enrolled, referral_source, referral_details, created_at) VALUES (${escapeSqlStr(
            m.id
          )}, ${escapeSqlStr(m.memberCode)}, ${escapeSqlStr(m.fullNameEn)}, ${escapeSqlStr(
            m.fullNameAr
          )}, ${escapeSqlStr(m.phone)}, ${escapeSqlStr(m.civilId)}, ${escapeSqlStr(
            m.dob
          )}, ${escapeSqlStr(m.occupation)}, ${escapeSqlStr(m.address)}, ${escapeSqlStr(
            m.nationality
          )}, ${escapeSqlStr(m.gender)}, ${escapeSqlStr(m.emergencyContact)}, ${escapeSqlStr(
            m.planId
          )}, ${escapeSqlStr(m.startDate)}, ${escapeSqlStr(m.endDate)}, ${escapeSqlStr(
            m.status
          )}, ${Number(m.freezeDaysUsed || 0)}, ${escapeSqlStr(
            m.zktecoPin || m.memberCode
          )}, ${m.faceEnrolled === false ? 0 : 1}, ${escapeSqlStr(
            m.referralSource || 'walk_in'
          )}, ${escapeSqlStr(m.referralDetails)}, ${escapeSqlStr(m.createdAt)});`
      ),
      '',
      'COMMIT;',
    ];
    return {
      filename: `ragnos-members-${dateStamp}.sql`,
      mimeType: 'application/sql;charset=utf-8',
      content: `\uFEFF${statements.join('\n')}`,
    };
  }

  if (format === 'xml') {
    const xmlRows = flatRows
      .map(
        (row) =>
          `  <ROW>\n${Object.entries(row)
            .map(([k, v]) => `    <${k}>${escapeXmlStr(String(v ?? ''))}</${k}>`)
            .join('\n')}\n  </ROW>`
      )
      .join('\n');
    return {
      filename: `ragnos-members-${dateStamp}.xml`,
      mimeType: 'application/xml;charset=utf-8',
      content: `<?xml version="1.0" encoding="UTF-8"?>\n<ROWSET>\n${xmlRows}\n</ROWSET>`,
    };
  }

  // json
  return {
    filename: `ragnos-members-${dateStamp}.json`,
    mimeType: 'application/json;charset=utf-8',
    content: JSON.stringify(flatRows, null, 2),
  };
}

export function triggerFileDownload(payload: {
  filename: string;
  mimeType: string;
  content: string | Uint8Array;
}): void {
  const blobPart: BlobPart =
    payload.content instanceof Uint8Array
      ? new Uint8Array(payload.content)
      : payload.content;
  const blob = new Blob([blobPart], { type: payload.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = payload.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
