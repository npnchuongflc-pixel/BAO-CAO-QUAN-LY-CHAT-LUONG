import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CalendarRange,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  ListChecks,
  RefreshCw,
  Users,
} from 'lucide-react';
import { getCurrentUserProfile } from '../../services/workspaceAuth';
import {
  CTV_PROCESSING_SHEET_NAME,
  DEFAULT_WEEKLY_SPREADSHEET_ID,
  HANDLING_METHODS,
  MASTER_WEEKLY_SHEET_TITLE,
  TEAM_LEADER_SHEET_NAME,
  WeeklySheetTrackingRecord,
  WeeklyTrackingSheetConfig,
  WeeklyTrackingStatus,
  readAllWeeklyWarningRecords,
} from '../../services/weeklyWarningSheetService';
import { normalizeFacilityName } from '../../utils/facilityUtils';
import {
  StaffViolationImportModal,
  StaffViolationRecord,
  WEEKDAY_OPTIONS,
  formatWeekdayLabel,
  loadLocalStaffViolations,
  normalizeWeekdayCode,
  saveLocalStaffViolations,
} from './StaffViolationImportModal';
import {
  AdminOffScheduleItem,
  AdminOffScheduleModal,
  findAdminScheduleForFacility,
  getFacilityDutyForWeekday,
  loadAdminOffSchedule,
  saveAdminOffSchedule,
} from './AdminOffScheduleModal';

interface WeeklyTrackingPart3PanelProps {
  selectedFacilityFilter?: string;
  selectedMonthFilter?: string;
  selectedDateFrom?: string;
  selectedDateTo?: string;
  config: WeeklyTrackingSheetConfig;
}

type AggregationTab = 'week' | 'weekday' | 'facility' | 'method' | 'status' | 'staff';

interface WeekdayAggregate {
  code: string;
  label: string;
  order: number;
  sheetNoCheckout: number;
  sheetMissingOccurrences: number;
  sheetMissingImagesSum: number;
  sheetAdminNoCheckout: number;
  sheetAdminMissingOccurrences: number;
  sheetCtvNoCheckout: number;
  sheetCtvMissingOccurrences: number;
  adminNoCheckout: number;
  adminMissingOccurrences: number;
  ctvNoCheckout: number;
  ctvMissingOccurrences: number;
  noCheckoutCount: number;
  missingImageOccurrences: number;
  totalViolations: number;
}

function getRecordYearHint(r: WeeklySheetTrackingRecord): number {
  if (r.startIso && /^\d{4}/.test(r.startIso)) {
    return Number(r.startIso.slice(0, 4));
  }
  const mY = /\d{4}/.exec(r.cutoffDate || r.weekLabel || '');
  return mY ? Number(mY[0]) : new Date().getFullYear();
}

function createEmptyWeekdayMap(): Map<string, WeekdayAggregate> {
  const map = new Map<string, WeekdayAggregate>();
  WEEKDAY_OPTIONS.forEach((opt, idx) => {
    map.set(opt.code, {
      code: opt.code,
      label: opt.label,
      order: idx,
      sheetNoCheckout: 0,
      sheetMissingOccurrences: 0,
      sheetMissingImagesSum: 0,
      sheetAdminNoCheckout: 0,
      sheetAdminMissingOccurrences: 0,
      sheetCtvNoCheckout: 0,
      sheetCtvMissingOccurrences: 0,
      adminNoCheckout: 0,
      adminMissingOccurrences: 0,
      ctvNoCheckout: 0,
      ctvMissingOccurrences: 0,
      noCheckoutCount: 0,
      missingImageOccurrences: 0,
      totalViolations: 0,
    });
  });
  return map;
}

interface ParsedViolationEntry {
  weekdayCode: string;
  isNoCheckout: boolean;
  isMissingImage: boolean;
  deficit: number;
}

function parseViolationEntries(
  record: WeeklySheetTrackingRecord,
  targetMonthKey = '',
): ParsedViolationEntry[] {
  const details = (record.violationDetails || '').trim();
  if (!details) return [];
  const yearHint = getRecordYearHint(record);
  const startMonthNum =
    record.startIso && /^\d{4}-\d{2}/.test(record.startIso)
      ? Number(record.startIso.slice(5, 7))
      : 0;
  const recordMonthKey =
    extractMonthYearKey(record.monthLabel || '') ||
    extractMonthYearKey(record.startIso || '') ||
    extractMonthYearKey(record.cutoffDate || '') ||
    extractMonthYearKey(record.weekLabel || '');

  const parts = details
    .split(/[;\n]+/)
    .map(p => p.trim())
    .filter(Boolean);

  const results: ParsedViolationEntry[] = [];

  parts.forEach(part => {
    const mDate = /(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/.exec(part);
    let entryMonthKey = '';
    if (mDate) {
      const mm = Number(mDate[2]);
      let y = mDate[3] ? Number(mDate[3]) : yearHint;
      if (y < 100) y += 2000;
      if (!mDate[3] && startMonthNum === 12 && mm === 1) {
        y += 1;
      }
      entryMonthKey = `${String(mm).padStart(2, '0')}/${y}`;
    } else {
      entryMonthKey = recordMonthKey;
    }

    if (targetMonthKey && entryMonthKey && entryMonthKey !== targetMonthKey) {
      return;
    }

    let code = '';
    const mToken = /\(?\s*(T[2-7]|CN|Thứ\s*[2-7]|Thu\s*[2-7]|Chủ\s*nhật|Chu\s*nhat)\s*\)?/i.exec(part);
    if (mToken) {
      code = normalizeWeekdayCode(mToken[1]);
    }
    if (!code && mDate) {
      const mm = Number(mDate[2]);
      let y = mDate[3] ? Number(mDate[3]) : yearHint;
      if (y < 100) y += 2000;
      if (!mDate[3] && startMonthNum === 12 && mm === 1) {
        y += 1;
      }
      const d = new Date(Date.UTC(y, mm - 1, Number(mDate[1]))).getUTCDay();
      code = d === 0 ? 'CN' : `T${d + 1}`;
    }
    if (!code) return;

    const colonIdx = part.indexOf(':');
    const body = (colonIdx >= 0 ? part.slice(colonIdx + 1) : part).trim();

    const isNoCheckout =
      /không\s*check\s*out/i.test(body) ||
      /khong\s*check\s*out/i.test(body) ||
      /không\s*làm/i.test(body) ||
      /\bkco\b/i.test(body);

    const mMissing = /thiếu\s*(\d+)\s*ảnh/i.exec(body);
    const mRatio = /\(\s*(\d+)\s*\/\s*(\d+)\s*\)/.exec(body);
    const deficit = mMissing
      ? Number(mMissing[1])
      : mRatio
        ? Math.max(0, Number(mRatio[2]) - Number(mRatio[1]))
        : 0;
    const isMissingImage = !isNoCheckout && Boolean(mMissing || mRatio || /thiếu\s*ảnh/i.test(body));

    if (isNoCheckout || isMissingImage) {
      results.push({
        weekdayCode: code,
        isNoCheckout,
        isMissingImage,
        deficit,
      });
    }
  });

  return results;
}

function addRecordDetailsToWeekdayMap(
  map: Map<string, WeekdayAggregate>,
  record: WeeklySheetTrackingRecord,
  targetMonthKey = '',
) {
  const entries = parseViolationEntries(record, targetMonthKey);
  const isCtvRecord = record.dutyRole === 'CTV';
  entries.forEach(entry => {
    const bucket = map.get(entry.weekdayCode);
    if (!bucket) return;
    if (entry.isNoCheckout) {
      bucket.sheetNoCheckout += 1;
      if (isCtvRecord) bucket.sheetCtvNoCheckout += 1;
      else bucket.sheetAdminNoCheckout += 1;
    } else if (entry.isMissingImage) {
      bucket.sheetMissingOccurrences += 1;
      bucket.sheetMissingImagesSum += entry.deficit;
      if (isCtvRecord) bucket.sheetCtvMissingOccurrences += 1;
      else bucket.sheetAdminMissingOccurrences += 1;
    }
  });
}

function extractMonthYearKey(raw: string): string {
  const s = (raw || '').trim();
  if (!s || s === 'all') return '';
  const mDmy = /(\d{1,2})[\/\-](\d{4})/.exec(s);
  if (mDmy) {
    return `${mDmy[1].padStart(2, '0')}/${mDmy[2]}`;
  }
  const mYmd = /(\d{4})-(\d{1,2})/.exec(s);
  if (mYmd) {
    return `${mYmd[2].padStart(2, '0')}/${mYmd[1]}`;
  }
  return '';
}

function parseCalendarDayUtcMs(raw: string, fallbackYear?: number): number | null {
  const s = (raw || '').trim();
  if (!s) return null;
  const mIso = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/.exec(s);
  if (mIso) {
    return Date.UTC(Number(mIso[1]), Number(mIso[2]) - 1, Number(mIso[3]));
  }
  const mDmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/.exec(s);
  if (mDmy) {
    const rawYear = Number(mDmy[3]);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    return Date.UTC(year, Number(mDmy[2]) - 1, Number(mDmy[1]));
  }
  const mDm = /^(\d{1,2})[\/\-](\d{1,2})/.exec(s);
  if (mDm && fallbackYear) {
    return Date.UTC(fallbackYear, Number(mDm[2]) - 1, Number(mDm[1]));
  }
  return null;
}

type MethodBucketKey = 'Nhắc nhở' | 'Cảnh cáo' | 'Kỷ luật' | 'Sa thải';

function normalizeHandlingMethodBucket(raw: string): MethodBucketKey | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'nhắc nhở') return 'Nhắc nhở';
  if (s === 'cảnh báo' || s === 'cảnh cáo') return 'Cảnh cáo';
  if (s === 'kỉ luật' || s === 'kỷ luật') return 'Kỷ luật';
  if (s === 'sa thải') return 'Sa thải';
  return null;
}

