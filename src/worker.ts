import Papa from 'papaparse';
import { normalizeDateToIso } from './utils/dateUtils';
import { normalizeFacilityName } from './utils/facilityUtils';
import {
  fetchAdminCtvEvaluations,
  fetchAdminCtvHandlingSheetData,
  postToAppsScriptWebhook,
  resolveDriveFolderEntries,
} from './adminCtv/lib/serverDataHelpers';

export interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  TEACHING_RESOLUTIONS?: {
    get(key: string, type: 'json'): Promise<any>;
    put(key: string, value: string): Promise<void>;
    delete?(key: string): Promise<void>;
    list(options: { prefix: string; cursor?: string }): Promise<{
      keys: Array<{ name: string }>; list_complete: boolean; cursor?: string;
    }>;
  };
  GEMINI_API_KEY?: string;
  NEW_SHEET_APPS_SCRIPT_URL?: string;
  WEEKLY_WARNING_SHEET_ID?: string;
  GOOGLE_SHEET_WEBHOOK_URL?: string;
}

const FACILITY_SHEET_ID = '1LbB-hXbLQ1DdghvM4xw-nyqBfPj-lZpHSeuEhjQ5xEY';
const FEEDBACK_SHEET_ID = '1If65m8-kv10fLlu9DSgvDJCJEpPBdGrieZ7tJ9aXgmo';
const WEEKLY_SHEET_ID = '1003lfdUh6S_Tkg5H4qChw7KrziAon1uvgkoFMj9FK0E';

async function readWeeklyTabs(spreadsheetId: string): Promise<Array<{ name: string; gid: string }>> {
  const response = await fetch(
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}/htmlview?t=${Date.now()}`,
    {
      headers: { 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) throw new Error(`Không thể đọc danh sách tab (HTTP ${response.status}).`);
  const html = await response.text();
  if (html.includes('accounts.google.com') && !html.includes('items.push')) {
    throw new Error('Google Sheet chưa cho phép xem qua đường dẫn.');
  }
  const tabs: Array<{ name: string; gid: string }> = [];
  const regex = /items\.push\(\{name:\s*"([^"]+)"[^}]*gid:\s*"(\d+)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    let name = match[1];
    try { name = JSON.parse(`"${match[1]}"`); } catch { /* Use the original name. */ }
    tabs.push({ name: name.trim(), gid: match[2] });
  }
  if (!tabs.length) throw new Error('Không tìm thấy tab nào có thể đọc trong Google Sheet.');
  return tabs;
}

async function readWeeklyRows(spreadsheetId: string, gid: string): Promise<string[][]> {
  const response = await fetch(
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${encodeURIComponent(gid)}&t=${Date.now()}`,
    {
      headers: { 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) throw new Error(`Không thể đọc tab ${gid} (HTTP ${response.status}).`);
  const csv = await response.text();
  if (csv.includes('<!DOCTYPE html>') || csv.includes('accounts.google.com')) {
    throw new Error(`Tab ${gid} không trả về dữ liệu CSV.`);
  }
  return Papa.parse<string[]>(csv, { skipEmptyLines: false }).data;
}

function weeklyJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function weekDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

function normalizeWeekRange(value: string): string {
  return value.replace(/\s*\(Tuần\s*\d+\)\s*/i, '')
    .replace(/[–—]/g, '-').replace(/\s*-\s*/g, ' - ').trim();
}


function imageReviewId(date: string, facility: string, area: string, imageUrl: string): string {
  const identity = [date, normalizeFacilityName(facility), area, imageUrl].join('|');
  let hash = 2166136261;
  for (let i = 0; i < identity.length; i++) {
    hash ^= identity.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `image-${(hash >>> 0).toString(36)}`;
}

function imageReviewFromRow(row: string[], rowIndex: number) {
  const date = normalizeDateToIso(String(row[0] || ''));
  const facility = String(row[3] || '').trim();
  const area = String(row[4] || '').trim();
  const imageUrl = String(row[10] || '').trim();
  const approvedBy = String(row[11] || '').trim();
  const rejectedBy = String(row[12] || '').trim();
  if (!date || !facility || !imageUrl || (!approvedBy && !rejectedBy)) return null;
  const reviewStatus = rejectedBy ? 'rejected' : 'approved';
  const note = rejectedBy || approvedBy;
  return {
    id: imageReviewId(date, facility, area, imageUrl), reportId: '',
    rowIndex, ngay: date, gio: String(row[1] || ''),
    coSo: facility, khuVuc: area, linkAnh: imageUrl,
    nguoiBaoCao: String(row[2] || ''), reviewed: reviewStatus === 'approved',
    reviewStatus, trangThaiKiemDuyet: reviewStatus === 'approved' ? 'Đã duyệt' : 'Lỗi AI',
    nguoiKiemDuyet: note.replace(/\s*\([^)]*\)\s*$/, '').trim(),
    thoiGianKiemDuyet: String(row[13] || ''), syncedToSheet: true,
  };
}

const IMAGE_REVIEW_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwM1RqSb0F1rZnMetAXarUlaW2J0SmZQQyfkkU-Puk6sz8vhYaIuYY1TfDAtheG1LFI/exec';


function weeklyScriptUrl(candidate: unknown): string {
  const value = typeof candidate === 'string' && candidate.trim()
    ? candidate.trim() : IMAGE_REVIEW_SCRIPT_URL;
  const parsed = new URL(value);
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const isValidExecPath =
    /^\/macros\/(?:u\/\d+\/)?s\/[a-zA-Z0-9_-]{15,220}\/exec$/.test(cleanPath) ||
    /^\/a\/macros\/[^/]+\/s\/[a-zA-Z0-9_-]{15,220}\/exec$/.test(cleanPath);
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com' || !isValidExecPath) {
    throw new Error(
      /\/(edit|home\/projects)/.test(cleanPath)
        ? 'Bạn đang dán link trang soạn thảo code (/edit). Hãy vào Triển khai > Quản lý các mục đã triển khai để lấy URL Web App (/exec).'
        : 'Đường dẫn Google Apps Script không hợp lệ (cần có đuôi /exec).',
    );
  }
  return `https://script.google.com${cleanPath}`;
}

async function weeklyScriptPost(scriptUrl: string, payload: unknown, timeout = 20_000): Promise<any> {
  const response = await fetch(scriptUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(timeout),
  });
  const result: any = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error('Google Apps Script không phản hồi hợp lệ.');
  return result;
}

async function verifyWeeklyScriptSchema(scriptUrl: string): Promise<{ supported: boolean; schemaVersion: number }> {
  const result = await weeklyScriptPost(scriptUrl, { action: 'weekly_ping' }, 12_000);
  const schemaVersion = Number(result?.schemaVersion || 0);
  return {
    supported: result?.weeklySupported === true && schemaVersion >= 8,
    schemaVersion,
  };
}

async function weeklyScriptReady(scriptUrl: string): Promise<boolean> {
  const { supported } = await verifyWeeklyScriptSchema(scriptUrl);
  return supported;
}

function isWorkerAdminDefaultSheetName(name: string): boolean {
  const lower = (name || '').trim().toLowerCase();
  return !lower || lower === 'kd xử lý vi phạm checkout' || lower === 'trưởng nhóm xử lý';
}

const WEEKLY_CONFIG_KV_KEY = 'config:weekly-warning';
const TEACHER_VIOLATION_CONFIG_KV_KEY = 'config:teacher-violation-sheet';
const AUTO_SYNC_SCRIPT_KV_KEY = 'config:auto-sync-script';
const AUTO_SYNC_META_KV_KEY = 'meta:auto-sync';

async function kvGetJson<T = any>(env: Env, key: string): Promise<T | null> {
  if (!env.TEACHING_RESOLUTIONS) return null;
  try {
    return (await env.TEACHING_RESOLUTIONS.get(key, 'json')) as T | null;
  } catch {
    return null;
  }
}

async function kvPutJson(env: Env, key: string, value: unknown): Promise<void> {
  if (!env.TEACHING_RESOLUTIONS) return;
  await env.TEACHING_RESOLUTIONS.put(key, JSON.stringify(value));
}

async function kvListByPrefix<T = any>(env: Env, prefix: string): Promise<T[]> {
  if (!env.TEACHING_RESOLUTIONS) return [];
  const records: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.TEACHING_RESOLUTIONS.list({ prefix, cursor });
    const values = await Promise.all(page.keys.map(key => kvGetJson<T>(env, key.name)));
    for (const value of values) if (value !== null) records.push(value);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return records;
}

const ADMIN_PROCESSING_SHEET_NAME = 'Xử lý vi phạm Checkout (Admin)';
const CTV_PROCESSING_SHEET_NAME = 'Xử lý vi phạm Checkout (CTV)';

function normalizeWorkerAdminSheetName(raw: unknown): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  const lower = clean.toLowerCase();
  if (!clean || lower === 'kd xử lý vi phạm checkout' || lower === 'trưởng nhóm xử lý') {
    return ADMIN_PROCESSING_SHEET_NAME;
  }
  return clean.slice(0, 120);
}

function normalizeWorkerCtvSheetName(raw: unknown): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  const lower = clean.toLowerCase();
  if (!clean || lower === 'ctv xử lý vi phạm checkout') {
    return CTV_PROCESSING_SHEET_NAME;
  }
  return clean.slice(0, 120);
}

async function loadWorkerWeeklyConfig(env: Env): Promise<any> {
  const defaultSheetId =
    env.WEEKLY_WARNING_SHEET_ID && /^[a-zA-Z0-9_-]{10,120}$/.test(env.WEEKLY_WARNING_SHEET_ID.trim())
      ? env.WEEKLY_WARNING_SHEET_ID.trim()
      : WEEKLY_SHEET_ID;
  const defaults = {
    spreadsheetId: defaultSheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${defaultSheetId}/edit`,
    spreadsheetTitle: 'THEO DÕI XỬ LÝ CẢNH BÁO VỆ SINH',
    adminSheetName: ADMIN_PROCESSING_SHEET_NAME,
    ctvSpreadsheetId: '',
    ctvSpreadsheetUrl: '',
    ctvSheetName: CTV_PROCESSING_SHEET_NAME,
    ctvAppsScriptUrl: '',
    appsScriptUrl: env.NEW_SHEET_APPS_SCRIPT_URL?.trim() || IMAGE_REVIEW_SCRIPT_URL,
    teamLeadersByFacility: {},
    weekSyncHistory: {},
    updatedAt: '',
  };
  const stored = await kvGetJson<any>(env, WEEKLY_CONFIG_KV_KEY);
  if (!stored || typeof stored !== 'object') return defaults;
  const sid =
    typeof stored.spreadsheetId === 'string' && /^[a-zA-Z0-9_-]{10,120}$/.test(stored.spreadsheetId.trim())
      ? stored.spreadsheetId.trim()
      : defaults.spreadsheetId;
  const rawCtvId = typeof stored.ctvSpreadsheetId === 'string' ? stored.ctvSpreadsheetId.trim() : '';
  const validCtvId = /^[a-zA-Z0-9_-]{10,120}$/.test(rawCtvId) ? rawCtvId : '';
  return {
    ...defaults,
    ...stored,
    spreadsheetId: sid,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${sid}/edit`,
    adminSheetName: normalizeWorkerAdminSheetName(stored.adminSheetName),
    ctvSpreadsheetId: validCtvId,
    ctvSpreadsheetUrl: validCtvId ? `https://docs.google.com/spreadsheets/d/${validCtvId}/edit` : '',
    ctvSheetName: normalizeWorkerCtvSheetName(stored.ctvSheetName),
    ctvAppsScriptUrl:
      typeof stored.ctvAppsScriptUrl === 'string' && stored.ctvAppsScriptUrl.trim()
        ? stored.ctvAppsScriptUrl.trim()
        : '',
    appsScriptUrl:
      typeof stored.appsScriptUrl === 'string' && stored.appsScriptUrl.trim()
        ? stored.appsScriptUrl.trim()
        : defaults.appsScriptUrl,
    teamLeadersByFacility:
      stored.teamLeadersByFacility && typeof stored.teamLeadersByFacility === 'object'
        ? stored.teamLeadersByFacility
        : {},
    weekSyncHistory:
      stored.weekSyncHistory && typeof stored.weekSyncHistory === 'object'
        ? stored.weekSyncHistory
        : {},
  };
}

async function resolveEffectiveScriptUrl(env: Env, candidate?: unknown): Promise<string> {
  if (typeof candidate === 'string' && candidate.trim()) return weeklyScriptUrl(candidate);
  const weekly = await loadWorkerWeeklyConfig(env);
  if (weekly?.appsScriptUrl) return weeklyScriptUrl(weekly.appsScriptUrl);
  const auto = await kvGetJson<any>(env, AUTO_SYNC_SCRIPT_KV_KEY);
  if (auto?.scriptUrl) return weeklyScriptUrl(auto.scriptUrl);
  return weeklyScriptUrl(env.NEW_SHEET_APPS_SCRIPT_URL || IMAGE_REVIEW_SCRIPT_URL);
}

function getVietnamYesterdayDates(): { iso: string; dmy: string; dmyNoLeading: string } {
  const yesterday = new Date(Date.now() + 7 * 3600_000 - 24 * 3600_000);
  const y = yesterday.getUTCFullYear();
  const month = yesterday.getUTCMonth() + 1;
  const day = yesterday.getUTCDate();
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return { iso: `${y}-${m}-${d}`, dmy: `${d}/${m}/${y}`, dmyNoLeading: `${day}/${month}/${y}` };
}

