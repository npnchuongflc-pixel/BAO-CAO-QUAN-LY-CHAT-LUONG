import type {
  EvaluationRecord,
  HandlingSheetRecord,
  HandlingSheetResponse,
} from '../types/evaluation';

export const HANDLING_SPREADSHEET_ID =
  '1d3-yjyGzFUiEDs7IlQXPIxDC1yLT0gi0d-2ualpXcOE';
export const HANDLING_SHEET_GID = 0;
export const HANDLING_SHEET_URL = `https://docs.google.com/spreadsheets/d/${HANDLING_SPREADSHEET_ID}/edit?gid=${HANDLING_SHEET_GID}#gid=${HANDLING_SHEET_GID}`;

export interface HandlingViolationEntry {
  violationDate: string;
  isoDate: string;
  campus: string;
  errorLabel: string;
  evidenceLinks: string[];
}

export interface HandlingReportItem {
  campus: string;
  campuses: string[];
  adminName: string;
  adminLevel: string;
  violationCount: number;
  violations: HandlingViolationEntry[];
  evidenceLinks: string[];
  evidenceText: string;
}

export interface SyncSheetResult {
  sheetTitle: string;
  spreadsheetUrl: string;
  createdCount: number;
  updatedCount: number;
  totalSyncedRows: number;
  checkboxRangeApplied: string;
  adminCreatedCount: number;
  adminUpdatedCount: number;
  adminTotalRows: number;
  ctvCreatedCount: number;
  ctvUpdatedCount: number;
  ctvTotalRows: number;
}

const EXPECTED_HEADERS = [
  'Thời gian (Từ ngày - Đến ngày)',
  'Tháng',
  'Tuần',
  'Ngày chốt dữ liệu',
  'Họ và tên',
  'Bậc admin',
  'Số lần đã nhắc nhở',
  'Link minh chứng',
  'Trưởng nhóm xử lý',
  'Phương án xử lý',
  'Ghi chú',
  'Trạng thái xử lý',
  'Lịch sử đồng bộ',
];

function isValidHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

function extractUrlsFromCell(raw: string): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const token of raw.split(/[\n\r\s]+/)) {
    const trimmed = token.trim();
    if (isValidHttpUrl(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      urls.push(trimmed);
    }
  }
  return urls;
}

function getViolationErrorSummary(rec: EvaluationRecord): string {
  const category = rec.violationCategory.trim();
  const error = rec.violationError.trim();
  const detail = rec.detailError.trim();

  const weakCriteria: string[] = [];
  if (rec.uniform.trim().toLowerCase() === 'yếu') weakCriteria.push('Đồng phục');
  if (rec.punctuality.trim().toLowerCase() === 'yếu') weakCriteria.push('Thời gian/Duy trì');
  if (rec.conduct.trim().toLowerCase() === 'yếu') weakCriteria.push('Tác phong');
  if (rec.safetyOrder.trim().toLowerCase() === 'yếu') weakCriteria.push('An toàn/Trật tự');
  if (rec.phoneLaptopUsage.trim().toLowerCase() === 'yếu') {
    weakCriteria.push('Sử dụng điện thoại/laptop');
  }

  const base = category || error || weakCriteria.join(', ');
  const parts: string[] = [];
  if (base) parts.push(base);
  if (error && error !== base) parts.push(error);
  if (detail && detail !== base && detail !== error) parts.push(detail);

  return parts.join(', ') || 'Vi phạm quy định';
}

