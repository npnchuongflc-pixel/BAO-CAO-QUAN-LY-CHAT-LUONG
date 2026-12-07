import {
  TeachingAuditItem,
  TeachingFilterState,
  TeachingQualitySummary,
  CriteriaBreakdown,
  ViolationCategoryStat,
  FacilityTeachingRank,
  TeacherTeachingRank,
  MonthlyTeachingTrend,
  TeachingViolationResolutionRecord,
} from '../types';
import { parseDate, parseString } from './sheetService';
import { getCurrentMonthKey } from '../utils/dateUtils';
import Papa from 'papaparse';

export const TEACHING_SPREADSHEET_ID = '1If65m8-kv10fLlu9DSgvDJCJEpPBdGrieZ7tJ9aXgmo';
export const TEACHING_SHEET_GID = '282336280';
export const TEACHING_SOURCE_URL = `https://docs.google.com/spreadsheets/d/${TEACHING_SPREADSHEET_ID}/edit?gid=${TEACHING_SHEET_GID}#gid=${TEACHING_SHEET_GID}`;

const WEEKDAY_MAP: Array<{ code: string; label: string; order: number }> = [
  { code: 'CN', label: 'Chủ nhật', order: 6 },
  { code: 'T2', label: 'Thứ 2', order: 0 },
  { code: 'T3', label: 'Thứ 3', order: 1 },
  { code: 'T4', label: 'Thứ 4', order: 2 },
  { code: 'T5', label: 'Thứ 5', order: 3 },
  { code: 'T6', label: 'Thứ 6', order: 4 },
  { code: 'T7', label: 'Thứ 7', order: 5 },
];

export function getVietnameseWeekday(date: Date | null): { code: string; label: string; order: number } {
  if (!date || isNaN(date.getTime())) {
    return { code: 'T2', label: 'Chưa rõ', order: 7 };
  }
  return WEEKDAY_MAP[date.getDay()] || { code: 'T2', label: 'Chưa rõ', order: 7 };
}

export function getWeekOfMonthFromDate(date: Date | null): 1 | 2 | 3 | 4 {
  if (!date || isNaN(date.getTime())) return 1;
  const day = date.getDate();
  if (day <= 8) return 1;
  if (day <= 15) return 2;
  if (day <= 22) return 3;
  return 4;
}

const CANONICAL_FACILITY_SUFFIXES: Record<string, string> = {
  'an phú': 'An Phú',
  'bình tân': 'Bình Tân',
  'dream home': 'Dream Home',
  'gia hòa': 'Gia Hòa',
  'gigamall': 'Gigamall',
  'gò vấp': 'Gò Vấp',
  'hà đô': 'Hà Đô',
  'moonlight': 'Moonlight',
  'nguyễn duy trinh': 'Nguyễn Duy Trinh',
  'phổ quang': 'Phổ Quang',
  'phú nhuận': 'Phú Nhuận',
  'quận 12': 'Quận 12',
  'quận 6': 'Quận 6',
  'richmond': 'RichMond',
  'richstar': 'RichStar',
  'tân bình': 'Tân Bình',
  'tân phú': 'Tân Phú',
  'thạnh mỹ lợi': 'Thạnh Mỹ Lợi',
  'vinhomes': 'Vinhomes',
};

// Clean and unify facility name (e.g. "Cơ sở Phổ Quang" & "Lớp vẽ Phổ Quang" -> "Cơ sở Phổ Quang")
export function cleanFacilityName(raw: string): string {
  if (!raw) return 'Chưa xác định';
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return 'Chưa xác định';

  const prefixMatch = collapsed.match(/^(?:cơ\s*sở|lớp\s*vẽ)\s+(.+)$/i);
  if (prefixMatch) {
    const core = prefixMatch[1].trim();
    const canonical = CANONICAL_FACILITY_SUFFIXES[core.toLocaleLowerCase('vi-VN')];
    return `Cơ sở ${canonical || core}`;
  }

  return collapsed;
}

// Clean and normalize month format (e.g. "01/2026", "12/2026")
export function cleanMonthStr(raw: string, date: Date | null): string {
  if (raw) {
    const trimmed = raw.trim();
    if (/^\d{1,2}[/-]\d{4}$/.test(trimmed)) {
      const parts = trimmed.split(/[/-]/);
      const m = parts[0].padStart(2, '0');
      let y = parseInt(parts[1], 10);
      if (y === 202 || y === 2020 || (y < 2020 && y > 100)) y = 2026;
      return `${m}/${y}`;
    }
    if (/^\d{1,2}-\d{2}$/.test(trimmed)) {
      const parts = trimmed.split('-');
      const m = parts[0].padStart(2, '0');
      return `${m}/20${parts[1]}`;
    }
    if (/^\d{1,2}\/0202$/.test(trimmed)) {
      const parts = trimmed.split('/');
      const m = parts[0].padStart(2, '0');
      return `${m}/2026`;
    }
  }
  if (date && !isNaN(date.getTime())) {
    const m = String(date.getMonth() + 1).padStart(2, '0');
    let y = date.getFullYear();
    if (y === 202 || y < 1000) y = 2026;
    return `${m}/${y}`;
  }
  return 'Chưa rõ';
}

