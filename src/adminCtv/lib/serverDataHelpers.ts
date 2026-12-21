import {
  applyActualRemindedCounts,
  fetchHandlingSheetRecordsFromApi,
} from './googleSheetsSync';
import type {
  EvaluationRecord,
  EvaluationsResponse,
  HandlingSheetRecord,
  HandlingSheetResponse,
} from '../types/evaluation';

export const ADMIN_CTV_EVALUATIONS_SPREADSHEET_ID =
  '1If65m8-kv10fLlu9DSgvDJCJEpPBdGrieZ7tJ9aXgmo';
export const ADMIN_CTV_EVALUATIONS_GID = '1275740707';
export const ADMIN_CTV_SOURCE_URL = `https://docs.google.com/spreadsheets/d/${ADMIN_CTV_EVALUATIONS_SPREADSHEET_ID}/edit?gid=${ADMIN_CTV_EVALUATIONS_GID}#gid=${ADMIN_CTV_EVALUATIONS_GID}`;
const CSV_EXPORT_URL = `https://docs.google.com/spreadsheets/d/${ADMIN_CTV_EVALUATIONS_SPREADSHEET_ID}/export?format=csv&gid=${ADMIN_CTV_EVALUATIONS_GID}`;
const HTMLVIEW_SHEET_URL = `https://docs.google.com/spreadsheets/d/${ADMIN_CTV_EVALUATIONS_SPREADSHEET_ID}/htmlview/sheet?gid=${ADMIN_CTV_EVALUATIONS_GID}`;

export const ADMIN_CTV_HANDLING_SPREADSHEET_ID =
  '1d3-yjyGzFUiEDs7IlQXPIxDC1yLT0gi0d-2ualpXcOE';
export const ADMIN_CTV_HANDLING_SHEET_GID = '0';
export const ADMIN_CTV_HANDLING_TABS = [
  { name: 'ADMIN', gid: '0' },
  { name: 'CTV', gid: '953980759' },
] as const;
export const ADMIN_CTV_HANDLING_SOURCE_URL = `https://docs.google.com/spreadsheets/d/${ADMIN_CTV_HANDLING_SPREADSHEET_ID}/edit?gid=${ADMIN_CTV_HANDLING_SHEET_GID}#gid=${ADMIN_CTV_HANDLING_SHEET_GID}`;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        value += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        value += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(value);
      value = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(value);
      rows.push(row);
      row = [];
      value = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(value);
      rows.push(row);
      row = [];
      value = '';
    } else {
      value += ch;
    }
  }

  if (value.length > 0 || row.length > 0) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

function parseDmyDate(dateStr: string): { isoDate: string; monthYear: string } {
  const cleaned = dateStr.trim();
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cleaned);
  if (!match) {
    return { isoDate: '', monthYear: '' };
  }
  const day = match[1].padStart(2, '0');
  const month = match[2].padStart(2, '0');
  const year = match[3];
  return {
    isoDate: `${year}-${month}-${day}`,
    monthYear: `${month}/${year}`,
  };
}

function sortMonthsDesc(months: string[]): string[] {
  return [...months].sort((a, b) => {
    const [ma, ya] = a.split('/').map(Number);
    const [mb, yb] = b.split('/').map(Number);
    if (!ya || !yb) return b.localeCompare(a);
    if (yb !== ya) return yb - ya;
    return mb - ma;
  });
}

function normalizeHeader(header: string): string {
  return header.replace(/\s+/g, ' ').trim().toLowerCase();
}

function unwrapGoogleRedirectUrl(rawHref: string): string {
  const decoded = rawHref.replace(/&amp;/g, '&').trim();
  if (!decoded) return '';
  try {
    const parsed = new URL(decoded);
    if (
      (parsed.hostname === 'www.google.com' || parsed.hostname === 'google.com') &&
      parsed.pathname === '/url'
    ) {
      const target = parsed.searchParams.get('q') || parsed.searchParams.get('url');
      if (target && (target.startsWith('http://') || target.startsWith('https://'))) {
        return target;
      }
    }
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return decoded;
    }
  } catch {
    // Ignore relative or invalid URLs
  }
  return '';
}

