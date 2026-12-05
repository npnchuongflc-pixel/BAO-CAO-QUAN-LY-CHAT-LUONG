import { SheetRowItem } from '../types';
import { formatDate } from './sheetService';
import { getAccessToken, googleSignIn } from './workspaceAuth';

export const PARENT_FEEDBACK_SPREADSHEET_ID = '1003lfdUh6S_Tkg5H4qChw7KrziAon1uvgkoFMj9FK0E';
export const PARENT_FEEDBACK_SPREADSHEET_NAME = 'Xử lý vi phạm';
export const PARENT_FEEDBACK_SHEET_NAME = 'Xử lý Phản hồi của phụ huynh';
export const PARENT_FEEDBACK_SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${PARENT_FEEDBACK_SPREADSHEET_ID}/edit`;
export const PARENT_FEEDBACK_SCHEMA_VERSION = 4;

export const PARENT_FEEDBACK_DEPTS = [
  'Trưởng Nhóm Vẽ',
  'Trưởng Nhóm Cờ',
  'PKD',
  'CSKH',
  'Giám Sát',
] as const;

export const PARENT_FEEDBACK_SOLUTION_OPTIONS = [
  'Trao đổi, nhắc nhở qua ZALO',
  'Trao đổi trực tiếp với phụ huynh',
  'Đào tạo lại',
  'Họp online 1-1',
  'Họp offline 1-1',
] as const;

const LEGACY_AUTO_SOLUTION_PLANS = new Set([
  'đạt tiêu chuẩn',
  'pkd tiếp nhận',
  'trưởng nhóm cờ tiếp nhận',
  'trưởng nhóm vẽ tiếp nhận',
  'trao đổi nhắc nhở qua zalo',
  'trao đổi trực tiếp',
]);

function cleanSolutionPlanValue(val: unknown): string {
  const s = String(val || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return LEGACY_AUTO_SOLUTION_PLANS.has(s.toLowerCase()) ? '' : s;
}

export const PARENT_FEEDBACK_HEADERS = [
  'Mã hồ sơ',
  'Kỳ báo cáo',
  'Ngày',
  'Học viên',
  'Cơ sở',
  'Môn',
  'Rating',
  'Nội dung phản hồi',
  'Bộ phận phụ trách',
  'Đã tiếp nhận / duyệt',
  'Phương án xử lý',
  'Ghi chú',
  'Thời gian cập nhật',
  'Người cập nhật',
  'QLCL xác nhận',
  'Trạng thái xử lý',
  'Lịch sử đồng bộ',
] as const;

const STORAGE_PARENT_FEEDBACK_CONFIG_KEY = 'parent_feedback_sheet_config_v2';

export interface ParentFeedbackSyncHistoryEntry {
  syncedAt: string;
  sheetId?: number;
  sheetTitle?: string;
  periodLabel?: string;
}

export interface ParentFeedbackSyncConfig {
  spreadsheetId: string;
  spreadsheetUrl: string;
  appsScriptUrl: string;
  periodSyncHistory: Record<string, ParentFeedbackSyncHistoryEntry>;
}

export interface ParentFeedbackSourceRow {
  recordCode: string;
  periodLabel: string;
  date: string;
  student: string;
  facility: string;
  subject: string;
  rating: string;
  detail: string;
  departmentName: string;
  solutionPlan: string;
  initialStatus: string;
}

export interface ExistingParentFeedbackCheckResult {
  spreadsheetFound: boolean;
  spreadsheetId: string;
  spreadsheetUrl: string;
  periodExists: boolean;
  periodCode: string;
  sheetId?: number;
  sheetTitle: string;
  existingRowCount: number;
  tabUrl: string;
}

export interface ParentFeedbackSyncResult {
  success: boolean;
  mode?: 'create' | 'update';
  needsScriptUpdate?: boolean;
  alreadyExists?: boolean;
  spreadsheetId: string;
  spreadsheetUrl: string;
  tabUrl?: string;
  sheetId?: number;
  sheetTitle?: string;
  periodCode: string;
  syncedAt?: string;
  updatedCount: number;
  addedCount: number;
  skippedCount: number;
  totalRowsVerified: number;
  totalSheetRows: number;
  existingRowCount?: number;
  editTriggerActive?: boolean;
  editTriggerError?: string;
  message: string;
  error?: string;
}

export function extractSpreadsheetIdFromInput(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return PARENT_FEEDBACK_SPREADSHEET_ID;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,120})/);
  if (match && match[1]) return match[1];
  return /^[a-zA-Z0-9_-]{10,120}$/.test(trimmed) ? trimmed : PARENT_FEEDBACK_SPREADSHEET_ID;
}

export interface MonthWeekBucket {
  weekNumber: 1 | 2 | 3 | 4;
  label: string;
  shortRange: string;
  startIso: string;
  endIso: string;
  daysIso: string[];
}

function toIsoDateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getParentFeedbackMonthWeeks(monthKey: string): MonthWeekBucket[] {
  const m = /^(\d{4})-(\d{2})$/.exec((monthKey || '').trim());
  if (!m) {
    return [1, 2, 3, 4].map((n) => ({
      weekNumber: n as 1 | 2 | 3 | 4,
      label: `Tuần ${n}`,
      shortRange: n === 1 ? '01–07' : n === 2 ? '08–14' : n === 3 ? '15–21' : '22–cuối tháng',
      startIso: '',
      endIso: '',
      daysIso: [],
    }));
  }

  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const monthDates: Date[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    monthDates.push(new Date(year, monthIdx, day));
  }

  // Divide month into exactly 4 weeks (prefer Monday->Sunday boundaries matching Phần 2)
  const rawBuckets: Date[][] = [];
  let current: Date[] = [];
  for (const d of monthDates) {
    if (d.getDay() === 1 && current.length > 0) {
      rawBuckets.push(current);
      current = [];
    }
    current.push(d);
  }
  if (current.length > 0) rawBuckets.push(current);

  while (rawBuckets.length > 4) {
    const firstLen = rawBuckets[0].length;
    const lastLen = rawBuckets[rawBuckets.length - 1].length;
    if (firstLen <= lastLen) {
      const head = rawBuckets.shift()!;
      rawBuckets[0] = [...head, ...rawBuckets[0]];
    } else {
      const tail = rawBuckets.pop()!;
      rawBuckets[rawBuckets.length - 1] = [...rawBuckets[rawBuckets.length - 1], ...tail];
    }
  }

  while (rawBuckets.length < 4 && rawBuckets.length > 0) {
    rawBuckets.push([]);
  }

  const mmStr = m[2];
  return rawBuckets.slice(0, 4).map((bucket, idx) => {
    const weekNumber = (idx + 1) as 1 | 2 | 3 | 4;
    if (bucket.length === 0) {
      return {
        weekNumber,
        label: `Tuần ${weekNumber}`,
        shortRange: '',
        startIso: '',
        endIso: '',
        daysIso: [],
      };
    }
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    const d1 = String(first.getDate()).padStart(2, '0');
    const d2 = String(last.getDate()).padStart(2, '0');
    return {
      weekNumber,
      label: `Tuần ${weekNumber}`,
      shortRange: first.getDate() === last.getDate() ? `${d1}/${mmStr}` : `${d1}/${mmStr}–${d2}/${mmStr}`,
      startIso: toIsoDateLocal(first),
      endIso: toIsoDateLocal(last),
      daysIso: bucket.map(toIsoDateLocal),
    };
  });
}

export function getWeekNumberInMonth(date: Date | null | undefined): 1 | 2 | 3 | 4 {
  if (!date || Number.isNaN(date.getTime())) return 1;
  const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  const iso = toIsoDateLocal(date);
  const buckets = getParentFeedbackMonthWeeks(monthKey);
  const found = buckets.find((b) => b.daysIso.includes(iso));
  if (found) return found.weekNumber;
  const day = date.getDate();
  if (day <= 7) return 1;
  if (day <= 14) return 2;
  if (day <= 21) return 3;
  return 4;
}

export function buildParentFeedbackRecordCode(
  date: Date | null | undefined,
  facility: string,
): string {
  const cleanFac = (facility || '').trim() || 'Chưa rõ cơ sở';
  const ref = date && !Number.isNaN(date.getTime()) ? date : new Date();
  const weekNum = getWeekNumberInMonth(ref);
  const mm = String(ref.getMonth() + 1).padStart(2, '0');
  const yyyy = String(ref.getFullYear());
  return `Tuần ${weekNum}_${mm}/${yyyy}_${cleanFac}`;
}

export function parseDmyToTimestamp(val: string): number {
  const s = String(val || '').trim();
  if (!s) return Number.MAX_SAFE_INTEGER;
  const mDmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (mDmy) {
    return new Date(Number(mDmy[3]), Number(mDmy[2]) - 1, Number(mDmy[1])).getTime();
  }
  const mYmd = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (mYmd) {
    return new Date(Number(mYmd[1]), Number(mYmd[2]) - 1, Number(mYmd[3])).getTime();
  }
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed;
}

export function rowBelongsToParentFeedbackPeriod(
  rowCode: string,
  rowPeriodLabel: string,
  rowDateStr: string,
  periodCode: string,
  periodLabel: string,
): boolean {
  const pCode = (periodCode || 'PF_ALL').trim();
  if (pCode === 'PF_ALL') return true;

  const code = (rowCode || '').trim();
  const rPer = (rowPeriodLabel || '').trim();
  const rDate = (rowDateStr || '').trim();

  // Specific month + week: PF_2026-11_W4
  const mMonthWeek = /^PF_(\d{4})-(\d{2})_W([1-4])$/.exec(pCode);
  if (mMonthWeek) {
    const [, yyyy, mm, w] = mMonthWeek;
    const expectedCodePrefix = `Tuần ${w}_${mm}/${yyyy}_`;
    if (code.toLowerCase().startsWith(expectedCodePrefix.toLowerCase())) return true;
    if (rDate) {
      const dm = rDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
      if (dm && dm[2].padStart(2, '0') === mm && dm[3] === yyyy) {
        const dt = new Date(Number(yyyy), Number(mm) - 1, Number(dm[1]));
        if (String(getWeekNumberInMonth(dt)) === w) return true;
      }
    }
    return periodLabel !== '' && rPer === periodLabel;
  }

  // Specific week across all months: PF_ALL_W4
  const mAllWeek = /^PF_ALL_W([1-4])$/.exec(pCode);
  if (mAllWeek) {
    const w = mAllWeek[1];
    if (new RegExp(`^Tuần\\s*${w}_`, 'i').test(code)) return true;
    const ts = parseDmyToTimestamp(rDate);
    if (ts !== Number.MAX_SAFE_INTEGER) {
      return String(getWeekNumberInMonth(new Date(ts))) === w;
    }
    return periodLabel !== '' && rPer === periodLabel;
  }

  // Specific month (all 4 weeks): PF_2026-11
  const mMonth = /^PF_(\d{4})-(\d{2})$/.exec(pCode);
  if (mMonth) {
    const [, yyyy, mm] = mMonth;
    if (code.startsWith(`${pCode}__`)) return true;
    if (new RegExp(`^Tuần\\s*\\d+_${mm}/${yyyy}_`, 'i').test(code)) return true;
    if (rDate) {
      const dm = rDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
      if (dm && dm[2].padStart(2, '0') === mm && dm[3] === yyyy) return true;
    }
    if (rPer && rPer.includes(`Tháng ${mm}/${yyyy}`)) return true;
    return periodLabel !== '' && rPer === periodLabel;
  }

  return code.startsWith(`${pCode}__`) || (periodLabel !== '' && rPer === periodLabel);
}

export function buildParentFeedbackPeriodCode(monthKey?: string, weekKey?: string): string {
  const k = (monthKey || 'all').trim();
  const base = !k || k === 'all' ? 'PF_ALL' : `PF_${k}`;
  const w = (weekKey || 'all').trim();
  if (w === '1' || w === '2' || w === '3' || w === '4') {
    return `${base}_W${w}`;
  }
  return base;
}

export function loadParentFeedbackSyncConfig(): ParentFeedbackSyncConfig {
  try {
    const raw =
      localStorage.getItem(STORAGE_PARENT_FEEDBACK_CONFIG_KEY) ||
      localStorage.getItem('parent_feedback_sheet_config_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      const spreadsheetId = extractSpreadsheetIdFromInput(parsed?.spreadsheetId || '');
      return {
        spreadsheetId,
        spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        appsScriptUrl: String(parsed?.appsScriptUrl || '').trim(),
        periodSyncHistory:
          parsed?.periodSyncHistory && typeof parsed.periodSyncHistory === 'object'
            ? parsed.periodSyncHistory
            : {},
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    spreadsheetId: PARENT_FEEDBACK_SPREADSHEET_ID,
    spreadsheetUrl: PARENT_FEEDBACK_SPREADSHEET_URL,
    appsScriptUrl: '',
    periodSyncHistory: {},
  };
}

export function saveParentFeedbackSyncConfig(
  partial: Partial<ParentFeedbackSyncConfig>,
): ParentFeedbackSyncConfig {
  const current = loadParentFeedbackSyncConfig();
  const spreadsheetId = extractSpreadsheetIdFromInput(
    partial.spreadsheetId ?? current.spreadsheetId,
  );
  const next: ParentFeedbackSyncConfig = {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    appsScriptUrl: (partial.appsScriptUrl ?? current.appsScriptUrl ?? '').trim(),
    periodSyncHistory: partial.periodSyncHistory ?? current.periodSyncHistory ?? {},
  };
  try {
    localStorage.setItem(STORAGE_PARENT_FEEDBACK_CONFIG_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

function normStr(val: string): string {
  return String(val || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function defaultDeptNameForSubject(subject: string): string {
  const s = normStr(subject);
  if (s.includes('cờ')) return 'Trưởng Nhóm Cờ';
  if (s.includes('vẽ')) return 'Trưởng Nhóm Vẽ';
  return 'PKD';
}

function buildContentKey(row: {
  date: string;
  student: string;
  facility: string;
  subject: string;
  rating: string;
  detail: string;
}): string {
  return [
    normStr(row.date),
    normStr(row.student),
    normStr(row.facility),
    normStr(row.subject),
    normStr(row.rating),
    normStr(row.detail),
  ].join('|');
}

export function buildParentFeedbackSourceRows(
  items: SheetRowItem[],
  _periodCode: string,
  periodLabel: string,
  resolveDepartmentName?: (item: SheetRowItem) => string,
): ParentFeedbackSourceRow[] {
  // Always sort oldest -> newest before syncing to Google Sheet
  const sortedItems = [...items].sort((a, b) => {
    const tA = (a.responseAt ?? a.sentAt)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const tB = (b.responseAt ?? b.sentAt)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return tA - tB;
  });

  return sortedItems.map((item) => {
    const effectiveDate = item.responseAt || item.sentAt || null;
    const rawDate = formatDate(effectiveDate, false);
    const date = rawDate === '—' ? '' : rawDate;
    const student = (item.student || item.customer || '').trim();
    const facility = (item.facility || '').trim();
    const subject = (item.subject || '').trim();
    const rating = item.rating != null ? `${item.rating} ★` : '';
    const detail = (item.detail || '').trim() || 'Phụ huynh chỉ gửi rating, chưa có nội dung chi tiết.';
    const departmentName =
      (resolveDepartmentName ? resolveDepartmentName(item) : '') || defaultDeptNameForSubject(subject);
    // Không tự động ghi nội dung vào cột K (Phương án xử lý) — để người dùng tự chọn từ dropdown
    const solutionPlan = '';
    const initialStatus =
      item.processStatus === 'Đã xử lý'
        ? 'Đã xử lý trên form'
        : item.processStatus === 'Đang xử lý'
          ? 'Đang xử lý'
          : 'Chưa xử lý';

    // Mã hồ sơ: Tuần_<Tháng/Năm>_<Cơ sở>
    const recordCode = buildParentFeedbackRecordCode(effectiveDate, facility);
    const rowPeriodLabel = effectiveDate
      ? `Tuần ${getWeekNumberInMonth(effectiveDate)} - Tháng ${String(effectiveDate.getMonth() + 1).padStart(2, '0')}/${effectiveDate.getFullYear()}`
      : periodLabel;

    return {
      recordCode,
      periodLabel: rowPeriodLabel,
      date,
      student,
      facility,
      subject,
      rating,
      detail,
      departmentName,
      solutionPlan,
      initialStatus,
    };
  });
}

export async function checkExistingParentFeedbackReport(
  periodCode: string,
  periodLabel: string,
  spreadsheetIdOverride?: string,
): Promise<{ result?: ExistingParentFeedbackCheckResult; error?: string }> {
  const cfg = loadParentFeedbackSyncConfig();
  const spreadsheetId = extractSpreadsheetIdFromInput(spreadsheetIdOverride || cfg.spreadsheetId);
  const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

  try {
    const qs = new URLSearchParams({
      spreadsheetId,
      periodCode,
      periodLabel,
    });
    const resp = await fetch(`/api/parent-feedback-sheet/check?${qs.toString()}`, {
      cache: 'no-store',
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success || !json?.result) {
      return {
        error: json?.error || `Không thể kiểm tra tab "${PARENT_FEEDBACK_SHEET_NAME}" trên Google Sheet.`,
      };
    }
    return { result: json.result as ExistingParentFeedbackCheckResult };
  } catch (err: any) {
    return {
      result: undefined,
      error: err?.message || `Không thể kết nối kiểm tra Google Sheet (${spreadsheetUrl}).`,
    };
  }
}

function recordSyncSuccessInConfig(
  spreadsheetId: string,
  periodCode: string,
  periodLabel: string,
  syncedAt: string,
  sheetId?: number,
  sheetTitle?: string,
) {
  const cfg = loadParentFeedbackSyncConfig();
  saveParentFeedbackSyncConfig({
    spreadsheetId,
    periodSyncHistory: {
      ...cfg.periodSyncHistory,
      [periodCode]: {
        syncedAt,
        sheetId,
        sheetTitle,
        periodLabel,
      },
    },
  });
}

export async function syncParentFeedbackToSheet(params: {
  periodCode: string;
  periodLabel: string;
  sourceRows: ParentFeedbackSourceRow[];
  mode: 'create' | 'update';
  preferOAuth?: boolean;
  spreadsheetId?: string;
  scriptUrl?: string;
}): Promise<ParentFeedbackSyncResult> {
  const saved = loadParentFeedbackSyncConfig();
  const spreadsheetId = extractSpreadsheetIdFromInput(params.spreadsheetId || saved.spreadsheetId);
  const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  const scriptUrl = (params.scriptUrl ?? saved.appsScriptUrl ?? '').trim();

  if (params.preferOAuth) {
    return syncParentFeedbackDirectToSheet({
      ...params,
      spreadsheetId,
      interactiveAuth: true,
    });
  }

  try {
    const resp = await fetch('/api/parent-feedback-sheet/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spreadsheetId,
        scriptUrl,
        targetSheetName: PARENT_FEEDBACK_SHEET_NAME,
        periodCode: params.periodCode,
        periodLabel: params.periodLabel,
        mode: params.mode,
        sourceRows: params.sourceRows,
      }),
    });
    const json = await resp.json().catch(() => null);
    if (!json) {
      return {
        success: false,
        mode: params.mode,
        spreadsheetId,
        spreadsheetUrl,
        periodCode: params.periodCode,
        updatedCount: 0,
        addedCount: 0,
        skippedCount: 0,
        totalRowsVerified: 0,
        totalSheetRows: 0,
        message: 'Máy chủ đồng bộ không phản hồi hợp lệ.',
        error: `HTTP ${resp.status}`,
      };
    }

    const syncedAt =
      String(json.syncedAt || '').trim() ||
      new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

    if (json.success) {
      recordSyncSuccessInConfig(
        json.spreadsheetId || spreadsheetId,
        params.periodCode,
        params.periodLabel,
        syncedAt,
        json.sheetId,
        json.sheetTitle || PARENT_FEEDBACK_SHEET_NAME,
      );
    }

    return {
      success: Boolean(json.success),
      mode: json.mode || params.mode,
      needsScriptUpdate: Boolean(json.needsScriptUpdate),
      alreadyExists: Boolean(json.alreadyExists),
      spreadsheetId: json.spreadsheetId || spreadsheetId,
      spreadsheetUrl: json.spreadsheetUrl || spreadsheetUrl,
      tabUrl: json.tabUrl,
      sheetId: json.sheetId,
      sheetTitle: json.sheetTitle || PARENT_FEEDBACK_SHEET_NAME,
      periodCode: params.periodCode,
      syncedAt,
      updatedCount: Number(json.updatedCount || 0),
      addedCount: Number(json.addedCount || 0),
      skippedCount: Number(json.skippedCount || 0),
      totalRowsVerified: Number(json.totalRowsVerified || 0),
      totalSheetRows: Number(json.totalSheetRows || 0),
      existingRowCount: Number(json.existingRowCount || 0),
      editTriggerActive: typeof json.editTriggerActive === 'boolean' ? json.editTriggerActive : undefined,
      editTriggerError: json.editTriggerError ? String(json.editTriggerError) : undefined,
      message: json.message || json.error || '',
      error: json.error,
    };
  } catch (err: any) {
    return {
      success: false,
      mode: params.mode,
      spreadsheetId,
      spreadsheetUrl,
      periodCode: params.periodCode,
      updatedCount: 0,
      addedCount: 0,
      skippedCount: 0,
      totalRowsVerified: 0,
      totalSheetRows: 0,
      message: err?.message || 'Lỗi kết nối đồng bộ Google Sheet.',
      error: err?.message,
    };
  }
}

function parseBoolCell(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  const s = String(val || '').trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === '1' || s === '✓' || s === 'x';
}

export async function syncParentFeedbackDirectToSheet(params: {
  periodCode: string;
  periodLabel: string;
  sourceRows: ParentFeedbackSourceRow[];
  mode: 'create' | 'update';
  spreadsheetId?: string;
  interactiveAuth?: boolean;
}): Promise<ParentFeedbackSyncResult> {
  const saved = loadParentFeedbackSyncConfig();
  const spreadsheetId = extractSpreadsheetIdFromInput(params.spreadsheetId || saved.spreadsheetId);
  const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

  let token = await getAccessToken();
  if (!token && params.interactiveAuth) {
    try {
      const authRes = await googleSignIn();
      token = authRes?.accessToken ?? null;
    } catch (err: any) {
      return {
        success: false,
        mode: params.mode,
        spreadsheetId,
        spreadsheetUrl,
        periodCode: params.periodCode,
        updatedCount: 0,
        addedCount: 0,
        skippedCount: 0,
        totalRowsVerified: 0,
        totalSheetRows: 0,
        message: err?.message || 'Bạn đã hủy đăng nhập Google.',
        error: err?.message,
      };
    }
  }

  if (!token) {
    return {
      success: false,
      mode: params.mode,
      spreadsheetId,
      spreadsheetUrl,
      periodCode: params.periodCode,
      updatedCount: 0,
      addedCount: 0,
      skippedCount: 0,
      totalRowsVerified: 0,
      totalSheetRows: 0,
      message: 'Cần đăng nhập tài khoản Google có quyền chỉnh sửa file "Xử lý vi phạm".',
      error: 'MISSING_GOOGLE_TOKEN',
    };
  }

  try {
    const metaResp = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
    );
    if (!metaResp.ok) {
      const errJson = await metaResp.json().catch(() => null);
      throw new Error(errJson?.error?.message || `Không thể truy cập Google Sheet (HTTP ${metaResp.status}).`);
    }

    const meta = await metaResp.json();
    const sheetsList: Array<{ properties?: { sheetId?: number; title?: string } }> = meta.sheets || [];
    const targetLower = PARENT_FEEDBACK_SHEET_NAME.trim().toLowerCase();
    const existingTab = sheetsList.find(
      (s) => (s.properties?.title || '').trim().toLowerCase() === targetLower,
    );

    let sheetId: number;
    let sheetTitle = PARENT_FEEDBACK_SHEET_NAME;

    if (existingTab?.properties?.sheetId !== undefined) {
      sheetId = existingTab.properties.sheetId;
      sheetTitle = existingTab.properties.title || PARENT_FEEDBACK_SHEET_NAME;
    } else {
      const addResp = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requests: [
              {
                addSheet: {
                  properties: {
                    title: PARENT_FEEDBACK_SHEET_NAME,
                    gridProperties: { frozenRowCount: 1 },
                  },
                },
              },
            ],
          }),
        },
      );
      if (!addResp.ok) {
        const errJson = await addResp.json().catch(() => null);
        throw new Error(errJson?.error?.message || `Không thể tạo tab "${PARENT_FEEDBACK_SHEET_NAME}".`);
      }
      const addJson = await addResp.json();
      const created = addJson?.replies?.[0]?.addSheet?.properties;
      sheetId = Number(created?.sheetId || 0);
      sheetTitle = created?.title || PARENT_FEEDBACK_SHEET_NAME;
    }

    const readRange = `${encodeURIComponent(sheetTitle)}!A:Q`;
    const readResp = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${readRange}`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
    );
    if (!readResp.ok) {
      throw new Error(`Không thể đọc dữ liệu tab "${sheetTitle}" (HTTP ${readResp.status}).`);
    }

    const readJson = await readResp.json();
    const rawValues: any[][] = readJson.values || [];
    const h0 = String(rawValues[0]?.[0] || '').trim();
    const h1 = String(rawValues[0]?.[1] || '').trim();
    const nowTs = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

    const existingRows17: any[][] = [];
    const isLegacy6 = h0 === 'Ngày' && h1 === 'Học viên';
    const isLegacy5 = h0 === 'Học viên' && h1 === 'Cơ sở';

    if (isLegacy6 || isLegacy5) {
      for (let i = 1; i < rawValues.length; i++) {
        const r = rawValues[i] || [];
        const dVal = isLegacy6 ? String(r[0] || '').trim() : '';
        const sVal = String(r[isLegacy6 ? 1 : 0] || '').trim();
        const fVal = String(r[isLegacy6 ? 2 : 1] || '').trim();
        const subVal = String(r[isLegacy6 ? 3 : 2] || '').trim();
        const rateVal = String(r[isLegacy6 ? 4 : 3] || '').trim();
        const detVal = String(r[isLegacy6 ? 5 : 4] || '').trim();
        if (!dVal && !sVal && !fVal && !detVal) continue;

        let inferredPeriod = 'PF_LEGACY';
        let inferredLabel = '';
        const dm = dVal.match(/^\d{2}\/(\d{2})\/(\d{4})$/);
        if (dm) {
          inferredPeriod = `PF_${dm[2]}-${dm[1]}`;
          inferredLabel = `Tháng ${dm[1]}/${dm[2]}`;
        }
        existingRows17.push([
          `${inferredPeriod}__LEGACY_${i}`,
          inferredLabel,
          dVal,
          sVal,
          fVal,
          subVal,
          rateVal,
          detVal,
          defaultDeptNameForSubject(subVal),
          false,
          '',
          '',
          '',
          '',
          false,
          'Chưa xử lý',
          `Chuyển đổi sang 17 cột lúc ${nowTs}`,
        ]);
      }
    } else {
      const startIdx = h0 === PARENT_FEEDBACK_HEADERS[0] ? 1 : 0;
      for (let i = startIdx; i < rawValues.length; i++) {
        const r = rawValues[i] || [];
        const padded = Array.from({ length: 17 }, (_, idx) => (r[idx] !== undefined ? r[idx] : ''));
        if (!String(padded[0] || '').trim() && !String(padded[3] || '').trim() && !String(padded[7] || '').trim()) {
          continue;
        }
        padded[9] = parseBoolCell(padded[9]);
        padded[14] = parseBoolCell(padded[14]);
        existingRows17.push(padded);
      }
    }

    const otherPeriodRows: any[][] = [];
    const thisPeriodRows: any[][] = [];
    const byCode = new Map<string, Array<{ idx: number; values: any[] }>>();
    const byContent = new Map<string, Array<{ idx: number; values: any[] }>>();

    existingRows17.forEach((row) => {
      const code = String(row[0] || '').trim();
      const rPeriod = String(row[1] || '').trim();
      const rDate = String(row[2] || '').trim();
      const belongs = rowBelongsToParentFeedbackPeriod(
        code,
        rPeriod,
        rDate,
        params.periodCode,
        params.periodLabel,
      );
      if (belongs) {
        const idx = thisPeriodRows.length;
        thisPeriodRows.push(row);
        if (code) {
          const cList = byCode.get(code) || [];
          cList.push({ idx, values: row });
          byCode.set(code, cList);
        }
        const ck = buildContentKey({
          date: rDate,
          student: String(row[3] || ''),
          facility: String(row[4] || ''),
          subject: String(row[5] || ''),
          rating: String(row[6] || ''),
          detail: String(row[7] || ''),
        });
        const list = byContent.get(ck) || [];
        list.push({ idx, values: row });
        byContent.set(ck, list);
      } else {
        otherPeriodRows.push(row);
      }
    });

    if (params.mode !== 'update' && thisPeriodRows.length > 0) {
      return {
        success: false,
        mode: params.mode,
        alreadyExists: true,
        spreadsheetId,
        spreadsheetUrl,
        tabUrl: `${spreadsheetUrl}#gid=${sheetId}`,
        sheetId,
        sheetTitle,
        periodCode: params.periodCode,
        updatedCount: 0,
        addedCount: 0,
        skippedCount: 0,
        totalRowsVerified: thisPeriodRows.length,
        totalSheetRows: existingRows17.length,
        existingRowCount: thisPeriodRows.length,
        message: `Dữ liệu phản hồi kỳ "${params.periodLabel}" đã tồn tại trong tab "${sheetTitle}".`,
      };
    }

    const matched = new Set<number>();
    const mergedThisPeriod: any[][] = [];
    let updatedCount = 0;
    let addedCount = 0;

    for (const src of params.sourceRows) {
      // Match exact feedback content first (important when multiple rows share Tuần_Tháng/Năm_Cơ sở)
      const ck = buildContentKey(src);
      let ex = (byContent.get(ck) || []).find((c) => !matched.has(c.idx));
      if (!ex) {
        ex = (byCode.get(src.recordCode) || []).find((c) => !matched.has(c.idx));
      }

      if (ex) {
        matched.add(ex.idx);
        const oldV = ex.values;
        const oldDept = String(oldV[8] || '').trim() || src.departmentName;
        const oldHandled = parseBoolCell(oldV[9]);
        const oldPlan = cleanSolutionPlanValue(oldV[10]);
        const oldNotes = String(oldV[11] || '');
        const oldUpdatedBy = String(oldV[13] || '');
        const oldQlcl = parseBoolCell(oldV[14]);
        const oldUpdatedAt =
          String(oldV[12] || '').trim() || (oldHandled || oldQlcl ? nowTs : '');
        const oldStatus = String(oldV[15] || '').trim();
        const nextStatus = oldQlcl
          ? 'Đã đóng'
          : oldHandled
            ? 'Chờ QLCL xác nhận'
            : oldStatus || src.initialStatus || 'Chưa xử lý';

        mergedThisPeriod.push([
          src.recordCode,
          src.periodLabel,
          src.date,
          src.student,
          src.facility,
          src.subject,
          src.rating,
          src.detail,
          oldDept,
          oldHandled,
          oldPlan,
          oldNotes,
          oldUpdatedAt,
          oldUpdatedBy,
          oldQlcl,
          nextStatus,
          `Cập nhật lại lúc ${nowTs}`,
        ]);
        updatedCount += 1;
      } else {
        mergedThisPeriod.push([
          src.recordCode,
          src.periodLabel,
          src.date,
          src.student,
          src.facility,
          src.subject,
          src.rating,
          src.detail,
          src.departmentName,
          false,
          '',
          '',
          '',
          '',
          false,
          src.initialStatus || 'Chưa xử lý',
          `Tạo từ báo cáo ZALO lúc ${nowTs}`,
        ]);
        addedCount += 1;
      }
    }

    thisPeriodRows.forEach((row, idx) => {
      if (!matched.has(idx)) {
        if ((parseBoolCell(row[9]) || parseBoolCell(row[14])) && !String(row[12] || '').trim()) {
          row[12] = nowTs;
        }
        mergedThisPeriod.push(row);
      }
    });
    otherPeriodRows.forEach((row) => {
      if ((parseBoolCell(row[9]) || parseBoolCell(row[14])) && !String(row[12] || '').trim()) {
        row[12] = nowTs;
      }
    });

    const finalAllRows = [...otherPeriodRows, ...mergedThisPeriod]
      .map((row, origIdx) => ({ row, ts: parseDmyToTimestamp(String(row[2] || '')), origIdx }))
      .sort((a, b) => a.ts - b.ts || a.origIdx - b.origIdx)
      .map((x) => x.row);
    const tableValues = [[...PARENT_FEEDBACK_HEADERS], ...finalAllRows];

    // Clear tab before writing clean block
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetTitle)}!A:Q:clear`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      },
    );

    const writeResp = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetTitle)}!A1:Q${tableValues.length}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: tableValues }),
      },
    );
    if (!writeResp.ok) {
      const errJson = await writeResp.json().catch(() => null);
      throw new Error(errJson?.error?.message || `Không thể ghi dữ liệu vào tab "${sheetTitle}".`);
    }

    const colWidths = [205, 130, 105, 195, 135, 85, 85, 420, 165, 145, 220, 220, 165, 170, 130, 175, 220];
    const styleRequests: any[] = [
      {
        updateSheetProperties: {
          properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
          fields: 'gridProperties.frozenRowCount',
        },
      },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 17 },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.059, green: 0.161, blue: 0.259 },
              textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
              horizontalAlignment: 'CENTER',
              verticalAlignment: 'MIDDLE',
              wrapStrategy: 'WRAP',
            },
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)',
        },
      },
      ...colWidths.map((pixelSize, idx) => ({
        updateDimensionProperties: {
          range: { sheetId, dimension: 'COLUMNS', startIndex: idx, endIndex: idx + 1 },
          properties: { pixelSize },
          fields: 'pixelSize',
        },
      })),
    ];

    if (finalAllRows.length > 0) {
      styleRequests.push(
        {
          setDataValidation: {
            range: { sheetId, startRowIndex: 1, endRowIndex: 1 + finalAllRows.length, startColumnIndex: 8, endColumnIndex: 9 },
            rule: {
              condition: {
                type: 'ONE_OF_LIST',
                values: PARENT_FEEDBACK_DEPTS.map((v) => ({ userEnteredValue: v })),
              },
              showCustomUi: true,
              strict: false,
            },
          },
        },
        {
          setDataValidation: {
            range: { sheetId, startRowIndex: 1, endRowIndex: 1 + finalAllRows.length, startColumnIndex: 9, endColumnIndex: 10 },
            rule: { condition: { type: 'BOOLEAN' }, showCustomUi: true },
          },
        },
        {
          setDataValidation: {
            range: { sheetId, startRowIndex: 1, endRowIndex: 1 + finalAllRows.length, startColumnIndex: 10, endColumnIndex: 11 },
            rule: {
              condition: {
                type: 'ONE_OF_LIST',
                values: PARENT_FEEDBACK_SOLUTION_OPTIONS.map((v) => ({ userEnteredValue: v })),
              },
              showCustomUi: true,
              strict: false,
            },
          },
        },
        {
          setDataValidation: {
            range: { sheetId, startRowIndex: 1, endRowIndex: 1 + finalAllRows.length, startColumnIndex: 14, endColumnIndex: 15 },
            rule: { condition: { type: 'BOOLEAN' }, showCustomUi: true },
          },
        },
      );
    }

    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: styleRequests }),
      },
    ).catch(() => {});

    const tabUrl = `${spreadsheetUrl}#gid=${sheetId}`;
    recordSyncSuccessInConfig(spreadsheetId, params.periodCode, params.periodLabel, nowTs, sheetId, sheetTitle);

    return {
      success: true,
      mode: params.mode,
      spreadsheetId,
      spreadsheetUrl,
      tabUrl,
      sheetId,
      sheetTitle,
      periodCode: params.periodCode,
      syncedAt: nowTs,
      updatedCount,
      addedCount,
      skippedCount: 0,
      totalRowsVerified: mergedThisPeriod.length,
      totalSheetRows: finalAllRows.length,
      message:
        params.mode === 'create'
          ? `Đã ghi thành công ${addedCount} phản hồi vào tab "${sheetTitle}".`
          : `Đã cập nhật tab "${sheetTitle}" lúc ${nowTs}: ${updatedCount} dòng cập nhật, ${addedCount} thêm mới.`,
    };
  } catch (err: any) {
    return {
      success: false,
      mode: params.mode,
      spreadsheetId,
      spreadsheetUrl,
      periodCode: params.periodCode,
      updatedCount: 0,
      addedCount: 0,
      skippedCount: 0,
      totalRowsVerified: 0,
      totalSheetRows: 0,
      message: err?.message || 'Lỗi khi ghi trực tiếp lên Google Sheet.',
      error: err?.message,
    };
  }
}