export function extractCampusFromEvidenceText(raw: string): string {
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

export function isCtvOrAcademicLevel(adminLevel: string): boolean {
  const normalized = adminLevel
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
  return normalized.includes('ctv') || normalized.includes('hoc vu');
}

function getEvalDayNumber(rec: EvaluationRecord): number | null {
  if (rec.isoDate) {
    const day = Number(rec.isoDate.split('-')[2]);
    if (Number.isFinite(day) && day >= 1 && day <= 31) return day;
  }
  if (rec.evaluationDate) {
    const day = Number(rec.evaluationDate.split('/')[0]);
    if (Number.isFinite(day) && day >= 1 && day <= 31) return day;
  }
  return null;
}

function getEvalWeekNumber(day: number | null): string {
  if (!day || day <= 6) return '1';
  if (day <= 13) return '2';
  if (day <= 20) return '3';
  return '4';
}

function normalizeWeekNumber(rawWeek: string): string {
  const digits = rawWeek.replace(/\D/g, '');
  return digits || rawWeek.trim();
}

function makeWeekPeriodKey(month: string, week: string): string {
  const mParts = month.trim().split('/');
  const yyyy = (mParts[1] ?? '0000').padStart(4, '0');
  const mm = (mParts[0] ?? '00').padStart(2, '0');
  const ww = normalizeWeekNumber(week).padStart(2, '0');
  return `${yyyy}-${mm}-${ww}`;
}

export function sortHandlingRecordsLikeSection2(
  handlingRecords: HandlingSheetRecord[],
  evaluationRecords: EvaluationRecord[]
): HandlingSheetRecord[] {
  // Build Section 2 rank map per (month, weekNumber, personKey)
  const periodPeopleMap = new Map<
    string,
    Map<
      string,
      {
        adminName: string;
        adminLevel: string;
        total: number;
        violations: number;
      }
    >
  >();

  for (const rec of evaluationRecords) {
    const month = rec.month.trim();
    if (!month) continue;
    const weekNum = getEvalWeekNumber(getEvalDayNumber(rec));
    const periodKey = `${month}||${weekNum}`;
    let peopleMap = periodPeopleMap.get(periodKey);
    if (!peopleMap) {
      peopleMap = new Map();
      periodPeopleMap.set(periodKey, peopleMap);
    }

    const trimmedName = rec.adminName.trim();
    const resolvedLevel = rec.adminLevel.replace(/\s+/g, ' ').trim() || 'Admin';
    const personKey = trimmedName
      ? makePersonIdentityKey(trimmedName, resolvedLevel)
      : `__unnamed_${rec.id}`;
    const existing = peopleMap.get(personKey);
    if (existing) {
      existing.total += 1;
      if (rec.isViolation) existing.violations += 1;
    } else {
      peopleMap.set(personKey, {
        adminName: trimmedName || 'Chưa cập nhật tên',
        adminLevel: resolvedLevel,
        total: 1,
        violations: rec.isViolation ? 1 : 0,
      });
    }
  }

  const rankMap = new Map<string, number>();
  for (const [periodKey, peopleMap] of periodPeopleMap.entries()) {
    const sorted = Array.from(peopleMap.entries())
      .filter(([, p]) => p.violations > 0)
      .sort(([, a], [, b]) => {
        const groupA = isCtvOrAcademicLevel(a.adminLevel) ? 1 : 0;
        const groupB = isCtvOrAcademicLevel(b.adminLevel) ? 1 : 0;
        if (groupA !== groupB) return groupA - groupB;
        if (b.violations !== a.violations) return b.violations - a.violations;
        const rateA = a.total > 0 ? a.violations / a.total : 0;
        const rateB = b.total > 0 ? b.violations / b.total : 0;
        if (rateB !== rateA) return rateB - rateA;
        const nameCmp = a.adminName.localeCompare(b.adminName, 'vi');
        if (nameCmp !== 0) return nameCmp;
        return a.adminLevel.localeCompare(b.adminLevel, 'vi');
      });

    sorted.forEach(([personKey], idx) => {
      rankMap.set(`${periodKey}||${personKey}`, idx);
    });
  }

  return handlingRecords.slice().sort((a, b) => {
    const periodSortA = makeWeekPeriodKey(a.month, a.week);
    const periodSortB = makeWeekPeriodKey(b.month, b.week);
    if (periodSortB !== periodSortA) {
      return periodSortB.localeCompare(periodSortA);
    }

    const groupA = isCtvOrAcademicLevel(a.adminLevel) ? 1 : 0;
    const groupB = isCtvOrAcademicLevel(b.adminLevel) ? 1 : 0;
    if (groupA !== groupB) return groupA - groupB;

    const weekA = normalizeWeekNumber(a.week);
    const weekB = normalizeWeekNumber(b.week);
    const rankA = rankMap.get(
      `${a.month.trim()}||${weekA}||${makePersonIdentityKey(a.adminName, a.adminLevel)}`
    );
    const rankB = rankMap.get(
      `${b.month.trim()}||${weekB}||${makePersonIdentityKey(b.adminName, b.adminLevel)}`
    );

    if (rankA !== undefined && rankB !== undefined && rankA !== rankB) {
      return rankA - rankB;
    }
    if (rankA !== undefined && rankB === undefined) return -1;
    if (rankA === undefined && rankB !== undefined) return 1;

    return a.id - b.id;
  });
}

export interface RepeatOffenderSummary {
  key: string;
  adminName: string;
  adminLevel: string;
  totalDossiers: number;
  repeatCount: number;
  repeatRate: number;
  maxRemindedCount: number;
  unprocessed: number;
  closed: number;
  records: HandlingSheetRecord[];
}

export interface HandlingRecidivismStats {
  uniquePeopleCount: number;
  repeatOffenderCount: number;
  repeatDossierCount: number;
  repeatPersonRate: number;
  repeatDossierRate: number;
  repeatOffenders: RepeatOffenderSummary[];
}

export function computeHandlingRecidivismStats(
  filteredRecords: HandlingSheetRecord[],
  allRecords?: HandlingSheetRecord[]
): HandlingRecidivismStats {
  const baselineRecords =
    allRecords && allRecords.length > 0 ? allRecords : filteredRecords;

  // Map each (personIdentity, periodKey) -> chronological 0-based order across all sheet history
  const personPeriodsSet = new Map<string, Set<string>>();
  for (const row of baselineRecords) {
    const trimmedName = row.adminName.trim();
    if (!trimmedName || trimmedName === 'Chưa cập nhật tên') continue;
    const personKey = makePersonIdentityKey(trimmedName, row.adminLevel);
    const periodKey = makeWeekPeriodKey(row.month, row.week);
    let periods = personPeriodsSet.get(personKey);
    if (!periods) {
      periods = new Set<string>();
      personPeriodsSet.set(personKey, periods);
    }
    periods.add(periodKey);
  }

  const personPeriodOrderMap = new Map<string, Map<string, number>>();
  for (const [personKey, periodSet] of personPeriodsSet.entries()) {
    const sortedPeriods = Array.from(periodSet).sort((a, b) => a.localeCompare(b));
    const orderMap = new Map<string, number>();
    sortedPeriods.forEach((pKey, idx) => {
      orderMap.set(pKey, idx);
    });
    personPeriodOrderMap.set(personKey, orderMap);
  }

  const grouped = new Map<
    string,
    {
      adminName: string;
      adminLevel: string;
      isNamed: boolean;
      records: HandlingSheetRecord[];
      repeatCount: number;
      maxRemindedCount: number;
      unprocessed: number;
      closed: number;
    }
  >();

  for (const row of filteredRecords) {
    const trimmedName = row.adminName.trim();
    const isNamed = Boolean(trimmedName && trimmedName !== 'Chưa cập nhật tên');
    const resolvedLevel = row.adminLevel.replace(/\s+/g, ' ').trim() || 'Admin';
    const key = isNamed
      ? makePersonIdentityKey(trimmedName, resolvedLevel)
      : `__unnamed_${row.id}`;

    const periodKey = makeWeekPeriodKey(row.month, row.week);
    const periodIdx = isNamed
      ? (personPeriodOrderMap.get(key)?.get(periodKey) ?? 0)
      : 0;
    const isRepeatRow = isNamed && (row.remindedCount > 0 || periodIdx > 0);

    const existing = grouped.get(key) ?? {
      adminName: trimmedName || 'Chưa cập nhật tên',
      adminLevel: resolvedLevel,
      isNamed,
      records: [],
      repeatCount: 0,
      maxRemindedCount: 0,
      unprocessed: 0,
      closed: 0,
    };

    existing.records.push(row);
    if (isRepeatRow) {
      existing.repeatCount += 1;
    }
    if (row.remindedCount > existing.maxRemindedCount) {
      existing.maxRemindedCount = row.remindedCount;
    }
    if (row.leaderApproved) {
      existing.closed += 1;
    } else {
      existing.unprocessed += 1;
    }

    grouped.set(key, existing);
  }

  const repeatOffenders: RepeatOffenderSummary[] = [];
  for (const [key, person] of grouped.entries()) {
    if (!person.isNamed || person.repeatCount <= 0) continue;
    const totalDossiers = person.records.length;
    const repeatRate = totalDossiers > 0 ? (person.repeatCount / totalDossiers) * 100 : 0;
    const sortedRecords = person.records.slice().sort((a, b) => {
      const pCmp = makeWeekPeriodKey(b.month, b.week).localeCompare(
        makeWeekPeriodKey(a.month, a.week)
      );
      if (pCmp !== 0) return pCmp;
      return a.id - b.id;
    });

    repeatOffenders.push({
      key,
      adminName: person.adminName,
      adminLevel: person.adminLevel,
      totalDossiers,
      repeatCount: person.repeatCount,
      repeatRate,
      maxRemindedCount: person.maxRemindedCount,
      unprocessed: person.unprocessed,
      closed: person.closed,
      records: sortedRecords,
    });
  }

  repeatOffenders.sort((a, b) => {
    if (b.repeatCount !== a.repeatCount) return b.repeatCount - a.repeatCount;
    if (b.repeatRate !== a.repeatRate) return b.repeatRate - a.repeatRate;
    if (b.totalDossiers !== a.totalDossiers) return b.totalDossiers - a.totalDossiers;
    const nameCmp = a.adminName.localeCompare(b.adminName, 'vi');
    if (nameCmp !== 0) return nameCmp;
    return a.adminLevel.localeCompare(b.adminLevel, 'vi');
  });

  const uniquePeopleCount = grouped.size;
  const repeatOffenderCount = repeatOffenders.length;
  const repeatDossierCount = repeatOffenders.reduce((sum, p) => sum + p.repeatCount, 0);
  const repeatPersonRate =
    uniquePeopleCount > 0 ? (repeatOffenderCount / uniquePeopleCount) * 100 : 0;
  const repeatDossierRate =
    filteredRecords.length > 0 ? (repeatDossierCount / filteredRecords.length) * 100 : 0;

  return {
    uniquePeopleCount,
    repeatOffenderCount,
    repeatDossierCount,
    repeatPersonRate,
    repeatDossierRate,
    repeatOffenders,
  };
}

export interface ReportHandlingFilterParams {
  timeMode: 'month' | 'all' | 'custom';
  selectedMonth: string;
  startDate: string;
  endDate: string;
  selectedCampus: string;
}

function dmyToIsoDate(dmy: string): string {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dmy.trim());
  if (!m) return '';
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3];
  return `${yyyy}-${mm}-${dd}`;
}

function extractIsoDatesFromText(raw: string): string[] {
  const matches = raw.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/g);
  if (!matches) return [];
  const results: string[] = [];
  for (const token of matches) {
    const iso = dmyToIsoDate(token);
    if (iso) results.push(iso);
  }
  return results;
}

function extractRowMonth(row: HandlingSheetRecord): string {
  const explicit = row.month.trim();
  if (explicit) return explicit;
  if (row.cutoffIsoDate) {
    const [y, m] = row.cutoffIsoDate.split('-');
    if (y && m) return `${Number(m)}/${y}`;
  }
  const rangeDates = extractIsoDatesFromText(row.dateRange);
  if (rangeDates.length > 0) {
    const [y, m] = rangeDates[0].split('-');
    if (y && m) return `${Number(m)}/${y}`;
  }
  return '';
}

export function filterHandlingRecordsByReportFilter(
  records: HandlingSheetRecord[],
  filter: ReportHandlingFilterParams
): HandlingSheetRecord[] {
  const { timeMode, selectedMonth, startDate, endDate, selectedCampus } = filter;

  return records.filter((row) => {
    if (selectedCampus !== 'ALL') {
      const targetCampus = selectedCampus.trim();
      const rowCampuses = row.campus
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const evidenceCampuses = extractCampusFromEvidenceText(row.evidenceUrl)
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const allCampuses = new Set([...rowCampuses, ...evidenceCampuses]);
      if (!allCampuses.has(targetCampus)) {
        return false;
      }
    }

    if (timeMode === 'month') {
      if (selectedMonth.trim()) {
        const rowMonth = extractRowMonth(row);
        if (rowMonth !== selectedMonth.trim()) {
          return false;
        }
      }
    } else if (timeMode === 'custom') {
      const evidenceDates = extractIsoDatesFromText(row.evidenceUrl);
      if (evidenceDates.length > 0) {
        const hasMatch = evidenceDates.some(
          (iso) => (!startDate || iso >= startDate) && (!endDate || iso <= endDate)
        );
        if (!hasMatch) return false;
      } else {
        const rangeDates = extractIsoDatesFromText(row.dateRange).sort();
        if (rangeDates.length > 0) {
          const rangeStart = rangeDates[0];
          const rangeEnd = rangeDates[rangeDates.length - 1];
          const overlaps =
            (!endDate || rangeStart <= endDate) && (!startDate || rangeEnd >= startDate);
          if (!overlaps) return false;
        } else if (row.cutoffIsoDate) {
          const inCutoff =
            (!startDate || row.cutoffIsoDate >= startDate) &&
            (!endDate || row.cutoffIsoDate <= endDate);
          if (!inCutoff) return false;
        } else {
          return false;
        }
      }
    }

    return true;
  });
}