function extractColumnEvidenceLinksFromHtml(
  html: string,
  evidenceColIndex: number
): Map<number, string> {
  const map = new Map<number, string>();
  if (!html) return map;

  const trRegex = /<tr\b[^>]*><th\b[^>]*><div[^>]*>(\d+)<\/div><\/th>([\s\S]*?)<\/tr>/g;
  let trMatch: RegExpExecArray | null;

  while ((trMatch = trRegex.exec(html)) !== null) {
    const rowNum = Number(trMatch[1]);
    if (!Number.isFinite(rowNum) || rowNum < 2) continue;

    const rowBody = trMatch[2];
    if (!rowBody.includes('href=')) continue;

    let colIdx = 0;
    for (const tdMatch of rowBody.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/g)) {
      const attrs = tdMatch[1] ?? '';
      const colspanMatch = /\bcolspan=["']?(\d+)/i.exec(attrs);
      const span = colspanMatch ? Math.max(1, Number(colspanMatch[1])) : 1;

      if (evidenceColIndex >= colIdx && evidenceColIndex < colIdx + span) {
        const cellHtml = tdMatch[2] ?? '';
        if (cellHtml.includes('href=')) {
          const urls: string[] = [];
          const seen = new Set<string>();
          for (const hrefMatch of cellHtml.matchAll(/\bhref="([^"]+)"/g)) {
            const url = unwrapGoogleRedirectUrl(hrefMatch[1]);
            if (url && !seen.has(url)) {
              seen.add(url);
              urls.push(url);
            }
          }
          if (urls.length > 0) {
            map.set(rowNum, urls.join('\n'));
          }
        }
        break;
      }
      colIdx += span;
    }
  }

  return map;
}

