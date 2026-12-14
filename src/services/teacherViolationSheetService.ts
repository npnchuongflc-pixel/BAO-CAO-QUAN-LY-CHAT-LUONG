import {
  TeachingAuditItem,
  TeachingFilterState,
  TeachingViolationResolutionRecord,
} from '../types';
import { getWeekOfMonthFromDate } from './teachingSheetService';
import { getAccessToken, googleSignIn } from './workspaceAuth';

export const TEACHER_VIOLATION_SPREADSHEET_ID = '1003lfdUh6S_Tkg5H4qChw7KrziAon1uvgkoFMj9FK0E';
export const TEACHER_VIOLATION_SPREADSHEET_NAME = 'Xử lý vi phạm';
export const CHESS_VIOLATION_SHEET_NAME = 'Xử lý vi phạm GV cờ';
export const DRAW_VIOLATION_SHEET_NAME = 'Xử lý vi phạm GV vẽ';
export const TEACHER_VIOLATION_SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${TEACHER_VIOLATION_SPREADSHEET_ID}/edit`;
export const TEACHER_VIOLATION_SCHEMA_VERSION = 2;

export const TEACHER_VIOLATION_HEADERS = [
  'Mã hồ sơ',
  'Kỳ báo cáo',
  'Giáo viên',
  'Bậc GV',
  'Cơ sở vi phạm',
  'Số lượt vi phạm',
  'Tổng hợp lỗi vi phạm',
  'Mức độ',
  'Link minh chứng',
  'Đã xử lý / duyệt',
  'Phương án xử lý',
  'Ghi chú xử lý',
  'Thời gian cập nhật',
  'Người cập nhật',
  'QLCL xác nhận',
  'Trạng thái xử lý',
  'Lịch sử đồng bộ',
] as const;

const STORAGE_TEACHER_VIOLATION_CONFIG_KEY = 'teacher_violation_sheet_config_v1';

export interface TeacherViolationSyncHistoryEntry {
  syncedAt: string;
  chessCount?: number;
  drawCount?: number;
  periodLabel?: string;
  chessTabUrl?: string;
  drawTabUrl?: string;
}

export interface TeacherViolationSyncConfig {
  spreadsheetId: string;
  spreadsheetUrl: string;
  appsScriptUrl: string;
  periodSyncHistory: Record<string, TeacherViolationSyncHistoryEntry>;
}

export interface TeacherViolationSourceRow {
  recordCode: string;
  periodLabel: string;
  teacherName: string;
  teacherRank: string;
  facilitiesSummary: string;
  violationCount: number;
  severeCount: number;
  violationsSummary: string;
  severityLabel: string;
  evidenceLinksJoined: string;
  evidenceCount: number;
  initialHandled: boolean;
  handlingMethod: string;
  handlingNote: string;
  initialStatus: string;
  subject: 'Cờ' | 'Vẽ' | 'Khác';
}

export interface TabSyncCheckDetail {
  sheetId?: number;
  sheetTitle: string;
  existingRowCount: number;
  tabUrl: string;
}

export interface ExistingTeacherViolationCheckResult {
  spreadsheetFound: boolean;
  spreadsheetId: string;
  spreadsheetUrl: string;
  periodExists: boolean;
  periodCode: string;
  chessTab: TabSyncCheckDetail;
  drawTab: TabSyncCheckDetail;
  existingRowCount: number;
}

export interface TabSyncWriteDetail {
  sheetId?: number;
  sheetTitle: string;
  tabUrl?: string;
  updatedCount: number;
  addedCount: number;
  totalRowsVerified: number;
  totalSheetRows: number;
}

export interface TeacherViolationSyncResult {
  success: boolean;
  mode?: 'create' | 'update';
  needsScriptUpdate?: boolean;
  alreadyExists?: boolean;
  spreadsheetId: string;
  spreadsheetUrl: string;
  periodCode: string;
  syncedAt?: string;
  chessTab?: TabSyncWriteDetail;
  drawTab?: TabSyncWriteDetail;
  updatedCount: number;
  addedCount: number;
  totalRowsVerified: number;
  existingChessCount?: number;
  existingDrawCount?: number;
  existingRowCount?: number;
  editTriggerActive?: boolean;
  editTriggerError?: string;
  message: string;
  error?: string;
}

export function extractTeacherViolationSpreadsheetId(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return TEACHER_VIOLATION_SPREADSHEET_ID;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,120})/);
  if (match && match[1]) return match[1];
  return /^[a-zA-Z0-9_-]{10,120}$/.test(trimmed) ? trimmed : TEACHER_VIOLATION_SPREADSHEET_ID;
}

export function normalizeTeacherViolationScriptUrl(raw: string): { valid: boolean; url: string; reason?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, url: '', reason: 'Chưa cấu hình URL Web App Apps Script riêng cho vi phạm giáo viên.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      url: '',
      reason: 'URL Apps Script không đúng định dạng (cần bắt đầu bằng https://script.google.com/.../exec).',
    };
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com') {
    return { valid: false, url: '', reason: 'URL Apps Script phải thuộc https://script.google.com/...' };
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (/\/(edit|home\/projects)/.test(cleanPath)) {
    return {
      valid: false,
      url: '',
      reason: 'Bạn đang dán link chỉnh sửa (/edit), không phải link Web App (/exec). Hãy vào Triển khai > Quản lý các mục đã triển khai để chép URL có đuôi /exec.',
    };
  }
  if (/\/dev$/.test(cleanPath)) {
    return {
      valid: false,
      url: '',
      reason: 'Link /dev chỉ là bản thử nghiệm. Hãy dùng URL Triển khai chính thức có đuôi /exec.',
    };
  }
  const isValidExec =
    /^\/macros\/(?:u\/\d+\/)?s\/[a-zA-Z0-9_-]{15,220}\/exec$/.test(cleanPath) ||
    /^\/a\/macros\/[^/]+\/s\/[a-zA-Z0-9_-]{15,220}\/exec$/.test(cleanPath);
  if (!isValidExec) {
    return {
      valid: false,
      url: '',
      reason: 'URL Web App Apps Script phải có dạng https://script.google.com/macros/s/.../exec.',
    };
  }
  return { valid: true, url: `https://script.google.com${cleanPath}` };
}