/**
 * Builds 1 row per person for the selected week (whether they have 1 or multiple violations).
 * Ordered identically to Section 2: Group 1 (Admin) then Group 2 (CTV & Học vụ),
 * sorted by violation count desc, violation rate desc, and Vietnamese name asc.
 * Column H ("Link minh chứng") includes violation date, campus, error, and link;
 * when a person has multiple violations, entries are numbered 1., 2., 3., ...
 */
export function buildHandlingReportItems(
  periodRecords: EvaluationRecord[]
): HandlingReportItem[] {
  const grouped = new Map<
    string,
    {
      adminName: string;
      adminLevel: string;
      records: EvaluationRecord[];
    }
  >();

  for (const rec of periodRecords) {
    const trimmedName = rec.adminName.trim();
    const resolvedLevel = rec.adminLevel.replace(/\s+/g, ' ').trim() || 'Admin';
    const key = trimmedName
      ? makePersonIdentityKey(trimmedName, resolvedLevel)
      : `__unnamed_${rec.id}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.records.push(rec);
    } else {
      grouped.set(key, {
        adminName: trimmedName || 'Chưa cập nhật tên',
        adminLevel: resolvedLevel,
        records: [rec],
      });
    }
  }

  const rankedItems: { item: HandlingReportItem; periodRate: number }[] = [];

  for (const person of grouped.values()) {
    const periodTotal = person.records.length;
    const violationRecords = person.records
      .filter((r) => r.isViolation)
      .sort((a, b) => {
        const dateCmp = b.isoDate.localeCompare(a.isoDate);
        if (dateCmp !== 0) return dateCmp;
        return b.startTime.localeCompare(a.startTime);
      });

    if (violationRecords.length === 0) continue;

    const campusSet = new Set<string>();
    const allLinksSet = new Set<string>();
    const violationEntries: HandlingViolationEntry[] = violationRecords.map((rec) => {
      const campus = rec.campus.trim() || 'Chưa rõ cơ sở';
      campusSet.add(campus);
      const violationDate = rec.evaluationDate.trim() || '--/--/----';
      const errorLabel = getViolationErrorSummary(rec);
      const evidenceLinks = extractUrlsFromCell(rec.evidenceUrl);
      for (const link of evidenceLinks) {
        allLinksSet.add(link);
      }
      return {
        violationDate,
        isoDate: rec.isoDate,
        campus,
        errorLabel,
        evidenceLinks,
      };
    });

    const hasMultiple = violationEntries.length > 1;
    const evidenceLines = violationEntries.map((entry, idx) => {
      const linkPart =
        entry.evidenceLinks.length > 0
          ? entry.evidenceLinks.join(' ')
          : 'Chưa có link';
      const baseText = `${entry.violationDate} - ${entry.campus} - ${entry.errorLabel} : ${linkPart}`;
      return hasMultiple ? `${idx + 1}. ${baseText}` : baseText;
    });

    const campuses = Array.from(campusSet);
    const periodRate = periodTotal > 0 ? (violationEntries.length / periodTotal) * 100 : 0;

    rankedItems.push({
      periodRate,
      item: {
        campus: campuses.join(', ') || 'Chưa rõ cơ sở',
        campuses,
        adminName: person.adminName,
        adminLevel: person.adminLevel,
        violationCount: violationEntries.length,
        violations: violationEntries,
        evidenceLinks: Array.from(allLinksSet),
        evidenceText: evidenceLines.join('\n'),
      },
    });
  }

  return rankedItems
    .sort((a, b) => {
      const groupA = isCtvOrAcademicLevel(a.item.adminLevel) ? 1 : 0;
      const groupB = isCtvOrAcademicLevel(b.item.adminLevel) ? 1 : 0;
      if (groupA !== groupB) return groupA - groupB;

      if (b.item.violationCount !== a.item.violationCount) {
        return b.item.violationCount - a.item.violationCount;
      }
      if (b.periodRate !== a.periodRate) {
        return b.periodRate - a.periodRate;
      }
      const nameCmp = a.item.adminName.localeCompare(b.item.adminName, 'vi');
      if (nameCmp !== 0) return nameCmp;
      return a.item.adminLevel.localeCompare(b.item.adminLevel, 'vi');
    })
    .map((entry) => entry.item);
}


function escapeSheetTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

function getFormulaSeparator(locale: string | undefined): string {
  if (!locale) return ',';
  const lang = locale.split('_')[0].toLowerCase();
  const semicolonLangs = new Set([
    'vi',
    'fr',
    'de',
    'es',
    'it',
    'pt',
    'nl',
    'ru',
    'pl',
    'tr',
    'id',
    'cs',
    'da',
    'fi',
    'hu',
    'nb',
    'no',
    'sv',
  ]);
  return semicolonLangs.has(lang) ? ';' : ',';
}

function formatNowTimestamp(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${hh}:${min} ${dd}/${mm}/${yyyy}`;
}

export function formatTodayDmy(dateInput?: string | Date): string {
  const d =
    dateInput instanceof Date
      ? dateInput
      : dateInput
        ? new Date(dateInput)
        : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const dd = String(valid.getDate()).padStart(2, '0');
  const mm = String(valid.getMonth() + 1).padStart(2, '0');
  const yyyy = valid.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export const ON_EDIT_APPS_SCRIPT = `function onEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  var name = sheet.getName();
  if (name !== 'ADMIN' && name !== 'CTV') return;

  var row = e.range.getRow();
  var col = e.range.getColumn();
  // Cột N (14) nếu sheet có cột Thời gian cập nhật
  if (row >= 2 && col === 11 && sheet.getLastColumn() >= 14) {
    var headerN = String(sheet.getRange(1, 14).getValue() || '').trim();
    if (headerN === 'Thời gian cập nhật') {
      var targetCell = sheet.getRange(row, 14);
      if (e.range.getValue() === true) {
        var todayStr = Utilities.formatDate(
          new Date(),
          Session.getScriptTimeZone(),
          'dd/MM/yyyy'
        );
        targetCell.setValue(todayStr).setHorizontalAlignment('center');
      } else {
        targetCell.clearContent();
      }
    }
  }
}`;

export const DIRECT_SYNC_APPS_SCRIPT = `const EXPECTED_HEADERS = [
  'Thời gian (Từ ngày - Đến ngày)',
  'Tháng',
  'Tuần',
  'Ngày chốt dữ liệu',
  'Họ và tên',
  'Bậc admin',
  'Số lần đã nhắc nhở',
  'Link minh chứng',
  'Trưởng nhóm xử lý',
  'Phương án xử lý',
  'Ghi chú',
  'Trạng thái xử lý',
  'Lịch sử đồng bộ'
];

function isCtvOrAcademicLevel_(level) {
  var s = String(level || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/đ/g, 'd');
  return s.indexOf('ctv') !== -1 || s.indexOf('hoc vu') !== -1;
}

function getSep_(ss) {
  var locale = (ss.getSpreadsheetLocale() || '').split('_')[0].toLowerCase();
  var semi = {vi:1,fr:1,de:1,es:1,it:1,pt:1,nl:1,ru:1,pl:1,tr:1,id:1,cs:1,da:1,fi:1,hu:1,nb:1,no:1,sv:1};
  return semi[locale] ? ';' : ',';
}

function remindedFormula_(rowNum, sep) {
  var p = rowNum - 1;
  return '=IF(OR(E' + rowNum + '=""' + sep + 'E' + rowNum + '="Chưa cập nhật tên")' + sep + '0' + sep +
    'COUNTIFS($E$1:E' + p + sep + 'E' + rowNum + sep + '$F$1:F' + p + sep + 'F' + rowNum + sep + '$I$1:I' + p + sep + 'TRUE' + sep + '$B$1:B' + p + sep + '"<>"&B' + rowNum + ')' +
    '+COUNTIFS($E$1:E' + p + sep + 'E' + rowNum + sep + '$F$1:F' + p + sep + 'F' + rowNum + sep + '$I$1:I' + p + sep + 'TRUE' + sep + '$B$1:B' + p + sep + 'B' + rowNum + sep + '$C$1:C' + p + sep + '"<>"&C' + rowNum + '))';
}

function statusFormula_(rowNum, sep) {
  return '=IF(I' + rowNum + '=TRUE' + sep + '"Đã xử lý"' + sep + '"Chưa xử lý")';
}

function syncTab_(ss, tabName, sep, timestamp, payload) {
  var items = payload.items || [];
  if (!items.length) return { createdCount: 0, updatedCount: 0, totalRows: 0, checkboxRange: '' };

  var sheet = ss.getSheetByName(tabName) || ss.insertSheet(tabName);
  var lastRowBefore = sheet.getLastRow();
  var lastCol = Math.max(13, sheet.getLastColumn());
  var existing = lastRowBefore > 0 ? sheet.getRange(1, 1, lastRowBefore, Math.max(14, lastCol)).getValues() : [];

  if (!existing.length || EXPECTED_HEADERS.some(function(h, idx) { return String((existing[0] || [])[idx] || '').trim() !== h; })) {
    sheet.getRange(1, 1, 1, 13).setValues([EXPECTED_HEADERS]);
  }

  var exactMap = {}, personMap = {}, lastOccupied = 1;
  for (var i = 1; i < existing.length; i++) {
    var r = existing[i];
    if (!r.some(function(c) { return String(c || '').trim() !== ''; })) continue;
    var rowNum = i + 1;
    lastOccupied = rowNum;
    var m = String(r[1] || '').trim().toLowerCase();
    var w = String(r[2] || '').trim().toLowerCase();
    var name = String(r[4] || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    var lvl = String(r[5] || '').replace(/\\s+/g, ' ').trim().toLowerCase() || 'admin';
    var ev = String(r[7] || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    if (!name && !ev) continue;
    var ek = [m, w, name, lvl, ev].join('||');
    (exactMap[ek] = exactMap[ek] || []).push(rowNum);
    var pk = [m, w, name, lvl].join('||');
    (personMap[pk] = personMap[pk] || []).push(rowNum);
  }

  var mKey = String(payload.month || '').trim().toLowerCase();
  var wKey = String(payload.weekLabel || '').trim().toLowerCase();
  var claimed = {}, matched = [], unmatched = [];

  items.forEach(function(item, idx) {
    var nKey = String(item.adminName || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    var lKey = String(item.adminLevel || '').replace(/\\s+/g, ' ').trim().toLowerCase() || 'admin';
    var eKey = String(item.evidenceText || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    var q = exactMap[[mKey, wKey, nKey, lKey, eKey].join('||')] || [];
    var hit = null;
    while (q.length) {
      var cand = q.shift();
      if (!claimed[cand]) { claimed[cand] = true; hit = cand; break; }
    }
    if (hit) matched.push({ item: item, idx: idx, sourceRow: hit });
    else unmatched.push({ item: item, idx: idx });
  });

  var toAppend = [];
  unmatched.forEach(function(entry) {
    var item = entry.item;
    var hit = null;
    if (item.adminName !== 'Chưa cập nhật tên') {
      var nKey = String(item.adminName || '').replace(/\\s+/g, ' ').trim().toLowerCase();
      var lKey = String(item.adminLevel || '').replace(/\\s+/g, ' ').trim().toLowerCase() || 'admin';
      var q = personMap[[mKey, wKey, nKey, lKey].join('||')] || [];
      while (q.length) {
        var cand = q.shift();
        if (!claimed[cand]) { claimed[cand] = true; hit = cand; break; }
      }
    }
    if (hit) matched.push({ item: item, idx: entry.idx, sourceRow: hit });
    else toAppend.push(item);
  });

  matched.sort(function(a, b) { return a.idx - b.idx; });
  var targetSlots = matched.map(function(m) { return m.sourceRow; }).sort(function(a, b) { return a - b; });
  var hasColN = Boolean(String((existing[0] || [])[13] || '').trim());

  matched.forEach(function(m, i) {
    var rowNum = targetSlots[i];
    sheet.getRange(rowNum, 1, 1, 8).setValues([[
      payload.dateRangeText, payload.month, payload.weekLabel, payload.cutoffDateText,
      m.item.adminName, m.item.adminLevel, remindedFormula_(rowNum, sep), m.item.evidenceText
    ]]);
    if (m.sourceRow !== rowNum) {
      var orig = existing[m.sourceRow - 1] || [];
      var appRaw = String(orig[8] || '').trim().toUpperCase();
      var appBool = appRaw === 'TRUE' || appRaw === '1' || appRaw === 'CÓ';
      sheet.getRange(rowNum, 9, 1, 3).setValues([[appBool, orig[9] || '', orig[10] || '']]);
      if (hasColN || String(orig[13] || '').trim() !== '') {
        sheet.getRange(rowNum, 14).setValue(orig[13] || '');
      }
    }
    sheet.getRange(rowNum, 12, 1, 2).setValues([[statusFormula_(rowNum, sep), 'Cập nhật lúc ' + timestamp]]);
  });

  var startAppend = Math.max(2, lastOccupied + 1);
  if (toAppend.length) {
    var appendRows = toAppend.map(function(item, idx) {
      var rowNum = startAppend + idx;
      return [
        payload.dateRangeText, payload.month, payload.weekLabel, payload.cutoffDateText,
        item.adminName, item.adminLevel, remindedFormula_(rowNum, sep), item.evidenceText,
        false, '', '', statusFormula_(rowNum, sep), 'Tạo mới lúc ' + timestamp
      ];
    });
    sheet.getRange(startAppend, 1, appendRows.length, 13).setValues(appendRows);
  }

  var lastRow = Math.max(lastOccupied, startAppend + toAppend.length - 1);
  if (lastRow >= 2) {
    var rowsCount = lastRow - 1;
    sheet.getRange(2, 9, rowsCount, 1).insertCheckboxes().setHorizontalAlignment('center');
    var rule = SpreadsheetApp.newDataValidation().requireValueInList(['Nhắc nhở', 'Cảnh cáo', 'Kỷ luật', 'Sa thải'], true).build();
    sheet.getRange(2, 10, rowsCount, 1).setDataValidation(rule);
    sheet.getRange(2, 1, rowsCount, 4).setHorizontalAlignment('center');
    sheet.getRange(2, 7, rowsCount, 1).setHorizontalAlignment('center');
    sheet.getRange(2, 8, rowsCount, 1).setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
  }

  return {
    createdCount: toAppend.length,
    updatedCount: matched.length,
    totalRows: items.length,
    checkboxRange: lastRow >= 2 ? tabName + '!I2:I' + lastRow : ''
  };
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (body.action === 'stamp') {
      var updates = body.updates || [];
      updates.forEach(function(u) {
        var sh = ss.getSheetByName(u.sheetName || 'ADMIN');
        if (sh && u.rowNumber >= 2) {
          sh.getRange(u.rowNumber, 14).setValue(u.dateText).setHorizontalAlignment('center');
        }
      });
      return ContentService.createTextOutput(JSON.stringify({ ok: true, updatedCount: updates.length }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var items = body.items || [];
    var adminItems = items.filter(function(it) { return !isCtvOrAcademicLevel_(it.adminLevel); });
    var ctvItems = items.filter(function(it) { return isCtvOrAcademicLevel_(it.adminLevel); });
    var sep = getSep_(ss);
    var tz = ss.getSpreadsheetTimeZone() || 'Asia/Ho_Chi_Minh';
    var timestamp = Utilities.formatDate(new Date(), tz, 'HH:mm dd/MM/yyyy');

    var adminOut = syncTab_(ss, 'ADMIN', sep, timestamp, {
      dateRangeText: body.dateRangeText, month: body.month, weekLabel: body.weekLabel, cutoffDateText: body.cutoffDateText, items: adminItems
    });
    var ctvOut = syncTab_(ss, 'CTV', sep, timestamp, {
      dateRangeText: body.dateRangeText, month: body.month, weekLabel: body.weekLabel, cutoffDateText: body.cutoffDateText, items: ctvItems
    });

    var ranges = [adminOut.checkboxRange, ctvOut.checkboxRange].filter(Boolean);
    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      sheetTitle: 'ADMIN & CTV',
      spreadsheetUrl: ss.getUrl(),
      createdCount: adminOut.createdCount + ctvOut.createdCount,
      updatedCount: adminOut.updatedCount + ctvOut.updatedCount,
      totalSyncedRows: adminOut.totalRows + ctvOut.totalRows,
      checkboxRangeApplied: ranges.join(' · '),
      adminCreatedCount: adminOut.createdCount,
      adminUpdatedCount: adminOut.updatedCount,
      adminTotalRows: adminOut.totalRows,
      ctvCreatedCount: ctvOut.createdCount,
      ctvUpdatedCount: ctvOut.updatedCount,
      ctvTotalRows: ctvOut.totalRows
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err && err.message ? err.message : String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

${`function onEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  var name = sheet.getName();
  if (name !== 'ADMIN' && name !== 'CTV') return;
  var row = e.range.getRow();
  var col = e.range.getColumn();
  if (row >= 2 && col === 11 && sheet.getLastColumn() >= 14) {
    var headerN = String(sheet.getRange(1, 14).getValue() || '').trim();
    if (headerN === 'Thời gian cập nhật') {
      var targetCell = sheet.getRange(row, 14);
      if (e.range.getValue() === true) {
        var todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy');
        targetCell.setValue(todayStr).setHorizontalAlignment('center');
      } else {
        targetCell.clearContent();
      }
    }
  }
}`}`;

export function normalizeAdminLevelKey(adminLevel: string): string {
  return (adminLevel.replace(/\s+/g, ' ').trim() || 'Admin').toLowerCase();
}

export function makePersonNameKey(adminName: string): string {
  return adminName.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function makePersonIdentityKey(adminName: string, adminLevel: string): string {
  return `${makePersonNameKey(adminName)}||${normalizeAdminLevelKey(adminLevel)}`;
}

function makeExactMatchKey(
  month: string,
  weekLabel: string,
  adminName: string,
  adminLevel: string,
  evidenceText: string
): string {
  return [
    month.trim().toLowerCase(),
    weekLabel.trim().toLowerCase(),
    makePersonNameKey(adminName),
    normalizeAdminLevelKey(adminLevel),
    evidenceText.replace(/\s+/g, ' ').trim().toLowerCase(),
  ].join('||');
}

function makePersonPeriodKey(
  month: string,
  weekLabel: string,
  adminName: string,
  adminLevel: string
): string {
  return [
    month.trim().toLowerCase(),
    weekLabel.trim().toLowerCase(),
    makePersonNameKey(adminName),
    normalizeAdminLevelKey(adminLevel),
  ].join('||');
}

/**
 * Column G (index 6): "Số lần đã nhắc nhở"
 * First appearance (first Tháng + Tuần for that person & level) = 0.
 * Subsequent appearances count how many previous rows from earlier (Tháng, Tuần) periods
 * for the same person + level (cols E & F) already have column I ("Trưởng nhóm xử lý") ticked TRUE.
 */
function buildRemindedCountFormula(rowNum: number, sep: string): string {
  const prev = rowNum - 1;
  return `=IF(OR(E${rowNum}=""${sep}E${rowNum}="Chưa cập nhật tên")${sep}0${sep}COUNTIFS($E$1:E${prev}${sep}E${rowNum}${sep}$F$1:F${prev}${sep}F${rowNum}${sep}$I$1:I${prev}${sep}TRUE${sep}$B$1:B${prev}${sep}"<>"&B${rowNum})+COUNTIFS($E$1:E${prev}${sep}E${rowNum}${sep}$F$1:F${prev}${sep}F${rowNum}${sep}$I$1:I${prev}${sep}TRUE${sep}$B$1:B${prev}${sep}B${rowNum}${sep}$C$1:C${prev}${sep}"<>"&C${rowNum}))`;
}

/**
 * Column L (index 11): "Trạng thái xử lý"
 * Initially "Chưa xử lý", flips to "Đã xử lý" when column I ("Trưởng nhóm xử lý") is ticked.
 */
function buildStatusFormula(rowNum: number, sep: string): string {
  return `=IF(I${rowNum}=TRUE${sep}"Đã xử lý"${sep}"Chưa xử lý")`;
}

interface SpreadsheetMetadataResponse {
  properties?: {
    locale?: string;
  };
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
    };
  }>;
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  options?: RequestInit
): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
  });

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const apiMessage = json?.error?.message || `HTTP ${response.status}`;
    if (response.status === 401) {
      throw new Error('Phiên đăng nhập Google đã hết hạn. Vui lòng đăng nhập lại.');
    }
    if (response.status === 403) {
      throw new Error(
        `Tài khoản Google chưa có quyền chỉnh sửa file Google Sheet này (${apiMessage}).`
      );
    }
    throw new Error(`Lỗi Google Sheets API: ${apiMessage}`);
  }

  return json as T;
}