function buildWarningRecord(record: any, previousRecord?: any, preferredStatus?: string): any {
  const now = new Date().toISOString();
  const rawStatus = preferredStatus ?? record?.loaiTrangThai;
  const status: 'chua_xu_ly' | 'da_nhac_nho' | 'loi_app' = ['chua_xu_ly', 'da_nhac_nho', 'loi_app'].includes(rawStatus)
    ? rawStatus
    : 'chua_xu_ly';
  const reasons = (typeof record?.lyDoCanhBao === 'string' ? record.lyDoCanhBao.trim() : '')
    || (previousRecord?.lyDoCanhBao || '');
  const reasonCount = Number(record?.soLuotCanhBao);
  const savedReasonCount = Number(previousRecord?.soLuotCanhBao);
  const soLuotCanhBao = Number.isFinite(reasonCount) && reasonCount > 0
    ? Math.min(50, Math.floor(reasonCount))
    : Number.isFinite(savedReasonCount) && savedReasonCount > 0
    ? Math.min(50, Math.floor(savedReasonCount))
    : Math.max(1, reasons.split(';').filter(Boolean).length);

  return {
    id: `${record?.coSo || ''}_${record?.ngay || ''}`,
    coSo: record?.coSo || '',
    ngay: record?.ngay || '',
    soLuotCanhBao,
    lyDoCanhBao: reasons,
    daNhacNho: status === 'da_nhac_nho',
    loiApp: status === 'loi_app',
    trangThai: status === 'da_nhac_nho' ? 'Đã nhắc nhở' : status === 'loi_app' ? 'Lỗi app' : 'Chưa nhận định',
    loaiTrangThai: status,
    thoiGianPhatHien: previousRecord?.thoiGianPhatHien || record?.thoiGianPhatHien || now,
    thoiGianTich: status === 'chua_xu_ly' ? '' : (record?.thoiGianTich || now),
    nguoiXuLy: status === 'chua_xu_ly' ? '' : (record?.nguoiXuLy || 'Quản lý kiểm tra'),
    emailThucHien: status === 'chua_xu_ly' ? '' : (record?.emailThucHien || ''),
    updatedAt: now,
    syncedToSheet: false,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);


    if (url.pathname === '/api/teaching-violation-resolutions') {
      try {
        if (request.method === 'GET') {
          const records = await kvListByPrefix(env, 'resolution:');
          return weeklyJson({ success: true, records, count: records.length });
        }
        if (request.method !== 'POST') return weeklyJson({ success: false }, 405);
        const { action, record }: any = await request.json();
        if (action !== 'upsert' || typeof record?.recordKey !== 'string' || !record.recordKey.trim()) {
          return weeklyJson({ success: false, message: 'Dữ liệu cập nhật xử lý vi phạm không hợp lệ.' }, 400);
        }
    const key = String(record.recordKey).trim().slice(0, 240);
    const storageKey = 'resolution:' + encodeURIComponent(key);
    const allowedStatuses = new Set(['Chưa xử lý', 'Đang xử lý', 'Đã xử lý']);
    const status = allowedStatuses.has(record.status) ? record.status : 'Chưa xử lý';
    const nowFormatted = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());

    const prev = await kvGetJson<any>(env, storageKey);
    const saved = {
      recordKey: key,
      dateStr: String(record.dateStr || prev?.dateStr || '').slice(0, 32),
      month: String(record.month || prev?.month || '').slice(0, 16),
      facility: String(record.facility || prev?.facility || '').slice(0, 160),
      teacherName: String(record.teacherName || prev?.teacherName || '').slice(0, 160),
      subject: String(record.subject || prev?.subject || '').slice(0, 32),
      violationName: String(record.violationName || prev?.violationName || '').slice(0, 240),
      violationCategory: String(record.violationCategory || prev?.violationCategory || '').slice(0, 160),
      isSevere: Boolean(record.isSevere ?? prev?.isSevere),
      status,
      handlingMethod: String(record.handlingMethod ?? prev?.handlingMethod ?? '').slice(0, 160),
      note: String(record.note ?? prev?.note ?? '').slice(0, 1000),
      resolvedAt:
        status === 'Đã xử lý'
          ? String(record.resolvedAt || prev?.resolvedAt || nowFormatted).slice(0, 48)
          : status === 'Đang xử lý'
            ? String(record.resolvedAt || prev?.resolvedAt || '').slice(0, 48)
            : '',
      resolvedBy: String(record.resolvedBy || prev?.resolvedBy || 'QLCL').slice(0, 120),
      updatedAt: new Date().toISOString(),
    };
        await kvPutJson(env, storageKey, saved);
        return weeklyJson({ success: true, record: saved });
      } catch (error) {
        return weeklyJson({ success: false, message: error instanceof Error ? error.message : 'Không thể lưu tiến độ xử lý.' }, 502);
      }
    }

    // Weekly report writes go through the same versioned Apps Script used by the Express backend.
    if (url.pathname === '/api/weekly-warning-config' && request.method === 'GET') {
      return weeklyJson({ success: true, config: await loadWorkerWeeklyConfig(env) });
    }

    if (url.pathname === '/api/weekly-warning-config' && request.method === 'POST') {
      try {
        const body: any = await request.json().catch(() => ({}));
        const current = await loadWorkerWeeklyConfig(env);
        const suppliedId = typeof body?.spreadsheetId === 'string' ? body.spreadsheetId.trim() : '';
        if (suppliedId && !/^[a-zA-Z0-9_-]{10,120}$/.test(suppliedId)) {
          return weeklyJson({ success: false, error: 'Spreadsheet ID không hợp lệ.' }, 400);
        }
        const spreadsheetId = suppliedId || current.spreadsheetId || WEEKLY_SHEET_ID;
        const scriptUrl = typeof body?.appsScriptUrl === 'string' && body.appsScriptUrl.trim()
          ? weeklyScriptUrl(body.appsScriptUrl)
          : current.appsScriptUrl;
        const suppliedCtvId = typeof body?.ctvSpreadsheetId === 'string' ? body.ctvSpreadsheetId.trim() : undefined;
        if (suppliedCtvId && !/^[a-zA-Z0-9_-]{10,120}$/.test(suppliedCtvId)) {
          return weeklyJson({ success: false, error: 'Spreadsheet ID cho CTV không hợp lệ.' }, 400);
        }
        const ctvSpreadsheetId = suppliedCtvId !== undefined ? suppliedCtvId : (current.ctvSpreadsheetId || '');
        const ctvAppsScriptUrl =
          typeof body?.ctvAppsScriptUrl === 'string'
            ? (body.ctvAppsScriptUrl.trim() ? weeklyScriptUrl(body.ctvAppsScriptUrl) : '')
            : (current.ctvAppsScriptUrl || '');
        const cleanLeaders = body?.teamLeadersByFacility && typeof body.teamLeadersByFacility === 'object'
          ? Object.fromEntries(
              Object.entries(body.teamLeadersByFacility)
                .slice(0, 50)
                .filter(([k, v]) => typeof k === 'string' && typeof v === 'string')
                .map(([k, v]) => [k.trim().slice(0, 120), String(v).trim().slice(0, 120)]),
            )
          : current.teamLeadersByFacility;
        const result = {
          success: true,
          config: {
            spreadsheetId,
            spreadsheetUrl:
              typeof body?.spreadsheetUrl === 'string' && body.spreadsheetUrl.startsWith('https://docs.google.com/spreadsheets/')
                ? body.spreadsheetUrl.slice(0, 500)
                : 'https://docs.google.com/spreadsheets/d/' + spreadsheetId + '/edit',
            spreadsheetTitle: typeof body?.spreadsheetTitle === 'string' && body.spreadsheetTitle.trim()
              ? body.spreadsheetTitle.trim().slice(0, 160)
              : current.spreadsheetTitle,
            adminSheetName: typeof body?.adminSheetName === 'string'
              ? normalizeWorkerAdminSheetName(body.adminSheetName)
              : normalizeWorkerAdminSheetName(current.adminSheetName),
            ctvSpreadsheetId,
            ctvSpreadsheetUrl: ctvSpreadsheetId ? ('https://docs.google.com/spreadsheets/d/' + ctvSpreadsheetId + '/edit') : '',
            ctvSheetName: typeof body?.ctvSheetName === 'string'
              ? normalizeWorkerCtvSheetName(body.ctvSheetName)
              : normalizeWorkerCtvSheetName(current.ctvSheetName),
            ctvAppsScriptUrl,
            appsScriptUrl: scriptUrl,
            teamLeadersByFacility: cleanLeaders,
            weekSyncHistory: {
              ...current.weekSyncHistory,
              ...(body?.weekSyncHistory && typeof body.weekSyncHistory === 'object' ? body.weekSyncHistory : {}),
            },
            updatedAt: new Date().toISOString(),
          },
        };
        await kvPutJson(env, WEEKLY_CONFIG_KV_KEY, result.config);
        return weeklyJson(result);
      } catch (error) {
        return weeklyJson({
          success: false,
          error: error instanceof Error ? error.message : 'Cấu hình không hợp lệ.',
        }, 400);
      }
    }

    if (url.pathname === '/api/weekly-warning-sheet/script-status' && request.method === 'GET') {
      try {
        const scriptUrl = await resolveEffectiveScriptUrl(env);
        const { supported, schemaVersion } = await verifyWeeklyScriptSchema(scriptUrl);
        return weeklyJson({ success: true, weeklySupported: supported, schemaVersion });
      } catch (error) {
        return weeklyJson({ success: false,
          error: error instanceof Error ? error.message : 'Không thể kiểm tra Apps Script.' }, 502);
      }
    }

    if (url.pathname === '/api/weekly-warning-sheet/sync' && request.method === 'POST') {
      try {
        const body: any = await request.json();
        const currentCfg = await loadWorkerWeeklyConfig(env);
        const role = body?.role === 'CTV' ? 'CTV' : 'Admin';
        const targetSheetName =
          (typeof body?.targetSheetName === 'string' && body.targetSheetName.trim()) ||
          (typeof body?.sheetTitle === 'string' && body.sheetTitle.trim()) ||
          (role === 'CTV'
            ? (currentCfg.ctvSheetName || CTV_PROCESSING_SHEET_NAME)
            : (currentCfg.adminSheetName || ADMIN_PROCESSING_SHEET_NAME));
        const spreadsheetId = /^[a-zA-Z0-9_-]{10,120}$/.test(body?.spreadsheetId || '')
          ? body.spreadsheetId
          : (role === 'CTV' && currentCfg.ctvSpreadsheetId
              ? currentCfg.ctvSpreadsheetId
              : (currentCfg.spreadsheetId || WEEKLY_SHEET_ID));
        const week = body?.selectedWeek;
        const sourceRows: any[] = body?.sourceRows;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(week?.startIso || '') ||
            !/^\d{4}-\d{2}-\d{2}$/.test(week?.endIso || '') ||
            week.startIso > week.endIso ||
            !Array.isArray(sourceRows) || sourceRows.length > 100 ||
            sourceRows.some(row => !row || typeof row.recordCode !== 'string')) {
          return weeklyJson({ success: false, message: 'Dữ liệu báo cáo tuần không hợp lệ.' }, 400);
        }
        const scriptUrl = await resolveEffectiveScriptUrl(
          env,
          body?.scriptUrl || (role === 'CTV' && currentCfg.ctvAppsScriptUrl ? currentCfg.ctvAppsScriptUrl : undefined),
        );
        const preflight = await verifyWeeklyScriptSchema(scriptUrl);
        if (!preflight.supported) {
          return weeklyJson({ success: false, needsScriptUpdate: true,
            message: 'Apps Script của Google Sheet cần cập nhật lên phiên bản hỗ trợ báo cáo tuần (v9).' });
        }
        const isAdminTarget = isWorkerAdminDefaultSheetName(targetSheetName);
        if (!isAdminTarget && preflight.schemaVersion < 9) {
          let ctvTabExists = false;
          try {
            const existingTabs = await readWeeklyTabs(spreadsheetId);
            ctvTabExists = existingTabs.some(t => t.name.trim().toLowerCase() === targetSheetName.trim().toLowerCase());
          } catch {}
          if (!ctvTabExists) {
            return weeklyJson({
              success: false,
              needsScriptUpdate: true,
              message: `Apps Script hiện tại trên Google Sheet (v${preflight.schemaVersion}) chưa hỗ trợ tự tạo sheet CTV riêng ("${targetSheetName}"). Vui lòng cập nhật mã Apps Script v9 mới vào Code.gs và triển khai Phiên bản mới.`,
            });
          }
        }
        const weekCode = 'W_' + week.startIso + '_TO_' + week.endIso;
        const weekPrefix = typeof body.weekPrefix === 'string' && body.weekPrefix.trim()
          ? body.weekPrefix.trim() : 'Tuần ' + week.weekNumber + '_' +
            week.startIso.slice(5, 7) + '/' + week.startIso.slice(0, 4) + '_';
        const weekDateRange = (typeof body.weekDateRange === 'string' && body.weekDateRange.trim())
          ? body.weekDateRange.trim()
          : (weekDate(week.startIso) + ' - ' + weekDate(week.endIso));
        const monthLabel = (typeof body.monthLabel === 'string' && body.monthLabel.trim())
          ? body.monthLabel.trim()
          : (week.startIso.slice(5, 7) + '/' + week.startIso.slice(0, 4));
        const weekOnlyLabel = (typeof body.weekOnlyLabel === 'string' && body.weekOnlyLabel.trim())
          ? body.weekOnlyLabel.trim()
          : ('Tuần ' + (week.weekNumber || ''));
        const mode = body.mode === 'update' ? 'update' : 'create';
        const response = await weeklyScriptPost(scriptUrl, {
          action: 'sync_weekly_warning_report', spreadsheetId,
          targetSheetName, sheetTitle: targetSheetName, role,
          weekCode, weekPrefix, weekDateRange, monthLabel, weekOnlyLabel,
          startIso: week.startIso, endIso: week.endIso,
          mode, sourceRows,
        }, 30_000);
        const returnedTitle = String(response.sheetTitle || '').trim();
        const wrongTab = !isAdminTarget && returnedTitle !== '' && returnedTitle.toLowerCase() !== targetSheetName.trim().toLowerCase();
        if (response.weeklySupported !== true || Number(response.schemaVersion || 0) < 8 || wrongTab) {
          return weeklyJson({ success: false, needsScriptUpdate: true,
            message: wrongTab
              ? `Apps Script đã ghi nhầm về tab "${returnedTitle}" thay vì "${targetSheetName}". Vui lòng cập nhật Code.gs v9 và triển khai Phiên bản mới.`
              : 'Apps Script trên Google Sheet cần cập nhật phiên bản v9.' });
        }
        if (response.alreadyExists) {
          return weeklyJson({ success: false, alreadyExists: true, role,
            sheetId: Number(response.sheetId || 0), sheetTitle: response.sheetTitle || targetSheetName,
            existingRowCount: Number(response.existingRowCount || 0),
            message: response.message || `Tuần này đã tồn tại trong sheet "${targetSheetName}".` });
        }
        if (!response.success) {
          return weeklyJson({ success: false, message: response.error || response.message || 'Không thể ghi báo cáo tuần.' }, 502);
        }
        const tabs = await readWeeklyTabs(spreadsheetId);
        const targetLower = targetSheetName.trim().toLowerCase();
        const tab = tabs.find(item => item.name.trim().toLowerCase() === targetLower)
          || (isAdminTarget
              ? (tabs.find(item => item.name.trim().toLowerCase() === 'kd xử lý vi phạm checkout') ||
                 tabs.find(item => item.name.trim().toLowerCase() === 'trưởng nhóm xử lý'))
              : undefined);
        if (!tab || String(response.sheetId) !== tab.gid) {
          throw new Error(`Không thể xác minh tab "${targetSheetName}" sau khi ghi.`);
        }
        const rows = await readWeeklyRows(spreadsheetId, tab.gid);
        const range = weekDateRange;
        const month = monthLabel;
        const verified = rows.slice(rows[0]?.[0] === 'Mã hồ sơ' ? 1 : 0).filter(row => {
          const code = String(row[0] || '').trim();
          return Boolean(code) && (code.startsWith(weekCode + '__') ||
            code.startsWith(weekPrefix) ||
            (normalizeWeekRange(String(row[1] || '')) === range &&
              String(row[2] || '').trim() === month));
        });
        const codes = new Set(verified.map(row => String(row[0] || '').trim()));
        if (sourceRows.some(row => !codes.has(row.recordCode.trim()))) {
          throw new Error(`Đã gửi báo cáo nhưng chưa đọc lại đủ hồ sơ trong sheet "${tab.name}"; vui lòng kiểm tra Sheet trước khi thử lại.`);
        }
        const spreadsheetUrl = 'https://docs.google.com/spreadsheets/d/' + spreadsheetId + '/edit';
        const historyKey = `${weekCode}__${role === 'CTV' ? 'CTV' : 'ADMIN'}`;
        await kvPutJson(env, WEEKLY_CONFIG_KV_KEY, {
          ...currentCfg,
          ...(role === 'Admin'
            ? {
                spreadsheetId,
                spreadsheetUrl,
                appsScriptUrl: scriptUrl,
                adminSheetName: targetSheetName,
              }
            : {
                ctvSheetName: targetSheetName,
              }),
          weekSyncHistory: {
            ...currentCfg.weekSyncHistory,
            ...(role === 'Admin'
              ? {
                  [weekCode]: {
                    syncedAt: String(response.syncedAt || ''),
                    sheetId: Number(tab.gid),
                    sheetTitle: tab.name,
                  },
                }
              : {}),
            [historyKey]: {
              syncedAt: String(response.syncedAt || ''),
              sheetId: Number(tab.gid),
              sheetTitle: tab.name,
            },
          },
          updatedAt: new Date().toISOString(),
        });
        return weeklyJson({ success: true, role, mode, spreadsheetId, spreadsheetUrl,
          tabUrl: spreadsheetUrl + '#gid=' + tab.gid, sheetId: Number(tab.gid),
          sheetTitle: tab.name, weekCode, syncedAt: response.syncedAt || '',
          updatedCount: Number(response.updatedCount || 0),
          addedCount: Number(response.addedCount || 0),
          resolvedCount: Number(response.resolvedCount || 0),
          totalRowsVerified: verified.length,
          message: response.message || `Đã đồng bộ báo cáo tuần vào sheet "${tab.name}".` });
      } catch (error) {
        return weeklyJson({ success: false, message:
          error instanceof Error ? error.message : 'Không thể đồng bộ báo cáo tuần.' }, 502);
      }
    }

    if (url.pathname === '/api/weekly-warning-sheet/update-row' && request.method === 'POST') {
      try {
        const body: any = await request.json();
        const currentCfg = await loadWorkerWeeklyConfig(env);
        const spreadsheetId = /^[a-zA-Z0-9_-]{10,120}$/.test(body?.spreadsheetId || '')
          ? body.spreadsheetId : (currentCfg.spreadsheetId || WEEKLY_SHEET_ID);
        const recordCode = String(body?.recordCode || '').trim();
        const patch = body?.patch;
        if (!recordCode || recordCode.length > 240 || !patch ||
            typeof patch !== 'object' || Array.isArray(patch) ||
            Object.keys(patch).some(key => !['teamLeader', 'handled', 'handlingMethod',
              'notes', 'qlclConfirmed'].includes(key))) {
          return weeklyJson({ success: false, message: 'Dữ liệu cập nhật hồ sơ không hợp lệ.' }, 400);
        }
        const scriptUrl = await resolveEffectiveScriptUrl(env, body?.scriptUrl);
        if (!(await weeklyScriptReady(scriptUrl))) {
          return weeklyJson({ success: false, needsScriptUpdate: true,
            message: 'Apps Script của Google Sheet cần cập nhật phiên bản v8.' });
        }
        const response = await weeklyScriptPost(scriptUrl, {
          action: 'update_weekly_warning_record', spreadsheetId, recordCode,
          sheetTitle: String(body.sheetTitle || ADMIN_PROCESSING_SHEET_NAME).trim(),
          weekCode: String(body.weekCode || '').trim(), patch,
          actor: String(body.actor || 'Trưởng nhóm / QLCL').trim().slice(0, 120),
        });
        if (response.weeklySupported !== true || Number(response.schemaVersion || 0) < 8) {
          return weeklyJson({ success: false, needsScriptUpdate: true,
            message: 'Apps Script trên Google Sheet cần cập nhật phiên bản v8.' });
        }
        if (!response.success || !Array.isArray(response.rowValues)) {
          return weeklyJson({ success: false,
            message: response.error || 'Không thể lưu thay đổi lên Google Sheet.' }, 502);
        }
        return weeklyJson({ success: true, rowNumber: Number(response.rowNumber || 0),
          rowValues: response.rowValues, status: response.status });
      } catch (error) {
        return weeklyJson({ success: false, message:
          error instanceof Error ? error.message : 'Không thể cập nhật hồ sơ.' }, 502);
      }
    }

    // Phần 3 reads every weekly tab from Admin & CTV sheets without a browser OAuth token.
    if (url.pathname === '/api/weekly-warning-sheet/records') {
      const currentCfg = await loadWorkerWeeklyConfig(env);
      const suppliedId = url.searchParams.get('spreadsheetId')?.trim();
      const primarySpreadsheetId = suppliedId && /^[a-zA-Z0-9_-]{10,120}$/.test(suppliedId)
        ? suppliedId
        : (currentCfg.spreadsheetId || WEEKLY_SHEET_ID);
      const suppliedCtvId = (url.searchParams.get('ctvSpreadsheetId')?.trim() || currentCfg.ctvSpreadsheetId || '').trim();
      const spreadsheetIdsToRead = [primarySpreadsheetId];
      if (/^[a-zA-Z0-9_-]{10,120}$/.test(suppliedCtvId) && suppliedCtvId !== primarySpreadsheetId) {
        spreadsheetIdsToRead.push(suppliedCtvId);
      }
      const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${primarySpreadsheetId}/edit`;
      try {
        const ignored = new Set([
          'kiểm duyệt vệ sinh',
          'nhắc nhở',
          'tổng hợp hồ sơ',
          'sheet1',
          'xử lý phản hồi của phụ huynh',
        ]);
        const requestedAdminName = (
          url.searchParams.get('adminSheetName')?.trim() ||
          currentCfg.adminSheetName ||
          ADMIN_PROCESSING_SHEET_NAME
        ).trim();
        const requestedCtvName = (
          url.searchParams.get('ctvSheetName')?.trim() ||
          currentCfg.ctvSheetName ||
          CTV_PROCESSING_SHEET_NAME
        ).trim();
        const preferredLowerSet = new Set(
          [requestedAdminName.toLowerCase(), requestedCtvName.toLowerCase()].filter(Boolean),
        );
        const rawRecords: Array<{
          row: string[]; rowNumber: number; spreadsheetId: string; sheetId: number; sheetTitle: string;
        }> = [];
        for (const sid of spreadsheetIdsToRead) {
          let tabs: Array<{ name: string; gid: string }> = [];
          try {
            tabs = await readWeeklyTabs(sid);
          } catch (tabErr) {
            if (sid === primarySpreadsheetId) throw tabErr;
            continue;
          }
          const preferredTabs = tabs.filter(tab => preferredLowerSet.has(tab.name.trim().toLowerCase()));
          const candidates =
            preferredTabs.length > 0
              ? preferredTabs
              : tabs.filter(tab => !ignored.has(tab.name.trim().toLowerCase()));
          const results = await Promise.all(candidates.map(async tab => {
            try { return { tab, rows: await readWeeklyRows(sid, tab.gid) }; }
            catch { return { tab, rows: [] as string[][] }; }
          }));
          for (const { tab, rows } of results) {
            const header = String(rows[0]?.[0] || '').trim();
            const legacy = /^Tuần\s*\d+_|^W_\d{4}-/.test(header);
            if (header !== 'Mã hồ sơ' && !legacy) continue;
            for (let i = header === 'Mã hồ sơ' ? 1 : 0; i < rows.length; i++) {
              const row = rows[i];
              const facility = String(row?.[5] || row?.[4] || row?.[2] || '').trim();
              if (String(row?.[0] || '').trim() && facility) {
                rawRecords.push({ row, rowNumber: i + 1, spreadsheetId: sid,
                  sheetId: Number(tab.gid), sheetTitle: tab.name });
              }
            }
          }
        }
        return weeklyJson({ success: true, spreadsheetFound: true,
          spreadsheetId: primarySpreadsheetId, spreadsheetUrl, rawRecords });
      } catch (error) {
        return weeklyJson({ success: false, error: error instanceof Error ? error.message : 'Không thể đọc dữ liệu tuần.' }, 502);
      }
    }

    if (url.pathname === '/api/weekly-warning-sheet/check' && request.method === 'GET') {
      const startIso = url.searchParams.get('startIso')?.trim() || '';
      const endIso = url.searchParams.get('endIso')?.trim() || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startIso) || !/^\d{4}-\d{2}-\d{2}$/.test(endIso)) {
        return weeklyJson({ success: false, error: 'Ngày bắt đầu / kết thúc tuần không hợp lệ.' }, 400);
      }
      const currentCfg = await loadWorkerWeeklyConfig(env);
      const role = (url.searchParams.get('role')?.trim().toUpperCase() === 'CTV') ? 'CTV' : 'Admin';
      const requestedSheetTitle = url.searchParams.get('sheetTitle')?.trim() || '';
      const expectedTabTitle = requestedSheetTitle || (role === 'CTV'
        ? (currentCfg.ctvSheetName || CTV_PROCESSING_SHEET_NAME)
        : (currentCfg.adminSheetName || ADMIN_PROCESSING_SHEET_NAME));
      const suppliedId = url.searchParams.get('spreadsheetId')?.trim() || '';
      const spreadsheetId = suppliedId && /^[a-zA-Z0-9_-]{10,120}$/.test(suppliedId)
        ? suppliedId
        : (role === 'CTV' && currentCfg.ctvSpreadsheetId
            ? currentCfg.ctvSpreadsheetId
            : (currentCfg.spreadsheetId || WEEKLY_SHEET_ID));
      const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
      const weekCode = `W_${startIso}_TO_${endIso}`;
      const weekNumber = Number(url.searchParams.get('weekNumber') || 0);
      const month = `${startIso.slice(5, 7)}/${startIso.slice(0, 4)}`;
      const weekPrefix = weekNumber > 0 ? `Tuần ${weekNumber}_${month}_` : '';
      const dateRange = `${weekDate(startIso)} - ${weekDate(endIso)}`;
      try {
        const tabs = await readWeeklyTabs(spreadsheetId);
        const prefLower = expectedTabTitle.trim().toLowerCase();
        const isDefaultAdmin = isWorkerAdminDefaultSheetName(expectedTabTitle);
        const tab = isDefaultAdmin
          ? (tabs.find(t => t.name.trim().toLowerCase() === prefLower)
              || tabs.find(t => t.name.trim().toLowerCase() === 'kd xử lý vi phạm checkout')
              || tabs.find(t => t.name.trim().toLowerCase() === 'trưởng nhóm xử lý')
              || tabs.find(t => t.name.includes(weekCode)))
          : tabs.find(t => t.name.trim().toLowerCase() === prefLower);
        if (!tab) return weeklyJson({ success: true, result: { spreadsheetFound: true,
          spreadsheetId, spreadsheetUrl, weekExists: false, weekCode,
          sheetTitle: expectedTabTitle, existingRowCount: 0, tabUrl: spreadsheetUrl } });
        const rows = await readWeeklyRows(spreadsheetId, tab.gid);
        const start = String(rows[0]?.[0] || '').trim() === 'Mã hồ sơ' ? 1 : 0;
        const matching = rows.slice(start).filter(row => {
          const code = String(row?.[0] || '').trim();
          const rowRange = normalizeWeekRange(String(row?.[1] || ''));
          return Boolean(code) && (
            (weekPrefix && code.startsWith(weekPrefix)) ||
            code.startsWith(`${weekCode}__`) || rowRange === dateRange
          );
        });
        return weeklyJson({ success: true, result: { spreadsheetFound: true,
          spreadsheetId, spreadsheetUrl, weekExists: matching.length > 0, weekCode,
          sheetId: Number(tab.gid), sheetTitle: tab.name, existingRowCount: matching.length,
          tabUrl: `${spreadsheetUrl}#gid=${tab.gid}` } });
      } catch (error) {
        return weeklyJson({ success: false, error: error instanceof Error ? error.message : 'Không thể kiểm tra hồ sơ tuần.' }, 502);
      }
    }

    if (url.pathname === '/api/parent-feedback-sheet/check' && request.method === 'GET') {
      const suppliedId = url.searchParams.get('spreadsheetId')?.trim();
      const spreadsheetId = suppliedId && /^[a-zA-Z0-9_-]{10,120}$/.test(suppliedId)
        ? suppliedId : WEEKLY_SHEET_ID;
      const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
      const periodCode = (url.searchParams.get('periodCode')?.trim() || 'PF_ALL');
      const periodLabel = (url.searchParams.get('periodLabel')?.trim() || '');
      try {
        const tabs = await readWeeklyTabs(spreadsheetId);
        const tab = tabs.find(t => t.name.trim().toLowerCase() === 'xử lý phản hồi của phụ huynh');
        if (!tab) {
          return weeklyJson({
            success: true,
            result: {
              spreadsheetFound: true,
              spreadsheetId,
              spreadsheetUrl,
              periodExists: false,
              periodCode,
              sheetTitle: 'Xử lý Phản hồi của phụ huynh',
              existingRowCount: 0,
              tabUrl: spreadsheetUrl,
            },
          });
        }
        const rows = await readWeeklyRows(spreadsheetId, tab.gid);
        const header0 = String(rows[0]?.[0] || '').trim();
        const getPfWeekInMonth = (year: number, month1To12: number, day: number): number => {
          const monthIdx = month1To12 - 1;
          const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
          const buckets: number[][] = [];
          let cur: number[] = [];
          for (let d = 1; d <= daysInMonth; d++) {
            const dt = new Date(year, monthIdx, d);
            if (dt.getDay() === 1 && cur.length > 0) {
              buckets.push(cur);
              cur = [];
            }
            cur.push(d);
          }
          if (cur.length > 0) buckets.push(cur);
          while (buckets.length > 4) {
            if (buckets[0].length <= buckets[buckets.length - 1].length) {
              const head = buckets.shift()!;
              buckets[0] = head.concat(buckets[0]);
            } else {
              const tail = buckets.pop()!;
              buckets[buckets.length - 1] = buckets[buckets.length - 1].concat(tail);
            }
          }
          for (let i = 0; i < buckets.length; i++) {
            if (buckets[i].includes(day)) return i + 1;
          }
          return day <= 7 ? 1 : day <= 14 ? 2 : day <= 21 ? 3 : 4;
        };
        const pfRowMatches = (rCode: string, rPer: string, rDate: string): boolean => {
          if (periodCode === 'PF_ALL') return true;
          const mMW = /^PF_(\d{4})-(\d{2})_W([1-4])$/.exec(periodCode);
          if (mMW) {
            const [, yyyy, mm, w] = mMW;
            if (rCode.toLowerCase().startsWith(`Tuần ${w}_${mm}/${yyyy}_`.toLowerCase())) return true;
            const dm = rDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
            if (dm && dm[2].padStart(2, '0') === mm && dm[3] === yyyy) {
              if (String(getPfWeekInMonth(Number(yyyy), Number(mm), Number(dm[1]))) === w) return true;
            }
            return periodLabel !== '' && rPer === periodLabel;
          }
          const mAW = /^PF_ALL_W([1-4])$/.exec(periodCode);
          if (mAW) {
            const w = mAW[1];
            if (new RegExp(`^Tuần\\s*${w}_`, 'i').test(rCode)) return true;
            const dm = rDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
            if (dm && String(getPfWeekInMonth(Number(dm[3]), Number(dm[2]), Number(dm[1]))) === w) return true;
            return periodLabel !== '' && rPer === periodLabel;
          }
          const mM = /^PF_(\d{4})-(\d{2})$/.exec(periodCode);
          if (mM) {
            const [, yyyy, mm] = mM;
            if (rCode.startsWith(`${periodCode}__`)) return true;
            if (new RegExp(`^Tuần\\s*\\d+_${mm}/${yyyy}_`, 'i').test(rCode)) return true;
            const dm = rDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
            if (dm && dm[2].padStart(2, '0') === mm && dm[3] === yyyy) return true;
            if (rPer && rPer.includes(`Tháng ${mm}/${yyyy}`)) return true;
            return periodLabel !== '' && rPer === periodLabel;
          }
          return rCode.startsWith(`${periodCode}__`) || (periodLabel !== '' && rPer === periodLabel);
        };
        let existingRowCount = 0;
        if (header0 === 'Mã hồ sơ') {
          existingRowCount = rows.slice(1).filter((r) => {
            const code = String(r?.[0] || '').trim();
            const rPeriod = String(r?.[1] || '').trim();
            const rDate = String(r?.[2] || '').trim();
            const student = String(r?.[3] || '').trim();
            if (!code && !student) return false;
            return pfRowMatches(code, rPeriod, rDate);
          }).length;
        } else if (header0 === 'Ngày') {
          const dataRows = rows.slice(1).filter((r) => String(r?.[0] || '').trim() || String(r?.[1] || '').trim());
          existingRowCount = dataRows.filter((r) => pfRowMatches('', '', String(r?.[0] || '').trim())).length;
        }
        return weeklyJson({
          success: true,
          result: {
            spreadsheetFound: true,
            spreadsheetId,
            spreadsheetUrl,
            periodExists: existingRowCount > 0,
            periodCode,
            sheetId: Number(tab.gid),
            sheetTitle: tab.name,
            existingRowCount,
            tabUrl: `${spreadsheetUrl}#gid=${tab.gid}`,
          },
        });
      } catch (error) {
        return weeklyJson({
          success: false,
          error: error instanceof Error ? error.message : 'Không thể kiểm tra tab Xử lý Phản hồi của phụ huynh.',
        }, 502);
      }
    }

    if (url.pathname === '/api/parent-feedback-sheet/sync' && request.method === 'POST') {
      try {
        const body: any = await request.json();
        const spreadsheetId = /^[a-zA-Z0-9_-]{10,120}$/.test(body?.spreadsheetId || '')
          ? body.spreadsheetId : WEEKLY_SHEET_ID;
        const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
        const targetSheetName =
          (typeof body?.targetSheetName === 'string' && body.targetSheetName.trim()) ||
          'Xử lý Phản hồi của phụ huynh';
        const periodCode = String(body?.periodCode || 'PF_ALL').trim() || 'PF_ALL';
        const periodLabel = String(body?.periodLabel || '').trim();
        const mode = body?.mode === 'update' ? 'update' : 'create';
        const sourceRows: any[] = Array.isArray(body?.sourceRows)
          ? body.sourceRows
          : (Array.isArray(body?.feedbackRows) ? body.feedbackRows : []);
        if (!sourceRows.length || sourceRows.length > 500) {
          return weeklyJson({
            success: false,
            spreadsheetId,
            spreadsheetUrl,
            message: 'Danh sách phản hồi cần đồng bộ không hợp lệ.',
          }, 400);
        }
        let scriptUrl: string;
        try {
          scriptUrl = await resolveEffectiveScriptUrl(env, body?.scriptUrl);
        } catch (urlErr) {
          return weeklyJson({
            success: false,
            needsScriptUpdate: true,
            spreadsheetId,
            spreadsheetUrl,
            message: urlErr instanceof Error ? urlErr.message : 'URL Web App Apps Script không hợp lệ.',
          }, 400);
        }

        const upstream = await fetch(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sync_parent_feedback_handling',
            spreadsheetId,
            targetSheetName,
            periodCode,
            periodLabel,
            mode,
            sourceRows,
          }),
          signal: AbortSignal.timeout(45_000),
        });
        const respText = await upstream.text().catch(() => '');
        let response: any = null;
        try {
          response = JSON.parse(respText);
        } catch {
          response = null;
        }
        if (!response) {
          const lowerBody = respText.toLowerCase();
          const isPermissionDenied =
            upstream.status === 401 ||
            upstream.status === 403 ||
            lowerBody.includes('accounts.google.com') ||
            lowerBody.includes('servicelogin') ||
            lowerBody.includes('sign in');
          return weeklyJson({
            success: false,
            needsScriptUpdate: true,
            spreadsheetId,
            spreadsheetUrl,
            message: isPermissionDenied
              ? 'Link Apps Script (/exec) vừa dán chưa mở quyền "Bất kỳ ai" (Anyone). Vui lòng vào Apps Script > Triển khai > Quản lý các mục đã triển khai > Chỉnh sửa > Ai có quyền truy cập: chọn "Bất kỳ ai" > Triển khai rồi thử lại.'
              : `Apps Script trả về phản hồi không hợp lệ (HTTP ${upstream.status}).`,
          });
        }
        if (response.parentFeedbackSupported !== true) {
          if (response.status === 'error' || response.success === false) {
            return weeklyJson({
              success: false,
              spreadsheetId,
              spreadsheetUrl,
              message: `Apps Script báo lỗi: ${response.error || response.message || 'Lỗi không xác định'}`,
            }, 502);
          }
          const rawPreview = JSON.stringify(response).slice(0, 180);
          return weeklyJson({
            success: false,
            needsScriptUpdate: true,
            spreadsheetId,
            spreadsheetUrl,
            message:
              `Link Apps Script vừa dán vẫn trả về phản hồi CŨ (${rawPreview}) — có thể do còn file "Mã.gs" cũ đè lên hoặc chưa chọn "Phiên bản mới". Khuyên dùng: mở https://script.new tạo script riêng (không đụng script cũ) rồi dán mã mới bên dưới!`,
          });
        }
        if (Number(response.schemaVersion || 0) < 4) {
          return weeklyJson({
            success: false,
            needsScriptUpdate: true,
            spreadsheetId,
            spreadsheetUrl,
            message:
              'Apps Script cần cập nhật bản mới (tạo 5 lựa chọn dropdown cho cột K "Phương án xử lý" và không tự điền nội dung). Vui lòng sao chép lại mã mới và triển khai "Phiên bản mới".',
          });
        }
        if (response.alreadyExists) {
          const exSheetId = Number(response.sheetId || 0);
          return weeklyJson({
            success: false,
            alreadyExists: true,
            spreadsheetId,
            spreadsheetUrl,
            sheetId: exSheetId,
            sheetTitle: String(response.sheetTitle || targetSheetName),
            existingRowCount: Number(response.existingRowCount || 0),
            tabUrl: response.tabUrl || (exSheetId ? `${spreadsheetUrl}#gid=${exSheetId}` : spreadsheetUrl),
            message: response.message || `Dữ liệu phản hồi kỳ này đã tồn tại trong tab "${targetSheetName}".`,
          });
        }
        if (!response.success) {
          return weeklyJson({
            success: false,
            spreadsheetId,
            spreadsheetUrl,
            message: response.error || response.message || 'Không thể đồng bộ phản hồi phụ huynh.',
          }, 502);
        }

        const sheetIdNum = Number(response.sheetId || 0);
        let verifiedCount = Number(response.totalRowsVerified || sourceRows.length);
        if (sheetIdNum) {
          const rows = await readWeeklyRows(spreadsheetId, String(sheetIdNum));
          const start = String(rows[0]?.[0] || '').trim() === 'Mã hồ sơ' ? 1 : 0;
          const getPfWeek = (year: number, month1To12: number, day: number): number => {
            const monthIdx = month1To12 - 1;
            const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
            const buckets: number[][] = [];
            let cur: number[] = [];
            for (let d = 1; d <= daysInMonth; d++) {
              const dt = new Date(year, monthIdx, d);
              if (dt.getDay() === 1 && cur.length > 0) { buckets.push(cur); cur = []; }
              cur.push(d);
            }
            if (cur.length > 0) buckets.push(cur);
            while (buckets.length > 4) {
              if (buckets[0].length <= buckets[buckets.length - 1].length) {
                buckets[0] = buckets.shift()!.concat(buckets[0]);
              } else {
                const tail = buckets.pop()!;
                buckets[buckets.length - 1] = buckets[buckets.length - 1].concat(tail);
              }
            }
            for (let i = 0; i < buckets.length; i++) if (buckets[i].includes(day)) return i + 1;
            return day <= 7 ? 1 : day <= 14 ? 2 : day <= 21 ? 3 : 4;
          };
          const csvMatchedCount = rows.slice(start).filter((r) => {
            const c = String(r?.[0] || '').trim();
            const rp = String(r?.[1] || '').trim();
            const rd = String(r?.[2] || '').trim();
            const st = String(r?.[3] || '').trim();
            if (!c && !st) return false;
            if (periodCode === 'PF_ALL') return true;
            const mMW = /^PF_(\d{4})-(\d{2})_W([1-4])$/.exec(periodCode);
            if (mMW) {
              if (c.toLowerCase().startsWith(`Tuần ${mMW[3]}_${mMW[2]}/${mMW[1]}_`.toLowerCase())) return true;
              const dm = rd.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
              if (dm && dm[2].padStart(2, '0') === mMW[2] && dm[3] === mMW[1] &&
                  String(getPfWeek(Number(mMW[1]), Number(mMW[2]), Number(dm[1]))) === mMW[3]) return true;
              return periodLabel !== '' && rp === periodLabel;
            }
            const mAW = /^PF_ALL_W([1-4])$/.exec(periodCode);
            if (mAW) {
              if (new RegExp(`^Tuần\\s*${mAW[1]}_`, 'i').test(c)) return true;
              const dm = rd.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
              if (dm && String(getPfWeek(Number(dm[3]), Number(dm[2]), Number(dm[1]))) === mAW[1]) return true;
              return periodLabel !== '' && rp === periodLabel;
            }
            const mM = /^PF_(\d{4})-(\d{2})$/.exec(periodCode);
            if (mM) {
              if (c.startsWith(`${periodCode}__`) || new RegExp(`^Tuần\\s*\\d+_${mM[2]}/${mM[1]}_`, 'i').test(c)) return true;
              const dm = rd.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
              if (dm && dm[2].padStart(2, '0') === mM[2] && dm[3] === mM[1]) return true;
              if (rp && rp.includes(`Tháng ${mM[2]}/${mM[1]}`)) return true;
              return periodLabel !== '' && rp === periodLabel;
            }
            return c.startsWith(`${periodCode}__`) || (periodLabel !== '' && rp === periodLabel);
          }).length;
          verifiedCount = Math.max(csvMatchedCount, Number(response.totalRowsVerified || 0));
          if (sourceRows.length > 0 && verifiedCount < sourceRows.length) {
            throw new Error('Đã gửi báo cáo nhưng chưa đọc lại đủ hồ sơ trong Sheet; vui lòng kiểm tra Sheet trước khi thử lại.');
          }
        }

        const currentCfg = await loadWorkerWeeklyConfig(env);
        if (scriptUrl !== currentCfg.appsScriptUrl) {
          await kvPutJson(env, WEEKLY_CONFIG_KV_KEY, {
            ...currentCfg,
            appsScriptUrl: scriptUrl,
            updatedAt: new Date().toISOString(),
          });
        }

        return weeklyJson({
          success: true,
          mode,
          spreadsheetId,
          spreadsheetUrl,
          tabUrl: sheetIdNum ? `${spreadsheetUrl}#gid=${sheetIdNum}` : spreadsheetUrl,
          sheetId: sheetIdNum,
          sheetTitle: String(response.sheetTitle || targetSheetName),
          periodCode,
          syncedAt: String(response.syncedAt || ''),
          updatedCount: Number(response.updatedCount || 0),
          addedCount: Number(response.addedCount || 0),
          skippedCount: Number(response.skippedCount || 0),
          totalRowsVerified: verifiedCount,
          totalSheetRows: Number(response.totalSheetRows || verifiedCount),
          editTriggerActive:
            typeof response.editTriggerActive === 'boolean' ? response.editTriggerActive : undefined,
          editTriggerError: response.editTriggerError ? String(response.editTriggerError) : undefined,
          message: response.message || `Đã đồng bộ vào tab "${targetSheetName}".`,
        });
      } catch (error) {
        return weeklyJson({
          success: false,
          message: error instanceof Error ? error.message : 'Không thể đồng bộ phản hồi phụ huynh.',
        }, 502);
      }
    }

    // =========================================================================
    // TEACHER CAMERA VIOLATIONS DEDICATED GOOGLE SHEET SYNC (GV CỜ & GV VẼ)
    // =========================================================================
    if (url.pathname === '/api/teacher-violation-sheet/config' && request.method === 'GET') {
      const stored = (await kvGetJson<any>(env, TEACHER_VIOLATION_CONFIG_KV_KEY)) || {};
      const sid =
        typeof stored.spreadsheetId === 'string' && /^[a-zA-Z0-9_-]{10,120}$/.test(stored.spreadsheetId.trim())
          ? stored.spreadsheetId.trim()
          : WEEKLY_SHEET_ID;
      const scriptUrl = typeof stored.appsScriptUrl === 'string' ? stored.appsScriptUrl.trim() : '';
      return weeklyJson({
        success: true,
        config: {
          spreadsheetId: sid,
          spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${sid}/edit`,
          appsScriptUrl: scriptUrl,
          updatedAt: stored.updatedAt || '',
        },
      });
    }

    if (url.pathname === '/api/teacher-violation-sheet/config' && request.method === 'POST') {
      try {
        const body: any = await request.json();
        const prev = (await kvGetJson<any>(env, TEACHER_VIOLATION_CONFIG_KV_KEY)) || {};
        const sid =
          typeof body?.spreadsheetId === 'string' && /^[a-zA-Z0-9_-]{10,120}$/.test(body.spreadsheetId.trim())
            ? body.spreadsheetId.trim()
            : (typeof prev.spreadsheetId === 'string' && /^[a-zA-Z0-9_-]{10,120}$/.test(prev.spreadsheetId)
                ? prev.spreadsheetId
                : WEEKLY_SHEET_ID);
        let nextScriptUrl = typeof prev.appsScriptUrl === 'string' ? prev.appsScriptUrl.trim() : '';
        if (typeof body?.appsScriptUrl === 'string') {
          const raw = body.appsScriptUrl.trim();
          nextScriptUrl = raw ? weeklyScriptUrl(raw) : '';
        }
        const saved = {
          spreadsheetId: sid,
          spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${sid}/edit`,
          appsScriptUrl: nextScriptUrl,
          updatedAt: new Date().toISOString(),
        };
        await kvPutJson(env, TEACHER_VIOLATION_CONFIG_KV_KEY, saved);
        return weeklyJson({ success: true, config: saved });
      } catch (error) {
        return weeklyJson({
          success: false,
          error: error instanceof Error ? error.message : 'Không thể lưu cấu hình Apps Script vi phạm giáo viên.',
        }, 400);
      }
    }

    const tvRowBelongs = (
      rCode: string,
      rPer: string,
      rDate: string,
      periodCode: string,
      periodLabel: string,
    ): boolean => {
      const pCode = (periodCode || 'TV_ALL').trim();
      if (pCode === 'TV_ALL') return true;
      const calcWeek = (d: number) => (d <= 8 ? 1 : d <= 15 ? 2 : d <= 22 ? 3 : 4);
      const mMW = /^TV_(\d{4})-(\d{2})_W([1-4])$/.exec(pCode);
      if (mMW) {
        const [, yyyy, mm, w] = mMW;
        if (rCode.toLowerCase().startsWith(`Tuần ${w}_${mm}/${yyyy}_`.toLowerCase())) return true;
        const anyW = /^Tuần\s*([1-4])_(\d{2})\/(\d{4})_/i.exec(rCode);
        if (anyW) return anyW[1] === w && anyW[2] === mm && anyW[3] === yyyy;
        const dm = rDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
        if (dm) {
          return dm[2].padStart(2, '0') === mm && dm[3] === yyyy && String(calcWeek(Number(dm[1]))) === w;
        }
        return periodLabel !== '' && rPer === periodLabel;
      }
      const mAW = /^TV_ALL_W([1-4])$/.exec(pCode);
      if (mAW) {
        const w = mAW[1];
        const mW = /^Tuần\s*([1-4])_/i.exec(rCode);
        if (mW) return mW[1] === w;
        const mPer = /^Tuần\s*([1-4])\b/i.exec(rPer);
        if (mPer) return mPer[1] === w;
        const dm = rDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
        if (dm) return String(calcWeek(Number(dm[1]))) === w;
        return periodLabel !== '' && rPer === periodLabel;
      }
      const mM = /^TV_(\d{4})-(\d{2})$/.exec(pCode);
      if (mM) {
        const [, yyyy, mm] = mM;
        if (rCode.startsWith(`${pCode}__`)) return true;
        if (new RegExp(`^Tuần\\s*\\d+_${mm}/${yyyy}_`, 'i').test(rCode)) return true;
        const dm = rDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
        if (dm && dm[2].padStart(2, '0') === mm && dm[3] === yyyy) return true;
        if (rPer && rPer.includes(`Tháng ${mm}/${yyyy}`)) return true;
        return periodLabel !== '' && rPer === periodLabel;
      }
      return rCode.startsWith(`${pCode}__`) || (periodLabel !== '' && rPer === periodLabel);
    };

    if (url.pathname === '/api/teacher-violation-sheet/check' && request.method === 'GET') {
      const suppliedId = url.searchParams.get('spreadsheetId')?.trim();
      const spreadsheetId = suppliedId && /^[a-zA-Z0-9_-]{10,120}$/.test(suppliedId)
        ? suppliedId : WEEKLY_SHEET_ID;
      const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
      const periodCode = url.searchParams.get('periodCode')?.trim() || 'TV_ALL';
      const periodLabel = url.searchParams.get('periodLabel')?.trim() || '';
      const CHESS_NAME = 'Xử lý vi phạm GV cờ';
      const DRAW_NAME = 'Xử lý vi phạm GV vẽ';
      try {
        const tabs = await readWeeklyTabs(spreadsheetId);
        const inspectTab = async (expectedName: string) => {
          const tab = tabs.find(t => t.name.trim().toLowerCase() === expectedName.toLowerCase());
          if (!tab) {
            return {
              sheetTitle: expectedName,
              existingRowCount: 0,
              tabUrl: spreadsheetUrl,
            };
          }
          const rows = await readWeeklyRows(spreadsheetId, tab.gid);
          const header2 = String(rows[0]?.[2] || '').trim();
          const isAggregatedV2 = header2 === 'Giáo viên';
          const start = String(rows[0]?.[0] || '').trim() === 'Mã hồ sơ' ? 1 : 0;
          const count = rows.slice(start).filter((r) => {
            const code = String(r?.[0] || '').trim();
            const rPeriod = String(r?.[1] || '').trim();
            const rDate = isAggregatedV2 ? '' : String(r?.[2] || '').trim();
            const teacher = String(r?.[isAggregatedV2 ? 2 : 3] || '').trim();
            if (!code && !teacher) return false;
            return tvRowBelongs(code, rPeriod, rDate, periodCode, periodLabel);
          }).length;
          return {
            sheetId: Number(tab.gid),
            sheetTitle: tab.name,
            existingRowCount: count,
            tabUrl: `${spreadsheetUrl}#gid=${tab.gid}`,
          };
        };

        const [chessTab, drawTab] = await Promise.all([
          inspectTab(CHESS_NAME),
          inspectTab(DRAW_NAME),
        ]);
        const existingRowCount = chessTab.existingRowCount + drawTab.existingRowCount;
        return weeklyJson({
          success: true,
          result: {
            spreadsheetFound: true,
            spreadsheetId,
            spreadsheetUrl,
            periodExists: existingRowCount > 0,
            periodCode,
            chessTab,
            drawTab,
            existingRowCount,
          },
        });
      } catch (error) {
        return weeklyJson({
          success: false,
          error: error instanceof Error ? error.message : 'Không thể kiểm tra tab GV Cờ / GV Vẽ trên Google Sheet.',
        }, 502);
      }
    }

    if (url.pathname === '/api/teacher-violation-sheet/sync' && request.method === 'POST') {
      try {
        const body: any = await request.json();
        const spreadsheetId = /^[a-zA-Z0-9_-]{10,120}$/.test(body?.spreadsheetId || '')
          ? body.spreadsheetId : WEEKLY_SHEET_ID;
        const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
        const chessSheetName = (typeof body?.chessSheetName === 'string' && body.chessSheetName.trim()) || 'Xử lý vi phạm GV cờ';
        const drawSheetName = (typeof body?.drawSheetName === 'string' && body.drawSheetName.trim()) || 'Xử lý vi phạm GV vẽ';
        const periodCode = String(body?.periodCode || 'TV_ALL').trim() || 'TV_ALL';
        const periodLabel = String(body?.periodLabel || '').trim();
        const mode = body?.mode === 'update' ? 'update' : 'create';
        const chessRows: any[] = Array.isArray(body?.chessRows) ? body.chessRows : [];
        const drawRows: any[] = Array.isArray(body?.drawRows) ? body.drawRows : [];

        if (chessRows.length + drawRows.length === 0 || chessRows.length + drawRows.length > 1000) {
          return weeklyJson({
            success: false,
            spreadsheetId,
            spreadsheetUrl,
            message: 'Không có lượt vi phạm nào trong kỳ được chọn để đồng bộ.',
          }, 400);
        }

        const storedCfg = (await kvGetJson<any>(env, TEACHER_VIOLATION_CONFIG_KV_KEY)) || {};
        const rawCandidate =
          (typeof body?.scriptUrl === 'string' && body.scriptUrl.trim()) ||
          (typeof storedCfg.appsScriptUrl === 'string' && storedCfg.appsScriptUrl.trim()) ||
          '';

        if (!rawCandidate) {
          return weeklyJson({
            success: false,
            needsScriptUpdate: true,
            spreadsheetId,
            spreadsheetUrl,
            message: 'Chưa gắn link Apps Script riêng cho mục đồng bộ Vi phạm Giáo viên. Vui lòng tạo 1 dự án mới tại script.new, dán đoạn mã riêng bên dưới rồi dán link /exec vào ô cấu hình.',
          });
        }

        let scriptUrl: string;
        try {
          scriptUrl = weeklyScriptUrl(rawCandidate);
        } catch (urlErr) {
          return weeklyJson({
            success: false,
            needsScriptUpdate: true,
            spreadsheetId,
            spreadsheetUrl,
            message: urlErr instanceof Error ? urlErr.message : 'URL Web App Apps Script không hợp lệ.',
          }, 400);
        }

        const upstream = await fetch(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sync_teacher_violations',
            spreadsheetId,
            chessSheetName,
            drawSheetName,
            periodCode,
            periodLabel,
            mode,
            chessRows,
            drawRows,
          }),
          signal: AbortSignal.timeout(45_000),
        });
        const respText = await upstream.text().catch(() => '');
        let response: any = null;
        try {
          response = JSON.parse(respText);
        } catch {
          response = null;
        }
        if (!response) {
          const lowerBody = respText.toLowerCase();
          const isPermissionDenied =
            upstream.status === 401 ||
            upstream.status === 403 ||
            lowerBody.includes('accounts.google.com') ||
            lowerBody.includes('servicelogin') ||
            lowerBody.includes('sign in');
          return weeklyJson({
            success: false,
            needsScriptUpdate: true,
            spreadsheetId,
            spreadsheetUrl,
            message: isPermissionDenied
              ? 'Link Apps Script (/exec) vừa dán chưa mở quyền "Bất kỳ ai" (Anyone). Vui lòng vào Triển khai > Quản lý các mục đã triển khai > Chỉnh sửa > Ai có quyền truy cập: chọn "Bất kỳ ai" > Triển khai.'
              : `Apps Script trả về phản hồi không hợp lệ (HTTP ${upstream.status}).`,
          });
        }
        if (response.teacherViolationSupported !== true) {
          if (response.status === 'error' || response.success === false) {
            return weeklyJson({
              success: false,
              spreadsheetId,
              spreadsheetUrl,
              message: `Apps Script báo lỗi: ${response.error || response.message || 'Lỗi không xác định'}`,
            }, 502);
          }
          const rawPreview = JSON.stringify(response).slice(0, 180);
          return weeklyJson({
            success: false,
            needsScriptUpdate: true,
            spreadsheetId,
            spreadsheetUrl,
            message: `Link Apps Script vừa dán không phải script riêng của Vi phạm Giáo viên (phản hồi nhận được: ${rawPreview}). Hãy mở https://script.new tạo dự án riêng, dán đoạn mã dành riêng cho GV Cờ & GV Vẽ bên dưới rồi thử lại.`,
          });
        }
        if (Number(response.schemaVersion || 0) < 2) {
          return weeklyJson({
            success: false,
            needsScriptUpdate: true,
            spreadsheetId,
            spreadsheetUrl,
            message: 'Apps Script cần cập nhật lên bản V2 (gom tổng hợp theo từng giáo viên/tuần, đếm tổng lượt vi phạm và gom link minh chứng cách nhau bởi dấu ";"). Vui lòng sao chép lại mã mới bên dưới, dán đè vào dự án Apps Script hiện tại rồi chọn Triển khai > Quản lý các mục đã triển khai > Chỉnh sửa > "Phiên bản mới".',
          });
        }
        if (response.alreadyExists) {
          return weeklyJson({
            success: false,
            alreadyExists: true,
            spreadsheetId,
            spreadsheetUrl,
            chessTab: response.chessTab,
            drawTab: response.drawTab,
            existingChessCount: Number(response.existingChessCount || 0),
            existingDrawCount: Number(response.existingDrawCount || 0),
            existingRowCount: Number(response.existingRowCount || 0),
            message: response.message || `Dữ liệu vi phạm giáo viên kỳ này đã tồn tại trên Google Sheet.`,
          });
        }
        if (!response.success) {
          return weeklyJson({
            success: false,
            spreadsheetId,
            spreadsheetUrl,
            message: response.error || response.message || 'Không thể đồng bộ vi phạm giáo viên.',
          }, 502);
        }

        // Persist working standalone URL to dedicated KV key
        if (scriptUrl !== storedCfg.appsScriptUrl || spreadsheetId !== storedCfg.spreadsheetId) {
          await kvPutJson(env, TEACHER_VIOLATION_CONFIG_KV_KEY, {
            spreadsheetId,
            spreadsheetUrl,
            appsScriptUrl: scriptUrl,
            updatedAt: new Date().toISOString(),
          });
        }

        return weeklyJson({
          success: true,
          mode,
          spreadsheetId,
          spreadsheetUrl,
          periodCode,
          syncedAt: String(response.syncedAt || ''),
          chessTab: response.chessTab,
          drawTab: response.drawTab,
          updatedCount: Number(response.updatedCount || 0),
          addedCount: Number(response.addedCount || 0),
          totalRowsVerified: Number(response.totalRowsVerified || 0),
          editTriggerActive: typeof response.editTriggerActive === 'boolean' ? response.editTriggerActive : undefined,
          editTriggerError: response.editTriggerError ? String(response.editTriggerError) : undefined,
          message: response.message || `Đã đồng bộ thành công vi phạm GV Cờ và GV Vẽ.`,
        });
      } catch (error) {
        return weeklyJson({
          success: false,
          message: error instanceof Error ? error.message : 'Không thể đồng bộ vi phạm giáo viên.',
        }, 502);
      }
    }

    // ADMIN & CTV MONITORING (Giám sát Lễ tân &CTV) API ROUTES
    if (url.pathname === '/api/evaluations' && request.method === 'GET') {
      try {
        const data = await fetchAdminCtvEvaluations();
        return weeklyJson(data);
      } catch (error) {
        return weeklyJson({
          error: error instanceof Error ? error.message : 'Lỗi không xác định khi tải dữ liệu.',
        }, 502);
      }
    }

    if (url.pathname === '/api/handling-sheet' && request.method === 'GET') {
      try {
        const data = await fetchAdminCtvHandlingSheetData(null);
        return weeklyJson(data);
      } catch (error) {
        return weeklyJson({
          error: error instanceof Error ? error.message : 'Lỗi không xác định khi đọc sheet xử lý.',
        }, 502);
      }
    }

    if (url.pathname === '/api/handling-sheet/sync-status' && request.method === 'GET') {
      const hasWebhook = Boolean(env.GOOGLE_SHEET_WEBHOOK_URL?.trim());
      return weeklyJson({
        configured: hasWebhook,
        mode: hasWebhook ? 'webhook' : 'unconfigured',
      });
    }

    if (url.pathname === '/api/handling-sheet/sync' && request.method === 'POST') {
      try {
        const body = (await request.json().catch(() => null)) as {
          dateRangeText?: string;
          month?: string;
          weekLabel?: string;
          cutoffDateText?: string;
          items?: unknown[];
        } | null;
        if (!body?.dateRangeText || !body?.month || !body?.weekLabel || !body?.cutoffDateText || !Array.isArray(body?.items)) {
          return weeklyJson({ error: 'Dữ liệu đồng bộ lên Google Sheet không hợp lệ.' }, 400);
        }
        const webhookUrl = env.GOOGLE_SHEET_WEBHOOK_URL?.trim() || '';
        if (!webhookUrl) {
          return weeklyJson({
            needsSetup: true,
            error: 'Sheet xử lý chưa gắn kết nối ghi tự động (cần cài đặt GOOGLE_SHEET_WEBHOOK_URL hoặc đăng nhập Google để đồng bộ trực tiếp).',
          }, 503);
        }
        const result = await postToAppsScriptWebhook(webhookUrl, {
          action: 'sync',
          dateRangeText: body.dateRangeText,
          month: body.month,
          weekLabel: body.weekLabel,
          cutoffDateText: body.cutoffDateText,
          items: body.items,
        });
        return weeklyJson(result);
      } catch (error) {
        return weeklyJson({
          error: error instanceof Error ? error.message : 'Không thể ghi dữ liệu lên Google Sheet.',
        }, 502);
      }
    }

    if (url.pathname === '/api/handling-sheet/stamp' && request.method === 'POST') {
      try {
        const body = (await request.json().catch(() => null)) as {
          updates?: { sheetName?: string; rowNumber: number; dateText: string }[];
        } | null;
        if (!Array.isArray(body?.updates)) {
          return weeklyJson({ error: 'Danh sách cập nhật ngày duyệt không hợp lệ.' }, 400);
        }
        const webhookUrl = env.GOOGLE_SHEET_WEBHOOK_URL?.trim() || '';
        if (!webhookUrl) {
          return weeklyJson({
            needsSetup: true,
            error: 'Sheet xử lý chưa gắn kết nối ghi tự động (cần cài đặt GOOGLE_SHEET_WEBHOOK_URL hoặc đăng nhập Google để đồng bộ trực tiếp).',
          }, 503);
        }
        const result = await postToAppsScriptWebhook<{ updatedCount?: number }>(webhookUrl, {
          action: 'stamp',
          updates: body.updates,
        });
        return weeklyJson({ updatedCount: Number(result.updatedCount ?? body.updates.length) });
      } catch (error) {
        return weeklyJson({
          error: error instanceof Error ? error.message : 'Không thể ghi ngày duyệt vào cột Thời gian cập nhật.',
        }, 502);
      }
    }

    if (url.pathname === '/api/evidence/resolve' && request.method === 'GET') {
      try {
        const rawUrl = (url.searchParams.get('url') || '').trim();
        if (!rawUrl) {
          return weeklyJson({ error: 'Thiếu URL minh chứng.' }, 400);
        }
        let parsed: URL;
        try {
          parsed = new URL(rawUrl);
        } catch {
          return weeklyJson({ error: 'URL minh chứng không hợp lệ.' }, 400);
        }
        if (
          parsed.protocol !== 'https:' ||
          (parsed.hostname !== 'drive.google.com' && parsed.hostname !== 'docs.google.com')
        ) {
          return weeklyJson({ error: 'Chỉ hỗ trợ xem trước liên kết Google Drive.' }, 400);
        }
        const forceRefresh = url.searchParams.get('refresh') === '1';
        const folderMatch = /\/folders\/([a-zA-Z0-9_-]{10,120})/.exec(parsed.pathname);
        if (folderMatch) {
          const items = await resolveDriveFolderEntries(folderMatch[1], 0, forceRefresh);
          return new Response(JSON.stringify({ items }), {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': forceRefresh ? 'no-store' : 'public, max-age=300',
            },
          });
        }
        const fileMatch = /\/file\/d\/([a-zA-Z0-9_-]{10,120})/.exec(parsed.pathname);
        const paramId = parsed.searchParams.get('id') || '';
        const fileId = fileMatch?.[1] || (/^[a-zA-Z0-9_-]{10,120}$/.test(paramId) ? paramId : '');
        if (fileId) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  fileId,
                  title: 'Ảnh minh chứng',
                  viewUrl: rawUrl,
                  thumbUrl: `/api/evidence/image?id=${encodeURIComponent(fileId)}&w=400`,
                  fullUrl: `/api/evidence/image?id=${encodeURIComponent(fileId)}&w=1600`,
                },
              ],
            }),
            {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'public, max-age=300',
              },
            }
          );
        }
        return weeklyJson({ items: [] });
      } catch {
        return weeklyJson({ items: [] }, 502);
      }
    }

    if (url.pathname === '/api/evidence/image' && request.method === 'GET') {
      try {
        const id = (url.searchParams.get('id') || '').trim();
        const rawWidth = (url.searchParams.get('w') || '800').trim();
        if (!/^[a-zA-Z0-9_-]{10,120}$/.test(id)) {
          return new Response(null, { status: 400 });
        }
        const allowedWidths = new Set(['400', '800', '1600']);
        const width = allowedWidths.has(rawWidth) ? rawWidth : '800';
        const upstream = await fetch(
          `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${width}`,
          {
            headers: {
              'User-Agent': 'Mozilla/5.0',
              Accept: 'image/*',
            },
            signal: AbortSignal.timeout(12_000),
          }
        );
        const contentType = upstream.headers.get('content-type') || '';
        if (!upstream.ok || !contentType.startsWith('image/')) {
          return new Response(null, { status: 404 });
        }
        return new Response(upstream.body, {
          status: 200,
          headers: {
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=3600',
          },
        });
      } catch {
        return new Response(null, { status: 502 });
      }
    }

    // Part 1 consumes the full review ledger CSV through this same-origin endpoint.
    if (url.pathname === '/api/hygiene-review-sheet-data' && request.method === 'GET') {
      try {
        const upstream = await fetch(
          `https://docs.google.com/spreadsheets/d/${WEEKLY_SHEET_ID}/export?format=csv&gid=0`,
          { signal: AbortSignal.timeout(15_000) },
        );
        if (!upstream.ok) throw new Error(`Google Sheet trả về HTTP ${upstream.status}`);
        const csv = await upstream.text();
        if (!csv || csv.includes('<!DOCTYPE html>') || csv.includes('accounts.google.com')) {
          throw new Error('Không thể đọc tab Kiểm duyệt vệ sinh.');
        }
        return weeklyJson({ success: true, data: { csv }, cached: false });
      } catch (error) {
        return weeklyJson({ success: false,
          error: error instanceof Error ? error.message : 'Không thể đọc kiểm duyệt vệ sinh.' }, 502);
      }
    }

    // Read the shared image review ledger from the tab used by Google AI Studio + KV overlay.
    if (url.pathname === '/api/image-reviews' && request.method === 'GET') {
      const date = url.searchParams.get('date') || '';
      const returnAll = url.searchParams.get('all') === '1' || !date || date === 'all';
      if (!returnAll && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return weeklyJson({ success: false, error: 'Ngày tra cứu không hợp lệ.' }, 400);
      }
      try {
        const merged = new Map<string, any>();
        try {
          const rows = await readWeeklyRows(WEEKLY_SHEET_ID, '0');
          if (rows[0]?.[0]?.trim() === 'Ngày' && rows[0]?.[10]?.trim() === 'Link ảnh') {
            rows.slice(1).forEach((row, i) => {
              if (!returnAll && normalizeDateToIso(String(row[0] || '')) !== date) return;
              const record = imageReviewFromRow(row, i + 2);
              if (record) merged.set(record.id, record);
            });
          }
        } catch {
          // Fall back cleanly to KV records if CSV export is temporarily unavailable
        }

        const kvPrefix = returnAll ? 'image-review:' : `image-review:${date}/`;
        const kvRecords = await kvListByPrefix<any>(env, kvPrefix);
        for (const rec of kvRecords) {
          if (!rec?.id) continue;
          const existing = merged.get(rec.id);
          if (!existing || String(rec.updatedAt || '') >= String(existing.thoiGianKiemDuyet || '')) {
            merged.set(rec.id, rec);
          }
        }

        const records = Array.from(merged.values());
        records.sort((a, b) => String(b.ngay || '').localeCompare(String(a.ngay || '')) || String(a.coSo || '').localeCompare(String(b.coSo || ''), 'vi'));
        return weeklyJson({ success: true, date: returnAll ? 'all' : date, records, count: records.length });
      } catch (error) {
        return weeklyJson({ success: false,
          error: error instanceof Error ? error.message : 'Không thể đọc dữ liệu kiểm duyệt ảnh.' }, 502);
      }
    }

    if (url.pathname === '/api/image-reviews' && request.method === 'POST') {
      try {
        const body: any = await request.json();
        const input = body?.action === 'batch_upsert' ? body.records : [body?.record];
        if (!['batch_upsert', 'upsert'].includes(body?.action) || !Array.isArray(input) || input.length > 500) {
          return weeklyJson({ success: false, error: 'Thao tác không hợp lệ.' }, 400);
        }
        const now = new Date().toISOString();
        const records = input.map((item: any) => {
          const date = String(item?.ngay || '');
          const imageUrl = String(item?.linkAnh || '').trim();
          const facility = String(item?.coSo || '').trim();
          const reviewer = String(item?.nguoiKiemDuyet || '').trim();
          const status = String(item?.reviewStatus || (item?.reviewed ? 'approved' : 'pending'));
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !facility ||
              !/^https?:\/\//i.test(imageUrl) || !['approved', 'rejected', 'pending'].includes(status) ||
              (status !== 'pending' && !reviewer)) {
            throw new Error('Dữ liệu kiểm duyệt ảnh không hợp lệ.');
          }
          const reviewTime = item?.thoiGianKiemDuyet || now;
          const parsedTime = new Date(reviewTime);
          const timeText = Number.isNaN(parsedTime.getTime()) ? '' :
            parsedTime.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
          const label = reviewer ? (timeText ? `${reviewer} (${timeText})` : reviewer) : '';
          return {
            ...item, id: item?.id || imageReviewId(date, facility, String(item?.khuVuc || ''), imageUrl),
            ngay: date, coSo: facility, linkAnh: imageUrl, reviewStatus: status,
            reviewed: status === 'approved',
            trangThaiKiemDuyet: status === 'approved' ? 'Đã duyệt' : status === 'rejected' ? 'Lỗi AI' : 'Chưa duyệt',
            nguoiKiemDuyet: reviewer, thoiGianKiemDuyet: reviewTime, updatedAt: now,
            syncedToSheet: true,
            daDuyet: status === 'approved' ? (label || 'Đã duyệt') : '',
            khongDat: status === 'rejected' ? (label || 'Lỗi AI') : '',
          };
        });

        if (!body?.skipSheetSync) {
          const scriptUrl = await resolveEffectiveScriptUrl(env, body?.scriptUrl);
          if (body.action === 'upsert') {
            const first = records[0];
            const { daDuyet, khongDat, ...savedRecord } = first;
            const upstream = await fetch(scriptUrl, {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                action: 'upsert_image_review',
                record: savedRecord,
                rowIndex: first.rowIndex,
                linkAnh: first.linkAnh,
                ngay: first.ngay,
                gio: first.gio || '',
                coSo: first.coSo,
                khuVuc: first.khuVuc || '',
                reviewStatus: first.reviewStatus,
                reviewer: first.nguoiKiemDuyet,
                daDuyet,
                khongDat,
                loiAi: khongDat,
              }),
              signal: AbortSignal.timeout(20_000),
            });
            const result: any = await upstream.json().catch(() => null);
            if (!upstream.ok || !(result?.success || result?.status === 'ok')) {
              throw new Error(result?.error || `Google Sheet API HTTP ${upstream.status}`);
            }
          } else {
            const updates = records.map((record: any) => ({
              linkAnh: record.linkAnh, ngay: record.ngay, gio: record.gio || '',
              coSo: record.coSo, khuVuc: record.khuVuc || '',
              daDuyet: record.daDuyet, khongDat: record.khongDat, loiAi: record.khongDat,
              reviewStatus: record.reviewStatus, reviewer: record.nguoiKiemDuyet,
            }));
            const upstream = await fetch(scriptUrl, {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ action: 'batch_update_image_reviews', updates }),
              signal: AbortSignal.timeout(20_000),
            });
            const result: any = await upstream.json().catch(() => null);
            if (!upstream.ok || !(result?.success || result?.status === 'ok')) {
              throw new Error(result?.error || `Google Sheet API HTTP ${upstream.status}`);
            }
          }
        }

        const saved = records.map(({ daDuyet, khongDat, ...record }: any) => record);
        await Promise.all(
          saved.map((rec: any) => kvPutJson(env, `image-review:${rec.ngay}/${encodeURIComponent(rec.id)}`, rec)),
        );
        return weeklyJson(body.action === 'upsert'
          ? { success: true, record: saved[0] } : { success: true, records: saved });
      } catch (error) {
        return weeklyJson({ success: false,
          error: error instanceof Error ? error.message : 'Không thể ghi kiểm duyệt ảnh.' }, 502);
      }
    }

    if (url.pathname === '/api/auto-sync-config' && request.method === 'POST') {
      try {
        const body: any = await request.json().catch(() => ({}));
        const raw = typeof body?.scriptUrl === 'string' ? body.scriptUrl.trim() : '';
        const cleanUrl = raw ? weeklyScriptUrl(raw) : '';
        await kvPutJson(env, AUTO_SYNC_SCRIPT_KV_KEY, { scriptUrl: cleanUrl, updatedAt: new Date().toISOString() });
        if (cleanUrl) {
          const currentCfg = await loadWorkerWeeklyConfig(env);
          await kvPutJson(env, WEEKLY_CONFIG_KV_KEY, {
            ...currentCfg,
            appsScriptUrl: cleanUrl,
            updatedAt: new Date().toISOString(),
          });
        }
        return weeklyJson({
          success: true,
          configured: Boolean(cleanUrl),
          message: cleanUrl ? 'Đã lưu cấu hình tự động đồng bộ.' : 'Đã xóa cấu hình',
        });
      } catch (error) {
        return weeklyJson({ success: false, error: error instanceof Error ? error.message : 'Lỗi cấu hình' }, 400);
      }
    }

    if (url.pathname === '/api/trigger-daily-sync' && request.method === 'POST') {
      try {
        const body: any = await request.json().catch(() => ({}));
        const dates = getVietnamYesterdayDates();
        const dateIso = String(body?.date || dates.iso).trim();
        const scriptUrl = await resolveEffectiveScriptUrl(env, body?.scriptUrl);
        const csvResp = await fetch(
          `https://docs.google.com/spreadsheets/d/${FACILITY_SHEET_ID}/export?format=csv&gid=0`,
          { signal: AbortSignal.timeout(15_000) },
        );
        if (!csvResp.ok) {
          throw new Error(`Không thể tải dữ liệu Sheet gốc: HTTP ${csvResp.status}`);
        }
        const csvText = await csvResp.text();
        const parsed = Papa.parse<Record<string, any>>(csvText, { header: true, skipEmptyLines: true });
        const rows = parsed.data || [];
        const getClean = (row: Record<string, any>, keys: string[]) => {
          for (const k of keys) {
            if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') return String(row[k]).trim();
          }
          for (const col of Object.keys(row)) {
            const norm = col.trim().toLowerCase();
            for (const k of keys) {
              if (norm === k.trim().toLowerCase()) return String(row[col] || '').trim();
            }
          }
          return '';
        };
        const parseScore100 = (raw: string): number | null => {
          const s = String(raw || '').trim().replace(',', '.');
          if (!s) return null;
          const slashMatch = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/.exec(s);
          if (slashMatch) {
            const num = Number(slashMatch[1]);
            const max = Number(slashMatch[2]);
            if (!Number.isFinite(num) || !Number.isFinite(max) || max <= 0) return null;
            return max <= 10 ? num * 10 : num;
          }
          const numMatch = /(\d+(?:\.\d+)?)/.exec(s);
          if (!numMatch) return null;
          const num = Number(numMatch[1]);
          if (!Number.isFinite(num)) return null;
          return num > 0 && num <= 10 ? num * 10 : num;
        };

        const matchedRecords: any[] = [];
        let totalDateRows = 0;
        for (const row of rows) {
          const rawDate = getClean(row, ['Ngày', 'NGÀY', 'Date']);
          const rowIso = normalizeDateToIso(rawDate);
          if (rowIso !== dateIso && rawDate !== dates.dmy && rawDate !== dates.dmyNoLeading) continue;
          totalDateRows += 1;

          const diemSo = getClean(row, ['Điểm số', 'Điểm', 'ĐIỂM SỐ', 'Score']);
          const linkAnh = getClean(row, ['Link ảnh', 'LINK ẢNH', 'Image']);
          const hasValidImage = Boolean(linkAnh) && !linkAnh.includes('images.unsplash.com/photo-1581578731548-c64695cc6952');
          const score100 = parseScore100(diemSo);
          if (!hasValidImage || score100 === null || score100 >= 80) continue;

          matchedRecords.push({
            ngay: rawDate || dateIso,
            gio: getClean(row, ['Giờ', 'GIỜ', 'Time']),
            nguoiKiemTra: getClean(row, ['Người kiểm tra', 'NGƯỜI KIỂM TRA', 'Inspector']),
            coSo: getClean(row, ['Cơ sở', 'CƠ SỞ', 'Facility']),
            khuVuc: getClean(row, ['Khu vực', 'KHU VỰC', 'Area']),
            trangThai: getClean(row, ['Trạng thái', 'TRẠNG THÁI', 'Status']) || 'Đạt',
            diemSo,
            chiTiet: getClean(row, ['Chi tiết', 'CHI TIẾT', 'Detail']),
            phanHoi: getClean(row, ['Phản hồi', 'PHẢN HỒI', 'Response']),
            feedbackNguoiDung: getClean(row, ['Feedback từ người dùng', 'FEEDBACK TỪ NGƯỜI DÙNG', 'Feedback']),
            linkAnh,
            daDuyet: getClean(row, ['Đã duyệt', 'ĐÃ DUYỆT', 'Approved', 'Đã Duyệt', 'Đạt']),
            khongDat: getClean(row, ['Lỗi AI', 'LỖI AI', 'Không đạt', 'KHÔNG ĐẠT', 'Rejected', 'Không Đạt']),
          });
        }

        if (totalDateRows === 0) {
          return weeklyJson({ success: false, error: `Không tìm thấy bản ghi vệ sinh nào trong ngày ${dateIso} từ Sheet gốc.` }, 400);
        }

        const upstream = await fetch(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sync_full_day_hygiene_reviews',
            date: dateIso,
            count: matchedRecords.length,
            records: matchedRecords,
            onlyLowScore: true,
            allowEmptyReplace: true,
            timestamp: new Date().toISOString(),
          }),
          signal: AbortSignal.timeout(25_000),
        });
        const syncJson: any = await upstream.json().catch(() => null);
        if (!upstream.ok || !(syncJson?.success || syncJson?.status === 'ok')) {
          return weeklyJson({ success: false, error: syncJson?.error || `Google Apps Script HTTP ${upstream.status}` }, 502);
        }

        const successMsg = matchedRecords.length > 0
          ? `Đã tự động đổ ${matchedRecords.length} ảnh điểm thấp (<80đ) ngày ${dateIso} sang Sheet Mới thành công!`
          : `Ngày ${dateIso} không có ảnh điểm thấp (<80đ); đã đồng bộ gọn Sheet Mới.`;
        const prevMeta = (await kvGetJson<any>(env, AUTO_SYNC_META_KV_KEY)) || { recentLogs: [] };
        const recentLogs = [
          { id: `log-${Date.now()}`, date: dateIso, timestamp: new Date().toISOString(), count: matchedRecords.length, status: 'success', message: successMsg },
          ...(Array.isArray(prevMeta.recentLogs) ? prevMeta.recentLogs : []),
        ].slice(0, 10);
        await kvPutJson(env, AUTO_SYNC_META_KV_KEY, { lastAutoSyncDate: dateIso, recentLogs });

        return weeklyJson({ success: true, message: successMsg, count: matchedRecords.length });
      } catch (error) {
        return weeklyJson({
          success: false,
          error: error instanceof Error ? error.message : 'Lỗi kích hoạt tự động đổ dữ liệu',
        }, 502);
      }
    }

    if (url.pathname === '/api/sync-day-to-new-sheet' && request.method === 'POST') {
      try {
        const body: any = await request.json();
        const date = String(body?.date || '').trim();
        const records: any[] = Array.isArray(body?.records) ? body.records : [];
        if (!date) {
          return weeklyJson({ success: false, error: 'Thiếu thông tin ngày hoặc danh sách bản ghi.' }, 400);
        }
        const scriptUrl = await resolveEffectiveScriptUrl(env, body?.scriptUrl);
        const upstream = await fetch(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sync_full_day_hygiene_reviews',
            date,
            count: records.length,
            records,
            onlyLowScore: Boolean(body?.onlyLowScore),
            allowEmptyReplace: Boolean(body?.allowEmptyReplace),
            timestamp: new Date().toISOString(),
          }),
          signal: AbortSignal.timeout(25_000),
        });
        const syncJson: any = await upstream.json().catch(() => null);
        if (upstream.ok && (syncJson?.success || syncJson?.status === 'ok')) {
          return weeklyJson({
            success: true,
            message: syncJson?.message || `Đã ghi nhận thành công ${records.length} dòng sang Sheet mới.`,
            syncedCount: records.length,
          });
        }
        return weeklyJson({
          success: false,
          error: syncJson?.error || `Lỗi phản hồi từ Google Apps Script (HTTP ${upstream.status})`,
        }, 502);
      } catch (error) {
        return weeklyJson({
          success: false,
          error: error instanceof Error ? error.message : 'Lỗi đồng bộ Google Sheet',
        }, 502);
      }
    }

    if (url.pathname === '/api/sync-warnings-to-sheet' && request.method === 'POST') {
      try {
        const body: any = await request.json();
        const date = String(body?.date || '').trim();
        const records: any[] = Array.isArray(body?.records) ? body.records : [];
        if (!date) {
          return weeklyJson({ success: false, error: 'Thiếu thông tin ngày hoặc danh sách cảnh báo.' }, 400);
        }
        const scriptUrl = await resolveEffectiveScriptUrl(env, body?.scriptUrl);
        const upstream = await fetch(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sync_warnings',
            sheetName: 'nhắc nhở',
            date,
            count: records.length,
            records,
            timestamp: new Date().toISOString(),
          }),
          signal: AbortSignal.timeout(25_000),
        });
        const syncJson: any = await upstream.json().catch(() => null);
        if (upstream.ok && (syncJson?.success || syncJson?.status === 'ok')) {
          return weeklyJson({
            success: true,
            message: syncJson?.message || `Đã đổ thành công ${records.length} cơ sở cảnh báo sang sheet "nhắc nhở"!`,
            syncedCount: records.length,
            totalRows: syncJson?.totalRows,
          });
        }
        return weeklyJson({
          success: false,
          error: syncJson?.error || `Lỗi phản hồi từ Google Apps Script (HTTP ${upstream.status})`,
        }, 502);
      } catch (error) {
        return weeklyJson({
          success: false,
          error: error instanceof Error ? error.message : 'Lỗi kết nối Google Sheet',
        }, 502);
      }
    }

    // API Health Check
    if (url.pathname === '/api/health') {
      return new Response(
        JSON.stringify({
          status: 'ok',
          service: 'Zalo OA Report Backend (Cloudflare Edge Worker)',
          timestamp: new Date().toISOString(),
        }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          },
        }
      );
    }

    if (url.pathname === '/api/warning-reminders-data' && request.method === 'GET') {
      try {
        const tab = (await readWeeklyTabs(WEEKLY_SHEET_ID))
          .find(item => item.name.trim().toLowerCase() === 'nhắc nhở');
        if (!tab) throw new Error('Không tìm thấy tab nhắc nhở.');
        const rows = await fetch(
          `https://docs.google.com/spreadsheets/d/${WEEKLY_SHEET_ID}/export?format=csv&gid=${tab.gid}`,
          { signal: AbortSignal.timeout(15_000) },
        );
        if (!rows.ok) throw new Error(`Google Sheet trả về HTTP ${rows.status}`);
        const csv = await rows.text();
        if (!csv || csv.includes('<!DOCTYPE html>') || csv.includes('accounts.google.com')) {
          throw new Error('Không thể đọc tab nhắc nhở.');
        }
        return weeklyJson({ success: true, data: { csv }, cached: false });
      } catch (error) {
        return weeklyJson({ success: false, error: error instanceof Error ? error.message : 'Không thể đọc tab nhắc nhở.' }, 502);
      }
    }

    if (url.pathname === '/api/proposals-sheet' && request.method === 'GET') {
      try {
        const response = await fetch(
          `https://docs.google.com/spreadsheets/d/${FACILITY_SHEET_ID}/gviz/tq?tqx=out:json&gid=169229004`,
          { signal: AbortSignal.timeout(15_000) },
        );
        if (!response.ok) throw new Error(`Google Sheet trả về HTTP ${response.status}`);
        const body = await response.text();
        const start = body.indexOf('{');
        const end = body.lastIndexOf('}');
        if (start < 0 || end < start) throw new Error('Dữ liệu đề xuất không đúng định dạng.');
        const parsed = JSON.parse(body.slice(start, end + 1));
        return weeklyJson({ success: true, table: parsed.table, cached: false });
      } catch (error) {
        return weeklyJson({ success: false, error: error instanceof Error ? error.message : 'Không thể đọc đề xuất.' }, 502);
      }
    }

    // Facility Google Sheets CSV proxy
    if (url.pathname === '/api/facility-sheet-data') {
      const allowedGids = new Set(['0', '33769956', '1163313960']);
      const gid = url.searchParams.get('gid') || '0';
      if (!allowedGids.has(gid)) {
        return weeklyJson({ success: false, error: 'Google Sheet tab không hợp lệ' }, 400);
      }
      const targetUrl = `https://docs.google.com/spreadsheets/d/${FACILITY_SHEET_ID}/export?format=csv&gid=${encodeURIComponent(gid)}`;
      try {
        const upstream = await fetch(targetUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)',
          },
          signal: AbortSignal.timeout(15_000),
        });
        const csvText = await upstream.text();
        if (!upstream.ok || !csvText || csvText.includes('<!DOCTYPE html>') || csvText.includes('accounts.google.com')) {
          return weeklyJson({
            success: false,
            error: 'Google Sheets CSV không khả dụng hoặc cần quyền truy cập',
          }, 502);
        }
        return new Response(csvText, {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'public, max-age=60',
          },
        });
      } catch (err: any) {
        return new Response(JSON.stringify({ success: false, error: err.message }), {
          status: 502,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }
    }

    // Customer Feedback Google Sheets GViz proxy
    if (url.pathname === '/api/sheet-data') {
      const encodedSheet = encodeURIComponent('Zalo đánh giá');
      const targetUrl = `https://docs.google.com/spreadsheets/d/${FEEDBACK_SHEET_ID}/gviz/tq?sheet=${encodedSheet}&tq=select%20A,B,C,D,E,F,G,H,I,J,K,L,M,N,O,P`;
      try {
        const upstream = await fetch(targetUrl);
        const text = await upstream.text();
        // Parse GViz response /*O_o*/ google.visualization.Query.setResponse(...)
        const jsonMatch = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?/);
        if (jsonMatch && jsonMatch[1]) {
          const parsed = JSON.parse(jsonMatch[1]);
          return new Response(JSON.stringify({ success: true, data: parsed }), {
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        return new Response(JSON.stringify({ success: false, error: 'Invalid GViz format' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      } catch (err: any) {
        return new Response(JSON.stringify({ success: false, error: err.message }), {
          status: 502,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }
    }

    // Teaching Quality Google Sheets proxy (gid=282336280 - full CSV export with GViz fallback)
    if (url.pathname === '/api/teaching-sheet-data') {
      const now = Date.now();
      const csvUrl = `https://docs.google.com/spreadsheets/d/${FEEDBACK_SHEET_ID}/export?format=csv&gid=282336280&t=${now}`;
      try {
        const csvResp = await fetch(csvUrl);
        if (csvResp.ok) {
          const csvText = await csvResp.text();
          if (csvText && !csvText.trim().startsWith('<') && csvText.includes('\n')) {
            return new Response(JSON.stringify({ success: true, data: { csv: csvText } }), {
              headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
            });
          }
        }
      } catch {
        // Fall through to GViz fallback
      }

      const targetUrl = `https://docs.google.com/spreadsheets/d/${FEEDBACK_SHEET_ID}/gviz/tq?gid=282336280&t=${now}`;
      try {
        const upstream = await fetch(targetUrl);
        const text = await upstream.text();
        const jsonMatch = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?/);
        if (jsonMatch && jsonMatch[1]) {
          const parsed = JSON.parse(jsonMatch[1]);
          return new Response(JSON.stringify({ success: true, data: { table: parsed.table } }), {
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        return new Response(JSON.stringify({ success: false, error: 'Invalid GViz format' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      } catch (err: any) {
        return new Response(JSON.stringify({ success: false, error: err.message }), {
          status: 502,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }
    }

    // Incident Resolution Google Sheets GViz proxy (gid=206722729)
    if (url.pathname === '/api/incident-data') {
      const targetUrl = `https://docs.google.com/spreadsheets/d/${FEEDBACK_SHEET_ID}/gviz/tq?gid=206722729`;
      try {
        const upstream = await fetch(targetUrl);
        const text = await upstream.text();
        const jsonMatch = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?/);
        if (jsonMatch && jsonMatch[1]) {
          const parsed = JSON.parse(jsonMatch[1]);
          return new Response(JSON.stringify({ success: true, data: parsed }), {
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        return new Response(JSON.stringify({ success: false, error: 'Invalid GViz format' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      } catch (err: any) {
        return new Response(JSON.stringify({ success: false, error: err.message }), {
          status: 502,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }
    }

    // Warning Audits API (KV-backed persistence + CSV export for Google Sheets IMPORTDATA)
    if (url.pathname === '/api/warning-audits') {
      if (request.method === 'GET') {
        const date = url.searchParams.get('date')?.trim() || '';
        const format = url.searchParams.get('format')?.trim() || '';
        try {
          const prefix = date ? `warning-audit:${date}/` : 'warning-audit:';
          const records = await kvListByPrefix<any>(env, prefix);
          records.sort(
            (a, b) =>
              String(b.ngay || '').localeCompare(String(a.ngay || '')) ||
              String(a.coSo || '').localeCompare(String(b.coSo || ''), 'vi'),
          );

          if (format === 'csv') {
            const escapeCsv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
            const headers = [
              'Ngày', 'Cơ sở', 'Số lượt cảnh báo', 'Lý do cảnh báo', 'Đã nhắc nhở',
              'Lỗi app', 'Trạng thái nhận định', 'Thời gian phát hiện', 'Thời gian xử lý',
              'Người xử lý', 'Email thực hiện', 'Cập nhật trên hệ thống',
            ];
            const rows = records.map((r) => [
              r.ngay, r.coSo, r.soLuotCanhBao, r.lyDoCanhBao,
              r.daNhacNho ? 'Có' : 'Không', r.loiApp ? 'Có' : 'Không',
              r.trangThai, r.thoiGianPhatHien, r.thoiGianTich,
              r.nguoiXuLy, r.emailThucHien, r.updatedAt,
            ]);
            const csvContent = '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');
            return new Response(csvContent, {
              headers: {
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': 'inline; filename="nhat-ky-canh-bao.csv"',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'no-store',
              },
            });
          }

          if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return weeklyJson({ success: false, error: 'Ngày tra cứu không hợp lệ.' }, 400);
          }
          return weeklyJson({ success: true, date, records, count: records.length });
        } catch (error) {
          return weeklyJson({
            success: false,
            error: error instanceof Error ? error.message : 'Không thể đọc dữ liệu cảnh báo.',
          }, 502);
        }
      }

      if (request.method === 'POST') {
        try {
          const payload: any = await request.json().catch(() => ({}));
          const action = payload?.action;

          if (action === 'upsert') {
            const rec = payload.record;
            if (!rec?.coSo || !rec?.ngay || !/^\d{4}-\d{2}-\d{2}$/.test(rec.ngay)) {
              return weeklyJson({ success: false, error: 'Dữ liệu ghi nhận không hợp lệ.' }, 400);
            }
            const facility = String(rec.coSo).trim().slice(0, 160);
            const storageKey = `warning-audit:${rec.ngay}/${encodeURIComponent(facility.normalize('NFC'))}`;
            const prev = await kvGetJson(env, storageKey);
            const saved = buildWarningRecord({ ...rec, coSo: facility }, prev, rec.loaiTrangThai);
            await kvPutJson(env, storageKey, saved);
            return weeklyJson({ success: true, record: saved });
          }

          if (action === 'sync_list') {
            const date = String(payload.date || '');
            const inputRecords: any[] = Array.isArray(payload.records) ? payload.records.slice(0, 50) : [];
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
              return weeklyJson({ success: false, error: 'Ngày không hợp lệ.' }, 400);
            }
            const savedList: any[] = [];
            for (const item of inputRecords) {
              if (!item?.coSo) continue;
              const facility = String(item.coSo).trim().slice(0, 160);
              const storageKey = `warning-audit:${date}/${encodeURIComponent(facility.normalize('NFC'))}`;
              const prev = await kvGetJson<any>(env, storageKey);
              const preservedStatus = prev?.loaiTrangThai || 'chua_xu_ly';
              const saved = buildWarningRecord({ ...item, coSo: facility, ngay: date }, prev, preservedStatus);
              await kvPutJson(env, storageKey, saved);
              savedList.push(saved);
            }
            return weeklyJson({ success: true, date, records: savedList, count: savedList.length });
          }

          if (action === 'reset_date' || action === 'clear_date') {
            const date = String(payload.date || '');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
              return weeklyJson({ success: false, error: 'Ngày không hợp lệ.' }, 400);
            }
            const existing = await kvListByPrefix<any>(env, `warning-audit:${date}/`);
            const resetList: any[] = [];
            for (const val of existing) {
              const reset = buildWarningRecord(val, val, 'chua_xu_ly');
              const storageKey = `warning-audit:${date}/${encodeURIComponent(String(val.coSo || '').normalize('NFC'))}`;
              await kvPutJson(env, storageKey, reset);
              resetList.push(reset);
            }
            return weeklyJson({ success: true, date, cleared: resetList.length, records: resetList });
          }

          return weeklyJson({ success: false, error: 'Thao tác không hợp lệ.' }, 400);
        } catch (error) {
          return weeklyJson({
            success: false,
            error: error instanceof Error ? error.message : 'Lỗi máy chủ',
          }, 500);
        }
      }
      return weeklyJson({ success: false }, 405);
    }

    // Auto Sync Status API
    if (url.pathname === '/api/auto-sync-status') {
      const dates = getVietnamYesterdayDates();
      const effectiveUrl = await resolveEffectiveScriptUrl(env).catch(() => '');
      const meta = (await kvGetJson<any>(env, AUTO_SYNC_META_KV_KEY)) || {};
      return weeklyJson({
        success: true,
        enabled: Boolean(effectiveUrl),
        configuredUrl: effectiveUrl ? effectiveUrl.slice(0, 35) + '...' : '',
        hasFullUrl: Boolean(effectiveUrl),
        targetYesterdayDate: dates.iso,
        lastAutoSyncDate: meta.lastAutoSyncDate || '',
        recentLogs: Array.isArray(meta.recentLogs) ? meta.recentLogs.slice(0, 10) : [],
        scheduleInfo: 'Tự động kiểm tra và đổ dữ liệu lúc 01:00 AM mỗi ngày (Giờ Việt Nam)',
      });
    }

    if (url.pathname === '/api/ai-insights' && request.method === 'POST') {
      if (!env.GEMINI_API_KEY) {
        return weeklyJson({
          success: false,
          error: 'Tính năng AI Insights cần cấu hình biến môi trường GEMINI_API_KEY.',
        }, 503);
      }
      try {
        const body: any = await request.json();
        const metricsData = body?.metricsData ?? body?.summaryData ?? {};
        const mode = body?.mode;
        const question = typeof body?.question === 'string' ? body.question.trim() : '';
        const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';

        let systemInstruction = `Bạn là Trưởng ban Giám sát & Quản lý Chất lượng Giáo dục hàng đầu tại Hệ thống Đào tạo Cờ Vua & Mỹ Thuật Sài Gòn.
Nhiệm vụ của bạn là phân tích các chỉ số đánh giá chất lượng giảng dạy từ camera / dự giờ, tỷ lệ tuân thủ 6 tiêu chí (Đồng phục/Tác phong, 15 phút đầu giờ, Quản lý lớp học, Giao ca, Thiết bị điện tử, Kết ca), phân tích cơ cấu lỗi vi phạm theo cơ sở, môn học và bậc giáo viên.
Đưa ra nhận xét sâu sắc, phát hiện các điểm nghẽn nghiêm trọng, nguyên nhân gốc rễ (Root Cause) và khuyến nghị các giải pháp hành động PDCA (Plan - Do - Check - Act) thiết thực, chi tiết bằng tiếng Việt chuẩn mực, chuyên nghiệp.
Trình bày rõ ràng với số liệu minh chứng, định dạng Markdown đẹp mắt, phân mục rành mạch.`;

        if (mode === 'customer_feedback') {
          systemInstruction = `Bạn là Chuyên gia Quản lý Trải nghiệm Khách hàng & Chất lượng Dịch vụ (CSAT/NPS) tại Hệ thống Đào tạo Cờ Vua & Mỹ Thuật.
Nhiệm vụ của bạn là phân tích dữ liệu phản hồi, đánh giá sao của phụ huynh học sinh qua kênh Zalo, phân tích điểm mạnh và điểm cần cải thiện của từng cơ sở và bộ môn, đề xuất các giải pháp nâng cao sự hài lòng của phụ huynh.`;
        }

        const userMessage = question
          ? `Dựa trên dữ liệu giám sát sau đây:\n${JSON.stringify(metricsData, null, 2)}\n\nHãy trả lời câu hỏi của Quản lý Chất lượng:\n"${question}"`
          : `Dựa trên dữ liệu tổng hợp sau đây:\n${JSON.stringify(metricsData, null, 2)}\n\n${prompt || 'Hãy phân tích tổng quan chất lượng giảng dạy, chỉ ra 3 điểm sáng, 3 điểm vi phạm phổ biến cần khắc phục ngay, và kế hoạch đào tạo/hành động khắc phục trong 14 ngày tới.'}`;

        const geminiResp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: [{ parts: [{ text: userMessage }] }],
              generationConfig: { temperature: 0.6 },
            }),
            signal: AbortSignal.timeout(25_000),
          },
        );
        const geminiJson: any = await geminiResp.json().catch(() => null);
        const analysis = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (!geminiResp.ok || !analysis) {
          throw new Error(geminiJson?.error?.message || 'Không nhận được phản hồi từ Gemini API.');
        }
        return weeklyJson({ success: true, analysis, timestamp: new Date().toISOString() });
      } catch (error) {
        return weeklyJson({
          success: false,
          error: error instanceof Error ? error.message : 'Lỗi gọi Gemini API.',
        }, 502);
      }
    }

    // Classroom Report bundled sheets proxy (serve static JSON if present instead of SPA HTML)
    if (url.pathname === '/api/all-sheets' && request.method === 'GET') {
      const assetReq = new Request(new URL('/data/all_sheets.json', url.origin), {
        method: 'GET',
        headers: request.headers,
      });
      const assetResp = await env.ASSETS.fetch(assetReq);
      const ct = assetResp.headers.get('content-type') || '';
      if (assetResp.ok && ct.includes('application/json')) {
        return new Response(assetResp.body, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }
      return weeklyJson({ error: 'File not found' }, 404);
    }

    // Classroom Report Live Sheet CSV Proxy (Cloudflare Edge Worker)
    if (url.pathname === '/api/live-sheet') {
      const gid = url.searchParams.get('gid') || '';
      const spreadsheetId = url.searchParams.get('spreadsheetId') || '1wmBYcZCjOCWWvcv2mxeATVxphawbpkUaPIRICj3XgsE';
      if (!gid) {
        return new Response(JSON.stringify({ error: 'Missing gid parameter' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }
      try {
        const targetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}&t=${Date.now()}`;
        const upstream = await fetch(targetUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
          },
        });
        const csvText = await upstream.text();
        return new Response(csvText, {
          status: upstream.status,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'public, max-age=60',
          },
        });
      } catch (err: any) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 502,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }
    }

    // Static Assets fallback for SPA
    return env.ASSETS.fetch(request);
  },
};