export async function fetchAdminCtvEvaluations(): Promise<EvaluationsResponse> {
  const cacheBust = Date.now();
  const csvHeaders = {
    'User-Agent': 'Admin-Evaluation-Report/1.0',
    'Cache-Control': 'no-cache, no-store, max-age=0',
    Pragma: 'no-cache',
  };

  const [csvResult, htmlResult] = await Promise.allSettled([
    fetch(`${CSV_EXPORT_URL}&_t=${cacheBust}`, { headers: csvHeaders }),
    fetch(`${HTMLVIEW_SHEET_URL}&_t=${cacheBust}`, {
      headers: csvHeaders,
      signal: AbortSignal.timeout(10000),
    }),
  ]);

  if (csvResult.status !== 'fulfilled') {
    throw new Error('Không thể kết nối đến dữ liệu Google Sheet.');
  }

  const response = csvResult.value;
  if (!response.ok) {
    throw new Error(`Không thể đọc dữ liệu Google Sheet (HTTP ${response.status})`);
  }

  const csvText = await response.text();
  const htmlText =
    htmlResult.status === 'fulfilled' && htmlResult.value.ok
      ? await htmlResult.value.text()
      : '';

  if (csvText.trim().startsWith('<!DOCTYPE html') || csvText.trim().startsWith('<html')) {
    throw new Error('Google Sheet chưa được chia sẻ công khai để đọc dữ liệu CSV.');
  }

  const rows = parseCsv(csvText);
  if (rows.length < 2) {
    return {
      records: [],
      meta: {
        spreadsheetId: ADMIN_CTV_EVALUATIONS_SPREADSHEET_ID,
        gid: ADMIN_CTV_EVALUATIONS_GID,
        sheetTitle: 'Đánh giá admin',
        sourceUrl: ADMIN_CTV_SOURCE_URL,
        fetchedAt: new Date().toISOString(),
        totalRecords: 0,
        months: [],
        campuses: [],
      },
    };
  }

  const headerIndexMap = new Map<string, number>();
  rows[0].forEach((header, idx) => {
    headerIndexMap.set(normalizeHeader(header), idx);
  });

  const getCol = (row: string[], headerName: string, fallbackIndex: number): string => {
    const idx = headerIndexMap.get(normalizeHeader(headerName));
    const resolvedIdx = idx !== undefined ? idx : fallbackIndex;
    return (row[resolvedIdx] ?? '').trim();
  };

  const evidenceColIdx = headerIndexMap.get(normalizeHeader('Link ảnh vi phạm')) ?? 21;
  const htmlEvidenceMap = extractColumnEvidenceLinksFromHtml(htmlText, evidenceColIdx);

  const records: EvaluationRecord[] = [];
  const monthSet = new Set<string>();
  const campusSet = new Set<string>();

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const campus = getCol(row, 'Cơ sở đánh giá', 2);
    const evaluationDate = getCol(row, 'Ngày đánh giá', 5);
    const rawMonth = getCol(row, 'Tháng', 20);
    const evaluator = getCol(row, 'Người thực hiện đánh giá', 1);
    const result = getCol(row, 'Kết quả', 15);

    if (!campus && !evaluationDate && !evaluator && !result) {
      continue;
    }
    if (rawMonth === '12/1899' && !campus && !evaluationDate) {
      continue;
    }

    const { isoDate, monthYear } = parseDmyDate(evaluationDate);
    const month = rawMonth && rawMonth !== '12/1899' ? rawMonth : monthYear;
    if (month) monthSet.add(month);
    if (campus) campusSet.add(campus);

    const isViolation = result.toLowerCase() === 'vi phạm';
    const severeRaw = getCol(row, 'Tình huống nghiêm trọng', 22).toUpperCase();
    const rawEvidenceCsv = getCol(row, 'Link ảnh vi phạm', 21);
    const htmlEvidenceUrl = htmlEvidenceMap.get(i + 1) ?? '';
    const isCsvHttpUrl =
      rawEvidenceCsv.startsWith('http://') || rawEvidenceCsv.startsWith('https://');
    const resolvedEvidenceUrl = htmlEvidenceUrl || rawEvidenceCsv;
    const resolvedEvidenceLabel =
      htmlEvidenceUrl && rawEvidenceCsv && !isCsvHttpUrl ? rawEvidenceCsv : undefined;

    records.push({
      id: i + 1,
      dayOfWeek: getCol(row, 'Thứ', 0),
      evaluator,
      campus,
      cameraOrClass: getCol(row, 'Lớp/ tên Camera', 3),
      adminName: getCol(row, 'Họ và tên ADMIN', 4),
      evaluationDate,
      isoDate,
      adminLevel: getCol(row, 'Bậc Admin', 6),
      startTime: getCol(row, 'Thời gian bắt đầu', 7),
      endTime: getCol(row, 'Thời gian kết thúc', 8),
      shifts: getCol(row, 'Số ca', 9),
      uniform: getCol(row, 'Đồng phục', 10),
      punctuality: getCol(row, 'Thời gian/Duy trì', 11),
      conduct: getCol(row, 'Tác Phong (đúng quy định)', 12),
      safetyOrder: getCol(row, 'An toàn/Trật tự', 13),
      phoneLaptopUsage: getCol(row, 'Sử dụng điện thoại/laptop', 14),
      result,
      isViolation,
      violationError: getCol(row, 'Lỗi vi phạm', 16),
      violationCategory: getCol(row, 'Phân loại lỗi vi phạm', 17),
      status: getCol(row, 'Trạng thái', 18),
      processedDate: getCol(row, 'Ngày xử lý', 19),
      month,
      evidenceUrl: resolvedEvidenceUrl,
      evidenceLabel: resolvedEvidenceLabel,
      isSevere: severeRaw === 'TRUE' || severeRaw === 'CÓ',
      detailError: getCol(row, 'Lỗi chi tiết', 23),
    });
  }

  return {
    records,
    meta: {
      spreadsheetId: ADMIN_CTV_EVALUATIONS_SPREADSHEET_ID,
      gid: ADMIN_CTV_EVALUATIONS_GID,
      sheetTitle: 'Đánh giá admin',
      sourceUrl: ADMIN_CTV_SOURCE_URL,
      fetchedAt: new Date().toISOString(),
      totalRecords: records.length,
      months: sortMonthsDesc(Array.from(monthSet)),
      campuses: Array.from(campusSet).sort((a, b) => a.localeCompare(b, 'vi')),
    },
  };
}