const ADMIN_TAB_NAME = 'ADMIN';
const ADMIN_SHEET_GID = 0;
const CTV_TAB_NAME = 'CTV';
const CTV_SHEET_GID = 953980759;

function findSheetByTabSpec(
  metadata: SpreadsheetMetadataResponse,
  tabName: string,
  fallbackGid: number
) {
  const byTitle = metadata.sheets?.find(
    (s) => s.properties?.title?.trim().toLowerCase() === tabName.toLowerCase()
  );
  if (byTitle) return byTitle;

  const otherTabName =
    tabName.toLowerCase() === ADMIN_TAB_NAME.toLowerCase()
      ? CTV_TAB_NAME.toLowerCase()
      : ADMIN_TAB_NAME.toLowerCase();

  return metadata.sheets?.find((s) => {
    const t = s.properties?.title?.trim().toLowerCase() ?? '';
    return s.properties?.sheetId === fallbackGid && t !== otherTabName;
  });
}

async function resolveOrCreateSheetTab(
  accessToken: string,
  metadata: SpreadsheetMetadataResponse,
  tabName: string,
  fallbackGid: number
): Promise<{ sheetId: number; title: string }> {
  const found = findSheetByTabSpec(metadata, tabName, fallbackGid);
  if (found?.properties?.title && found.properties.sheetId !== undefined) {
    return {
      sheetId: found.properties.sheetId,
      title: found.properties.title,
    };
  }

  const addRes = await sheetsFetch<{
    replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [{ addSheet: { properties: { title: tabName } } }],
      }),
    }
  );

  const created = addRes.replies?.[0]?.addSheet?.properties;
  return {
    sheetId: created?.sheetId ?? fallbackGid,
    title: created?.title ?? tabName,
  };
}