export function loadTeacherViolationSyncConfig(): TeacherViolationSyncConfig {
  const defaults: TeacherViolationSyncConfig = {
    spreadsheetId: TEACHER_VIOLATION_SPREADSHEET_ID,
    spreadsheetUrl: TEACHER_VIOLATION_SPREADSHEET_URL,
    appsScriptUrl: '',
    periodSyncHistory: {},
  };
  try {
    const raw = localStorage.getItem(STORAGE_TEACHER_VIOLATION_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const sid = extractTeacherViolationSpreadsheetId(parsed?.spreadsheetId || '');
    return {
      spreadsheetId: sid,
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${sid}/edit`,
      appsScriptUrl: typeof parsed?.appsScriptUrl === 'string' ? parsed.appsScriptUrl.trim() : '',
      periodSyncHistory:
        parsed?.periodSyncHistory && typeof parsed.periodSyncHistory === 'object'
          ? parsed.periodSyncHistory
          : {},
    };
  } catch {
    return defaults;
  }
}

export function saveTeacherViolationSyncConfig(
  updates: Partial<TeacherViolationSyncConfig>,
): TeacherViolationSyncConfig {
  const current = loadTeacherViolationSyncConfig();
  const nextId = extractTeacherViolationSpreadsheetId(
    updates.spreadsheetId !== undefined ? updates.spreadsheetId : current.spreadsheetId,
  );
  const next: TeacherViolationSyncConfig = {
    spreadsheetId: nextId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${nextId}/edit`,
    appsScriptUrl:
      updates.appsScriptUrl !== undefined ? updates.appsScriptUrl.trim() : current.appsScriptUrl,
    periodSyncHistory:
      updates.periodSyncHistory !== undefined ? updates.periodSyncHistory : current.periodSyncHistory,
  };
  try {
    localStorage.setItem(STORAGE_TEACHER_VIOLATION_CONFIG_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export async function fetchServerTeacherViolationConfig(): Promise<TeacherViolationSyncConfig> {
  const local = loadTeacherViolationSyncConfig();
  try {
    const resp = await fetch(`/api/teacher-violation-sheet/config?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!resp.ok) return local;
    const json = await resp.json().catch(() => null);
    if (json?.success && json.config) {
      const serverUrl = typeof json.config.appsScriptUrl === 'string' ? json.config.appsScriptUrl.trim() : '';
      const serverSid = extractTeacherViolationSpreadsheetId(json.config.spreadsheetId || '');
      const merged = saveTeacherViolationSyncConfig({
        spreadsheetId: serverSid || local.spreadsheetId,
        appsScriptUrl: serverUrl || local.appsScriptUrl,
      });
      return merged;
    }
  } catch {
    // Fallback to local config
  }
  return local;
}

export async function saveServerTeacherViolationConfig(
  config: Partial<TeacherViolationSyncConfig>,
): Promise<TeacherViolationSyncConfig> {
  const savedLocal = saveTeacherViolationSyncConfig(config);
  try {
    await fetch('/api/teacher-violation-sheet/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spreadsheetId: savedLocal.spreadsheetId,
        appsScriptUrl: savedLocal.appsScriptUrl,
      }),
    });
  } catch {
    // Ignore server unreachable error
  }
  return savedLocal;
}

export function recordTeacherViolationSyncHistory(
  periodCode: string,
  entry: TeacherViolationSyncHistoryEntry,
): TeacherViolationSyncConfig {
  const cur = loadTeacherViolationSyncConfig();
  return saveTeacherViolationSyncConfig({
    periodSyncHistory: {
      ...cur.periodSyncHistory,
      [periodCode]: entry,
    },
  });
}

function shortStableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
}

export function deriveTeacherViolationPeriod(
  filters: TeachingFilterState,
  activeWeekFilter: 'all' | '1' | '2' | '3' | '4',
  currentMonthKey: string,
): {
  periodCode: string;
  periodLabel: string;
  monthMmYyyy: string | null;
  weekNumber: 'all' | '1' | '2' | '3' | '4';
} {
  const effectiveWeek =
    activeWeekFilter !== 'all'
      ? activeWeekFilter
      : filters.week && filters.week !== 'all'
        ? filters.week
        : 'all';

  if (filters.startDate || filters.endDate || filters.month === 'custom') {
    const startIso = filters.startDate || filters.endDate || '';
    const endIso = filters.endDate || filters.startDate || '';
    if (startIso && endIso) {
      const fmt = (iso: string) => {
        const p = iso.split('-');
        return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
      };
      return {
        periodCode: `TV_${startIso}_TO_${endIso}`,
        periodLabel: startIso === endIso ? `Ngày ${fmt(startIso)}` : `Từ ${fmt(startIso)} đến ${fmt(endIso)}`,
        monthMmYyyy: null,
        weekNumber: 'all',
      };
    }
    return {
      periodCode: 'TV_ALL',
      periodLabel: 'Tất cả thời gian',
      monthMmYyyy: null,
      weekNumber: 'all',
    };
  }

  const rawMonth = filters.month === 'current' ? currentMonthKey : filters.month;
  const mMatch = /^(\d{1,2})\/(\d{4})$/.exec((rawMonth || '').trim());
  if (mMatch) {
    const mm = mMatch[1].padStart(2, '0');
    const yyyy = mMatch[2];
    if (effectiveWeek !== 'all') {
      return {
        periodCode: `TV_${yyyy}-${mm}_W${effectiveWeek}`,
        periodLabel: `Tuần ${effectiveWeek} - Tháng ${mm}/${yyyy}`,
        monthMmYyyy: `${mm}/${yyyy}`,
        weekNumber: effectiveWeek,
      };
    }
    return {
      periodCode: `TV_${yyyy}-${mm}`,
      periodLabel: `Tháng ${mm}/${yyyy}`,
      monthMmYyyy: `${mm}/${yyyy}`,
      weekNumber: 'all',
    };
  }

  if (effectiveWeek !== 'all') {
    return {
      periodCode: `TV_ALL_W${effectiveWeek}`,
      periodLabel: `Tuần ${effectiveWeek} (Tất cả tháng)`,
      monthMmYyyy: null,
      weekNumber: effectiveWeek,
    };
  }

  return {
    periodCode: 'TV_ALL',
    periodLabel: 'Tất cả thời gian',
    monthMmYyyy: null,
    weekNumber: 'all',
  };
}

/**
 * Gom toàn bộ lượt vi phạm theo từng (Giáo viên + Tuần + Tháng):
 * - Mỗi giáo viên trong tuần tạo thành 1 dòng tổng hợp duy nhất
 * - Liệt kê tổng số lượt vi phạm trong tuần vào cột "Số lượt vi phạm"
 * - Tổng hợp toàn bộ các lỗi trong tuần vào 1 ô "Tổng hợp lỗi vi phạm"
 * - Gom tất cả link minh chứng vào 1 ô "Link minh chứng", cách nhau bởi "; "
 */
export function buildTeacherViolationSourceRows(
  items: TeachingAuditItem[],
  resolutions: Map<string, TeachingViolationResolutionRecord>,
): {
  chessRows: TeacherViolationSourceRow[];
  drawRows: TeacherViolationSourceRow[];
  allRows: TeacherViolationSourceRow[];
  totalOccurrences: number;
} {
  const violations = items
    .filter((item) => item.result === 'Vi phạm')
    .slice()
    .sort((a, b) => {
      const msA = a.date && !isNaN(a.date.getTime()) ? a.date.getTime() : 0;
      const msB = b.date && !isNaN(b.date.getTime()) ? b.date.getTime() : 0;
      if (msA !== msB) return msA - msB;
      return (a.teacherName || '').localeCompare(b.teacherName || '', 'vi');
    });

  interface TeacherWeekBucket {
    subjectGroup: 'Cờ' | 'Vẽ';
    weekNum: 1 | 2 | 3 | 4;
    mm: string;
    yyyy: string;
    sortYmW: number;
    periodLabel: string;
    codePrefix: string;
    teacherName: string;
    teacherRank: string;
    facilities: Set<string>;
    items: TeachingAuditItem[];
    categoryCounts: Map<string, number>;
    evidenceUrls: string[];
    evidenceUrlSet: Set<string>;
    severeCount: number;
    handledCount: number;
    methods: Set<string>;
    notes: string[];
  }

  const buckets = new Map<string, TeacherWeekBucket>();

  violations.forEach((item) => {
    const d = item.date && !isNaN(item.date.getTime()) ? item.date : null;
    const wNum = getWeekOfMonthFromDate(d);
    const mm = d
      ? String(d.getMonth() + 1).padStart(2, '0')
      : (item.month && /^\d{2}\/\d{4}$/.test(item.month) ? item.month.slice(0, 2) : '00');
    const yyyy = d
      ? String(d.getFullYear())
      : (item.month && /^\d{2}\/\d{4}$/.test(item.month) ? item.month.slice(3, 7) : '0000');

    const subjectGroup: 'Cờ' | 'Vẽ' = item.subject === 'Cờ' ? 'Cờ' : 'Vẽ';
    const teacherName = (item.teacherName || 'Chưa rõ').trim();
    const normTeacher = teacherName.replace(/\s+/g, ' ').toLowerCase();
    const bucketKey = `${subjectGroup}|${yyyy}-${mm}_W${wNum}|${normTeacher}`;

    if (!buckets.has(bucketKey)) {
      const periodLabel = mm !== '00' && yyyy !== '0000'
        ? `Tuần ${wNum} - Tháng ${mm}/${yyyy}`
        : `Tuần ${wNum}`;
      const codePrefix = mm !== '00' && yyyy !== '0000'
        ? `Tuần ${wNum}_${mm}/${yyyy}_`
        : `Tuần ${wNum}_`;
      buckets.set(bucketKey, {
        subjectGroup,
        weekNum: wNum,
        mm,
        yyyy,
        sortYmW: (Number(yyyy) || 0) * 1000 + (Number(mm) || 0) * 10 + wNum,
        periodLabel,
        codePrefix,
        teacherName,
        teacherRank: item.teacherRank || '',
        facilities: new Set<string>(),
        items: [],
        categoryCounts: new Map<string, number>(),
        evidenceUrls: [],
        evidenceUrlSet: new Set<string>(),
        severeCount: 0,
        handledCount: 0,
        methods: new Set<string>(),
        notes: [],
      });
    }

    const bucket = buckets.get(bucketKey)!;
    bucket.items.push(item);
    if (!bucket.teacherRank && item.teacherRank) bucket.teacherRank = item.teacherRank;
    if (item.facility && item.facility !== 'Chưa xác định') {
      bucket.facilities.add(item.facility);
    }
    if (item.isSevere) bucket.severeCount += 1;

    const cat = (item.violationCategory || item.violationName || 'Khác').trim();
    bucket.categoryCounts.set(cat, (bucket.categoryCounts.get(cat) || 0) + 1);

    const rawEvidence = (item.evidenceImage || '').trim();
    if (rawEvidence && /^https?:\/\//i.test(rawEvidence)) {
      const normalizedUrl = rawEvidence.replace(/\s+/g, '');
      if (!bucket.evidenceUrlSet.has(normalizedUrl)) {
        bucket.evidenceUrlSet.add(normalizedUrl);
        bucket.evidenceUrls.push(normalizedUrl);
      }
    }

    const resRec = resolutions.get(item.recordKey);
    const effectiveStatus = resRec?.status || (item.status === 'Đã xử lý' ? 'Đã xử lý' : item.status === 'Đang xử lý' ? 'Đang xử lý' : 'Chưa xử lý');
    if (effectiveStatus === 'Đã xử lý') bucket.handledCount += 1;
    if (resRec?.handlingMethod?.trim()) bucket.methods.add(resRec.handlingMethod.trim());
    if (resRec?.note?.trim()) {
      const n = `[${item.dateStr || ''}] ${resRec.note.trim()}`.trim();
      if (!bucket.notes.includes(n)) bucket.notes.push(n);
    }
  });

  const sortedBuckets = Array.from(buckets.values()).sort(
    (a, b) =>
      a.sortYmW - b.sortYmW ||
      b.items.length - a.items.length ||
      b.severeCount - a.severeCount ||
      a.teacherName.localeCompare(b.teacherName, 'vi'),
  );

  const chessRows: TeacherViolationSourceRow[] = [];
  const drawRows: TeacherViolationSourceRow[] = [];
  const allRows: TeacherViolationSourceRow[] = [];

  sortedBuckets.forEach((b) => {
    const count = b.items.length;
    const catSummary = Array.from(b.categoryCounts.entries())
      .sort((a, c) => c[1] - a[1])
      .map(([cat, cnt]) => `${cat} (${cnt})`)
      .join(', ');

    const detailLines = b.items.map((it, idx) => {
      const dateShort = it.dateStr || 'Chưa rõ ngày';
      const camPart = it.cameraOrClass ? ` · ${it.cameraOrClass}` : '';
      const timePart = it.startTime && it.endTime ? ` (${it.startTime}–${it.endTime})` : '';
      const errName = [
        it.violationCategory,
        it.violationName && it.violationName !== it.violationCategory ? it.violationName : '',
        it.detailedViolation && it.detailedViolation !== it.violationName ? it.detailedViolation : '',
      ]
        .filter(Boolean)
        .join(' — ');
      const sevTag = it.isSevere ? ' [Nghiêm trọng]' : '';
      const gsNote = it.evaluatorNote ? ` (GS: ${it.evaluatorNote})` : '';
      return `${idx + 1}. [${dateShort}] ${it.facility || ''}${camPart}${timePart}: ${errName || 'Vi phạm camera'}${sevTag}${gsNote}`;
    });

    const violationsSummary = [`Tổng ${count} lượt: ${catSummary}`, ...detailLines].join('\n');
    const severityLabel =
      b.severeCount > 0 || count >= 3
        ? 'Cảnh báo cao'
        : count === 2
          ? 'Cần lưu ý'
          : 'Nhắc nhở';

    const allHandled = count > 0 && b.handledCount === count;
    const recordCode = `${b.codePrefix}${shortStableHash(`${b.subjectGroup}|${b.teacherName.toLowerCase()}`)}`;

    const row: TeacherViolationSourceRow = {
      recordCode,
      periodLabel: b.periodLabel,
      teacherName: b.teacherName,
      teacherRank: b.teacherRank,
      facilitiesSummary: Array.from(b.facilities).join(', ') || 'Chưa xác định',
      violationCount: count,
      severeCount: b.severeCount,
      violationsSummary,
      severityLabel,
      evidenceLinksJoined: b.evidenceUrls.join('; '),
      evidenceCount: b.evidenceUrls.length,
      initialHandled: allHandled,
      handlingMethod: b.methods.size === 1 ? Array.from(b.methods)[0] : '',
      handlingNote: b.notes.join('\n'),
      initialStatus: allHandled ? 'Chờ QLCL xác nhận' : 'Chưa xử lý',
      subject: b.subjectGroup,
    };

    allRows.push(row);
    if (b.subjectGroup === 'Cờ') {
      chessRows.push(row);
    } else {
      drawRows.push(row);
    }
  });

  return {
    chessRows,
    drawRows,
    allRows,
    totalOccurrences: violations.length,
  };
}

export async function checkExistingTeacherViolationReport(
  periodCode: string,
  periodLabel: string,
  spreadsheetId?: string,
): Promise<{ result?: ExistingTeacherViolationCheckResult; error?: string }> {
  const sid = extractTeacherViolationSpreadsheetId(spreadsheetId || '');
  try {
    const qs = new URLSearchParams({
      spreadsheetId: sid,
      periodCode: periodCode || 'TV_ALL',
      periodLabel: periodLabel || '',
      t: String(Date.now()),
    });
    const resp = await fetch(`/api/teacher-violation-sheet/check?${qs.toString()}`, {
      cache: 'no-store',
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success || !json.result) {
      return {
        error: json?.error || 'Không thể kiểm tra trạng thái tab GV Cờ / GV Vẽ trên Google Sheet.',
      };
    }
    return { result: json.result as ExistingTeacherViolationCheckResult };
  } catch (err: any) {
    return { error: err?.message || 'Lỗi kết nối kiểm tra Google Sheet.' };
  }
}

export async function syncTeacherViolationsToSheet(params: {
  periodCode: string;
  periodLabel: string;
  chessRows: TeacherViolationSourceRow[];
  drawRows: TeacherViolationSourceRow[];
  mode: 'create' | 'update';
  preferOAuth?: boolean;
  spreadsheetId?: string;
  scriptUrl?: string;
}): Promise<TeacherViolationSyncResult> {
  const saved = loadTeacherViolationSyncConfig();
  const spreadsheetId = extractTeacherViolationSpreadsheetId(params.spreadsheetId || saved.spreadsheetId);
  const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  const effectiveScriptUrl = (params.scriptUrl !== undefined ? params.scriptUrl : saved.appsScriptUrl).trim();

  if (params.preferOAuth) {
    return syncTeacherViolationsDirectToSheet({
      periodCode: params.periodCode,
      periodLabel: params.periodLabel,
      chessRows: params.chessRows,
      drawRows: params.drawRows,
      mode: params.mode,
      spreadsheetId,
      interactiveAuth: true,
    });
  }

  try {
    const resp = await fetch('/api/teacher-violation-sheet/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spreadsheetId,
        chessSheetName: CHESS_VIOLATION_SHEET_NAME,
        drawSheetName: DRAW_VIOLATION_SHEET_NAME,
        periodCode: params.periodCode,
        periodLabel: params.periodLabel,
        mode: params.mode,
        scriptUrl: effectiveScriptUrl,
        chessRows: params.chessRows,
        drawRows: params.drawRows,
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
        totalRowsVerified: 0,
        message: `Máy chủ trả về phản hồi không hợp lệ (HTTP ${resp.status}).`,
      };
    }

    if (json.success && effectiveScriptUrl) {
      saveTeacherViolationSyncConfig({
        spreadsheetId,
        appsScriptUrl: effectiveScriptUrl,
      });
    }

    if (json.success) {
      recordTeacherViolationSyncHistory(params.periodCode, {
        syncedAt: json.syncedAt || new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
        chessCount: Number(json.chessTab?.totalRowsVerified || params.chessRows.length),
        drawCount: Number(json.drawTab?.totalRowsVerified || params.drawRows.length),
        periodLabel: params.periodLabel,
        chessTabUrl: json.chessTab?.tabUrl,
        drawTabUrl: json.drawTab?.tabUrl,
      });
    }

    return {
      success: Boolean(json.success),
      mode: json.mode || params.mode,
      needsScriptUpdate: Boolean(json.needsScriptUpdate),
      alreadyExists: Boolean(json.alreadyExists),
      spreadsheetId: json.spreadsheetId || spreadsheetId,
      spreadsheetUrl: json.spreadsheetUrl || spreadsheetUrl,
      periodCode: params.periodCode,
      syncedAt: json.syncedAt,
      chessTab: json.chessTab,
      drawTab: json.drawTab,
      updatedCount: Number(json.updatedCount || 0),
      addedCount: Number(json.addedCount || 0),
      totalRowsVerified: Number(json.totalRowsVerified || 0),
      existingChessCount: Number(json.existingChessCount || 0),
      existingDrawCount: Number(json.existingDrawCount || 0),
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
      totalRowsVerified: 0,
      message: err?.message || 'Lỗi kết nối đồng bộ Google Sheet.',
      error: err?.message,
    };
  }
}

function normLower(v: unknown): string {
  return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function parseBoolCell(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  const s = String(val || '').trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === '1' || s === '✓' || s === 'x';
}

export function rowBelongsToTeacherViolationPeriod(
  rowCode: string,
  rowPeriodLabel: string,
  rowDateStr: string,
  periodCode: string,
  periodLabel: string,
): boolean {
  const pCode = (periodCode || 'TV_ALL').trim();
  if (pCode === 'TV_ALL') return true;

  const c = (rowCode || '').trim();
  const rp = (rowPeriodLabel || '').trim();
  const rd = (rowDateStr || '').trim();

  const mMW = /^TV_(\d{4})-(\d{2})_W([1-4])$/.exec(pCode);
  if (mMW) {
    const [, yyyy, mm, w] = mMW;
    if (c.toLowerCase().startsWith(`Tuần ${w}_${mm}/${yyyy}_`.toLowerCase())) return true;
    const anyWeekSameMonth = /^Tuần\s*([1-4])_(\d{2})\/(\d{4})_/i.exec(c);
    if (anyWeekSameMonth) {
      return anyWeekSameMonth[1] === w && anyWeekSameMonth[2] === mm && anyWeekSameMonth[3] === yyyy;
    }
    const dm = rd.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dm) {
      const day = Number(dm[1]);
      const calcW = day <= 8 ? 1 : day <= 15 ? 2 : day <= 22 ? 3 : 4;
      return dm[2].padStart(2, '0') === mm && dm[3] === yyyy && String(calcW) === w;
    }
    return Boolean(periodLabel && rp === periodLabel);
  }

  const mAW = /^TV_ALL_W([1-4])$/.exec(pCode);
  if (mAW) {
    const w = mAW[1];
    const mW = /^Tuần\s*([1-4])_/i.exec(c);
    if (mW) return mW[1] === w;
    const mPer = /^Tuần\s*([1-4])\b/i.exec(rp);
    if (mPer) return mPer[1] === w;
    const dm = rd.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dm) {
      const day = Number(dm[1]);
      const calcW = day <= 8 ? 1 : day <= 15 ? 2 : day <= 22 ? 3 : 4;
      return String(calcW) === w;
    }
    return Boolean(periodLabel && rp === periodLabel);
  }

  const mM = /^TV_(\d{4})-(\d{2})$/.exec(pCode);
  if (mM) {
    const [, yyyy, mm] = mM;
    if (c.startsWith(`${pCode}__`)) return true;
    if (new RegExp(`^Tuần\\s*\\d+_${mm}/${yyyy}_`, 'i').test(c)) return true;
    const dm = rd.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dm) return dm[2].padStart(2, '0') === mm && dm[3] === yyyy;
    if (rp && rp.includes(`Tháng ${mm}/${yyyy}`)) return true;
    return Boolean(periodLabel && rp === periodLabel);
  }

  return c.startsWith(`${pCode}__`) || Boolean(periodLabel && rp === periodLabel);
}

function tvTeacherWeekKey(rPer: unknown, teacher: unknown): string {
  return `${normLower(rPer)}|${normLower(teacher)}`;
}

async function upsertSingleTabViaOAuth(
  spreadsheetId: string,
  token: string,
  targetSheetName: string,
  sourceRows: TeacherViolationSourceRow[],
  periodCode: string,
  periodLabel: string,
  mode: 'create' | 'update',
  nowTs: string,
): Promise<TabSyncWriteDetail & { alreadyExists?: boolean; existingRowCount?: number }> {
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
  const existingTab = sheetsList.find(
    (s) => normLower(s.properties?.title) === normLower(targetSheetName),
  );

  let sheetId: number;
  let sheetTitle = targetSheetName;
  if (existingTab?.properties?.sheetId !== undefined) {
    sheetId = existingTab.properties.sheetId;
    sheetTitle = existingTab.properties.title || targetSheetName;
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
                  title: targetSheetName,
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
      throw new Error(errJson?.error?.message || `Không thể tạo tab "${targetSheetName}".`);
    }
    const addJson = await addResp.json();
    const created = addJson?.replies?.[0]?.addSheet?.properties;
    sheetId = Number(created?.sheetId || 0);
    sheetTitle = created?.title || targetSheetName;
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
  const h2 = String(rawValues[0]?.[2] || '').trim();
  const isV1Schema = h2 === 'Ngày';
  const startIdx = String(rawValues[0]?.[0] || '').trim() === TEACHER_VIOLATION_HEADERS[0] ? 1 : 0;

  const otherRows: any[][] = [];
  const thisRows: any[][] = [];
  const byCode = new Map<string, Array<{ idx: number; values: any[] }>>();
  const byTeacherWeek = new Map<string, Array<{ idx: number; values: any[] }>>();

  for (let i = startIdx; i < rawValues.length; i++) {
    const r = rawValues[i] || [];
    if (isV1Schema) {
      // Legacy V1 row belonging to another week -> ignore or migrate? Keep non-matching V1 rows only if needed;
      // cleaner: check membership using V1 date index
      const code = String(r[0] || '').trim();
      const rPer = String(r[1] || '').trim();
      const rDate = String(r[2] || '').trim();
      const belongs = rowBelongsToTeacherViolationPeriod(code, rPer, rDate, periodCode, periodLabel);
      if (belongs) {
        thisRows.push(Array.from({ length: 17 }, (_, c) => (r[c] !== undefined ? r[c] : '')));
      }
      continue;
    }

    const pad = Array.from({ length: 17 }, (_, c) => (r[c] !== undefined ? r[c] : ''));
    if (!String(pad[0] || '').trim() && !String(pad[2] || '').trim()) continue;
    pad[9] = parseBoolCell(pad[9]);
    pad[14] = parseBoolCell(pad[14]);
    const code = String(pad[0] || '').trim();
    const rPer = String(pad[1] || '').trim();
    if (rowBelongsToTeacherViolationPeriod(code, rPer, '', periodCode, periodLabel)) {
      const idx = thisRows.length;
      thisRows.push(pad);
      if (code) {
        const list = byCode.get(code) || [];
        list.push({ idx, values: pad });
        byCode.set(code, list);
      }
      const tk = tvTeacherWeekKey(rPer, pad[2]);
      const tlist = byTeacherWeek.get(tk) || [];
      tlist.push({ idx, values: pad });
      byTeacherWeek.set(tk, tlist);
    } else {
      otherRows.push(pad);
    }
  }

  const tabUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit#gid=${sheetId}`;
  if (mode !== 'update' && thisRows.length > 0) {
    return {
      alreadyExists: true,
      existingRowCount: thisRows.length,
      sheetId,
      sheetTitle,
      tabUrl,
      updatedCount: 0,
      addedCount: 0,
      totalRowsVerified: thisRows.length,
      totalSheetRows: otherRows.length + thisRows.length,
    };
  }

  const matched = new Set<number>();
  const merged: any[][] = [];
  let updatedCount = 0;
  let addedCount = 0;

  for (const src of sourceRows) {
    let ex: { idx: number; values: any[] } | undefined;
    const cands = byTeacherWeek.get(tvTeacherWeekKey(src.periodLabel, src.teacherName)) || [];
    ex = cands.find((c) => !matched.has(c.idx));
    if (!ex) {
      ex = (byCode.get(src.recordCode) || []).find((c) => !matched.has(c.idx));
    }
    if (ex) {
      matched.add(ex.idx);
      const ov = ex.values;
      const oHand = parseBoolCell(ov[9]);
      const oQlcl = parseBoolCell(ov[14]);
      const oMethod = String(ov[10] || '').trim() || src.handlingMethod;
      const oNote = String(ov[11] || '').trim() || src.handlingNote;
      const oTime = String(ov[12] || '').trim() || (oHand || oQlcl ? nowTs : '');
      const nSt = oQlcl
        ? 'Đã đóng'
        : oHand
          ? 'Chờ QLCL xác nhận'
          : String(ov[15] || '').trim() || src.initialStatus;
      merged.push([
        src.recordCode, src.periodLabel, src.teacherName, src.teacherRank,
        src.facilitiesSummary, src.violationCount, src.violationsSummary,
        src.severityLabel, src.evidenceLinksJoined,
        oHand, oMethod, oNote, oTime, ov[13] || '', oQlcl, nSt,
        `Cập nhật tổng hợp (${src.violationCount} lượt) lúc ${nowTs}`,
      ]);
      updatedCount++;
    } else {
      merged.push([
        src.recordCode, src.periodLabel, src.teacherName, src.teacherRank,
        src.facilitiesSummary, src.violationCount, src.violationsSummary,
        src.severityLabel, src.evidenceLinksJoined,
        src.initialHandled, src.handlingMethod, src.handlingNote,
        src.initialHandled ? nowTs : '', '', false, src.initialStatus,
        `Tổng hợp từ Giám sát Camera (${src.violationCount} lượt) lúc ${nowTs}`,
      ]);
      addedCount++;
    }
  }

  if (!isV1Schema) {
    thisRows.forEach((row, idx) => {
      if (!matched.has(idx)) merged.push(row);
    });
  }

  const finalRows = [...otherRows, ...merged];
  const allValues = [[...TEACHER_VIOLATION_HEADERS], ...finalRows];

  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetTitle)}!A:R:clear`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
  );

  const writeResp = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetTitle)}!A1?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: allValues }),
    },
  );
  if (!writeResp.ok) {
    const errJson = await writeResp.json().catch(() => null);
    throw new Error(errJson?.error?.message || `Không thể ghi dữ liệu vào tab "${sheetTitle}".`);
  }

  return {
    sheetId,
    sheetTitle,
    tabUrl,
    updatedCount,
    addedCount,
    totalRowsVerified: merged.length,
    totalSheetRows: finalRows.length,
  };
}

export async function syncTeacherViolationsDirectToSheet(params: {
  periodCode: string;
  periodLabel: string;
  chessRows: TeacherViolationSourceRow[];
  drawRows: TeacherViolationSourceRow[];
  mode: 'create' | 'update';
  spreadsheetId?: string;
  interactiveAuth?: boolean;
}): Promise<TeacherViolationSyncResult> {
  const saved = loadTeacherViolationSyncConfig();
  const spreadsheetId = extractTeacherViolationSpreadsheetId(params.spreadsheetId || saved.spreadsheetId);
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
        totalRowsVerified: 0,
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
      totalRowsVerified: 0,
      message: 'Cần đăng nhập tài khoản Google có quyền chỉnh sửa file "Xử lý vi phạm".',
      error: 'MISSING_GOOGLE_TOKEN',
    };
  }

  try {
    const nowTs = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    const chessRes = params.chessRows.length > 0
      ? await upsertSingleTabViaOAuth(
          spreadsheetId, token, CHESS_VIOLATION_SHEET_NAME, params.chessRows,
          params.periodCode, params.periodLabel, params.mode, nowTs,
        )
      : {
          sheetTitle: CHESS_VIOLATION_SHEET_NAME,
          tabUrl: spreadsheetUrl,
          updatedCount: 0,
          addedCount: 0,
          totalRowsVerified: 0,
          totalSheetRows: 0,
        };

    if (chessRes.alreadyExists && params.mode !== 'update') {
      return {
        success: false,
        alreadyExists: true,
        mode: params.mode,
        spreadsheetId,
        spreadsheetUrl,
        periodCode: params.periodCode,
        chessTab: chessRes,
        updatedCount: 0,
        addedCount: 0,
        totalRowsVerified: 0,
        existingChessCount: chessRes.existingRowCount || 0,
        existingRowCount: chessRes.existingRowCount || 0,
        message: `Dữ liệu GV Cờ kỳ ${params.periodLabel} đã tồn tại.`,
      };
    }

    const drawRes = params.drawRows.length > 0
      ? await upsertSingleTabViaOAuth(
          spreadsheetId, token, DRAW_VIOLATION_SHEET_NAME, params.drawRows,
          params.periodCode, params.periodLabel, params.mode, nowTs,
        )
      : {
          sheetTitle: DRAW_VIOLATION_SHEET_NAME,
          tabUrl: spreadsheetUrl,
          updatedCount: 0,
          addedCount: 0,
          totalRowsVerified: 0,
          totalSheetRows: 0,
        };

    if (drawRes.alreadyExists && params.mode !== 'update') {
      return {
        success: false,
        alreadyExists: true,
        mode: params.mode,
        spreadsheetId,
        spreadsheetUrl,
        periodCode: params.periodCode,
        chessTab: chessRes,
        drawTab: drawRes,
        updatedCount: 0,
        addedCount: 0,
        totalRowsVerified: 0,
        existingDrawCount: drawRes.existingRowCount || 0,
        existingRowCount: drawRes.existingRowCount || 0,
        message: `Dữ liệu GV Vẽ kỳ ${params.periodLabel} đã tồn tại.`,
      };
    }

    const updatedCount = chessRes.updatedCount + drawRes.updatedCount;
    const addedCount = chessRes.addedCount + drawRes.addedCount;
    const totalRowsVerified = chessRes.totalRowsVerified + drawRes.totalRowsVerified;

    recordTeacherViolationSyncHistory(params.periodCode, {
      syncedAt: nowTs,
      chessCount: chessRes.totalRowsVerified,
      drawCount: drawRes.totalRowsVerified,
      periodLabel: params.periodLabel,
      chessTabUrl: chessRes.tabUrl,
      drawTabUrl: drawRes.tabUrl,
    });

    return {
      success: true,
      mode: params.mode,
      spreadsheetId,
      spreadsheetUrl,
      periodCode: params.periodCode,
      syncedAt: nowTs,
      chessTab: chessRes,
      drawTab: drawRes,
      updatedCount,
      addedCount,
      totalRowsVerified,
      message: `Đã đồng bộ trực tiếp ${totalRowsVerified} hồ sơ giáo viên (${chessRes.totalRowsVerified} GV Cờ, ${drawRes.totalRowsVerified} GV Vẽ).`,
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
      totalRowsVerified: 0,
      message: err?.message || 'Lỗi ghi trực tiếp vào Google Sheet.',
      error: err?.message,
    };
  }
}