function extractCampusFromEvidenceText(raw: string): string {
  if (!raw.trim()) return '';
  const campuses: string[] = [];
  const seen = new Set<string>();

  for (const line of raw.split(/[\n\r]+/)) {
    const cleanedLine = line
      .trim()
      .replace(/^\d+\.\s*/, '')
      .replace(/\s*:\s*(?:https?:\/\/\S+.*|chưa có link)\s*$/i, '');
    if (!cleanedLine) continue;

    const parts = cleanedLine
      .split(/\s+-\s+|\s*[·|]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);

    for (const part of parts) {
      if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(part)) continue;
      if (part === '--/--/----') continue;
      if (part.startsWith('http://') || part.startsWith('https://')) continue;
      if (part.toLowerCase() === 'chưa có link') continue;
      if (!seen.has(part)) {
        seen.add(part);
        campuses.push(part);
      }
      break;
    }
  }
  return campuses.join(', ');
}

async function fetchSingleHandlingTabCsv(
  tabName: string,
  gid: string
): Promise<string[][]> {
  const exportUrl = `https://docs.google.com/spreadsheets/d/${ADMIN_CTV_HANDLING_SPREADSHEET_ID}/export?format=csv&gid=${gid}&_t=${Date.now()}`;
  const gvizUrl = `https://docs.google.com/spreadsheets/d/${ADMIN_CTV_HANDLING_SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(
    tabName
  )}&_t=${Date.now()}`;

  const fetchNoCache = (url: string) =>
    fetch(url, {
      headers: {
        'User-Agent': 'Admin-Evaluation-Report/1.0',
        'Cache-Control': 'no-cache, no-store, max-age=0',
        Pragma: 'no-cache',
      },
    });

  let response = await fetchNoCache(exportUrl);
  let csvText = response.ok ? await response.text() : '';
  const isHtmlOrEmpty =
    !response.ok ||
    !csvText.trim() ||
    csvText.trim().startsWith('<!DOCTYPE html') ||
    csvText.trim().startsWith('<html');

  if (isHtmlOrEmpty) {
    response = await fetchNoCache(gvizUrl);
    csvText = response.ok ? await response.text() : '';
  }

  if (!response.ok) {
    throw new Error(`Không thể đọc sheet "${tabName}" (HTTP ${response.status})`);
  }
  if (csvText.trim().startsWith('<!DOCTYPE html') || csvText.trim().startsWith('<html')) {
    throw new Error(`Sheet "${tabName}" chưa được chia sẻ quyền xem CSV công khai.`);
  }
  return parseCsv(csvText);
}