/**
 * Reads both ADMIN and CTV sheets to count how many prior report periods each
 * (Họ và tên + Bậc admin) has already been ticked ("Trưởng nhóm xử lý" = TRUE)
 * before (excludeMonth, excludeWeek).
 */
export async function fetchRemindedCountsFromSheet(
  accessToken: string,
  excludeMonth?: string,
  excludeWeek?: string
): Promise<Map<string, number>> {
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}?fields=sheets.properties`;
  const metadata = await sheetsFetch<SpreadsheetMetadataResponse>(metaUrl, accessToken);

  const adminSheet = findSheetByTabSpec(metadata, ADMIN_TAB_NAME, ADMIN_SHEET_GID);
  const ctvSheet = findSheetByTabSpec(metadata, CTV_TAB_NAME, CTV_SHEET_GID);
  const tabTitles = [adminSheet?.properties?.title, ctvSheet?.properties?.title].filter(
    (t): t is string => Boolean(t)
  );

  const counts = new Map<string, number>();
  if (tabTitles.length === 0) return counts;

  const rangesQuery = tabTitles
    .map((t) => `ranges=${encodeURIComponent(`${escapeSheetTitle(t)}!B2:L`)}`)
    .join('&');
  const readUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}/values:batchGet?${rangesQuery}`;
  const data = await sheetsFetch<{ valueRanges?: Array<{ values?: string[][] }> }>(
    readUrl,
    accessToken
  );

  const normExMonth = (excludeMonth ?? '').trim().toLowerCase();
  const normExWeek = (excludeWeek ?? '').trim().toLowerCase();
  const targetPeriodKey =
    excludeMonth && excludeWeek ? makeWeekPeriodKey(excludeMonth, excludeWeek) : '';
  const seenPeriodsByPerson = new Map<string, Set<string>>();

  for (const rangeRes of data.valueRanges ?? []) {
    for (const [idx, row] of (rangeRes.values ?? []).entries()) {
      const rawMonth = (row[0] ?? '').trim(); // B
      const rawWeek = (row[1] ?? '').trim(); // C
      const rowMonth = rawMonth.toLowerCase();
      const rowWeek = rawWeek.toLowerCase();
      const adminName = (row[3] ?? '').trim(); // E (offset 3 from B)
      const adminLevel = (row[4] ?? '').trim() || 'Admin'; // F (offset 4 from B)
      const leaderRaw = (row[7] ?? '').trim().toUpperCase(); // I (offset 7 from B)
      const rawStatus = (row[10] ?? '').trim().toLowerCase(); // L (offset 10 from B)
      const isApproved =
        leaderRaw === 'TRUE' ||
        leaderRaw === '1' ||
        leaderRaw === 'CÓ' ||
        rawStatus === 'đã xử lý';

      if (!adminName || adminName === 'Chưa cập nhật tên' || !isApproved) continue;

      const rowPeriodKey = makeWeekPeriodKey(rawMonth, rawWeek);
      if (targetPeriodKey && targetPeriodKey !== '0000-00-00' && rowPeriodKey !== '0000-00-00') {
        if (rowPeriodKey >= targetPeriodKey) {
          continue;
        }
      } else if (normExMonth && normExWeek && rowMonth === normExMonth && rowWeek === normExWeek) {
        continue;
      }

      const key = makePersonIdentityKey(adminName, adminLevel);
      const periodToken = rowMonth || rowWeek ? `${rowMonth}||${rowWeek}` : `__row_${idx}`;
      let seenPeriods = seenPeriodsByPerson.get(key);
      if (!seenPeriods) {
        seenPeriods = new Set<string>();
        seenPeriodsByPerson.set(key, seenPeriods);
      }
      seenPeriods.add(periodToken);
    }
  }

  for (const [key, periods] of seenPeriodsByPerson.entries()) {
    counts.set(key, periods.size);
  }
  return counts;
}