function parseOptionalInt(cell: any): number | null {
  const raw = cell?.v !== undefined ? cell.v : cell?.f !== undefined ? cell.f : cell;
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : null;
  }
  const str = String(raw).replace(/[^\d.-]/g, '').trim();
  if (!str) return null;
  const n = Number(str);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function formatTimeCell(cell: any): string {
  if (!cell) return '';
  if (cell.f && String(cell.f).trim()) {
    return String(cell.f).trim();
  }
  const v = cell.v !== undefined ? cell.v : cell;
  if (typeof v === 'string') {
    const gvizMatch = v.match(/Date\(\d+,\d+,\d+,(\d+),(\d+)/);
    if (gvizMatch) {
      return `${gvizMatch[1].padStart(2, '0')}:${gvizMatch[2].padStart(2, '0')}`;
    }
    return v.trim();
  }
  return '';
}

function inferSubject(subjectRaw: string, facilityRaw: string, cameraRaw: string): 'Cờ' | 'Vẽ' | 'Khác' {
  const s = (subjectRaw || '').trim().toLowerCase();
  const fac = (facilityRaw || '').trim().toLowerCase();
  const cam = (cameraRaw || '').trim().toLowerCase();
  if (s && s !== '#ref!') {
    if (s.includes('vẽ') || s.includes('mỹ thuật')) return 'Vẽ';
    if (s.includes('cờ')) return 'Cờ';
  }
  if (fac.includes('vẽ') || fac.includes('mỹ thuật') || /_v\d*/i.test(cam) || cam.includes('vẽ')) {
    return 'Vẽ';
  }
  if (fac.includes('cờ') || fac.startsWith('cơ sở') || /_c\d*/i.test(cam) || /\bc\d+\b/i.test(cam)) {
    return 'Cờ';
  }
  return 'Cờ';
}

function normalizeTeacherRank(raw: string): string {
  const s = (raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return 'Chưa phân bậc';
  if (s === 'Bậc 4') return 'Bậc 04';
  if (s === 'Bậc 3.5') return 'Bậc 3,5';
  return s;
}

export function buildTeachingRecordKey(fields: {
  dateStr: string;
  teacherName: string;
  facility: string;
  startTime: string;
  cameraOrClass: string;
  violationName: string;
  rowOffset?: number;
}): string {
  const norm = (s: string) =>
    (s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  const base = [
    norm(fields.dateStr),
    norm(fields.facility),
    norm(fields.teacherName),
    norm(fields.startTime),
    norm(fields.cameraOrClass),
    norm(fields.violationName),
  ]
    .filter(Boolean)
    .join('|');
  return base || `row_${fields.rowOffset ?? 0}`;
}

export function parseTeachingTableRows(table: any): TeachingAuditItem[] {
  const rows = table?.rows ?? [];
  const items: TeachingAuditItem[] = [];
  const keySeenCounts = new Map<string, number>();

  rows.forEach((row: any, idx: number) => {
    const c = row.c || [];

    // 25-column live schema (A=0 .. Y=24):
    // A(0): Người thực hiện đánh giá
    // B(1): Cơ sở đánh giá
    // C(2): SL HV
    // D(3): Số lượng HV thực tế
    // E(4): TÊN CAMERA
    // F(5): Họ và tên GV
    // G(6): Ngày đánh giá
    // H(7): Bậc GV
    // I(8): Thời gian bắt đầu
    // J(9): Thời gian kết thúc
    // K(10): Số ca
    // L(11): Đồng phục/ Tác Phong
    // M(12): 15p đầu giờ
    // N(13): Quản lớp - đảm bảo trật tự lớp học
    // O(14): Giao ca
    // P(15): Sử dụng điện thoại/laptop
    // Q(16): Kết ca
    // R(17): Kết quả
    // S(18): Lỗi vi phạm
    // T(19): Phân loại lỗi vi phạm
    // U(20): Tháng
    // V(21): Link ảnh vi phạm
    // W(22): Tình huống nghiêm trọng
    // X(23): Môn học
    // Y(24): Ghi chú

    const evaluator = parseString(c[0]?.v ?? c[0]?.f ?? c[0]).trim();
    const facilityRaw = parseString(c[1]?.v ?? c[1]?.f ?? c[1]).trim();
    const plannedStudents = parseOptionalInt(c[2]);
    const actualStudents = parseOptionalInt(c[3]);
    const cameraOrClass = parseString(c[4]?.v ?? c[4]?.f ?? c[4]).trim();
    const teacherName = parseString(c[5]?.v ?? c[5]?.f ?? c[5]).trim();
    const dateVal = parseDate(c[6]?.v ?? c[6]?.f);
    const dateStr =
      parseString(c[6]?.f) ||
      (dateVal
        ? `${String(dateVal.getDate()).padStart(2, '0')}/${String(dateVal.getMonth() + 1).padStart(2, '0')}/${dateVal.getFullYear()}`
        : '');

    if (!teacherName && !facilityRaw && !dateVal) return;

    const teacherRank = normalizeTeacherRank(parseString(c[7]?.v ?? c[7]?.f ?? c[7]));
    const startTime = formatTimeCell(c[8]);
    const endTime = formatTimeCell(c[9]);

    const shiftRawVal = c[10]?.v !== undefined ? c[10]?.v : c[10]?.f;
    const strShift = String(shiftRawVal ?? '').trim();
    const parsedShift =
      typeof shiftRawVal === 'number'
        ? shiftRawVal
        : strShift
          ? parseFloat(strShift.replace(',', '.'))
          : NaN;
    const shiftCount = !isNaN(parsedShift) && parsedShift > 0 ? parsedShift : 0;

    // 6 pedagogical criteria columns: L=11, M=12, N=13, O=14, P=15, Q=16
    const uniform = parseString(c[11]?.v ?? c[11]?.f ?? c[11]).trim() || 'Tốt';
    const first15m = parseString(c[12]?.v ?? c[12]?.f ?? c[12]).trim() || 'Tốt';
    const classMgmt = parseString(c[13]?.v ?? c[13]?.f ?? c[13]).trim() || 'Tốt';
    const handover = parseString(c[14]?.v ?? c[14]?.f ?? c[14]).trim() || 'Tốt';
    const deviceUsage = parseString(c[15]?.v ?? c[15]?.f ?? c[15]).trim() || 'Tốt';
    const endShift = parseString(c[16]?.v ?? c[16]?.f ?? c[16]).trim() || 'Tốt';

    // Col R(17): Kết quả | Col S(18): Lỗi vi phạm | Col T(19): Phân loại lỗi vi phạm
    const resultRaw = parseString(c[17]?.v ?? c[17]?.f ?? c[17]).trim();
    const violationName = parseString(c[18]?.v ?? c[18]?.f ?? c[18]).trim();
    const rawCat = parseString(c[19]?.v ?? c[19]?.f ?? c[19]).trim();
    const violationCategory = rawCat === '`' || rawCat.toLowerCase() === 'không vi phạm' ? '' : rawCat;

    const hasCriteriaViolation = [uniform, first15m, classMgmt, handover, deviceUsage, endShift].some((val) => {
      const lower = val.toLowerCase();
      return (
        lower.includes('yếu') ||
        lower.includes('vi phạm') ||
        lower.includes('chưa đạt') ||
        lower.includes('không đạt')
      );
    });

    const isViolation =
      resultRaw.toLowerCase().includes('vi phạm') ||
      hasCriteriaViolation ||
      (violationName.length > 0 &&
        !['không', 'không có', 'tốt', 'đạt'].includes(violationName.toLowerCase())) ||
      (violationCategory.length > 0 &&
        !['không', 'không vi phạm', 'tốt'].includes(violationCategory.toLowerCase()));

    const result: 'Tốt' | 'Vi phạm' = isViolation ? 'Vi phạm' : 'Tốt';
    const effectiveViolationCategory =
      violationCategory || (result === 'Vi phạm' ? violationName || 'Khác' : '');

    // Col U(20): Tháng (tự suy từ Ngày đánh giá nếu trống)
    const monthRaw = parseString(c[20]?.v ?? c[20]?.f);
    const month = cleanMonthStr(monthRaw, dateVal);

    // Col V(21): Link ảnh vi phạm
    const evidenceImage = parseString(c[21]?.v ?? c[21]?.f ?? c[21]).trim();

    // Col W(22): Tình huống nghiêm trọng
    const severeRaw = parseString(c[22]?.v ?? c[22]?.f ?? c[22]).trim().toLowerCase();
    const isSevere =
      c[22]?.v === true ||
      severeRaw === 'true' ||
      severeRaw === 'có' ||
      severeRaw === '1' ||
      severeRaw.includes('nghiêm trọng');

    // Col X(23): Môn học
    const subjectRaw = parseString(c[23]?.v ?? c[23]?.f ?? c[23]).trim();
    const subject = inferSubject(subjectRaw, facilityRaw, cameraOrClass);

    // Col Y(24): Ghi chú
    const evaluatorNote = parseString(c[24]?.v ?? c[24]?.f ?? c[24]).trim();

    const facility = cleanFacilityName(facilityRaw);
    const weekday = getVietnameseWeekday(dateVal);

    const baseKey = buildTeachingRecordKey({
      dateStr,
      teacherName,
      facility,
      startTime,
      cameraOrClass,
      violationName: violationName || effectiveViolationCategory,
      rowOffset: idx,
    });
    const dupCount = (keySeenCounts.get(baseKey) || 0) + 1;
    keySeenCounts.set(baseKey, dupCount);
    const recordKey = dupCount > 1 ? `${baseKey}#${dupCount}` : baseKey;

    items.push({
      id: `audit-${idx + 1}`,
      recordKey,
      dayOfWeek: weekday.label,
      evaluator,
      facility,
      plannedStudents,
      actualStudents,
      cameraOrClass,
      teacherName,
      date: dateVal,
      dateStr,
      teacherRank,
      startTime,
      endTime,
      shiftCount,
      uniform,
      first15m,
      classMgmt,
      handover,
      deviceUsage,
      endShift,
      result,
      violationName,
      violationCategory: effectiveViolationCategory,
      status: result === 'Vi phạm' ? 'Chưa xử lý' : 'Không vi phạm',
      resolutionDate: null,
      resolutionDateStr: '',
      month,
      resolutionDuration: '',
      evidenceImage,
      isSevere,
      subject,
      evaluatorNote,
      detailedViolation: violationName || evaluatorNote,
      emailSent: '',
    });
  });

  return items;
}

/**
 * Parse the complete CSV export of the source sheet.
 */
export function parseTeachingCsvRows(csvText: string): TeachingAuditItem[] {
  if (!csvText || typeof csvText !== 'string') return [];
  const parsed = Papa.parse<string[]>(csvText, {
    skipEmptyLines: 'greedy',
  });

  const csvRows = (parsed.data || []).filter((row) =>
    row.some((cell) => String(cell ?? '').trim().length > 0)
  );

  if (csvRows.length === 0) return [];

  const headerIndex = csvRows.findIndex((row) => {
    const normalized = row.join(' ').toLocaleLowerCase('vi-VN');
    return (
      (normalized.includes('gv') || normalized.includes('giáo viên') || normalized.includes('người thực hiện')) &&
      (normalized.includes('cơ sở') || normalized.includes('đánh giá') || normalized.includes('camera'))
    );
  });
  const dataRows = headerIndex >= 0 ? csvRows.slice(headerIndex + 1) : csvRows.slice(1);

  const table = {
    rows: dataRows.map((row) => ({
      c: row.map((value) => ({ v: value, f: value })),
    })),
  };

  return parseTeachingTableRows(table);
}

/**
 * Merge persisted violation resolution records into parsed TeachingAuditItems
 */
export function applyViolationResolutions(
  items: TeachingAuditItem[],
  resolutionsByKey: Map<string, TeachingViolationResolutionRecord>
): TeachingAuditItem[] {
  if (!resolutionsByKey || resolutionsByKey.size === 0) return items;
  return items.map((item) => {
    if (item.result !== 'Vi phạm') return item;
    const rec = resolutionsByKey.get(item.recordKey);
    if (!rec) return item;
    const resolvedDate = rec.resolvedAt ? parseDate(rec.resolvedAt.split(' ')[0]) : null;
    return {
      ...item,
      status: rec.status || 'Chưa xử lý',
      resolutionDate: resolvedDate,
      resolutionDateStr: rec.resolvedAt || '',
      emailSent: rec.handlingMethod || '',
    };
  });
}

function fetchTeachingDataViaGviz(): Promise<TeachingAuditItem[]> {
  return new Promise((resolve, reject) => {
    const callbackName = `__teaching_cb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const script = document.createElement('script');
    let timeoutId: number;

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      if (script.parentNode) script.parentNode.removeChild(script);
      delete (window as any)[callbackName];
    };

    const resolveProxyData = (res: any) => {
      if (res.success && typeof res.data?.csv === 'string') {
        const items = parseTeachingCsvRows(res.data.csv);
        if (items.length > 0) {
          resolve(items);
          return;
        }
      }
      if (res.success && res.data?.table) {
        resolve(parseTeachingTableRows(res.data.table));
        return;
      }
      reject(new Error(res.error || 'Không thể tải dữ liệu qua backend proxy'));
    };

    (window as any)[callbackName] = (res: any) => {
      cleanup();
      try {
        if (!res || !res.table) {
          throw new Error('Dữ liệu Google Sheets không đúng định dạng');
        }
        resolve(parseTeachingTableRows(res.table));
      } catch (err) {
        reject(err);
      }
    };

    const handleTeachingProxyFallback = () => {
      fetch('/api/teaching-sheet-data?force=true', { cache: 'no-store' })
        .then(async (r) => {
          const t = await r.text().catch(() => '');
          return t ? JSON.parse(t) : null;
        })
        .then(resolveProxyData)
        .catch((err) => reject(err));
    };

    script.onerror = () => {
      cleanup();
      handleTeachingProxyFallback();
    };

    timeoutId = window.setTimeout(() => {
      cleanup();
      handleTeachingProxyFallback();
    }, 15000);

    script.src = `https://docs.google.com/spreadsheets/d/${TEACHING_SPREADSHEET_ID}/gviz/tq?gid=${TEACHING_SHEET_GID}&tqx=out:json;responseHandler:${callbackName}&t=${Date.now()}`;
    document.head.appendChild(script);
  });
}

export async function fetchTeachingData(): Promise<TeachingAuditItem[]> {
  try {
    const response = await fetch(`/api/teaching-sheet-data?force=true&t=${Date.now()}`, {
      cache: 'no-store',
    });

    if (response.ok) {
      const text = await response.text().catch(() => '');
      if (text) {
        try {
          const result = JSON.parse(text);
          if (result?.success && typeof result?.data?.csv === 'string') {
            const items = parseTeachingCsvRows(result.data.csv);
            if (items.length > 0) return items;
          }
          if (result?.success && result?.data?.table) {
            return parseTeachingTableRows(result.data.table);
          }
        } catch {
          // Ignore parse error
        }
      }
    }
  } catch {
    // Expected on static environments without proxy
  }

  // Fallback to GViz directly
  return fetchTeachingDataViaGviz();
}

// Filter dataset based on current filter state
export function filterTeachingData(
  items: TeachingAuditItem[],
  filters: TeachingFilterState,
  currentMonthKey = getCurrentMonthKey()
): TeachingAuditItem[] {
  return items.filter((item) => {
    if (filters.selectedDate) {
      if (!item.date || isNaN(item.date.getTime())) return false;
      const [ty, tm, td] = filters.selectedDate.split('-').map(Number);
      if (
        item.date.getFullYear() !== ty ||
        item.date.getMonth() + 1 !== tm ||
        item.date.getDate() !== td
      ) {
        return false;
      }
    } else if (filters.startDate || filters.endDate) {
      if (!item.date || isNaN(item.date.getTime())) return false;
      const itemYmd =
        item.date.getFullYear() * 10000 +
        (item.date.getMonth() + 1) * 100 +
        item.date.getDate();
      if (filters.startDate) {
        const [sy, sm, sd] = filters.startDate.split('-').map(Number);
        const startYmd = sy * 10000 + sm * 100 + sd;
        if (itemYmd < startYmd) return false;
      }
      if (filters.endDate) {
        const [ey, em, ed] = filters.endDate.split('-').map(Number);
        const endYmd = ey * 10000 + em * 100 + ed;
        if (itemYmd > endYmd) return false;
      }
    } else {
      if (filters.month === 'current') {
        if (item.month !== currentMonthKey && item.month !== 'current') {
          return false;
        }
      } else if (filters.month && filters.month !== 'all') {
        if (item.month !== filters.month) {
          return false;
        }
      }

      if (filters.week && filters.week !== 'all') {
        if (String(getWeekOfMonthFromDate(item.date)) !== filters.week) {
          return false;
        }
      }
    }

    if (filters.subject !== 'all' && item.subject !== filters.subject) return false;
    if (filters.facility !== 'all' && item.facility !== filters.facility) return false;
    if (filters.teacherRank !== 'all' && item.teacherRank !== filters.teacherRank) return false;
    if (filters.result !== 'all' && item.result !== filters.result) return false;
    if (filters.status !== 'all' && item.status !== filters.status) return false;
    if (filters.evaluator !== 'all' && item.evaluator !== filters.evaluator) return false;
    if (filters.onlySevere && !item.isSevere) return false;
    if (filters.onlyViolations && item.result !== 'Vi phạm') return false;

    if (filters.searchTeacher.trim()) {
      const q = filters.searchTeacher.toLowerCase();
      if (!item.teacherName.toLowerCase().includes(q)) return false;
    }

    if (filters.searchFacility.trim()) {
      const q = filters.searchFacility.toLowerCase();
      if (!item.facility.toLowerCase().includes(q)) return false;
    }

    return true;
  });
}

// Compute comprehensive quality metrics and summaries
export function computeTeachingQualitySummary(items: TeachingAuditItem[]): TeachingQualitySummary {
  const totalAudits = items.length;
  let totalShifts = 0;
  let goodAudits = 0;
  let goodShifts = 0;
  let violationAudits = 0;
  let violationShifts = 0;
  let severeCount = 0;
  let handledCount = 0;
  let inProgressCount = 0;
  let pendingCount = 0;
  let unwarnedCount = 0;
  let remindedCount = 0;

  let plannedStudentsTotal = 0;
  let actualStudentsTotal = 0;
  let plannedCount = 0;
  let actualCount = 0;
  let attendancePairedCount = 0;
  let attendancePairedPlannedTotal = 0;
  let attendancePairedActualTotal = 0;

  const teacherMap = new Map<
    string,
    {
      teacherName: string;
      teacherRank: string;
      subject: string;
      totalAudits: number;
      totalShifts: number;
      goodShifts: number;
      violationShifts: number;
      violationAudits: number;
      severeCount: number;
      handledCount: number;
      pendingCount: number;
      lastViolationDate: string;
      facilities: Set<string>;
      violationCategories: Map<string, number>;
    }
  >();

  const facilityMap = new Map<
    string,
    {
      facility: string;
      totalAudits: number;
      totalShifts: number;
      goodShifts: number;
      violationShifts: number;
      violationAudits: number;
      severeCount: number;
      handledCount: number;
      pendingCount: number;
      teachers: Set<string>;
      violatingTeachers: Set<string>;
      plannedStudentsTotal: number;
      actualStudentsTotal: number;
      violationCategories: Map<string, number>;
    }
  >();

  const monthMap = new Map<
    string,
    {
      month: string;
      audits: number;
      shifts: number;
      good: number;
      violations: number;
      severe: number;
    }
  >();

  const violationCatMap = new Map<
    string,
    {
      category: string;
      count: number;
      severeCount: number;
      chess: number;
      art: number;
    }
  >();

  const evaluatorMap = new Map<
    string,
    { evaluator: string; audits: number; shifts: number; violations: number; severeCount: number }
  >();

  const weekdayMap = new Map<
    string,
    { code: string; label: string; order: number; audits: number; violations: number }
  >();
  WEEKDAY_MAP.forEach((w) => {
    weekdayMap.set(w.code, { ...w, audits: 0, violations: 0 });
  });

  const rankMap = new Map<string, { rank: string; audits: number; violations: number }>();

  const criteriaStats = {
    uniform: {
      key: 'uniform',
      name: 'Đồng phục & Tác phong',
      iconName: 'Shirt',
      total: 0,
      good: 0,
      medium: 0,
      weak: 0,
      bad: 0,
      desc: 'Đúng trang phục, bảng tên, tác phong sư phạm chuẩn mực',
      issues: new Map<string, number>(),
    },
    first15m: {
      key: 'first15m',
      name: '15 Phút đầu giờ',
      iconName: 'Clock',
      total: 0,
      good: 0,
      medium: 0,
      weak: 0,
      bad: 0,
      desc: 'Có mặt đúng giờ, setup phòng học, chuẩn bị giáo trình',
      issues: new Map<string, number>(),
    },
    classMgmt: {
      key: 'classMgmt',
      name: 'Quản lớp & Bao quát',
      iconName: 'Users',
      total: 0,
      good: 0,
      medium: 0,
      weak: 0,
      bad: 0,
      desc: 'Giữ trật tự lớp, di chuyển bao quát học sinh, tương tác tích cực',
      issues: new Map<string, number>(),
    },
    handover: {
      key: 'handover',
      name: 'Giao ca & An toàn',
      iconName: 'ArrowLeftRight',
      total: 0,
      good: 0,
      medium: 0,
      weak: 0,
      bad: 0,
      desc: 'Kiểm soát trật tự khi học viên ra vào ca, đảm bảo an toàn trẻ',
      issues: new Map<string, number>(),
    },
    deviceUsage: {
      key: 'deviceUsage',
      name: 'Quy chế Thiết bị',
      iconName: 'Smartphone',
      total: 0,
      good: 0,
      medium: 0,
      weak: 0,
      bad: 0,
      desc: 'Không sử dụng điện thoại, laptop làm việc riêng trong ca dạy',
      issues: new Map<string, number>(),
    },
    endShift: {
      key: 'endShift',
      name: 'Kết ca & Vệ sinh',
      iconName: 'CheckCircle',
      total: 0,
      good: 0,
      medium: 0,
      weak: 0,
      bad: 0,
      desc: 'Dọn dẹp phòng học, bàn cờ, họa cụ, rời lớp đúng giờ quy định',
      issues: new Map<string, number>(),
    },
  };

  const subjectStats = {
    chess: { audits: 0, shifts: 0, good: 0, violations: 0 },
    art: { audits: 0, shifts: 0, good: 0, violations: 0 },
  };

  const dayMap = new Map<
    string,
    {
      dayKey: string;
      dayLabel: string;
      dayNum: number;
      good: number;
      handled: number;
      pending: number;
      nullCount: number;
      total: number;
    }
  >();

  const monthSubjectViolMap = new Map<string, { month: string; chess: number; art: number; total: number }>();

  items.forEach((item) => {
    const shifts =
      typeof item.shiftCount === 'number' && !isNaN(item.shiftCount) && item.shiftCount > 0
        ? item.shiftCount
        : 0;
    totalShifts += shifts;

    if (item.plannedStudents != null && item.plannedStudents > 0) {
      plannedStudentsTotal += item.plannedStudents;
      plannedCount++;
    }
    if (item.actualStudents != null && item.actualStudents >= 0) {
      actualStudentsTotal += item.actualStudents;
      actualCount++;
    }
    if (
      item.plannedStudents != null &&
      item.plannedStudents > 0 &&
      item.actualStudents != null &&
      item.actualStudents >= 0
    ) {
      attendancePairedCount++;
      attendancePairedPlannedTotal += item.plannedStudents;
      attendancePairedActualTotal += item.actualStudents;
    }

    if (item.result === 'Vi phạm') {
      const hasMethod = Boolean(item.emailSent && item.emailSent.trim());
      if (hasMethod || item.status === 'Đã xử lý') remindedCount++;
      else unwarnedCount++;
    }

    if (item.date && !isNaN(item.date.getTime())) {
      const d = item.date;
      const dayNum = d.getDate();
      const monthNum = d.getMonth() + 1;
      const dayKey = `${d.getFullYear()}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const dayLabel = `${dayNum} thg ${monthNum}`;

      if (!dayMap.has(dayKey)) {
        dayMap.set(dayKey, {
          dayKey,
          dayLabel,
          dayNum,
          good: 0,
          handled: 0,
          pending: 0,
          nullCount: 0,
          total: 0,
        });
      }
      const dayData = dayMap.get(dayKey)!;
      dayData.total++;
      if (item.result === 'Tốt') {
        dayData.good++;
      } else if (item.status === 'Đã xử lý') {
        dayData.handled++;
      } else if (item.status === 'Đang xử lý') {
        dayData.nullCount++;
      } else {
        dayData.pending++;
      }

      const wd = getVietnameseWeekday(d);
      const wdBucket = weekdayMap.get(wd.code);
      if (wdBucket) {
        wdBucket.audits += 1;
        if (item.result === 'Vi phạm') wdBucket.violations += 1;
      }
    }

    const rKey = item.teacherRank || 'Chưa phân bậc';
    if (!rankMap.has(rKey)) {
      rankMap.set(rKey, { rank: rKey, audits: 0, violations: 0 });
    }
    const rBucket = rankMap.get(rKey)!;
    rBucket.audits += 1;
    if (item.result === 'Vi phạm') rBucket.violations += 1;

    if (item.evaluator) {
      if (!evaluatorMap.has(item.evaluator)) {
        evaluatorMap.set(item.evaluator, {
          evaluator: item.evaluator,
          audits: 0,
          shifts: 0,
          violations: 0,
          severeCount: 0,
        });
      }
      const ev = evaluatorMap.get(item.evaluator)!;
      ev.audits += 1;
      ev.shifts += shifts;
      if (item.result === 'Vi phạm') ev.violations += 1;
      if (item.isSevere) ev.severeCount += 1;
    }

    if (item.result === 'Vi phạm') {
      violationAudits++;
      violationShifts += shifts;

      const m = item.month || 'Chưa rõ';
      if (!monthSubjectViolMap.has(m)) {
        monthSubjectViolMap.set(m, { month: m, chess: 0, art: 0, total: 0 });
      }
      const mv = monthSubjectViolMap.get(m)!;
      if (item.subject === 'Cờ') mv.chess += 1;
      else mv.art += 1;
      mv.total += 1;

      const statusNormalized = (item.status || '').trim().toLowerCase();
      if (statusNormalized === 'đã xử lý') handledCount++;
      else if (statusNormalized === 'đang xử lý') inProgressCount++;
      else pendingCount++;
    } else {
      goodAudits++;
      goodShifts += shifts;
    }

    if (item.isSevere) severeCount++;

    if (item.subject === 'Cờ') {
      subjectStats.chess.audits++;
      subjectStats.chess.shifts += shifts;
      if (item.result === 'Vi phạm') subjectStats.chess.violations += 1;
      else subjectStats.chess.good += 1;
    } else {
      subjectStats.art.audits++;
      subjectStats.art.shifts += shifts;
      if (item.result === 'Vi phạm') subjectStats.art.violations += 1;
      else subjectStats.art.good += 1;
    }

    const m = item.month || 'Chưa rõ';
    if (!monthMap.has(m)) {
      monthMap.set(m, { month: m, audits: 0, shifts: 0, good: 0, violations: 0, severe: 0 });
    }
    const mData = monthMap.get(m)!;
    mData.audits++;
    mData.shifts += shifts;
    if (item.result === 'Vi phạm') mData.violations += 1;
    else mData.good += 1;
    if (item.isSevere) mData.severe++;

    const fac = item.facility || 'Chưa xác định';
    if (!facilityMap.has(fac)) {
      facilityMap.set(fac, {
        facility: fac,
        totalAudits: 0,
        totalShifts: 0,
        goodShifts: 0,
        violationShifts: 0,
        violationAudits: 0,
        severeCount: 0,
        handledCount: 0,
        pendingCount: 0,
        teachers: new Set(),
        violatingTeachers: new Set(),
        plannedStudentsTotal: 0,
        actualStudentsTotal: 0,
        violationCategories: new Map(),
      });
    }
    const fData = facilityMap.get(fac)!;
    fData.totalAudits++;
    fData.totalShifts += shifts;
    if (item.teacherName) fData.teachers.add(item.teacherName);
    if (item.plannedStudents != null && item.plannedStudents > 0) {
      fData.plannedStudentsTotal += item.plannedStudents;
    }
    if (item.actualStudents != null && item.actualStudents >= 0) {
      fData.actualStudentsTotal += item.actualStudents;
    }
    if (item.result === 'Vi phạm') {
      fData.violationShifts += shifts;
      fData.violationAudits += 1;
      if (item.teacherName) fData.violatingTeachers.add(item.teacherName);
      if (item.status === 'Đã xử lý') fData.handledCount++;
      else fData.pendingCount++;
      const cat = item.violationCategory || item.violationName || 'Khác';
      fData.violationCategories.set(cat, (fData.violationCategories.get(cat) || 0) + 1);
    } else {
      fData.goodShifts += shifts;
    }
    if (item.isSevere) fData.severeCount++;

    const tName = item.teacherName || 'Chưa rõ';
    if (!teacherMap.has(tName)) {
      teacherMap.set(tName, {
        teacherName: tName,
        teacherRank: item.teacherRank,
        subject: item.subject,
        totalAudits: 0,
        totalShifts: 0,
        goodShifts: 0,
        violationShifts: 0,
        violationAudits: 0,
        severeCount: 0,
        handledCount: 0,
        pendingCount: 0,
        lastViolationDate: '',
        facilities: new Set(),
        violationCategories: new Map(),
      });
    }
    const tData = teacherMap.get(tName)!;
    tData.totalAudits++;
    tData.totalShifts += shifts;
    tData.facilities.add(fac);
    if (item.result === 'Vi phạm') {
      tData.violationShifts += shifts;
      tData.violationAudits += 1;
      if (item.status === 'Đã xử lý') tData.handledCount++;
      else tData.pendingCount++;
      if (item.dateStr) tData.lastViolationDate = item.dateStr;
      const cat = item.violationCategory || item.violationName;
      if (cat) tData.violationCategories.set(cat, (tData.violationCategories.get(cat) || 0) + 1);
    } else {
      tData.goodShifts += shifts;
    }
    if (item.isSevere) tData.severeCount++;

    const checkCriteria = (
      val: string,
      criteriaObj: typeof criteriaStats.uniform,
      detail: string
    ) => {
      criteriaObj.total += 1;
      const lower = (val || '').trim().toLowerCase();
      if (!lower || lower.includes('tốt') || lower === 'đạt') {
        criteriaObj.good += 1;
      } else if (lower.includes('trung bình')) {
        criteriaObj.medium += 1;
        criteriaObj.bad += 1;
        const issueName = detail || 'Trung bình';
        criteriaObj.issues.set(issueName, (criteriaObj.issues.get(issueName) || 0) + 1);
      } else {
        criteriaObj.weak += 1;
        criteriaObj.bad += 1;
        const issueName = detail || val;
        if (issueName) {
          criteriaObj.issues.set(issueName, (criteriaObj.issues.get(issueName) || 0) + 1);
        }
      }
    };

    const issueText = item.violationName || item.evaluatorNote || '';
    checkCriteria(item.uniform, criteriaStats.uniform, issueText);
    checkCriteria(item.first15m, criteriaStats.first15m, issueText);
    checkCriteria(item.classMgmt, criteriaStats.classMgmt, issueText);
    checkCriteria(item.handover, criteriaStats.handover, issueText);
    checkCriteria(item.deviceUsage, criteriaStats.deviceUsage, issueText);
    checkCriteria(item.endShift, criteriaStats.endShift, issueText);

    if (item.result === 'Vi phạm' || item.violationCategory) {
      const cat = item.violationCategory || item.violationName || 'Khác';
      if (!violationCatMap.has(cat)) {
        violationCatMap.set(cat, { category: cat, count: 0, severeCount: 0, chess: 0, art: 0 });
      }
      const catData = violationCatMap.get(cat)!;
      catData.count += 1;
      if (item.isSevere) catData.severeCount++;
      if (item.subject === 'Cờ') catData.chess += 1;
      else catData.art += 1;
    }
  });

  const complianceRate = totalAudits > 0 ? (goodAudits / totalAudits) * 100 : 100;
  const violationRate = totalAudits > 0 ? (violationAudits / totalAudits) * 100 : 0;
  const handledRate = violationAudits > 0 ? (handledCount / violationAudits) * 100 : 100;

  const attendanceRate =
    attendancePairedPlannedTotal > 0
      ? Number(((attendancePairedActualTotal / attendancePairedPlannedTotal) * 100).toFixed(1))
      : null;
  const avgPlannedPerShift =
    plannedCount > 0 ? Number((plannedStudentsTotal / plannedCount).toFixed(1)) : null;
  const avgActualPerShift =
    actualCount > 0 ? Number((actualStudentsTotal / actualCount).toFixed(1)) : null;

  const criteria: CriteriaBreakdown[] = Object.values(criteriaStats).map((c) => {
    const rate = c.total > 0 ? (c.good / c.total) * 100 : 100;
    const topIssues = Array.from(c.issues.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([label, count]) => ({ label, count }));

    return {
      name: c.name,
      key: c.key,
      iconName: c.iconName,
      totalAudits: c.total,
      goodCount: c.good,
      mediumCount: c.medium,
      weakCount: c.weak,
      violationCount: c.bad,
      complianceRate: Number(rate.toFixed(1)),
      description: c.desc,
      topIssues,
    };
  });

  const topViolations: ViolationCategoryStat[] = Array.from(violationCatMap.values())
    .map((v) => ({
      category: v.category,
      count: v.count,
      percentage: violationAudits > 0 ? Number(((v.count / violationAudits) * 100).toFixed(1)) : 0,
      severeCount: v.severeCount,
      subjectBreakdown: { chess: v.chess, art: v.art },
    }))
    .sort((a, b) => b.count - a.count);

  const facilityRanks: FacilityTeachingRank[] = Array.from(facilityMap.values())
    .map((f) => {
      const compRate =
        f.totalAudits > 0 ? ((f.totalAudits - f.violationAudits) / f.totalAudits) * 100 : 100;
      const violRate = f.totalAudits > 0 ? (f.violationAudits / f.totalAudits) * 100 : 0;
      let status: 'Tốt' | 'Cần cải thiện' | 'Cảnh báo' = 'Tốt';
      if (violRate > 8 || f.severeCount > 0) status = 'Cảnh báo';
      else if (violRate > 3) status = 'Cần cải thiện';

      const topCategories = Array.from(f.violationCategories.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([k]) => k);

      return {
        facility: f.facility,
        totalAudits: f.totalAudits,
        totalShifts: f.totalShifts,
        goodShifts: f.goodShifts,
        violationShifts: f.violationShifts,
        violationAudits: f.violationAudits,
        complianceRate: Number(compRate.toFixed(1)),
        violationRate: Number(violRate.toFixed(1)),
        severeCount: f.severeCount,
        pendingCount: f.pendingCount,
        handledCount: f.handledCount,
        uniqueTeachersCount: f.teachers.size,
        violatingTeachersCount: f.violatingTeachers.size,
        plannedStudentsTotal: f.plannedStudentsTotal,
        actualStudentsTotal: f.actualStudentsTotal,
        topCategories,
        status,
        rank: 0,
      };
    })
    .sort((a, b) => b.complianceRate - a.complianceRate || b.totalAudits - a.totalAudits);

  facilityRanks.forEach((f, index) => {
    f.rank = index + 1;
  });

  const teacherRanks: TeacherTeachingRank[] = Array.from(teacherMap.values())
    .map((t) => {
      const vCount = t.violationAudits || 0;
      const compRate = t.totalAudits > 0 ? ((t.totalAudits - vCount) / t.totalAudits) * 100 : 100;
      let status: 'Tiêu biểu' | 'Đạt chuẩn' | 'Cần lưu ý' | 'Tái đào tạo' = 'Đạt chuẩn';
      if (vCount >= 5 || t.severeCount >= 2 || (t.totalAudits >= 10 && compRate < 85)) {
        status = 'Tái đào tạo';
      } else if (vCount >= 2 || t.severeCount >= 1 || compRate < 92) {
        status = 'Cần lưu ý';
      } else if (compRate >= 98 && t.totalAudits >= 20) {
        status = 'Tiêu biểu';
      }

      return {
        teacherName: t.teacherName,
        teacherRank: t.teacherRank,
        subject: t.subject,
        totalAudits: t.totalAudits,
        totalShifts: t.totalShifts,
        goodShifts: t.goodShifts,
        violationShifts: t.violationShifts,
        violationAudits: vCount,
        complianceRate: Number(compRate.toFixed(1)),
        severeCount: t.severeCount,
        facilities: Array.from(t.facilities),
        violationCategories: Array.from(t.violationCategories.keys()),
        status,
      };
    })
    .sort((a, b) => b.complianceRate - a.complianceRate || b.totalAudits - a.totalAudits);

  const monthlyTrends: MonthlyTeachingTrend[] = Array.from(monthMap.values())
    .filter((m) => m.month !== 'Chưa rõ' && m.month !== '12/1899')
    .map((m) => {
      const compRate = m.audits > 0 ? (m.good / m.audits) * 100 : 100;
      const violRate = m.audits > 0 ? (m.violations / m.audits) * 100 : 0;
      return {
        month: m.month,
        audits: m.audits,
        shifts: m.shifts,
        good: m.good,
        violations: m.violations,
        complianceRate: Number(compRate.toFixed(1)),
        violationRate: Number(violRate.toFixed(1)),
        severe: m.severe,
      };
    })
    .sort((a, b) => {
      const parseM = (str: string) => {
        const [month, year] = str.split('/');
        return Number(year) * 100 + Number(month);
      };
      return parseM(a.month) - parseM(b.month);
    });

  const dailyTrends = Array.from(dayMap.values()).sort((a, b) => a.dayKey.localeCompare(b.dayKey));

  const monthlySubjectViolations = Array.from(monthSubjectViolMap.values()).sort((a, b) => {
    const parseM = (str: string) => {
      const [month, year] = str.split('/');
      return Number(year) * 100 + Number(month);
    };
    return parseM(a.month) - parseM(b.month);
  });

  const teacherViolationsList = Array.from(teacherMap.values())
    .filter((t) => (t.violationAudits || 0) > 0)
    .map((t, idx) => {
      const vCount = t.violationAudits || 0;
      const vRate = t.totalAudits > 0 ? (vCount / t.totalAudits) * 100 : 0;
      const percentScore = Math.min(100, Math.round(vRate * 2.5));
      const topCategory =
        Array.from(t.violationCategories.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Khác';

      return {
        rank: idx + 1,
        teacherName: t.teacherName,
        teacherRank: t.teacherRank,
        subject: t.subject,
        facilities: Array.from(t.facilities),
        violations: vCount,
        severeCount: t.severeCount,
        handledCount: t.handledCount,
        pendingCount: t.pendingCount,
        totalAudits: t.totalAudits,
        totalShifts: t.totalShifts,
        violationRate: Number(vRate.toFixed(1)),
        reViolationCount: Math.max(0, vCount - 1),
        topCategory,
        lastViolationDate: t.lastViolationDate,
        percentScore,
        diff: `${t.handledCount}/${vCount} đã xử lý`,
      };
    })
    .sort(
      (a, b) =>
        b.violations - a.violations ||
        b.severeCount - a.severeCount ||
        b.violationRate - a.violationRate
    )
    .map((item, index) => ({ ...item, rank: index + 1 }));

  const facilityViolationsCombo = Array.from(facilityMap.values())
    .map((f) => {
      const vCount = f.violationAudits || 0;
      const vRate = f.totalAudits > 0 ? (vCount / f.totalAudits) * 100 : 0;
      const topCategory =
        Array.from(f.violationCategories.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
      return {
        facility: f.facility,
        totalAudits: f.totalAudits,
        totalShifts: f.totalShifts,
        violations: vCount,
        violationRate: Number(vRate.toFixed(1)),
        severeCount: f.severeCount,
        handledCount: f.handledCount,
        pendingCount: f.pendingCount,
        violatingTeachersCount: f.violatingTeachers.size,
        topCategory,
      };
    })
    .sort(
      (a, b) =>
        b.violations - a.violations ||
        b.violationRate - a.violationRate ||
        b.severeCount - a.severeCount
    );

  const goodPct = totalAudits > 0 ? Number(((goodAudits / totalAudits) * 100).toFixed(1)) : 100;
  const handledPct = totalAudits > 0 ? Number(((handledCount / totalAudits) * 100).toFixed(1)) : 0;
  const pendingPct =
    totalAudits > 0
      ? Number((((pendingCount + inProgressCount) / totalAudits) * 100).toFixed(1))
      : 0;

  const statusDistribution = [
    { name: 'Đạt chuẩn', count: goodAudits, percentage: goodPct, color: '#16a34a' },
    { name: 'Đã xử lý vi phạm', count: handledCount, percentage: handledPct, color: '#1b5ea6' },
    {
      name: 'Chờ / Đang xử lý',
      count: pendingCount + inProgressCount,
      percentage: pendingPct,
      color: '#dc2626',
    },
  ];

  const evaluatorStats = Array.from(evaluatorMap.values())
    .map((e) => ({
      ...e,
      complianceRate:
        e.audits > 0 ? Number((((e.audits - e.violations) / e.audits) * 100).toFixed(1)) : 100,
    }))
    .sort((a, b) => b.audits - a.audits);

  const weekdayStats = Array.from(weekdayMap.values())
    .map((w) => ({
      ...w,
      violationRate: w.audits > 0 ? Number(((w.violations / w.audits) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => a.order - b.order);

  const rankStats = Array.from(rankMap.values())
    .map((r) => ({
      ...r,
      violationRate: r.audits > 0 ? Number(((r.violations / r.audits) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.audits - a.audits);

  return {
    totalAudits,
    totalShifts,
    goodAudits,
    goodShifts,
    violationAudits,
    violationShifts,
    complianceRate: Number(complianceRate.toFixed(1)),
    violationRate: Number(violationRate.toFixed(1)),
    severeCount,
    unwarnedCount,
    remindedCount,
    handledCount,
    inProgressCount,
    pendingCount,
    handledRate: Number(handledRate.toFixed(1)),
    uniqueTeachers: teacherMap.size,
    uniqueFacilities: facilityMap.size,
    uniqueEvaluators: evaluatorMap.size,
    plannedStudentsTotal,
    actualStudentsTotal,
    attendancePairedCount,
    attendancePairedPlannedTotal,
    attendancePairedActualTotal,
    attendanceRate,
    avgPlannedPerShift,
    avgActualPerShift,
    criteria,
    topViolations,
    facilityRanks,
    teacherRanks,
    monthlyTrends,
    dailyTrends,
    monthlySubjectViolations,
    teacherViolationsList,
    facilityViolationsCombo,
    statusDistribution,
    evaluatorStats,
    weekdayStats,
    rankStats,
    delta: {
      shiftsDelta: 0,
      violationsDelta: 0,
      complianceDelta: 0,
    },
    subjectStats: {
      chess: {
        audits: subjectStats.chess.audits,
        shifts: subjectStats.chess.shifts,
        complianceRate:
          subjectStats.chess.audits > 0
            ? Number(
                (
                  ((subjectStats.chess.audits - subjectStats.chess.violations) /
                    subjectStats.chess.audits) *
                  100
                ).toFixed(1)
              )
            : 100,
        violations: subjectStats.chess.violations,
      },
      art: {
        audits: subjectStats.art.audits,
        shifts: subjectStats.art.shifts,
        complianceRate:
          subjectStats.art.audits > 0
            ? Number(
                (
                  ((subjectStats.art.audits - subjectStats.art.violations) /
                    subjectStats.art.audits) *
                  100
                ).toFixed(1)
              )
            : 100,
        violations: subjectStats.art.violations,
      },
    },
  };
}

// Export filtered data as CSV file (25 source columns + Trạng thái xử lý)
export function exportTeachingToCsv(
  items: TeachingAuditItem[],
  filename = 'Bao_Cao_Giam_Sat_Qua_Camera.csv'
) {
  const headers = [
    'Người thực hiện đánh giá',
    'Cơ sở đánh giá',
    'SL HV',
    'Số lượng HV thực tế',
    'Tên Camera',
    'Họ và tên GV',
    'Ngày đánh giá',
    'Bậc GV',
    'Thời gian bắt đầu',
    'Thời gian kết thúc',
    'Số ca',
    'Đồng phục / Tác phong',
    '15p đầu giờ',
    'Quản lớp',
    'Giao ca',
    'Thiết bị điện tử',
    'Kết ca',
    'Kết quả',
    'Lỗi vi phạm',
    'Phân loại lỗi vi phạm',
    'Tháng',
    'Link ảnh vi phạm',
    'Tình huống nghiêm trọng',
    'Môn học',
    'Ghi chú',
    'Trạng thái xử lý',
    'Phương án xử lý',
    'Thời gian xử lý',
  ];

  const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = items.map((i) =>
    [
      i.evaluator,
      i.facility,
      i.plannedStudents ?? '',
      i.actualStudents ?? '',
      i.cameraOrClass,
      i.teacherName,
      i.dateStr,
      i.teacherRank,
      i.startTime,
      i.endTime,
      i.shiftCount,
      i.uniform,
      i.first15m,
      i.classMgmt,
      i.handover,
      i.deviceUsage,
      i.endShift,
      i.result,
      i.violationName,
      i.violationCategory,
      i.month,
      i.evidenceImage,
      i.isSevere ? 'Có' : 'Không',
      i.subject,
      i.evaluatorNote,
      i.status,
      i.emailSent,
      i.resolutionDateStr,
    ]
      .map(escape)
      .join(',')
  );

  const csvContent = '\uFEFF' + [headers.map(escape).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