function parseHandlingTabRows(
  rows: string[][],
  sheetName: string,
  startId: number
): {
  records: HandlingSheetRecord[];
  hasUpdatedAtColumn: boolean;
  hasQlclColumn: boolean;
} {
  if (rows.length < 2) {
    return { records: [], hasUpdatedAtColumn: false, hasQlclColumn: false };
  }

  const headerIndexMap = new Map<string, number>();
  rows[0].forEach((header, idx) => {
    headerIndexMap.set(normalizeHeader(header), idx);
  });

  const hasUpdatedAtColumn = headerIndexMap.has('thời gian cập nhật');
  const hasQlclColumn = headerIndexMap.has('qlcl xác nhận');

  const getCol = (row: string[], headerNames: string[], fallbackIndex: number): string => {
    for (const headerName of headerNames) {
      const idx = headerIndexMap.get(normalizeHeader(headerName));
      if (idx !== undefined) {
        return (row[idx] ?? '').trim();
      }
    }
    return fallbackIndex >= 0 ? (row[fallbackIndex] ?? '').trim() : '';
  };

  const records: HandlingSheetRecord[] = [];
  let nextId = startId;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const adminName = getCol(row, ['Họ và tên'], 4);
    const dateRange = getCol(row, ['Thời gian (Từ ngày - Đến ngày)'], 0);
    const week = getCol(row, ['Tuần'], 2);
    const evidenceUrl = getCol(row, ['Link minh chứng'], 7);
    const explicitCampus = getCol(row, ['Cơ sở'], -1);
    const campus = explicitCampus || extractCampusFromEvidenceText(evidenceUrl) || 'Chưa rõ cơ sở';

    if (!adminName && !dateRange && !week && !evidenceUrl) {
      continue;
    }

    const cutoffDate = getCol(row, ['Ngày chốt dữ liệu'], 3);
    const { isoDate: cutoffIsoDate } = parseDmyDate(cutoffDate);
    const remindedRaw = Number(getCol(row, ['Số lần đã nhắc nhở'], 6).replace(',', '.'));
    const leaderRaw = getCol(row, ['Trưởng nhóm xử lý', 'Trưởng nhóm đã duyệt'], 8).toUpperCase();
    const qlclRaw = hasQlclColumn
      ? getCol(row, ['QLCL xác nhận'], -1).toUpperCase()
      : '';
    const rawStatus = getCol(row, ['Trạng thái xử lý'], 11);
    const leaderApproved =
      leaderRaw === 'TRUE' ||
      leaderRaw === '1' ||
      leaderRaw === 'CÓ' ||
      rawStatus.toLowerCase() === 'đã xử lý';
    const qlclConfirmed = qlclRaw === 'TRUE' || qlclRaw === '1' || qlclRaw === 'CÓ';
    const processingStatus =
      rawStatus || (leaderApproved ? 'Đã xử lý' : 'Chưa xử lý');

    records.push({
      id: nextId++,
      sheetName,
      rowNumber: i + 1,
      dateRange,
      month: getCol(row, ['Tháng'], 1),
      week,
      cutoffDate,
      cutoffIsoDate,
      campus,
      adminName,
      adminLevel: getCol(row, ['Bậc admin'], 5),
      remindedCount: Number.isFinite(remindedRaw) ? remindedRaw : 0,
      violationDetails: getCol(row, ['Chi tiết vi phạm'], -1) || evidenceUrl,
      evidenceUrl,
      leaderApproved,
      handlingAction: getCol(row, ['Phương án xử lý'], 9),
      notes: getCol(row, ['Ghi chú'], 10),
      updatedAt: hasUpdatedAtColumn ? getCol(row, ['Thời gian cập nhật'], -1) : '',
      updatedBy: getCol(row, ['Người cập nhật'], -1),
      qlclConfirmed,
      processingStatus,
      syncHistory: getCol(row, ['Lịch sử đồng bộ'], 12),
    });
  }

  return { records, hasUpdatedAtColumn, hasQlclColumn };
}

export async function fetchAdminCtvHandlingSheetData(
  saToken?: string | null
): Promise<HandlingSheetResponse> {
  if (saToken) {
    try {
      return await fetchHandlingSheetRecordsFromApi(saToken);
    } catch {
      // Fall back to public CSV export
    }
  }

  const results = await Promise.allSettled(
    ADMIN_CTV_HANDLING_TABS.map(async (tab) => ({
      tabName: tab.name,
      rows: await fetchSingleHandlingTabCsv(tab.name, tab.gid),
    }))
  );

  const succeededTabs: { tabName: string; rows: string[][] }[] = [];
  for (const res of results) {
    if (res.status === 'fulfilled') {
      succeededTabs.push(res.value);
    }
  }

  if (succeededTabs.length === 0) {
    const firstError = results.find((r) => r.status === 'rejected');
    throw firstError && firstError.status === 'rejected' && firstError.reason instanceof Error
      ? firstError.reason
      : new Error('Không thể đọc dữ liệu từ sheet ADMIN và CTV.');
  }

  const allRecords: HandlingSheetRecord[] = [];
  let hasUpdatedAtColumn = false;
  let hasQlclColumn = false;

  for (const value of succeededTabs) {
    const parsed = parseHandlingTabRows(value.rows, value.tabName, allRecords.length + 1);
    allRecords.push(...parsed.records);
    if (parsed.hasUpdatedAtColumn) hasUpdatedAtColumn = true;
    if (parsed.hasQlclColumn) hasQlclColumn = true;
  }

  const enrichedRecords = applyActualRemindedCounts(allRecords);

  return {
    records: enrichedRecords,
    meta: {
      spreadsheetId: ADMIN_CTV_HANDLING_SPREADSHEET_ID,
      gid: ADMIN_CTV_HANDLING_SHEET_GID,
      sheetTitle: 'ADMIN & CTV',
      sourceUrl: ADMIN_CTV_HANDLING_SOURCE_URL,
      fetchedAt: new Date().toISOString(),
      totalRecords: enrichedRecords.length,
      hasUpdatedAtColumn,
      hasQlclColumn,
    },
  };
}