export function computeRemindedCountsFromRecords(
  records: HandlingSheetRecord[],
  excludeMonth?: string,
  excludeWeek?: string
): Map<string, number> {
  const counts = new Map<string, number>();
  const normExMonth = (excludeMonth ?? '').trim().toLowerCase();
  const normExWeek = (excludeWeek ?? '').trim().toLowerCase();
  const targetPeriodKey =
    excludeMonth && excludeWeek ? makeWeekPeriodKey(excludeMonth, excludeWeek) : '';
  const seenPeriodsByPerson = new Map<string, Set<string>>();

  for (const row of records) {
    const adminName = row.adminName.trim();
    if (!adminName || adminName === 'Chưa cập nhật tên' || !row.leaderApproved) continue;
    const rowMonth = row.month.trim().toLowerCase();
    const rowWeek = row.week.trim().toLowerCase();
    const rowPeriodKey = makeWeekPeriodKey(row.month, row.week);

    if (targetPeriodKey && targetPeriodKey !== '0000-00-00' && rowPeriodKey !== '0000-00-00') {
      if (rowPeriodKey >= targetPeriodKey) {
        continue;
      }
    } else if (normExMonth && normExWeek && rowMonth === normExMonth && rowWeek === normExWeek) {
      continue;
    }

    const key = makePersonIdentityKey(adminName, row.adminLevel);
    const periodToken = rowMonth || rowWeek ? `${rowMonth}||${rowWeek}` : `__id_${row.id}`;
    let seenPeriods = seenPeriodsByPerson.get(key);
    if (!seenPeriods) {
      seenPeriods = new Set<string>();
      seenPeriodsByPerson.set(key, seenPeriods);
    }
    seenPeriods.add(periodToken);
  }

  for (const [key, periods] of seenPeriodsByPerson.entries()) {
    counts.set(key, periods.size);
  }
  return counts;
}

export function applyActualRemindedCounts(
  records: HandlingSheetRecord[]
): HandlingSheetRecord[] {
  const approvedPeriodsByPerson = new Map<string, Set<string>>();
  for (const row of records) {
    const trimmedName = row.adminName.trim();
    if (!trimmedName || trimmedName === 'Chưa cập nhật tên' || !row.leaderApproved) continue;
    const periodKey = makeWeekPeriodKey(row.month, row.week);
    if (periodKey === '0000-00-00') continue;
    const key = makePersonIdentityKey(trimmedName, row.adminLevel);
    let set = approvedPeriodsByPerson.get(key);
    if (!set) {
      set = new Set<string>();
      approvedPeriodsByPerson.set(key, set);
    }
    set.add(periodKey);
  }

  const sortedApprovedPeriodsByPerson = new Map<string, string[]>();
  for (const [key, set] of approvedPeriodsByPerson.entries()) {
    sortedApprovedPeriodsByPerson.set(
      key,
      Array.from(set).sort((a, b) => a.localeCompare(b))
    );
  }

  return records.map((row) => {
    const trimmedName = row.adminName.trim();
    if (!trimmedName || trimmedName === 'Chưa cập nhật tên') {
      return row.remindedCount === 0 ? row : { ...row, remindedCount: 0 };
    }
    const rowPeriodKey = makeWeekPeriodKey(row.month, row.week);
    if (rowPeriodKey === '0000-00-00') {
      return row;
    }
    const key = makePersonIdentityKey(trimmedName, row.adminLevel);
    const approvedPeriods = sortedApprovedPeriodsByPerson.get(key) ?? [];
    let actualRemindedCount = 0;
    for (const pKey of approvedPeriods) {
      if (pKey < rowPeriodKey) {
        actualRemindedCount += 1;
      } else {
        break;
      }
    }
    if (actualRemindedCount === row.remindedCount) return row;
    return {
      ...row,
      remindedCount: actualRemindedCount,
    };
  });
}

function parseDmyToIso(raw: string): string {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw.trim());
  if (!match) return '';
  return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
}

function parseHandlingValuesForTab(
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

  const headerMap = new Map<string, number>();
  rows[0].forEach((h, idx) => {
    headerMap.set(h.replace(/\s+/g, ' ').trim().toLowerCase(), idx);
  });

  const hasUpdatedAtColumn = headerMap.has('thời gian cập nhật');
  const hasQlclColumn = headerMap.has('qlcl xác nhận');

  const getCol = (row: string[], headerNames: string[], fallbackIndex: number): string => {
    for (const name of headerNames) {
      const idx = headerMap.get(name.replace(/\s+/g, ' ').trim().toLowerCase());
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

    records.push({
      id: nextId++,
      sheetName,
      rowNumber: i + 1,
      dateRange,
      month: getCol(row, ['Tháng'], 1),
      week,
      cutoffDate,
      cutoffIsoDate: parseDmyToIso(cutoffDate),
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
      processingStatus: rawStatus || (leaderApproved ? 'Đã xử lý' : 'Chưa xử lý'),
      syncHistory: getCol(row, ['Lịch sử đồng bộ'], 12),
    });
  }

  return { records, hasUpdatedAtColumn, hasQlclColumn };
}

/**
 * Reads all rows from both "ADMIN" and "CTV" sheets directly via Google Sheets API v4
 * for instant zero-cache live updates when the user is signed in.
 */
export async function fetchHandlingSheetRecordsFromApi(
  accessToken: string
): Promise<HandlingSheetResponse> {
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}?fields=sheets.properties`;
  const metadata = await sheetsFetch<SpreadsheetMetadataResponse>(metaUrl, accessToken);

  const adminSheet = findSheetByTabSpec(metadata, ADMIN_TAB_NAME, ADMIN_SHEET_GID);
  const ctvSheet = findSheetByTabSpec(metadata, CTV_TAB_NAME, CTV_SHEET_GID);
  const tabsToRead: { sheetName: string; title: string; sheetId: number }[] = [];

  if (adminSheet?.properties?.title) {
    tabsToRead.push({
      sheetName: ADMIN_TAB_NAME,
      title: adminSheet.properties.title,
      sheetId: adminSheet.properties.sheetId ?? ADMIN_SHEET_GID,
    });
  }
  if (ctvSheet?.properties?.title) {
    tabsToRead.push({
      sheetName: CTV_TAB_NAME,
      title: ctvSheet.properties.title,
      sheetId: ctvSheet.properties.sheetId ?? CTV_SHEET_GID,
    });
  }

  const sourceUrl = HANDLING_SHEET_URL;
  if (tabsToRead.length === 0) {
    return {
      records: [],
      meta: {
        spreadsheetId: HANDLING_SPREADSHEET_ID,
        gid: String(HANDLING_SHEET_GID),
        sheetTitle: 'ADMIN & CTV',
        sourceUrl,
        fetchedAt: new Date().toISOString(),
        totalRecords: 0,
        hasUpdatedAtColumn: false,
        hasQlclColumn: false,
      },
    };
  }

  const rangesQuery = tabsToRead
    .map((t) => `ranges=${encodeURIComponent(`${escapeSheetTitle(t.title)}!A1:R`)}`)
    .join('&');
  const readUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}/values:batchGet?${rangesQuery}`;
  const data = await sheetsFetch<{ valueRanges?: Array<{ values?: string[][] }> }>(
    readUrl,
    accessToken
  );

  const allRecords: HandlingSheetRecord[] = [];
  let hasUpdatedAtColumn = false;
  let hasQlclColumn = false;

  tabsToRead.forEach((tab, idx) => {
    const rows = data.valueRanges?.[idx]?.values ?? [];
    const parsed = parseHandlingValuesForTab(rows, tab.sheetName, allRecords.length + 1);
    allRecords.push(...parsed.records);
    if (parsed.hasUpdatedAtColumn) hasUpdatedAtColumn = true;
    if (parsed.hasQlclColumn) hasQlclColumn = true;
  });

  const enrichedRecords = applyActualRemindedCounts(allRecords);

  return {
    records: enrichedRecords,
    meta: {
      spreadsheetId: HANDLING_SPREADSHEET_ID,
      gid: String(tabsToRead[0]?.sheetId ?? HANDLING_SHEET_GID),
      sheetTitle: 'ADMIN & CTV',
      sourceUrl,
      fetchedAt: new Date().toISOString(),
      totalRecords: enrichedRecords.length,
      hasUpdatedAtColumn,
      hasQlclColumn,
    },
  };
}

interface SingleTabSyncOutcome {
  createdCount: number;
  updatedCount: number;
  totalRows: number;
  checkboxRange: string;
}