const isSafeSpreadsheetUrl = (url: string): boolean =>
  typeof url === 'string' && url.startsWith('https://docs.google.com/spreadsheets/');

const STATUS_BADGE_MAP: Record<WeeklyTrackingStatus, string> = {
  'Chưa xử lý': 'bg-rose-50 text-rose-700 border-rose-200',
  'Chờ QLCL xác nhận': 'bg-amber-50 text-amber-800 border-amber-200',
  'Đã đóng': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Không còn cảnh báo sau cập nhật': 'bg-sky-50 text-[#1B5EA6] border-sky-200',
};

const ALL_STATUSES: WeeklyTrackingStatus[] = [
  'Chưa xử lý',
  'Chờ QLCL xác nhận',
  'Đã đóng',
  'Không còn cảnh báo sau cập nhật',
];

export const WeeklyTrackingPart3Panel: React.FC<WeeklyTrackingPart3PanelProps> = ({
  selectedFacilityFilter = 'all',
  selectedMonthFilter = 'all',
  selectedDateFrom = '',
  selectedDateTo = '',
  config,
}) => {
  const [records, setRecords] = useState<WeeklySheetTrackingRecord[]>([]);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState(
    config.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${config.spreadsheetId || DEFAULT_WEEKLY_SPREADSHEET_ID}/edit`,
  );
  const [spreadsheetFound, setSpreadsheetFound] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastLoadedAt, setLastLoadedAt] = useState('');
  const [userLabel, setUserLabel] = useState('');

  const [activeAggTab, setActiveAggTab] = useState<AggregationTab>('week');
  const [staffViolations, setStaffViolations] = useState<StaffViolationRecord[]>(() =>
    loadLocalStaffViolations(),
  );
  const [isStaffImportModalOpen, setIsStaffImportModalOpen] = useState(false);
  const [adminSchedule, setAdminSchedule] = useState<AdminOffScheduleItem[]>(() =>
    loadAdminOffSchedule(),
  );
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);

  const loadRecords = useCallback(async () => {
    const profile = getCurrentUserProfile();
    setUserLabel(profile.label);

    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await readAllWeeklyWarningRecords();
      if (!res.success) {
        setErrorMsg(res.message || 'Không thể tải dữ liệu từ Google Sheet.');
        return;
      }

      setSpreadsheetFound(res.spreadsheetFound);
      if (res.spreadsheetUrl) setSpreadsheetUrl(res.spreadsheetUrl);
      setRecords(res.records);
      setLastLoadedAt(
        new Intl.DateTimeFormat('vi-VN', {
          timeZone: 'Asia/Ho_Chi_Minh',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(new Date()),
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi đọc dữ liệu từ Google Sheet.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecords();
    const handler = () => {
      void loadRecords();
    };
    const staffHandler = () => {
      setStaffViolations(loadLocalStaffViolations());
    };
    const scheduleHandler = () => {
      setAdminSchedule(loadAdminOffSchedule());
    };
    window.addEventListener('weekly-warning-sheet-updated', handler);
    window.addEventListener('staff-violations-updated', staffHandler);
    window.addEventListener('admin-off-schedule-updated', scheduleHandler);
    window.addEventListener('storage', staffHandler);
    window.addEventListener('storage', scheduleHandler);
    return () => {
      window.removeEventListener('weekly-warning-sheet-updated', handler);
      window.removeEventListener('staff-violations-updated', staffHandler);
      window.removeEventListener('admin-off-schedule-updated', scheduleHandler);
      window.removeEventListener('storage', staffHandler);
      window.removeEventListener('storage', scheduleHandler);
    };
  }, [loadRecords]);

  const activeGlobalMonthKey = useMemo(
    () => extractMonthYearKey(selectedMonthFilter),
    [selectedMonthFilter],
  );

  const normalizedGlobalFacility = useMemo(() => {
    if (!selectedFacilityFilter || selectedFacilityFilter === 'all') return 'all';
    return normalizeFacilityName(selectedFacilityFilter) || selectedFacilityFilter;
  }, [selectedFacilityFilter]);

  // Tổng hợp theo kỳ & cơ sở đang lọc từ 2 sheet (hỗ trợ cả Tháng hoặc Từ ngày - Đến ngày)
  const monthScopedRecords = useMemo(() => {
    return records.filter(r => {
      if (activeGlobalMonthKey) {
        const monthKeys = [
          extractMonthYearKey(r.monthLabel || ''),
          extractMonthYearKey(r.startIso || ''),
          extractMonthYearKey(r.endIso || ''),
          extractMonthYearKey(r.cutoffDate || ''),
          extractMonthYearKey(r.weekLabel || ''),
        ].filter(Boolean);
        if (monthKeys.length > 0 && !monthKeys.includes(activeGlobalMonthKey)) {
          return false;
        }
      } else {
        if (selectedDateFrom && r.endIso && r.endIso < selectedDateFrom) return false;
        if (selectedDateTo && r.startIso && r.startIso > selectedDateTo) return false;
      }
      if (normalizedGlobalFacility !== 'all') {
        const rowFac = normalizeFacilityName(r.coSo) || r.coSo;
        if (rowFac !== normalizedGlobalFacility) return false;
      }
      return true;
    });
  }, [records, activeGlobalMonthKey, normalizedGlobalFacility, selectedDateFrom, selectedDateTo]);

  // Phần KPI Lớn & Chỉ số tái phạm chịu sự chi phối của "Bộ lọc báo cáo" (Tháng, Cơ sở, Khoảng ngày) từ cả 2 sheet Admin & CTV
  const reportScopedRecords = useMemo(() => {
    return records.filter(r => {
      if (activeGlobalMonthKey) {
        const rowMonthKey =
          extractMonthYearKey(r.monthLabel || '') ||
          extractMonthYearKey(r.startIso || '') ||
          extractMonthYearKey(r.cutoffDate || '') ||
          extractMonthYearKey(r.weekLabel || '');
        if (rowMonthKey !== activeGlobalMonthKey) return false;
      }
      if (normalizedGlobalFacility !== 'all') {
        const rowFac = normalizeFacilityName(r.coSo) || r.coSo;
        if (rowFac !== normalizedGlobalFacility) return false;
      }
      if (selectedDateFrom && r.endIso && r.endIso < selectedDateFrom) return false;
      if (selectedDateTo && r.startIso && r.startIso > selectedDateTo) return false;
      return true;
    });
  }, [records, activeGlobalMonthKey, normalizedGlobalFacility, selectedDateFrom, selectedDateTo]);

  // 4 KPI LỚN thống kê tổng hợp trực tiếp từ 2 sheet (Sheet Admin & Sheet CTV)
  const bigKpis = useMemo(() => {
    const computeRoleSummary = (subset: WeeklySheetTrackingRecord[]) => {
      const received = subset.length;
      const approved = subset.filter(r => r.handled === true).length;
      const rate = received > 0 ? (approved / received) * 100 : 0;
      let diffSum = 0;
      let timed = 0;
      subset.forEach(r => {
        if (!r.updatedAt || !r.cutoffDate) return;
        const yearHint =
          (r.startIso && Number(r.startIso.slice(0, 4))) ||
          (() => {
            const mY = /\d{4}/.exec(r.cutoffDate || r.updatedAt || '');
            return mY ? Number(mY[0]) : new Date().getFullYear();
          })();
        const updatedDayMs = parseCalendarDayUtcMs(r.updatedAt, yearHint);
        const cutoffDayMs = parseCalendarDayUtcMs(r.cutoffDate, yearHint);
        if (updatedDayMs !== null && cutoffDayMs !== null) {
          diffSum += Math.max(0, Math.round((updatedDayMs - cutoffDayMs) / 86_400_000));
          timed += 1;
        }
      });
      return {
        received,
        approved,
        rate,
        totalDiffDays: diffSum,
        timedCount: timed,
        avgDays: timed > 0 ? diffSum / timed : null,
      };
    };

    const adminRows = reportScopedRecords.filter(r => r.dutyRole !== 'CTV');
    const ctvRows = reportScopedRecords.filter(r => r.dutyRole === 'CTV');
    const adminStats = computeRoleSummary(adminRows);
    const ctvStats = computeRoleSummary(ctvRows);

    const receivedCount = reportScopedRecords.length;
    const approvedCount = adminStats.approved + ctvStats.approved;
    const processingRate = receivedCount > 0 ? (approvedCount / receivedCount) * 100 : 0;
    const totalDiffDays = adminStats.totalDiffDays + ctvStats.totalDiffDays;
    const timedCount = adminStats.timedCount + ctvStats.timedCount;
    const avgProcessingDays = timedCount > 0 ? totalDiffDays / timedCount : null;

    const methodCounts: Record<MethodBucketKey, { total: number; admin: number; ctv: number }> = {
      'Nhắc nhở': { total: 0, admin: 0, ctv: 0 },
      'Cảnh cáo': { total: 0, admin: 0, ctv: 0 },
      'Kỷ luật': { total: 0, admin: 0, ctv: 0 },
      'Sa thải': { total: 0, admin: 0, ctv: 0 },
    };
    let methodChosenTotal = 0;
    reportScopedRecords.forEach(r => {
      const bucket = normalizeHandlingMethodBucket(r.handlingMethod);
      if (bucket) {
        methodCounts[bucket].total += 1;
        if (r.dutyRole === 'CTV') methodCounts[bucket].ctv += 1;
        else methodCounts[bucket].admin += 1;
        methodChosenTotal += 1;
      }
    });

    const methodBreakdown: Array<{
      index: number;
      label: MethodBucketKey;
      filterMatch: string;
      count: number;
      adminCount: number;
      ctvCount: number;
      percent: number;
    }> = [
      {
        index: 1,
        label: 'Nhắc nhở',
        filterMatch: 'Nhắc nhở',
        count: methodCounts['Nhắc nhở'].total,
        adminCount: methodCounts['Nhắc nhở'].admin,
        ctvCount: methodCounts['Nhắc nhở'].ctv,
        percent: methodChosenTotal > 0 ? (methodCounts['Nhắc nhở'].total / methodChosenTotal) * 100 : 0,
      },
      {
        index: 2,
        label: 'Cảnh cáo',
        filterMatch: 'Cảnh báo',
        count: methodCounts['Cảnh cáo'].total,
        adminCount: methodCounts['Cảnh cáo'].admin,
        ctvCount: methodCounts['Cảnh cáo'].ctv,
        percent: methodChosenTotal > 0 ? (methodCounts['Cảnh cáo'].total / methodChosenTotal) * 100 : 0,
      },
      {
        index: 3,
        label: 'Kỷ luật',
        filterMatch: 'Kỉ luật',
        count: methodCounts['Kỷ luật'].total,
        adminCount: methodCounts['Kỷ luật'].admin,
        ctvCount: methodCounts['Kỷ luật'].ctv,
        percent: methodChosenTotal > 0 ? (methodCounts['Kỷ luật'].total / methodChosenTotal) * 100 : 0,
      },
      {
        index: 4,
        label: 'Sa thải',
        filterMatch: 'Sa Thải',
        count: methodCounts['Sa thải'].total,
        adminCount: methodCounts['Sa thải'].admin,
        ctvCount: methodCounts['Sa thải'].ctv,
        percent: methodChosenTotal > 0 ? (methodCounts['Sa thải'].total / methodChosenTotal) * 100 : 0,
      },
    ];

    return {
      receivedCount,
      approvedCount,
      processingRate,
      avgProcessingDays,
      totalDiffDays,
      timedCount,
      methodChosenTotal,
      methodBreakdown,
      adminStats,
      ctvStats,
    };
  }, [reportScopedRecords]);

  const recurrenceStats = useMemo(() => {
    const facilityWeeksMap = new Map<string, { weeks: Set<string>; rowCount: number }>();
    reportScopedRecords.forEach(r => {
      if (r.status === 'Không còn cảnh báo sau cập nhật' && r.noCheckoutDays === 0 && r.missingImages === 0) {
        return;
      }
      const facKey = normalizeFacilityName(r.coSo) || r.coSo.trim();
      if (!facKey) return;
      const cur = facilityWeeksMap.get(facKey) || { weeks: new Set<string>(), rowCount: 0 };
      cur.rowCount += 1;
      cur.weeks.add(r.weekCode || r.weekLabel || String(cur.rowCount));
      facilityWeeksMap.set(facKey, cur);
    });

    const totalFacilitiesCount = facilityWeeksMap.size;
    let repeatFacilityCount = 0;
    let nonRepeatFacilityCount = 0;
    let repeatRecordCount = 0;

    facilityWeeksMap.forEach(entry => {
      const violationTimes = entry.weeks.size || entry.rowCount;
      if (violationTimes >= 2) {
        repeatFacilityCount += 1;
        repeatRecordCount += entry.rowCount;
      } else {
        nonRepeatFacilityCount += 1;
      }
    });

    const repeatRate =
      totalFacilitiesCount > 0 ? (repeatFacilityCount / totalFacilitiesCount) * 100 : 0;
    const nonRepeatRate =
      totalFacilitiesCount > 0 ? (nonRepeatFacilityCount / totalFacilitiesCount) * 100 : 0;

    return {
      totalFacilitiesCount,
      repeatFacilityCount,
      nonRepeatFacilityCount,
      repeatRecordCount,
      repeatRate,
      nonRepeatRate,
    };
  }, [reportScopedRecords]);

  const topViolationStats = useMemo(() => {
    const weekdayMap = createEmptyWeekdayMap();
    monthScopedRecords.forEach(r => {
      addRecordDetailsToWeekdayMap(weekdayMap, r, activeGlobalMonthKey);
    });

    const scopedStaff = staffViolations.filter(r => {
      if (activeGlobalMonthKey && r.monthKey && r.monthKey !== activeGlobalMonthKey) return false;
      if (normalizedGlobalFacility !== 'all' && r.coSo) {
        const fac = normalizeFacilityName(r.coSo) || r.coSo;
        if (fac !== normalizedGlobalFacility) return false;
      }
      return true;
    });

    const staffAggMap = new Map<
      string,
      {
        name: string;
        role: 'Admin' | 'CTV';
        coSo: string;
        weekday: string;
        noCheckoutCount: number;
        missingImageCount: number;
        total: number;
      }
    >();
    let hasWeekdayTaggedStaff = false;

    scopedStaff.forEach(r => {
      const cleanName = r.name.trim();
      const wd = normalizeWeekdayCode(r.weekday);
      if (wd) {
        hasWeekdayTaggedStaff = true;
        const wdBucket = weekdayMap.get(wd);
        if (wdBucket) {
          if (r.role === 'Admin') {
            wdBucket.adminNoCheckout += r.noCheckoutCount || 0;
            wdBucket.adminMissingOccurrences += r.missingImageCount || 0;
          } else {
            wdBucket.ctvNoCheckout += r.noCheckoutCount || 0;
            wdBucket.ctvMissingOccurrences += r.missingImageCount || 0;
          }
        }
      }

      if (!cleanName) return;
      const key = `${r.role}|${cleanName.toLowerCase()}`;
      const cur = staffAggMap.get(key) || {
        name: cleanName,
        role: r.role,
        coSo: r.coSo || '',
        weekday: wd,
        noCheckoutCount: 0,
        missingImageCount: 0,
        total: 0,
      };
      cur.noCheckoutCount += r.noCheckoutCount || 0;
      cur.missingImageCount += r.missingImageCount || 0;
      cur.total = cur.noCheckoutCount + cur.missingImageCount;
      if (!cur.coSo && r.coSo) cur.coSo = r.coSo;
      if (!cur.weekday && wd) cur.weekday = wd;
      staffAggMap.set(key, cur);
    });

    const allWeekdays = Array.from(weekdayMap.values()).map(w => {
      const noCheckoutCount = w.sheetNoCheckout + w.adminNoCheckout + w.ctvNoCheckout;
      const missingImageOccurrences =
        w.sheetMissingOccurrences + w.adminMissingOccurrences + w.ctvMissingOccurrences;
      const totalViolations = noCheckoutCount + missingImageOccurrences;
      const adminTotal = w.sheetAdminNoCheckout + w.sheetAdminMissingOccurrences + w.adminNoCheckout + w.adminMissingOccurrences;
      const ctvTotal = w.sheetCtvNoCheckout + w.sheetCtvMissingOccurrences + w.ctvNoCheckout + w.ctvMissingOccurrences;
      return {
        ...w,
        noCheckoutCount,
        missingImageOccurrences,
        totalViolations,
        adminTotal,
        ctvTotal,
      };
    });

    const rankedWeekdays = allWeekdays
      .filter(w => w.totalViolations > 0)
      .sort(
        (a, b) =>
          b.totalViolations - a.totalViolations ||
          b.noCheckoutCount - a.noCheckoutCount ||
          b.missingImageOccurrences - a.missingImageOccurrences ||
          b.sheetMissingImagesSum - a.sheetMissingImagesSum ||
          a.order - b.order,
      );

    const topNoCheckoutWeekday =
      [...rankedWeekdays].sort(
        (a, b) =>
          b.noCheckoutCount - a.noCheckoutCount ||
          b.totalViolations - a.totalViolations ||
          a.order - b.order,
      )[0] || null;

    const topMissingImagesWeekday =
      [...rankedWeekdays].sort(
        (a, b) =>
          b.missingImageOccurrences - a.missingImageOccurrences ||
          b.sheetMissingImagesSum - a.sheetMissingImagesSum ||
          b.totalViolations - a.totalViolations ||
          a.order - b.order,
      )[0] || null;

    const sortStaffDesc = (
      a: { total: number; noCheckoutCount: number; missingImageCount: number; name: string },
      b: { total: number; noCheckoutCount: number; missingImageCount: number; name: string },
    ) =>
      b.total - a.total ||
      b.noCheckoutCount - a.noCheckoutCount ||
      b.missingImageCount - a.missingImageCount ||
      a.name.localeCompare(b.name, 'vi');

    const rankedAllStaff = Array.from(staffAggMap.values()).filter(s => s.total > 0).sort(sortStaffDesc);
    const rankedAdmins = rankedAllStaff.filter(s => s.role === 'Admin');
    const rankedCtvs = rankedAllStaff.filter(s => s.role === 'CTV');

    return {
      rankedWeekdays,
      top1Weekday: rankedWeekdays[0] || null,
      top2Weekday: rankedWeekdays[1] || null,
      topNoCheckoutWeekday,
      topMissingImagesWeekday,
      top1Admin: rankedAdmins[0] || null,
      top2Admin: rankedAdmins[1] || null,
      top1Ctv: rankedCtvs[0] || null,
      top2Ctv: rankedCtvs[1] || null,
      rankedAllStaff,
      hasLoadedStaffData: staffViolations.length > 0,
      hasWeekdayTaggedStaff,
      scopedStaffCount: scopedStaff.length,
    };
  }, [monthScopedRecords, staffViolations, activeGlobalMonthKey, normalizedGlobalFacility]);

  // Phân loại trực tiếp từ 2 sheet riêng biệt: Sheet Admin vs Sheet CTV
  const adminCtvStats = useMemo(() => {
    let adminNoCheckout = 0;
    let adminMissingOccurrences = 0;
    let adminMissingImagesSum = 0;
    let adminRowsCount = 0;
    let adminHandledCount = 0;
    let ctvNoCheckout = 0;
    let ctvMissingOccurrences = 0;
    let ctvMissingImagesSum = 0;
    let ctvRowsCount = 0;
    let ctvHandledCount = 0;

    const facilityMap = new Map<
      string,
      {
        coSo: string;
        shortName: string;
        adminName: string;
        offWeekday: string;
        adminNoCheckout: number;
        adminMissingOccurrences: number;
        adminMissingImagesSum: number;
        adminTotal: number;
        ctvNoCheckout: number;
        ctvMissingOccurrences: number;
        ctvMissingImagesSum: number;
        ctvTotal: number;
        totalViolations: number;
      }
    >();

    monthScopedRecords.forEach(r => {
      const isCtvSheet = r.dutyRole === 'CTV';
      const isAdminSheet = r.dutyRole === 'Admin';
      if (isCtvSheet) {
        ctvRowsCount += 1;
        if (r.handled) ctvHandledCount += 1;
      } else {
        adminRowsCount += 1;
        if (r.handled) adminHandledCount += 1;
      }

      const entries = parseViolationEntries(r, activeGlobalMonthKey);
      const hasNumericFallback = entries.length === 0 && (r.noCheckoutDays > 0 || r.missingImages > 0);
      if (entries.length === 0 && !hasNumericFallback) return;

      const facKey = normalizeFacilityName(r.coSo) || r.coSo.trim() || 'Khác';
      const sched = findAdminScheduleForFacility(facKey, adminSchedule);
      const offWeekday = sched?.offWeekday || '';
      const adminName = sched?.adminName || 'Admin phụ trách';
      const shortName = sched?.shortName || facKey.replace(/^Cơ sở\s+/i, '');

      const cur = facilityMap.get(facKey) || {
        coSo: facKey,
        shortName,
        adminName,
        offWeekday,
        adminNoCheckout: 0,
        adminMissingOccurrences: 0,
        adminMissingImagesSum: 0,
        adminTotal: 0,
        ctvNoCheckout: 0,
        ctvMissingOccurrences: 0,
        ctvMissingImagesSum: 0,
        ctvTotal: 0,
        totalViolations: 0,
      };

      if (entries.length > 0) {
        entries.forEach(entry => {
          const isCtvTurn = isCtvSheet
            ? true
            : isAdminSheet
              ? false
              : getFacilityDutyForWeekday(facKey, entry.weekdayCode, adminSchedule).role === 'CTV';
          if (isCtvTurn) {
            if (entry.isNoCheckout) {
              ctvNoCheckout += 1;
              cur.ctvNoCheckout += 1;
            } else if (entry.isMissingImage) {
              ctvMissingOccurrences += 1;
              ctvMissingImagesSum += entry.deficit;
              cur.ctvMissingOccurrences += 1;
              cur.ctvMissingImagesSum += entry.deficit;
            }
            cur.ctvTotal += 1;
          } else {
            if (entry.isNoCheckout) {
              adminNoCheckout += 1;
              cur.adminNoCheckout += 1;
            } else if (entry.isMissingImage) {
              adminMissingOccurrences += 1;
              adminMissingImagesSum += entry.deficit;
              cur.adminMissingOccurrences += 1;
              cur.adminMissingImagesSum += entry.deficit;
            }
            cur.adminTotal += 1;
          }
          cur.totalViolations += 1;
        });
      } else {
        // Fallback trực tiếp theo cột G (KCO) & H (Số ảnh thiếu) của từng sheet nếu chi tiết ngày viết tay khác chuẩn
        const kco = Math.max(0, r.noCheckoutDays || 0);
        const missImg = Math.max(0, r.missingImages || 0);
        const missOcc = missImg > 0 ? 1 : 0;
        if (isCtvSheet) {
          ctvNoCheckout += kco;
          ctvMissingOccurrences += missOcc;
          ctvMissingImagesSum += missImg;
          cur.ctvNoCheckout += kco;
          cur.ctvMissingOccurrences += missOcc;
          cur.ctvMissingImagesSum += missImg;
          cur.ctvTotal += kco + missOcc;
        } else {
          adminNoCheckout += kco;
          adminMissingOccurrences += missOcc;
          adminMissingImagesSum += missImg;
          cur.adminNoCheckout += kco;
          cur.adminMissingOccurrences += missOcc;
          cur.adminMissingImagesSum += missImg;
          cur.adminTotal += kco + missOcc;
        }
        cur.totalViolations += kco + missOcc;
      }

      facilityMap.set(facKey, cur);
    });

    const adminTotal = adminNoCheckout + adminMissingOccurrences;
    const ctvTotal = ctvNoCheckout + ctvMissingOccurrences;
    const totalClassified = adminTotal + ctvTotal;
    const adminPercent = totalClassified > 0 ? (adminTotal / totalClassified) * 100 : 0;
    const ctvPercent = totalClassified > 0 ? (ctvTotal / totalClassified) * 100 : 0;

    const byFacility = Array.from(facilityMap.values()).sort(
      (a, b) =>
        b.totalViolations - a.totalViolations ||
        b.ctvTotal - a.ctvTotal ||
        a.shortName.localeCompare(b.shortName, 'vi'),
    );

    return {
      adminRowsCount,
      adminHandledCount,
      ctvRowsCount,
      ctvHandledCount,
      adminNoCheckout,
      adminMissingOccurrences,
      adminMissingImagesSum,
      adminTotal,
      adminPercent,
      ctvNoCheckout,
      ctvMissingOccurrences,
      ctvMissingImagesSum,
      ctvTotal,
      ctvPercent,
      totalClassified,
      byFacility,
    };
  }, [monthScopedRecords, adminSchedule, activeGlobalMonthKey]);

  const byWeekAgg = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        startIso: string;
        total: number;
        adminCount: number;
        ctvCount: number;
        adminTabUrl: string;
        ctvTabUrl: string;
        unhandled: number;
        pendingQlcl: number;
        closed: number;
        cleared: number;
        totalMissingImages: number;
        totalNoCheckoutDays: number;
      }
    >();

    monthScopedRecords.forEach(r => {
      const cur = map.get(r.weekCode) || {
        key: r.weekCode,
        label: r.weekLabel || r.sheetTitle,
        startIso: r.startIso,
        total: 0,
        adminCount: 0,
        ctvCount: 0,
        adminTabUrl: '',
        ctvTabUrl: '',
        unhandled: 0,
        pendingQlcl: 0,
        closed: 0,
        cleared: 0,
        totalMissingImages: 0,
        totalNoCheckoutDays: 0,
      };
      cur.total += 1;
      if (r.dutyRole === 'CTV') {
        cur.ctvCount += 1;
        if (!cur.ctvTabUrl && r.tabUrl) cur.ctvTabUrl = r.tabUrl;
      } else {
        cur.adminCount += 1;
        if (!cur.adminTabUrl && r.tabUrl) cur.adminTabUrl = r.tabUrl;
      }
      cur.totalMissingImages += r.missingImages;
      cur.totalNoCheckoutDays += r.noCheckoutDays;
      if (r.status === 'Chưa xử lý') cur.unhandled += 1;
      else if (r.status === 'Chờ QLCL xác nhận') cur.pendingQlcl += 1;
      else if (r.status === 'Đã đóng') cur.closed += 1;
      else cur.cleared += 1;
      map.set(r.weekCode, cur);
    });

    return Array.from(map.values()).sort((a, b) =>
      (b.startIso || b.key).localeCompare(a.startIso || a.key),
    );
  }, [monthScopedRecords]);

  const byWeekdayAgg = useMemo(() => {
    const map = createEmptyWeekdayMap();
    monthScopedRecords.forEach(r => {
      addRecordDetailsToWeekdayMap(map, r, activeGlobalMonthKey);
    });
    staffViolations.forEach(s => {
      if (activeGlobalMonthKey && s.monthKey && s.monthKey !== activeGlobalMonthKey) return;
      if (normalizedGlobalFacility !== 'all' && s.coSo) {
        const fac = normalizeFacilityName(s.coSo) || s.coSo;
        if (fac !== normalizedGlobalFacility) return;
      }
      const wd = normalizeWeekdayCode(s.weekday);
      if (!wd) return;
      const bucket = map.get(wd);
      if (!bucket) return;
      if (s.role === 'Admin') {
        bucket.adminNoCheckout += s.noCheckoutCount || 0;
        bucket.adminMissingOccurrences += s.missingImageCount || 0;
      } else {
        bucket.ctvNoCheckout += s.noCheckoutCount || 0;
        bucket.ctvMissingOccurrences += s.missingImageCount || 0;
      }
    });

    const list = Array.from(map.values()).map(w => {
      const noCheckoutCount = w.sheetNoCheckout + w.adminNoCheckout + w.ctvNoCheckout;
      const missingImageOccurrences =
        w.sheetMissingOccurrences + w.adminMissingOccurrences + w.ctvMissingOccurrences;
      const totalViolations = noCheckoutCount + missingImageOccurrences;
      const adminTotal = w.sheetAdminNoCheckout + w.sheetAdminMissingOccurrences + w.adminNoCheckout + w.adminMissingOccurrences;
      const ctvTotal = w.sheetCtvNoCheckout + w.sheetCtvMissingOccurrences + w.ctvNoCheckout + w.ctvMissingOccurrences;
      return {
        ...w,
        noCheckoutCount,
        missingImageOccurrences,
        totalViolations,
        adminTotal,
        ctvTotal,
      };
    });

    const rankOrder = [...list]
      .filter(w => w.totalViolations > 0)
      .sort(
        (a, b) =>
          b.totalViolations - a.totalViolations ||
          b.noCheckoutCount - a.noCheckoutCount ||
          b.missingImageOccurrences - a.missingImageOccurrences ||
          b.sheetMissingImagesSum - a.sheetMissingImagesSum ||
          a.order - b.order,
      );
    const rankByCode = new Map<string, number>();
    rankOrder.forEach((w, idx) => rankByCode.set(w.code, idx + 1));

    return list.map(w => ({
      ...w,
      rank: rankByCode.get(w.code) || null,
    }));
  }, [monthScopedRecords, staffViolations, activeGlobalMonthKey, normalizedGlobalFacility]);

  const byFacilityAgg = useMemo(() => {
    const map = new Map<
      string,
      {
        coSo: string;
        total: number;
        adminCount: number;
        ctvCount: number;
        unhandled: number;
        unhandledAdmin: number;
        unhandledCtv: number;
        pendingQlcl: number;
        closed: number;
        cleared: number;
        totalMissingImages: number;
        totalNoCheckoutDays: number;
      }
    >();
    monthScopedRecords.forEach(r => {
      const cur = map.get(r.coSo) || {
        coSo: r.coSo,
        total: 0,
        adminCount: 0,
        ctvCount: 0,
        unhandled: 0,
        unhandledAdmin: 0,
        unhandledCtv: 0,
        pendingQlcl: 0,
        closed: 0,
        cleared: 0,
        totalMissingImages: 0,
        totalNoCheckoutDays: 0,
      };
      cur.total += 1;
      if (r.dutyRole === 'CTV') cur.ctvCount += 1;
      else cur.adminCount += 1;
      cur.totalMissingImages += r.missingImages;
      cur.totalNoCheckoutDays += r.noCheckoutDays;
      if (r.status === 'Chưa xử lý') {
        cur.unhandled += 1;
        if (r.dutyRole === 'CTV') cur.unhandledCtv += 1;
        else cur.unhandledAdmin += 1;
      } else if (r.status === 'Chờ QLCL xác nhận') cur.pendingQlcl += 1;
      else if (r.status === 'Đã đóng') cur.closed += 1;
      else cur.cleared += 1;
      map.set(r.coSo, cur);
    });
    return Array.from(map.values()).sort(
      (a, b) => b.unhandled - a.unhandled || b.pendingQlcl - a.pendingQlcl || a.coSo.localeCompare(b.coSo, 'vi'),
    );
  }, [monthScopedRecords]);

  const byMethodAgg = useMemo(() => {
    const map = new Map<
      string,
      {
        method: string;
        total: number;
        adminCount: number;
        ctvCount: number;
        unhandled: number;
        pendingQlcl: number;
        closed: number;
        cleared: number;
      }
    >();
    HANDLING_METHODS.forEach(m => {
      map.set(m, { method: m, total: 0, adminCount: 0, ctvCount: 0, unhandled: 0, pendingQlcl: 0, closed: 0, cleared: 0 });
    });
    monthScopedRecords.forEach(r => {
      const key = r.handlingMethod.trim() || '(Chưa chọn phương án)';
      const cur = map.get(key) || {
        method: key,
        total: 0,
        adminCount: 0,
        ctvCount: 0,
        unhandled: 0,
        pendingQlcl: 0,
        closed: 0,
        cleared: 0,
      };
      cur.total += 1;
      if (r.dutyRole === 'CTV') cur.ctvCount += 1;
      else cur.adminCount += 1;
      if (r.status === 'Chưa xử lý') cur.unhandled += 1;
      else if (r.status === 'Chờ QLCL xác nhận') cur.pendingQlcl += 1;
      else if (r.status === 'Đã đóng') cur.closed += 1;
      else cur.cleared += 1;
      map.set(key, cur);
    });
    return Array.from(map.values());
  }, [monthScopedRecords]);

  const byStatusAgg = useMemo(() => {
    return ALL_STATUSES.map(status => {
      const matched = monthScopedRecords.filter(r => r.status === status);
      const adminCount = matched.filter(r => r.dutyRole !== 'CTV').length;
      const ctvCount = matched.filter(r => r.dutyRole === 'CTV').length;
      return {
        status,
        count: matched.length,
        adminCount,
        ctvCount,
        percent:
          monthScopedRecords.length > 0
            ? ((matched.length / monthScopedRecords.length) * 100).toFixed(1)
            : '0.0',
      };
    });
  }, [monthScopedRecords]);

  const adminSheetTitle = (config.adminSheetName || TEAM_LEADER_SHEET_NAME).trim();
  const ctvSheetTitle = (config.ctvSheetName || CTV_PROCESSING_SHEET_NAME).trim();
  const sheetDirectLinks = useMemo(() => {
    const adminRec = records.find(r => r.dutyRole !== 'CTV' && isSafeSpreadsheetUrl(r.tabUrl));
    const ctvRec = records.find(r => r.dutyRole === 'CTV' && isSafeSpreadsheetUrl(r.tabUrl));
    const fallbackAdminUrl =
      config.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${config.spreadsheetId || DEFAULT_WEEKLY_SPREADSHEET_ID}/edit`;
    const fallbackCtvUrl =
      config.ctvSpreadsheetUrl ||
      (config.ctvSpreadsheetId
        ? `https://docs.google.com/spreadsheets/d/${config.ctvSpreadsheetId}/edit`
        : fallbackAdminUrl);
    return {
      adminUrl: adminRec?.tabUrl || fallbackAdminUrl,
      ctvUrl: ctvRec?.tabUrl || fallbackCtvUrl,
    };
  }, [records, config]);

  const safeMasterUrl = isSafeSpreadsheetUrl(spreadsheetUrl) ? spreadsheetUrl : '';
  const activeSheetId = config.spreadsheetId || DEFAULT_WEEKLY_SPREADSHEET_ID;

  return (
    <div className="mb-6 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
      {/* Top Header */}
      <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-100 border border-emerald-200 flex items-center justify-center shrink-0 mt-0.5">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold uppercase tracking-wide text-[#1A3A5C]">
              Tổng Hợp &amp; Theo Dõi Xử Lý Từ 2 Sheet (Admin &amp; CTV)
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Đọc trực tiếp từ <strong>“{adminSheetTitle}”</strong> &amp; <strong>“{ctvSheetTitle}”</strong> ({MASTER_WEEKLY_SHEET_TITLE})
              {userLabel && <span className="ml-1.5 text-emerald-700 font-semibold">• Google: {userLabel}</span>}
              {lastLoadedAt && <span className="ml-1.5 font-mono text-slate-400">• Đọc lúc {lastLoadedAt}</span>}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isSafeSpreadsheetUrl(sheetDirectLinks.adminUrl) && (
            <a
              href={sheetDirectLinks.adminUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-[#1B5EA6] border border-sky-200 text-[11px] font-semibold transition-colors"
            >
              <span>Sheet Admin</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {isSafeSpreadsheetUrl(sheetDirectLinks.ctvUrl) && (
            <a
              href={sheetDirectLinks.ctvUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-[11px] font-semibold transition-colors"
            >
              <span>Sheet CTV</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <button
            type="button"
            onClick={() => void loadRecords()}
            disabled={isLoading}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Tải lại</span>
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4 text-xs">
        {/* Feedback banners */}
        {errorMsg && (
          <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {isLoading && records.length === 0 ? (
          <div className="p-6 text-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-[#1B5EA6]" />
            <span>Đang đọc dữ liệu từ 2 sheet Admin &amp; CTV (không cần đăng nhập)...</span>
          </div>
        ) : !isLoading && (!spreadsheetFound || records.length === 0) ? (
          <div className="p-6 text-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-600 space-y-2">
            <p>
              Chưa có hồ sơ nào trong 2 sheet <strong>“{adminSheetTitle}”</strong> và <strong>“{ctvSheetTitle}”</strong> của Google Sheet (
              <span className="font-mono font-semibold text-slate-700">{activeSheetId}</span>).
            </p>
            <p>
              Hãy bấm nút <strong>“Tạo báo cáo xử lý trên Google Sheet”</strong> ở <strong>Phần 2</strong> để đồng bộ tuần cần xử lý; sau khi ghi xong, Phần 3 sẽ tự động đọc và tổng hợp tại đây.
            </p>
          </div>
        ) : (
          <>
            {/* Scope indicator synchronized with "Bộ lọc báo cáo" */}
            <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#1A3A5C]">
                  <Filter className="w-3.5 h-3.5 text-emerald-600" />
                  Tổng Hợp Theo “Bộ Lọc Báo Cáo”
                </span>
                <span className="px-2 py-0.5 rounded-md border border-slate-200 bg-white font-semibold text-slate-700">
                  {activeGlobalMonthKey ? `Tháng: ${activeGlobalMonthKey}` : selectedDateFrom || selectedDateTo ? `Khoảng: ${selectedDateFrom || '...'} → ${selectedDateTo || '...'}` : 'Tất cả thời gian'}
                </span>
                <span className="px-2 py-0.5 rounded-md border border-slate-200 bg-white font-semibold text-slate-700">
                  Cơ sở: {normalizedGlobalFacility === 'all' ? 'Tất cả cơ sở' : normalizedGlobalFacility}
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-600">
                Đọc <strong className="text-[#1A3A5C]">{reportScopedRecords.length}</strong> hồ sơ ({' '}
                <strong className="text-[#1B5EA6]">Admin: {bigKpis.adminStats.received}</strong> ·{' '}
                <strong className="text-purple-700">CTV: {bigKpis.ctvStats.received}</strong>)
              </span>
            </div>

            {/* 4 BIG KPI BLOCKS (KPI LỚN) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {/* 1. Số lượt trưởng nhóm tiếp nhận */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-2xs flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                    1. Số hồ sơ 2 sheet tiếp nhận
                  </span>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-2xl sm:text-3xl font-extrabold text-[#1A3A5C] font-mono tabular-nums">
                      {bigKpis.receivedCount}
                    </span>
                    <span className="text-xs font-semibold text-slate-500">hồ sơ</span>
                  </div>
                  <div className="mt-1.5 text-[10.5px] font-mono text-slate-600 flex flex-wrap gap-x-2">
                    <span>
                      Admin: <strong className="text-[#1B5EA6]">{bigKpis.adminStats.received}</strong> ({bigKpis.adminStats.approved} duyệt)
                    </span>
                    <span>•</span>
                    <span>
                      CTV: <strong className="text-purple-700">{bigKpis.ctvStats.received}</strong> ({bigKpis.ctvStats.approved} duyệt)
                    </span>
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-600 flex items-center justify-between">
                  <span>
                    Đã duyệt: <strong className="text-emerald-700 font-mono">{bigKpis.approvedCount}</strong>
                  </span>
                  <span>
                    Chưa duyệt:{' '}
                    <strong className="text-rose-700 font-mono">
                      {Math.max(0, bigKpis.receivedCount - bigKpis.approvedCount)}
                    </strong>
                  </span>
                </div>
              </div>

              {/* 2. Tỷ lệ xử lý */}
              <div className="p-4 rounded-xl border border-sky-200 bg-sky-50/35 shadow-2xs flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#1B5EA6] block">
                    2. Tỷ lệ xử lý
                  </span>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-2xl sm:text-3xl font-extrabold text-[#1B5EA6] font-mono tabular-nums">
                      {bigKpis.processingRate.toFixed(1)}%
                    </span>
                    <span className="text-[11px] font-mono text-slate-600">
                      ({bigKpis.approvedCount}/{bigKpis.receivedCount})
                    </span>
                  </div>
                </div>
                <div className="mt-3 space-y-1.5">
                  <div className="w-full h-2 rounded-sm bg-sky-100 overflow-hidden">
                    <div
                      className="h-full bg-[#1B5EA6] transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, bigKpis.processingRate))}%` }}
                    />
                  </div>
                  <p className="text-[10.5px] text-slate-600 font-mono">
                    Admin: {bigKpis.adminStats.rate.toFixed(0)}% ({bigKpis.adminStats.approved}/{bigKpis.adminStats.received}) · CTV: {bigKpis.ctvStats.rate.toFixed(0)}% ({bigKpis.ctvStats.approved}/{bigKpis.ctvStats.received})
                  </p>
                </div>
              </div>

              {/* 3. Số lượng ngày xử lý trung bình */}
              <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/35 shadow-2xs flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 block">
                    3. Số ngày xử lý trung bình
                  </span>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-2xl sm:text-3xl font-extrabold text-amber-900 font-mono tabular-nums">
                      {bigKpis.avgProcessingDays !== null ? bigKpis.avgProcessingDays.toFixed(1) : '--'}
                    </span>
                    <span className="text-xs font-semibold text-amber-800">ngày / lượt</span>
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-amber-200/60 text-[10.5px] text-amber-900/90 space-y-0.5">
                  {bigKpis.timedCount > 0 ? (
                    <div className="font-mono font-semibold">
                      Admin: {bigKpis.adminStats.avgDays !== null ? `${bigKpis.adminStats.avgDays.toFixed(1)}n` : '--'} ({bigKpis.adminStats.timedCount}) · CTV: {bigKpis.ctvStats.avgDays !== null ? `${bigKpis.ctvStats.avgDays.toFixed(1)}n` : '--'} ({bigKpis.ctvStats.timedCount})
                    </div>
                  ) : (
                    <div className="italic text-amber-800/80">
                      Chưa có dòng nào có Thời gian cập nhật (cột N)
                    </div>
                  )}
                  <div className="text-slate-600">
                    = (Thời gian cập nhật − Ngày chốt dữ liệu) / Số lượt tính
                  </div>
                </div>
              </div>

              {/* 4. Phương án xử lý: 4 phần % */}
              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/30 shadow-2xs flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                    4. Phương án xử lý
                  </span>
                  <span className="text-[10.5px] font-mono text-emerald-800 font-semibold">
                    {bigKpis.methodChosenTotal}/{bigKpis.receivedCount} đã chọn
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                  {bigKpis.methodBreakdown.map(item => (
                    <div
                      key={item.label}
                      className="px-2 py-1.5 rounded-lg border bg-white text-slate-800 border-emerald-200/80"
                    >
                      <div className="text-[10.5px] font-semibold truncate">
                        {item.index}. {item.label}
                      </div>
                      <div className="flex items-baseline justify-between gap-1 mt-0.5 font-mono tabular-nums">
                        <span className="text-sm font-extrabold">
                          {item.percent.toFixed(1)}%
                        </span>
                        <span className="text-[10px] text-slate-500" title={`Admin: ${item.adminCount} · CTV: ${item.ctvCount}`}>
                          ({item.adminCount}A/{item.ctvCount}C)
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 4 Chỉ số bổ sung: Tái phạm, Không tái vi phạm, Top 1 & 2 Thứ vi phạm, và Phân loại Admin & CTV */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {/* 1. Chỉ số tái phạm */}
              <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50/45 shadow-2xs flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800">
                    1. Chỉ số tái phạm
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-rose-700">
                    {recurrenceStats.repeatFacilityCount}/{recurrenceStats.totalFacilitiesCount} cơ sở
                  </span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-rose-800 font-mono tabular-nums">
                    {recurrenceStats.repeatRate.toFixed(1)}%
                  </span>
                  <span className="text-[11px] text-rose-900/80">
                    ({recurrenceStats.repeatRecordCount} lượt vi phạm lặp lại)
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-sm bg-rose-100 overflow-hidden">
                  <div
                    className="h-full bg-rose-600 transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, recurrenceStats.repeatRate))}%` }}
                  />
                </div>
                <p className="text-[10.5px] text-slate-600">
                  Tỷ lệ cơ sở vi phạm từ <strong>2 tuần trở lên</strong> trên tổng số cơ sở có hồ sơ trong kỳ lọc
                </p>
              </div>

              {/* 2. Chỉ số không tái vi phạm */}
              <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/45 shadow-2xs flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                    2. Chỉ số không tái vi phạm
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-emerald-700">
                    {recurrenceStats.nonRepeatFacilityCount}/{recurrenceStats.totalFacilitiesCount} cơ sở
                  </span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-emerald-800 font-mono tabular-nums">
                    {recurrenceStats.nonRepeatRate.toFixed(1)}%
                  </span>
                  <span className="text-[11px] text-emerald-900/80">
                    (chỉ phát sinh 1 tuần, không lặp lại)
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-sm bg-emerald-100 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, recurrenceStats.nonRepeatRate))}%` }}
                  />
                </div>
                <p className="text-[10.5px] text-slate-600">
                  Tỷ lệ cơ sở chỉ có <strong>1 tuần vi phạm</strong> và không tái phạm trong kỳ lọc
                </p>
              </div>

              {/* 3. Thứ có lượt vi phạm KCO & Thiếu ảnh nhiều thứ 1 & thứ 2 (1 ô theo tháng đang lọc) */}
              <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/40 shadow-2xs flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-900">
                    3. Thứ vi phạm nhiều nhất
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-200/70 text-amber-950 text-[10px] font-bold font-mono shrink-0">
                    {activeGlobalMonthKey ? `Tháng ${activeGlobalMonthKey}` : 'Tất cả tháng'}
                  </span>
                </div>

                {topViolationStats.top1Weekday ? (
                  <div className="space-y-1.5">
                    {/* TOP 1 */}
                    <div className="px-2.5 py-2 rounded-lg bg-white/90 border border-amber-200/80">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9.5px] font-extrabold font-mono shrink-0">
                            #1
                          </span>
                          <span className="text-base font-extrabold text-[#1A3A5C]">
                            {topViolationStats.top1Weekday.label}
                          </span>
                        </div>
                        <span className="text-sm font-extrabold text-amber-900 font-mono tabular-nums">
                          {topViolationStats.top1Weekday.totalViolations} lượt
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-slate-700 font-mono tabular-nums">
                        Không CO: <strong className="text-rose-700">{topViolationStats.top1Weekday.noCheckoutCount}</strong>
                        {' · '}
                        Thiếu ảnh: <strong className="text-amber-800">{topViolationStats.top1Weekday.missingImageOccurrences}</strong>
                        <span className="text-slate-500"> ({topViolationStats.top1Weekday.adminTotal}A/{topViolationStats.top1Weekday.ctvTotal}C)</span>
                      </div>
                    </div>

                    {/* TOP 2 */}
                    <div className="px-2.5 py-2 rounded-lg bg-white/80 border border-indigo-200/80">
                      {topViolationStats.top2Weekday ? (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9.5px] font-extrabold font-mono shrink-0">
                                #2
                              </span>
                              <span className="text-sm font-extrabold text-[#1A3A5C]">
                                {topViolationStats.top2Weekday.label}
                              </span>
                            </div>
                            <span className="text-xs font-extrabold text-indigo-900 font-mono tabular-nums">
                              {topViolationStats.top2Weekday.totalViolations} lượt
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10.5px] text-slate-700 font-mono tabular-nums">
                            Không CO: <strong className="text-rose-700">{topViolationStats.top2Weekday.noCheckoutCount}</strong>
                            {' · '}
                            Thiếu ảnh: <strong className="text-amber-800">{topViolationStats.top2Weekday.missingImageOccurrences}</strong>
                            <span className="text-slate-500"> ({topViolationStats.top2Weekday.adminTotal}A/{topViolationStats.top2Weekday.ctvTotal}C)</span>
                          </div>
                        </>
                      ) : (
                        <div className="text-[11px] text-slate-500 italic">
                          Chỉ có 1 thứ phát sinh vi phạm trong kỳ
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-slate-500 py-2">
                    Chưa có dữ liệu vi phạm theo thứ trong{' '}
                    {activeGlobalMonthKey ? `tháng ${activeGlobalMonthKey}` : 'kỳ lọc'}
                  </div>
                )}

                <div className="pt-2 border-t border-amber-200/70 text-[10.5px] flex items-center justify-between gap-2">
                  <span className="text-slate-600 truncate">
                    Tổng hợp 2 sheet Admin &amp; CTV
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveAggTab('weekday')}
                    className="font-bold text-[#1B5EA6] hover:underline shrink-0 cursor-pointer"
                  >
                    Xem 7 thứ
                  </button>
                </div>
              </div>

              {/* 4. Phân loại vi phạm: 2 Sheet Admin vs CTV */}
              <div className="p-3.5 rounded-xl border border-sky-200 bg-sky-50/40 shadow-2xs flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#1A3A5C]">
                    4. Dữ liệu từ 2 Sheet
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-sky-200/70 text-[#1A3A5C] text-[10px] font-bold font-mono shrink-0">
                    {activeGlobalMonthKey ? `Tháng ${activeGlobalMonthKey}` : 'Kỳ lọc'}
                  </span>
                </div>

                {adminCtvStats.totalClassified > 0 ? (
                  <div className="space-y-1.5">
                    {/* ADMIN */}
                    <div className="px-2.5 py-2 rounded-lg bg-white/90 border border-sky-200/90">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-[#1B5EA6] text-white text-[9.5px] font-extrabold font-mono shrink-0">
                            ADMIN
                          </span>
                          <span className="text-[10.5px] font-semibold text-slate-600 font-mono">
                            {adminCtvStats.adminRowsCount} CS ({adminCtvStats.adminPercent.toFixed(0)}%)
                          </span>
                        </div>
                        <span className="text-sm font-extrabold text-[#1A3A5C] font-mono tabular-nums">
                          {adminCtvStats.adminTotal} lượt
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-slate-700 font-mono tabular-nums">
                        Không làm: <strong className="text-rose-700">{adminCtvStats.adminNoCheckout}</strong>
                        {' · '}
                        Làm thiếu: <strong className="text-amber-800">{adminCtvStats.adminMissingOccurrences}</strong>
                        {adminCtvStats.adminMissingImagesSum > 0 && (
                          <span className="text-slate-500"> ({adminCtvStats.adminMissingImagesSum} ảnh)</span>
                        )}
                      </div>
                    </div>

                    {/* CTV */}
                    <div className="px-2.5 py-2 rounded-lg bg-white/90 border border-purple-200/90">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-purple-700 text-white text-[9.5px] font-extrabold font-mono shrink-0">
                            CTV
                          </span>
                          <span className="text-[10.5px] font-semibold text-slate-600 font-mono">
                            {adminCtvStats.ctvRowsCount} CS ({adminCtvStats.ctvPercent.toFixed(0)}%)
                          </span>
                        </div>
                        <span className="text-sm font-extrabold text-purple-900 font-mono tabular-nums">
                          {adminCtvStats.ctvTotal} lượt
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-slate-700 font-mono tabular-nums">
                        Không làm: <strong className="text-rose-700">{adminCtvStats.ctvNoCheckout}</strong>
                        {' · '}
                        Làm thiếu: <strong className="text-amber-800">{adminCtvStats.ctvMissingOccurrences}</strong>
                        {adminCtvStats.ctvMissingImagesSum > 0 && (
                          <span className="text-slate-500"> ({adminCtvStats.ctvMissingImagesSum} ảnh)</span>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-slate-500 py-2">
                    Chưa có lượt vi phạm trong{' '}
                    {activeGlobalMonthKey ? `tháng ${activeGlobalMonthKey}` : 'kỳ lọc'}
                  </div>
                )}

                <div className="pt-2 border-t border-sky-200/70 text-[10.5px] flex items-center justify-between gap-2">
                  <span className="text-slate-600 truncate">
                    Tổng <strong className="text-[#1A3A5C] font-mono">{adminCtvStats.totalClassified}</strong> lượt từ 2 sheet
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveAggTab('staff')}
                    className="font-bold text-[#1B5EA6] hover:underline shrink-0 cursor-pointer"
                  >
                    Chi tiết ({adminCtvStats.byFacility.length} CS)
                  </button>
                </div>
              </div>
            </div>

            {/* 6 Aggregation Dimensions */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-3 py-2 bg-slate-100/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                    Tổng hợp theo chiều dữ liệu
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">
                    (Từ 2 sheet Admin &amp; CTV: {monthScopedRecords.length}/{records.length} hồ sơ)
                  </span>
                </div>
                <div className="inline-flex flex-wrap rounded-lg bg-white p-0.5 border border-slate-200 gap-0.5">
                  <button
                    type="button"
                    onClick={() => setActiveAggTab('week')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      activeAggTab === 'week'
                        ? 'bg-[#1B5EA6] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <CalendarRange className="w-3 h-3" />
                    <span>Theo Tuần ({byWeekAgg.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveAggTab('weekday')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      activeAggTab === 'weekday'
                        ? 'bg-[#1B5EA6] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <CalendarDays className="w-3 h-3" />
                    <span>Theo Thứ (7)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveAggTab('facility')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      activeAggTab === 'facility'
                        ? 'bg-[#1B5EA6] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Building2 className="w-3 h-3" />
                    <span>Theo Cơ sở ({byFacilityAgg.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveAggTab('method')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      activeAggTab === 'method'
                        ? 'bg-[#1B5EA6] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ListChecks className="w-3 h-3" />
                    <span>Theo Phương án xử lý ({byMethodAgg.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveAggTab('status')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      activeAggTab === 'status'
                        ? 'bg-[#1B5EA6] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    <span>Theo Trạng thái</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveAggTab('staff')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      activeAggTab === 'staff'
                        ? 'bg-[#1B5EA6] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Users className="w-3 h-3" />
                    <span>Admin &amp; CTV ({adminCtvStats.byFacility.length})</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto max-h-64">
                {activeAggTab === 'week' && (
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 uppercase font-semibold border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">Tuần</th>
                        <th className="p-2.5 text-center">Hồ sơ (A / C)</th>
                        <th className="p-2.5 text-center text-rose-700">Chưa xử lý</th>
                        <th className="p-2.5 text-center text-amber-700">Chờ QLCL</th>
                        <th className="p-2.5 text-center text-emerald-700">Đã đóng</th>
                        <th className="p-2.5 text-center text-[#1B5EA6]">Hết cảnh báo</th>
                        <th className="p-2.5 text-center">Ngày KCO / Ảnh thiếu</th>
                        <th className="p-2.5 text-center">Mở 2 Sheet</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {byWeekAgg.map(w => (
                        <tr key={w.key} className="hover:bg-slate-50/80">
                          <td className="p-2.5 font-semibold text-[#1A3A5C]">{w.label}</td>
                          <td className="p-2.5 text-center font-mono">
                            <span className="font-bold text-[#1A3A5C]">{w.total}</span>
                            <span className="text-[10px] text-slate-500 ml-1">
                              ({w.adminCount}A / {w.ctvCount}C)
                            </span>
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-rose-700">
                            {w.unhandled}
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-amber-700">
                            {w.pendingQlcl}
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-emerald-700">
                            {w.closed}
                          </td>
                          <td className="p-2.5 text-center font-mono text-[#1B5EA6]">{w.cleared}</td>
                          <td className="p-2.5 text-center font-mono text-slate-600">
                            {w.totalNoCheckoutDays} ngày / {w.totalMissingImages} ảnh
                          </td>
                          <td className="p-2.5 text-center">
                            <div className="inline-flex items-center gap-2">
                              {isSafeSpreadsheetUrl(w.adminTabUrl) && (
                                <a
                                  href={w.adminTabUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-[#1B5EA6] hover:underline font-semibold"
                                >
                                  <span>Admin</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              {isSafeSpreadsheetUrl(w.ctvTabUrl) && (
                                <a
                                  href={w.ctvTabUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-purple-700 hover:underline font-semibold"
                                >
                                  <span>CTV</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {activeAggTab === 'weekday' && (
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 uppercase font-semibold border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">Thứ</th>
                        <th className="p-2.5 text-center text-rose-700">Lượt Không check out</th>
                        <th className="p-2.5 text-center text-amber-700">Lượt Thiếu ảnh</th>
                        <th className="p-2.5 text-center">Số ảnh thiếu</th>
                        <th className="p-2.5 text-center">Admin / CTV</th>
                        <th className="p-2.5 text-center text-[#1A3A5C]">Tổng lượt vi phạm</th>
                        <th className="p-2.5 text-center">Xếp hạng</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {byWeekdayAgg.map(w => (
                        <tr
                          key={w.code}
                          className={
                            w.rank === 1
                              ? 'bg-amber-50/70 font-semibold'
                              : w.rank === 2
                                ? 'bg-indigo-50/50 font-semibold'
                                : 'hover:bg-slate-50/80'
                          }
                        >
                          <td className="p-2.5 font-semibold text-[#1A3A5C]">{w.label}</td>
                          <td className="p-2.5 text-center font-mono font-bold text-rose-700">
                            {w.noCheckoutCount}
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-amber-700">
                            {w.missingImageOccurrences}
                          </td>
                          <td className="p-2.5 text-center font-mono text-slate-600">
                            {w.sheetMissingImagesSum}
                          </td>
                          <td className="p-2.5 text-center font-mono text-[10.5px]">
                            <span className="text-[#1B5EA6] font-semibold">{w.adminTotal}A</span>
                            <span className="text-slate-400"> / </span>
                            <span className="text-purple-700 font-semibold">{w.ctvTotal}C</span>
                          </td>
                          <td className="p-2.5 text-center font-mono font-extrabold text-[#1A3A5C]">
                            {w.totalViolations}
                          </td>
                          <td className="p-2.5 text-center font-mono">
                            {w.rank === 1 ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 text-[10px] font-extrabold">
                                TOP 1
                              </span>
                            ) : w.rank === 2 ? (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-200/80 text-indigo-950 text-[10px] font-extrabold">
                                TOP 2
                              </span>
                            ) : w.rank ? (
                              <span className="text-slate-500">#{w.rank}</span>
                            ) : (
                              <span className="text-slate-400">--</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {activeAggTab === 'facility' && (
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 uppercase font-semibold border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">Cơ sở</th>
                        <th className="p-2.5 text-center">Hồ sơ 2 sheet (A / C)</th>
                        <th className="p-2.5 text-center text-rose-700">Tồn chưa xử lý</th>
                        <th className="p-2.5 text-center">Lũy kế KCO / Thiếu ảnh</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {byFacilityAgg.map(f => (
                        <tr key={f.coSo} className="hover:bg-slate-50/80">
                          <td className="p-2.5 font-semibold text-slate-800">{f.coSo}</td>
                          <td className="p-2.5 text-center font-mono">
                            <span className="font-bold text-[#1A3A5C]">{f.total}</span>
                            <span className="text-[10px] text-slate-500 ml-1">
                              ({f.adminCount}A / {f.ctvCount}C)
                            </span>
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-rose-700">
                            {f.unhandled}
                            {f.unhandled > 0 && (
                              <span className="text-[10px] font-normal text-slate-500 ml-1">
                                ({f.unhandledAdmin}A/{f.unhandledCtv}C)
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 text-center font-mono text-slate-600">
                            {f.totalNoCheckoutDays} ngày / {f.totalMissingImages} ảnh
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {activeAggTab === 'method' && (
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 uppercase font-semibold border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">Phương án xử lý</th>
                        <th className="p-2.5 text-center">Tổng (A / C)</th>
                        <th className="p-2.5 text-center text-rose-700">Chưa xử lý</th>
                        <th className="p-2.5 text-center text-amber-700">Chờ QLCL xác nhận</th>
                        <th className="p-2.5 text-center text-emerald-700">Đã đóng</th>
                        <th className="p-2.5 text-center text-[#1B5EA6]">Hết cảnh báo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {byMethodAgg.map(m => (
                        <tr key={m.method} className="hover:bg-slate-50/80">
                          <td className="p-2.5 font-semibold text-slate-800">{m.method}</td>
                          <td className="p-2.5 text-center font-mono">
                            <span className="font-bold">{m.total}</span>
                            <span className="text-[10px] text-slate-500 ml-1">
                              ({m.adminCount}A/{m.ctvCount}C)
                            </span>
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-rose-700">
                            {m.unhandled}
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-amber-700">
                            {m.pendingQlcl}
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-emerald-700">
                            {m.closed}
                          </td>
                          <td className="p-2.5 text-center font-mono text-[#1B5EA6]">{m.cleared}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {activeAggTab === 'status' && (
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 uppercase font-semibold border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">Trạng thái xử lý</th>
                        <th className="p-2.5 text-center">Tổng hồ sơ (A / C)</th>
                        <th className="p-2.5 text-center">Tỷ lệ %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {byStatusAgg.map(s => (
                        <tr key={s.status} className="hover:bg-slate-50/80">
                          <td className="p-2.5">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${STATUS_BADGE_MAP[s.status]}`}
                            >
                              {s.status}
                            </span>
                          </td>
                          <td className="p-2.5 text-center font-mono font-bold text-slate-800">
                            {s.count}
                            <span className="text-[10px] font-normal text-slate-500 ml-1.5">
                              ({s.adminCount} Admin / {s.ctvCount} CTV)
                            </span>
                          </td>
                          <td className="p-2.5 text-center font-mono text-slate-600">
                            {s.percent}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {activeAggTab === 'staff' && (
                  adminCtvStats.byFacility.length === 0 ? (
                    <div className="p-5 text-center text-slate-500 space-y-2">
                      <p>
                        Chưa có dữ liệu vi phạm để phân loại Admin &amp; CTV trong{' '}
                        {activeGlobalMonthKey ? `tháng ${activeGlobalMonthKey}` : 'kỳ lọc'}.
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsScheduleModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B5EA6] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <CalendarDays className="w-3.5 h-3.5" />
                        <span>Xem lịch nghỉ Admin ({adminSchedule.length} CS)</span>
                      </button>
                    </div>
                  ) : (
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 text-slate-600 uppercase font-semibold border-b border-slate-200">
                        <tr>
                          <th className="p-2.5">Cơ sở</th>
                          <th className="p-2.5">Admin phụ trách (Nghỉ)</th>
                          <th className="p-2.5 text-center text-[#1B5EA6]">Admin: Không làm</th>
                          <th className="p-2.5 text-center text-[#1B5EA6]">Admin: Làm thiếu</th>
                          <th className="p-2.5 text-center text-purple-700">CTV: Không làm</th>
                          <th className="p-2.5 text-center text-purple-700">CTV: Làm thiếu</th>
                          <th className="p-2.5 text-center text-[#1A3A5C]">Tổng lượt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {adminCtvStats.byFacility.map(row => (
                          <tr key={row.coSo} className="hover:bg-slate-50/80">
                            <td className="p-2.5 font-semibold text-[#1A3A5C]">{row.shortName}</td>
                            <td className="p-2.5 text-slate-700">
                              <span>{row.adminName}</span>
                              {row.offWeekday && (
                                <span
                                  className={`ml-1.5 inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    row.offWeekday === 'T2'
                                      ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                                  }`}
                                >
                                  Nghỉ {formatWeekdayLabel(row.offWeekday)}
                                </span>
                              )}
                            </td>
                            <td className="p-2.5 text-center font-mono font-bold text-rose-700">
                              {row.adminNoCheckout}
                            </td>
                            <td className="p-2.5 text-center font-mono font-bold text-amber-700">
                              {row.adminMissingOccurrences}
                              {row.adminMissingImagesSum > 0 && (
                                <span className="text-[10px] font-normal text-slate-500"> ({row.adminMissingImagesSum} ảnh)</span>
                              )}
                            </td>
                            <td className="p-2.5 text-center font-mono font-bold text-rose-700 bg-purple-50/35">
                              {row.ctvNoCheckout}
                            </td>
                            <td className="p-2.5 text-center font-mono font-bold text-amber-700 bg-purple-50/35">
                              {row.ctvMissingOccurrences}
                              {row.ctvMissingImagesSum > 0 && (
                                <span className="text-[10px] font-normal text-slate-500"> ({row.ctvMissingImagesSum} ảnh)</span>
                              )}
                            </td>
                            <td className="p-2.5 text-center font-mono font-extrabold text-[#1A3A5C]">
                              {row.totalViolations}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )
                )}
              </div>
            </div>

          </>
        )}
      </div>

      <StaffViolationImportModal
        isOpen={isStaffImportModalOpen}
        onClose={() => setIsStaffImportModalOpen(false)}
        records={staffViolations}
        onSaveRecords={next => {
          saveLocalStaffViolations(next);
          setStaffViolations(next);
        }}
        defaultMonthKey={activeGlobalMonthKey}
      />

      <AdminOffScheduleModal
        isOpen={isScheduleModalOpen}
        onClose={() => setIsScheduleModalOpen(false)}
        schedule={adminSchedule}
        onSaveSchedule={next => {
          saveAdminOffSchedule(next);
          setAdminSchedule(next);
        }}
      />
    </div>
  );
};