export async function postToAppsScriptWebhook<T>(
  webhookUrl: string,
  payload: unknown
): Promise<T> {
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });

  const rawText = await response.text();
  let parsed: (T & { ok?: boolean; error?: string }) | null = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    // Non-JSON response
  }

  if (!response.ok || !parsed || parsed.ok === false) {
    const errMsg =
      parsed?.error ||
      (rawText.includes('<!DOCTYPE html') || rawText.includes('<html')
        ? 'Google Apps Script chưa được cấp quyền truy cập công khai ("Anyone") hoặc link Web App chưa đúng.'
        : `Google Apps Script trả về lỗi HTTP ${response.status}.`);
    throw new Error(errMsg);
  }
  return parsed;
}

export interface ResolvedEvidenceItem {
  fileId: string;
  title: string;
  viewUrl: string;
  thumbUrl: string;
  fullUrl: string;
}

const evidenceFolderCache = new Map<
  string,
  { expiresAt: number; items: ResolvedEvidenceItem[] }
>();
const EVIDENCE_CACHE_TTL_MS = 10 * 60 * 1000;

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export async function resolveDriveFolderEntries(
  folderId: string,
  depth = 0,
  forceRefresh = false
): Promise<ResolvedEvidenceItem[]> {
  const now = Date.now();
  const cached = !forceRefresh ? evidenceFolderCache.get(folderId) : undefined;
  if (cached && cached.expiresAt > now) {
    return cached.items;
  }

  const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(
    folderId
  )}#grid`;
  const response = await fetch(embedUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    return [];
  }

  const html = await response.text();
  const chunks = html.split('<div class="flip-entry" ').slice(1);
  const items: ResolvedEvidenceItem[] = [];
  const subfolderIds: string[] = [];

  for (const chunk of chunks) {
    const idMatch = /id="entry-([a-zA-Z0-9_-]{10,120})"/.exec(chunk);
    if (!idMatch) continue;
    const entryId = idMatch[1];

    const hrefMatch = /href="([^"]+)"/.exec(chunk);
    const rawHref = hrefMatch ? decodeBasicHtmlEntities(hrefMatch[1]) : '';
    const titleMatch = /<div class="flip-entry-title">([\s\S]*?)<\/div>/.exec(chunk);
    const title = titleMatch ? decodeBasicHtmlEntities(titleMatch[1]) : 'Ảnh minh chứng';

    if (rawHref.includes('/folders/')) {
      if (depth === 0) subfolderIds.push(entryId);
      continue;
    }

    const viewUrl =
      rawHref && rawHref.startsWith('https://drive.google.com/')
        ? rawHref
        : `https://drive.google.com/file/d/${entryId}/view`;

    items.push({
      fileId: entryId,
      title: title || 'Ảnh minh chứng',
      viewUrl,
      thumbUrl: `/api/evidence/image?id=${encodeURIComponent(entryId)}&w=400`,
      fullUrl: `/api/evidence/image?id=${encodeURIComponent(entryId)}&w=1600`,
    });
  }

  if (items.length === 0 && depth === 0 && subfolderIds.length > 0) {
    const nested = await Promise.all(
      subfolderIds.slice(0, 3).map((subId) => resolveDriveFolderEntries(subId, 1))
    );
    for (const subItems of nested) {
      items.push(...subItems);
    }
  }

  const bounded = items.slice(0, 12);
  evidenceFolderCache.set(folderId, {
    expiresAt: now + EVIDENCE_CACHE_TTL_MS,
    items: bounded,
  });
  return bounded;
}