async function syncItemsToSingleTab(params: {
  accessToken: string;
  sheetId: number;
  sheetTitle: string;
  sep: string;
  timestamp: string;
  dateRangeText: string;
  month: string;
  weekLabel: string;
  cutoffDateText: string;
  items: HandlingReportItem[];
}): Promise<SingleTabSyncOutcome> {
  const {
    accessToken,
    sheetId,
    sheetTitle,
    sep,
    timestamp,
    dateRangeText,
    month,
    weekLabel,
    cutoffDateText,
    items,
  } = params;

  if (items.length === 0) {
    return {
      createdCount: 0,
      updatedCount: 0,
      totalRows: 0,
      checkboxRange: '',
    };
  }

  const escapedTitle = escapeSheetTitle(sheetTitle);

  // Read existing rows (A1:N so any column N approval timestamp can also follow reordered rows)
  const readUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}/values/${encodeURIComponent(
    `${escapedTitle}!A1:N`
  )}`;
  const existingData = await sheetsFetch<{ values?: string[][] }>(
    readUrl,
    accessToken
  );
  const existingRows = existingData.values ?? [];

  const exactQueueMap = new Map<string, number[]>();
  const personQueueMap = new Map<string, number[]>();
  let lastOccupiedRow = 1;

  for (let i = 1; i < existingRows.length; i++) {
    const row = existingRows[i] ?? [];
    const hasAnyContent = row.some((cell) => (cell ?? '').trim() !== '');
    if (!hasAnyContent) continue;

    const rowNumber = i + 1;
    lastOccupiedRow = rowNumber;
    const rowMonth = row[1] ?? '';
    const rowWeek = row[2] ?? '';
    const rowAdmin = row[4] ?? '';
    const rowLevel = row[5] ?? '';
    const rowEvidence = row[7] ?? '';
    if (!rowAdmin && !rowEvidence) continue;

    const exactKey = makeExactMatchKey(rowMonth, rowWeek, rowAdmin, rowLevel, rowEvidence);
    const exactList = exactQueueMap.get(exactKey) ?? [];
    exactList.push(rowNumber);
    exactQueueMap.set(exactKey, exactList);

    const personKey = makePersonPeriodKey(rowMonth, rowWeek, rowAdmin, rowLevel);
    const personList = personQueueMap.get(personKey) ?? [];
    personList.push(rowNumber);
    personQueueMap.set(personKey, personList);
  }

  const valueUpdates: { range: string; values: (string | number | boolean)[][] }[] = [];

  // Ensure A1:M1 headers match the exact 13 column names
  const currentHeaders = existingRows[0] ?? [];
  const headerMatches = EXPECTED_HEADERS.every(
    (h, idx) => (currentHeaders[idx] ?? '').trim() === h
  );
  if (!headerMatches) {
    valueUpdates.push({
      range: `${escapedTitle}!A1:M1`,
      values: [EXPECTED_HEADERS],
    });
  }

  const claimedRows = new Set<number>();
  const matchedAssignments: { item: HandlingReportItem; rowNumber: number }[] = [];
  const unmatchedItems: HandlingReportItem[] = [];

  // Pass 1: exact match by (month, week, adminName, adminLevel, evidenceText)
  for (const item of items) {
    const exactKey = makeExactMatchKey(
      month,
      weekLabel,
      item.adminName,
      item.adminLevel,
      item.evidenceText
    );
    const queue = exactQueueMap.get(exactKey);
    let matchedRow: number | undefined;
    if (queue) {
      while (queue.length > 0) {
        const candidate = queue.shift()!;
        if (!claimedRows.has(candidate)) {
          matchedRow = candidate;
          claimedRows.add(candidate);
          break;
        }
      }
    }
    if (matchedRow !== undefined) {
      matchedAssignments.push({ item, rowNumber: matchedRow });
    } else {
      unmatchedItems.push(item);
    }
  }

  // Pass 2: fallback match by (month, week, adminName, adminLevel) for named admins whose evidence changed
  const rowsToAppend: HandlingReportItem[] = [];
  for (const item of unmatchedItems) {
    let matchedRow: number | undefined;
    if (item.adminName !== 'Chưa cập nhật tên') {
      const personKey = makePersonPeriodKey(month, weekLabel, item.adminName, item.adminLevel);
      const queue = personQueueMap.get(personKey);
      if (queue) {
        while (queue.length > 0) {
          const candidate = queue.shift()!;
          if (!claimedRows.has(candidate)) {
            matchedRow = candidate;
            claimedRows.add(candidate);
            break;
          }
        }
      }
    }
    if (matchedRow !== undefined) {
      matchedAssignments.push({ item, rowNumber: matchedRow });
    } else {
      rowsToAppend.push(item);
    }
  }

  // Order matched rows across their occupied slots so the sheet matches Section 2's exact order
  const itemOrderMap = new Map<HandlingReportItem, number>();
  items.forEach((it, idx) => itemOrderMap.set(it, idx));
  const orderedMatches = matchedAssignments
    .slice()
    .sort((a, b) => (itemOrderMap.get(a.item) ?? 0) - (itemOrderMap.get(b.item) ?? 0));
  const targetRowSlots = matchedAssignments
    .map((m) => m.rowNumber)
    .sort((a, b) => a - b);
  const hasColNHeader = Boolean((existingRows[0]?.[13] ?? '').trim());

  orderedMatches.forEach(({ item, rowNumber: sourceRow }, idx) => {
    const targetRow = targetRowSlots[idx];
    valueUpdates.push({
      range: `${escapedTitle}!A${targetRow}:H${targetRow}`,
      values: [
        [
          dateRangeText,
          month,
          weekLabel,
          cutoffDateText,
          item.adminName,
          item.adminLevel,
          buildRemindedCountFormula(targetRow, sep),
          item.evidenceText,
        ],
      ],
    });

    if (sourceRow !== targetRow) {
      const origRow = existingRows[sourceRow - 1] ?? [];
      const rawApproved = (origRow[8] ?? '').trim().toUpperCase();
      const approvedBool =
        rawApproved === 'TRUE' || rawApproved === '1' || rawApproved === 'CÓ';
      valueUpdates.push({
        range: `${escapedTitle}!I${targetRow}:K${targetRow}`,
        values: [[approvedBool, origRow[9] ?? '', origRow[10] ?? '']],
      });
      if (hasColNHeader || (origRow[13] ?? '').trim() !== '') {
        valueUpdates.push({
          range: `${escapedTitle}!N${targetRow}`,
          values: [[origRow[13] ?? '']],
        });
      }
    }

    valueUpdates.push({
      range: `${escapedTitle}!L${targetRow}:M${targetRow}`,
      values: [
        [
          buildStatusFormula(targetRow, sep),
          `Cập nhật lúc ${timestamp}`,
        ],
      ],
    });
  });

  const updatedSlotsSet = new Set(targetRowSlots);
  for (let i = 1; i < existingRows.length; i++) {
    const rowNumber = i + 1;
    if (updatedSlotsSet.has(rowNumber)) continue;
    const row = existingRows[i] ?? [];
    const rowAdmin = (row[4] ?? '').trim();
    const rowEvidence = (row[7] ?? '').trim();
    if (!rowAdmin && !rowEvidence) continue;
    valueUpdates.push({
      range: `${escapedTitle}!G${rowNumber}`,
      values: [[buildRemindedCountFormula(rowNumber, sep)]],
    });
  }

  const startAppendRow = Math.max(2, lastOccupiedRow + 1);
  let nextRowNumber = startAppendRow;

  if (rowsToAppend.length > 0) {
    const appendValues = rowsToAppend.map((item) => {
      const rowNum = nextRowNumber++;
      return [
        dateRangeText,
        month,
        weekLabel,
        cutoffDateText,
        item.adminName,
        item.adminLevel,
        buildRemindedCountFormula(rowNum, sep),
        item.evidenceText,
        false,
        '',
        '',
        buildStatusFormula(rowNum, sep),
        `Tạo mới lúc ${timestamp}`,
      ];
    });

    const endAppendRow = startAppendRow + appendValues.length - 1;
    valueUpdates.push({
      range: `${escapedTitle}!A${startAppendRow}:M${endAppendRow}`,
      values: appendValues,
    });
  }

  if (valueUpdates.length > 0) {
    const batchUpdateValuesUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}/values:batchUpdate`;
    await sheetsFetch(batchUpdateValuesUrl, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: valueUpdates,
      }),
    });
  }

  const lastRow = Math.max(lastOccupiedRow, nextRowNumber - 1);

  if (lastRow >= 2) {
    const batchStructUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}:batchUpdate`;
    await sheetsFetch(batchStructUrl, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            setDataValidation: {
              range: {
                sheetId,
                startRowIndex: 1,
                endRowIndex: lastRow,
                startColumnIndex: 8,
                endColumnIndex: 9,
              },
              rule: {
                condition: { type: 'BOOLEAN' },
                strict: true,
                showCustomUi: true,
              },
            },
          },
          {
            setDataValidation: {
              range: {
                sheetId,
                startRowIndex: 1,
                endRowIndex: lastRow,
                startColumnIndex: 9,
                endColumnIndex: 10,
              },
              rule: {
                condition: {
                  type: 'ONE_OF_LIST',
                  values: [
                    { userEnteredValue: 'Nhắc nhở' },
                    { userEnteredValue: 'Cảnh cáo' },
                    { userEnteredValue: 'Kỷ luật' },
                    { userEnteredValue: 'Sa thải' },
                  ],
                },
                strict: true,
                showCustomUi: true,
              },
            },
          },
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: 1,
                endRowIndex: lastRow,
                startColumnIndex: 0,
                endColumnIndex: 4,
              },
              cell: {
                userEnteredFormat: {
                  horizontalAlignment: 'CENTER',
                },
              },
              fields: 'userEnteredFormat.horizontalAlignment',
            },
          },
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: 1,
                endRowIndex: lastRow,
                startColumnIndex: 6,
                endColumnIndex: 7,
              },
              cell: {
                userEnteredFormat: {
                  horizontalAlignment: 'CENTER',
                },
              },
              fields: 'userEnteredFormat.horizontalAlignment',
            },
          },
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: 1,
                endRowIndex: lastRow,
                startColumnIndex: 7,
                endColumnIndex: 8,
              },
              cell: {
                userEnteredFormat: {
                  wrapStrategy: 'WRAP',
                },
              },
              fields: 'userEnteredFormat.wrapStrategy',
            },
          },
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: 1,
                endRowIndex: lastRow,
                startColumnIndex: 8,
                endColumnIndex: 9,
              },
              cell: {
                userEnteredFormat: {
                  horizontalAlignment: 'CENTER',
                },
              },
              fields: 'userEnteredFormat.horizontalAlignment',
            },
          },
        ],
      }),
    });
  }

  return {
    createdCount: rowsToAppend.length,
    updatedCount: matchedAssignments.length,
    totalRows: items.length,
    checkboxRange: lastRow >= 2 ? `${sheetTitle}!I2:I${lastRow}` : '',
  };
}

export async function syncHandlingReportToSheet(params: {
  accessToken: string;
  dateRangeText: string;
  month: string;
  weekLabel: string;
  cutoffDateText: string;
  items: HandlingReportItem[];
}): Promise<SyncSheetResult> {
  const { accessToken, dateRangeText, month, weekLabel, cutoffDateText, items } =
    params;

  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}?fields=properties.locale,sheets.properties`;
  const metadata = await sheetsFetch<SpreadsheetMetadataResponse>(metaUrl, accessToken);
  const sep = getFormulaSeparator(metadata.properties?.locale);
  const timestamp = formatNowTimestamp();

  const adminItems = items.filter((item) => !isCtvOrAcademicLevel(item.adminLevel));
  const ctvItems = items.filter((item) => isCtvOrAcademicLevel(item.adminLevel));

  const adminTab =
    adminItems.length > 0
      ? await resolveOrCreateSheetTab(accessToken, metadata, ADMIN_TAB_NAME, ADMIN_SHEET_GID)
      : null;
  const ctvTab =
    ctvItems.length > 0
      ? await resolveOrCreateSheetTab(accessToken, metadata, CTV_TAB_NAME, CTV_SHEET_GID)
      : null;

  const adminOutcome = adminTab
    ? await syncItemsToSingleTab({
        accessToken,
        sheetId: adminTab.sheetId,
        sheetTitle: adminTab.title,
        sep,
        timestamp,
        dateRangeText,
        month,
        weekLabel,
        cutoffDateText,
        items: adminItems,
      })
    : { createdCount: 0, updatedCount: 0, totalRows: 0, checkboxRange: '' };

  const ctvOutcome = ctvTab
    ? await syncItemsToSingleTab({
        accessToken,
        sheetId: ctvTab.sheetId,
        sheetTitle: ctvTab.title,
        sep,
        timestamp,
        dateRangeText,
        month,
        weekLabel,
        cutoffDateText,
        items: ctvItems,
      })
    : { createdCount: 0, updatedCount: 0, totalRows: 0, checkboxRange: '' };

  const ranges = [adminOutcome.checkboxRange, ctvOutcome.checkboxRange].filter(Boolean);

  return {
    sheetTitle: 'ADMIN & CTV',
    spreadsheetUrl: HANDLING_SHEET_URL,
    createdCount: adminOutcome.createdCount + ctvOutcome.createdCount,
    updatedCount: adminOutcome.updatedCount + ctvOutcome.updatedCount,
    totalSyncedRows: adminOutcome.totalRows + ctvOutcome.totalRows,
    checkboxRangeApplied: ranges.join(' · '),
    adminCreatedCount: adminOutcome.createdCount,
    adminUpdatedCount: adminOutcome.updatedCount,
    adminTotalRows: adminOutcome.totalRows,
    ctvCreatedCount: ctvOutcome.createdCount,
    ctvUpdatedCount: ctvOutcome.updatedCount,
    ctvTotalRows: ctvOutcome.totalRows,
  };
}

/**
 * Writes the team-leader approval date (dd/MM/yyyy) directly into column N ("Thời gian cập nhật")
 * on the corresponding ADMIN or CTV sheet if that column exists.
 */
export async function stampApprovalDatesToSheet(
  accessToken: string,
  updates: { sheetName?: string; rowNumber: number; dateText: string }[]
): Promise<number> {
  if (updates.length === 0) return 0;

  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}?fields=sheets.properties`;
  const metadata = await sheetsFetch<SpreadsheetMetadataResponse>(metaUrl, accessToken);

  const groupedByTab = new Map<string, { rowNumber: number; dateText: string }[]>();
  for (const u of updates) {
    const tabKey = u.sheetName || ADMIN_TAB_NAME;
    const list = groupedByTab.get(tabKey) ?? [];
    list.push({ rowNumber: u.rowNumber, dateText: u.dateText });
    groupedByTab.set(tabKey, list);
  }

  const valueData: { range: string; values: string[][] }[] = [];
  const structRequests: object[] = [];

  for (const [tabName, tabUpdates] of groupedByTab.entries()) {
    const fallbackGid =
      tabName.toLowerCase() === CTV_TAB_NAME.toLowerCase()
        ? CTV_SHEET_GID
        : ADMIN_SHEET_GID;
    const targetSheet = findSheetByTabSpec(metadata, tabName, fallbackGid);
    const sheetTitle = targetSheet?.properties?.title || tabName;
    const sheetId = targetSheet?.properties?.sheetId ?? fallbackGid;
    const escapedTitle = escapeSheetTitle(sheetTitle);

    for (const u of tabUpdates) {
      valueData.push({
        range: `${escapedTitle}!N${u.rowNumber}`,
        values: [[u.dateText]],
      });
    }

    const maxRow = Math.max(...tabUpdates.map((u) => u.rowNumber));
    structRequests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 1,
          endRowIndex: maxRow,
          startColumnIndex: 13,
          endColumnIndex: 14,
        },
        cell: {
          userEnteredFormat: {
            horizontalAlignment: 'CENTER',
          },
        },
        fields: 'userEnteredFormat.horizontalAlignment',
      },
    });
  }

  const batchUpdateValuesUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}/values:batchUpdate`;
  await sheetsFetch(batchUpdateValuesUrl, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: valueData,
    }),
  });

  if (structRequests.length > 0) {
    const batchStructUrl = `https://sheets.googleapis.com/v4/spreadsheets/${HANDLING_SPREADSHEET_ID}:batchUpdate`;
    await sheetsFetch(batchStructUrl, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: structRequests,
      }),
    });
  }

  return updates.length;
}

export class SheetSyncServerError extends Error {
  needsSetup: boolean;
  constructor(message: string, needsSetup = false) {
    super(message);
    this.needsSetup = needsSetup;
  }
}

export interface SheetBridgeStatus {
  configured: boolean;
  mode: 'service_account' | 'webhook' | 'unconfigured';
}

export async function fetchSheetBridgeStatus(): Promise<SheetBridgeStatus> {
  const response = await fetch(`/api/handling-sheet/sync-status?t=${Date.now()}`, {
    cache: 'no-store',
  });
  if (!response.ok) {
    return { configured: false, mode: 'unconfigured' };
  }
  return (await response.json()) as SheetBridgeStatus;
}

export async function syncHandlingReportViaServer(params: {
  dateRangeText: string;
  month: string;
  weekLabel: string;
  cutoffDateText: string;
  items: HandlingReportItem[];
}): Promise<SyncSheetResult> {
  const response = await fetch('/api/handling-sheet/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new SheetSyncServerError(
      payload?.error || `Không thể ghi dữ liệu lên Google Sheet (HTTP ${response.status}).`,
      Boolean(payload?.needsSetup)
    );
  }
  return payload as SyncSheetResult;
}

export async function stampApprovalDatesViaServer(
  updates: { sheetName?: string; rowNumber: number; dateText: string }[]
): Promise<number> {
  const response = await fetch('/api/handling-sheet/stamp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ updates }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new SheetSyncServerError(
      payload?.error || `Không thể ghi ngày duyệt vào Google Sheet (HTTP ${response.status}).`,
      Boolean(payload?.needsSetup)
    );
  }
  return Number(payload?.updatedCount ?? updates.length);
}
