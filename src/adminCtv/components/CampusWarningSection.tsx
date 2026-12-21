import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  LayoutGrid,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  buildHandlingReportItems,
  makePersonIdentityKey,
} from '../lib/googleSheetsSync';
import type { EvaluationRecord, HandlingSheetRecord } from '../types/evaluation';
import { EvidencePreview } from './EvidencePreview';
import { SheetSyncModal } from './SheetSyncModal';

export type WeekFilterKey = 'month' | 'T1' | 'T2' | 'T3' | 'T4';
export type ReportWeekKey = 'T1' | 'T2' | 'T3' | 'T4';
export type RoleFilterKey = 'ALL' | 'ADMIN' | 'CTV';
export type Section2ViewMode = 'person' | 'campus';

const PAGE_SIZE = 10;

interface CampusWarningSectionProps {
  allRecords: EvaluationRecord[];
  campuses: string[];
  activeMonth: string;
  selectedCampusFilter: string;
  weekFilter: WeekFilterKey;
  onWeekFilterChange: (week: WeekFilterKey) => void;
  roleFilter: RoleFilterKey;
  onRoleFilterChange: (role: RoleFilterKey) => void;
  viewMode?: Section2ViewMode;
  onViewModeChange?: (mode: Section2ViewMode) => void;
  isLoading: boolean;
  handlingRecords?: HandlingSheetRecord[];
  onHandlingSheetUpdated?: () => void;
}

interface DayBucket {
  day: number;
  total: number;
  violations: number;
  records: EvaluationRecord[];
}

interface PersonRowData {
  key: string;
  adminName: string;
  adminLevel: string;
  campuses: string[];
  periodTotal: number;
  periodViolations: number;
  periodPending: number;
  periodRate: number;
  monthTotal: number;
  monthViolations: number;
  days: DayBucket[];
  periodRecords: EvaluationRecord[];
}

interface CampusRowData {
  key: string;
  campusName: string;
  violatingPersonnelCount: number;
  periodTotal: number;
  periodViolations: number;
  periodPending: number;
  periodRate: number;
  days: DayBucket[];
  periodRecords: EvaluationRecord[];
}

function getDaysInMonth(monthYear: string): number {
  const [mStr, yStr] = monthYear.split('/');
  const month = Number(mStr);
  const year = Number(yStr);
  if (!month || !year) return 31;
  return new Date(year, month, 0).getDate();
}

function getWeekBounds(week: WeekFilterKey, daysInMonth: number): [number, number] {
  switch (week) {
    case 'T1':
      return [1, 6];
    case 'T2':
      return [7, 13];
    case 'T3':
      return [14, 20];
    case 'T4':
      return [21, daysInMonth];
    case 'month':
    default:
      return [1, daysInMonth];
  }
}

function getDayFromRecord(record: EvaluationRecord): number | null {
  if (record.isoDate) {
    const day = Number(record.isoDate.split('-')[2]);
    if (Number.isFinite(day) && day >= 1 && day <= 31) return day;
  }
  if (record.evaluationDate) {
    const day = Number(record.evaluationDate.split('/')[0]);
    if (Number.isFinite(day) && day >= 1 && day <= 31) return day;
  }
  return null;
}

function getWeekForDay(day: number | null): ReportWeekKey {
  if (!day || day <= 6) return 'T1';
  if (day <= 13) return 'T2';
  if (day <= 20) return 'T3';
  return 'T4';
}

function isValidHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

function extractEvidenceLinks(raw: string): string[] {
  if (!raw.trim()) return [];
  return raw
    .split(/[\n\r\s]+/)
    .map((s) => s.trim())
    .filter((s) => isValidHttpUrl(s));
}

function getSpecificErrorDetails(rec: EvaluationRecord): string[] {
  const details: string[] = [];

  if (rec.detailError) {
    details.push(rec.detailError);
  }
  if (rec.violationError && rec.violationError !== rec.violationCategory) {
    details.push(rec.violationError);
  }

  const weakCriteria: string[] = [];
  if (rec.uniform.toLowerCase() === 'yếu') weakCriteria.push('Đồng phục');
  if (rec.punctuality.toLowerCase() === 'yếu') weakCriteria.push('Thời gian/Duy trì');
  if (rec.conduct.toLowerCase() === 'yếu') weakCriteria.push('Tác phong');
  if (rec.safetyOrder.toLowerCase() === 'yếu') weakCriteria.push('An toàn/Trật tự');
  if (rec.phoneLaptopUsage.toLowerCase() === 'yếu') {
    weakCriteria.push('Sử dụng điện thoại/laptop');
  }

  if (weakCriteria.length > 0 && !rec.detailError) {
    details.push(`Tiêu chí chưa đạt: ${weakCriteria.join(', ')}`);
  }

  if (rec.evidenceUrl && !isValidHttpUrl(rec.evidenceUrl)) {
    details.push(rec.evidenceUrl);
  }

  return details;
}

function isCtvLevel(adminLevel: string): boolean {
  const normalized = adminLevel
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
  return normalized.includes('ctv') || normalized.includes('hoc vu');
}

export function CampusWarningSection({
  allRecords,
  campuses: _campuses,
  activeMonth,
  selectedCampusFilter,
  weekFilter,
  onWeekFilterChange,
  roleFilter,
  onRoleFilterChange,
  viewMode: controlledViewMode,
  onViewModeChange,
  isLoading,
  handlingRecords,
  onHandlingSheetUpdated,
}: CampusWarningSectionProps) {
  const [internalViewMode, setInternalViewMode] = useState<Section2ViewMode>('person');
  const viewMode = controlledViewMode ?? internalViewMode;
  const setViewMode = (nextMode: Section2ViewMode) => {
    if (onViewModeChange) {
      onViewModeChange(nextMode);
    } else {
      setInternalViewMode(nextMode);
    }
  };

  const [modalWeek, setModalWeek] = useState<ReportWeekKey>('T1');
  const [currentPage, setCurrentPage] = useState(1);
  const [detailPersonKey, setDetailPersonKey] = useState<string | null>(null);
  const [detailCampusKey, setDetailCampusKey] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'violations' | 'all'>('violations');
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [hoveredTooltip, setHoveredTooltip] = useState<{
    key: string;
    day: number;
    total: number;
    violations: number;
  } | null>(null);

  useEffect(() => {
    setCurrentPage(1);
  }, [weekFilter, roleFilter, selectedCampusFilter, activeMonth, viewMode]);

  const daysInMonth = useMemo(() => getDaysInMonth(activeMonth), [activeMonth]);
  const [weekStart, weekEnd] = useMemo(
    () => getWeekBounds(weekFilter, daysInMonth),
    [weekFilter, daysInMonth]
  );

  const monthRecords = useMemo(() => {
    return allRecords.filter((r) => r.month === activeMonth);
  }, [allRecords, activeMonth]);

  // Latest evaluation date within activeMonth (e.g. "04/12")
  const latestDateShort = useMemo(() => {
    const isoDates = monthRecords.map((r) => r.isoDate).filter(Boolean).sort();
    if (isoDates.length === 0) return '--/--';
    const latest = isoDates[isoDates.length - 1];
    const [, mm, dd] = latest.split('-');
    return `${dd}/${mm}`;
  }, [monthRecords]);

  const cutoffDateFull = useMemo(() => {
    const isoDates = monthRecords.map((r) => r.isoDate).filter(Boolean).sort();
    if (isoDates.length > 0) {
      const latest = isoDates[isoDates.length - 1];
      const [yyyy, mm, dd] = latest.split('-');
      return `${dd}/${mm}/${yyyy}`;
    }
    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')}/${String(
      now.getMonth() + 1
    ).padStart(2, '0')}/${now.getFullYear()}`;
  }, [monthRecords]);

  const monthShort = activeMonth.split('/')[0] || '--';

  const latestDayInMonth = useMemo(() => {
    const isoDates = monthRecords.map((r) => r.isoDate).filter(Boolean).sort();
    if (isoDates.length === 0) return null;
    const latest = isoDates[isoDates.length - 1];
    const dayNum = Number(latest.split('-')[2]);
    return Number.isFinite(dayNum) ? dayNum : null;
  }, [monthRecords]);

  const [modalWeekStart, modalWeekEnd] = useMemo(
    () => getWeekBounds(modalWeek, daysInMonth),
    [modalWeek, daysInMonth]
  );

  const modalDateRangeText = useMemo(() => {
    const s = String(modalWeekStart).padStart(2, '0');
    const e = String(modalWeekEnd).padStart(2, '0');
    return `${s}/${activeMonth} - ${e}/${activeMonth}`;
  }, [modalWeekStart, modalWeekEnd, activeMonth]);

  const modalHandlingItems = useMemo(() => {
    const weekRecords = monthRecords.filter((rec) => {
      if (selectedCampusFilter !== 'ALL' && rec.campus !== selectedCampusFilter) {
        return false;
      }
      const dayNum = getDayFromRecord(rec);
      return dayNum !== null && dayNum >= modalWeekStart && dayNum <= modalWeekEnd;
    });

    return buildHandlingReportItems(weekRecords);
  }, [selectedCampusFilter, monthRecords, modalWeekStart, modalWeekEnd]);

  const periodRangeLabel = useMemo(() => {
    const s = String(weekStart).padStart(2, '0');
    const e = String(weekEnd).padStart(2, '0');
    if (weekFilter === 'month') {
      return `Cả tháng (${s}/${monthShort}–${e}/${monthShort})`;
    }
    return `Tuần ${weekFilter}: ${s}/${monthShort}–${e}/${monthShort}`;
  }, [weekFilter, weekStart, weekEnd, monthShort]);

  const personRows = useMemo<PersonRowData[]>(() => {
    const filteredMonthRecords =
      selectedCampusFilter !== 'ALL'
        ? monthRecords.filter((r) => r.campus === selectedCampusFilter)
        : monthRecords;

    const personMap = new Map<
      string,
      {
        key: string;
        adminName: string;
        adminLevel: string;
        campusSet: Set<string>;
        records: EvaluationRecord[];
      }
    >();

    for (const rec of filteredMonthRecords) {
      const campusName = rec.campus.trim() || 'Chưa rõ cơ sở';
      const trimmedName = rec.adminName.trim();
      const resolvedLevel = rec.adminLevel.replace(/\s+/g, ' ').trim() || 'Admin';
      const key = trimmedName
        ? makePersonIdentityKey(trimmedName, resolvedLevel)
        : `__unnamed_${rec.id}`;
      const existing = personMap.get(key);

      if (existing) {
        existing.records.push(rec);
        existing.campusSet.add(campusName);
      } else {
        personMap.set(key, {
          key,
          adminName: trimmedName || 'Chưa cập nhật tên',
          adminLevel: resolvedLevel,
          campusSet: new Set([campusName]),
          records: [rec],
        });
      }
    }

    const rows: PersonRowData[] = [];

    for (const person of personMap.values()) {
      const days: DayBucket[] = Array.from({ length: daysInMonth }, (_, i) => ({
        day: i + 1,
        total: 0,
        violations: 0,
        records: [],
      }));

      for (const rec of person.records) {
        const dayNum = getDayFromRecord(rec);
        if (dayNum && dayNum >= 1 && dayNum <= daysInMonth) {
          const bucket = days[dayNum - 1];
          bucket.total += 1;
          if (rec.isViolation) bucket.violations += 1;
          bucket.records.push(rec);
        }
      }

      const periodRecords = person.records.filter((rec) => {
        if (weekFilter === 'month') return true;
        const dayNum = getDayFromRecord(rec);
        return dayNum !== null && dayNum >= weekStart && dayNum <= weekEnd;
      });

      const periodTotal = periodRecords.length;
      const periodViolations = periodRecords.filter((r) => r.isViolation).length;

      // Chỉ hiện những nhân sự có lỗi vi phạm trong kỳ đang lọc
      if (periodViolations === 0) continue;

      const periodPending = periodRecords.filter(
        (r) => r.isViolation && r.status.toLowerCase().includes('chưa xử lý')
      ).length;
      const periodRate = periodTotal > 0 ? (periodViolations / periodTotal) * 100 : 0;

      const monthTotal = person.records.length;
      const monthViolations = person.records.filter((r) => r.isViolation).length;

      rows.push({
        key: person.key,
        adminName: person.adminName,
        adminLevel: person.adminLevel,
        campuses: Array.from(person.campusSet).sort((a, b) => a.localeCompare(b, 'vi')),
        periodTotal,
        periodViolations,
        periodPending,
        periodRate,
        monthTotal,
        monthViolations,
        days,
        periodRecords,
      });
    }

    return rows.sort((a, b) => {
      if (b.periodViolations !== a.periodViolations) {
        return b.periodViolations - a.periodViolations;
      }
      if (b.periodRate !== a.periodRate) {
        return b.periodRate - a.periodRate;
      }
      const nameCmp = a.adminName.localeCompare(b.adminName, 'vi');
      if (nameCmp !== 0) return nameCmp;
      return a.adminLevel.localeCompare(b.adminLevel, 'vi');
    });
  }, [
    selectedCampusFilter,
    monthRecords,
    daysInMonth,
    weekFilter,
    weekStart,
    weekEnd,
  ]);

  const filteredByRoleRows = useMemo(() => {
    if (roleFilter === 'ADMIN') {
      return personRows.filter((row) => !isCtvLevel(row.adminLevel));
    }
    if (roleFilter === 'CTV') {
      return personRows.filter((row) => isCtvLevel(row.adminLevel));
    }
    return personRows;
  }, [personRows, roleFilter]);

  const campusRows = useMemo<CampusRowData[]>(() => {
    const filteredMonthRecords = monthRecords.filter((rec) => {
      if (selectedCampusFilter !== 'ALL' && rec.campus !== selectedCampusFilter) {
        return false;
      }
      const level = rec.adminLevel.trim() || 'Admin';
      if (roleFilter === 'ADMIN' && isCtvLevel(level)) return false;
      if (roleFilter === 'CTV' && !isCtvLevel(level)) return false;
      return true;
    });

    const campusMap = new Map<
      string,
      {
        key: string;
        campusName: string;
        records: EvaluationRecord[];
      }
    >();

    for (const rec of filteredMonthRecords) {
      const campusName = rec.campus.trim() || 'Chưa rõ cơ sở';
      const key = campusName.toLowerCase();
      const existing = campusMap.get(key);
      if (existing) {
        existing.records.push(rec);
      } else {
        campusMap.set(key, {
          key,
          campusName,
          records: [rec],
        });
      }
    }

    const rows: CampusRowData[] = [];

    for (const campus of campusMap.values()) {
      const days: DayBucket[] = Array.from({ length: daysInMonth }, (_, i) => ({
        day: i + 1,
        total: 0,
        violations: 0,
        records: [],
      }));

      for (const rec of campus.records) {
        const dayNum = getDayFromRecord(rec);
        if (dayNum && dayNum >= 1 && dayNum <= daysInMonth) {
          const bucket = days[dayNum - 1];
          bucket.total += 1;
          if (rec.isViolation) bucket.violations += 1;
          bucket.records.push(rec);
        }
      }

      const periodRecords = campus.records.filter((rec) => {
        if (weekFilter === 'month') return true;
        const dayNum = getDayFromRecord(rec);
        return dayNum !== null && dayNum >= weekStart && dayNum <= weekEnd;
      });

      const periodTotal = periodRecords.length;
      const violationRecords = periodRecords.filter((r) => r.isViolation);
      const periodViolations = violationRecords.length;

      // Chỉ hiện những cơ sở có lỗi vi phạm trong kỳ đang lọc
      if (periodViolations === 0) continue;

      const violatingPeople = new Set<string>();
      for (const rec of violationRecords) {
        const trimmedName = rec.adminName.trim();
        const personKey = trimmedName
          ? makePersonIdentityKey(trimmedName, rec.adminLevel)
          : `__unnamed_${rec.id}`;
        violatingPeople.add(personKey);
      }

      const periodPending = violationRecords.filter((r) =>
        r.status.toLowerCase().includes('chưa xử lý')
      ).length;
      const periodRate = periodTotal > 0 ? (periodViolations / periodTotal) * 100 : 0;

      rows.push({
        key: campus.key,
        campusName: campus.campusName,
        violatingPersonnelCount: violatingPeople.size,
        periodTotal,
        periodViolations,
        periodPending,
        periodRate,
        days,
        periodRecords,
      });
    }

    return rows.sort((a, b) => {
      if (b.periodViolations !== a.periodViolations) {
        return b.periodViolations - a.periodViolations;
      }
      if (b.periodRate !== a.periodRate) {
        return b.periodRate - a.periodRate;
      }
      return a.campusName.localeCompare(b.campusName, 'vi');
    });
  }, [
    selectedCampusFilter,
    monthRecords,
    roleFilter,
    daysInMonth,
    weekFilter,
    weekStart,
    weekEnd,
  ]);

  const activeRows = viewMode === 'campus' ? campusRows : filteredByRoleRows;
  const totalPages = Math.max(1, Math.ceil(activeRows.length / PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safeCurrentPage - 1) * PAGE_SIZE;
  const paginatedPersonRows = useMemo(
    () => filteredByRoleRows.slice(pageStartIndex, pageStartIndex + PAGE_SIZE),
    [filteredByRoleRows, pageStartIndex]
  );
  const paginatedCampusRows = useMemo(
    () => campusRows.slice(pageStartIndex, pageStartIndex + PAGE_SIZE),
    [campusRows, pageStartIndex]
  );

  const maxDailyViolations = useMemo(() => {
    let max = 1;
    const sourceRows = viewMode === 'campus' ? campusRows : filteredByRoleRows;
    for (const row of sourceRows) {
      for (const d of row.days.slice(weekStart - 1, weekEnd)) {
        if (d.violations > max) max = d.violations;
      }
    }
    return max;
  }, [viewMode, campusRows, filteredByRoleRows, weekStart, weekEnd]);

  const detailPerson = useMemo(
    () =>
      detailPersonKey
        ? personRows.find((r) => r.key === detailPersonKey) ?? null
        : null,
    [personRows, detailPersonKey]
  );

  const detailCampus = useMemo(
    () =>
      detailCampusKey
        ? campusRows.find((r) => r.key === detailCampusKey) ?? null
        : null,
    [campusRows, detailCampusKey]
  );

  const weekTabs: { key: WeekFilterKey; label: string; range?: string }[] = [
    { key: 'month', label: 'Cả tháng' },
    { key: 'T1', label: 'T1', range: '(01–06)' },
    { key: 'T2', label: 'T2', range: '(07–13)' },
    { key: 'T3', label: 'T3', range: '(14–20)' },
    { key: 'T4', label: 'T4', range: `(21–${daysInMonth})` },
  ];

  const tickMarks = [1, 10, 20, daysInMonth];

  const renderProgressionChartCell = (rowKey: string, days: DayBucket[]) => {
    const visibleDays = days.slice(weekStart - 1, weekEnd);
    const isMonthMode = weekFilter === 'month';
    const activeTooltip =
      hoveredTooltip && hoveredTooltip.key === rowKey ? hoveredTooltip : null;

    return (
      <td className="px-4 py-3 align-middle">
        <div className="relative mx-auto max-w-lg">
          {activeTooltip && (
            <div className="pointer-events-none absolute -top-7 left-1/2 z-20 -translate-x-1/2 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white shadow-sm whitespace-nowrap tabular-nums">
              {activeTooltip.violations > 0 ? (
                <>
                  Ngày {String(activeTooltip.day).padStart(2, '0')}/{monthShort}:{' '}
                  {activeTooltip.violations} vi phạm / {activeTooltip.total} lượt kiểm tra
                </>
              ) : activeTooltip.total > 0 ? (
                <>
                  Ngày {String(activeTooltip.day).padStart(2, '0')}/{monthShort}: Đạt chuẩn (
                  {activeTooltip.total} lượt kiểm tra)
                </>
              ) : (
                <>
                  Ngày {String(activeTooltip.day).padStart(2, '0')}/{monthShort}: Chưa có lượt kiểm
                  tra
                </>
              )}
            </div>
          )}

          <div className="flex items-end gap-2">
            {/* Y-axis scale labels aligned with plot area */}
            <div
              className={`flex flex-col justify-between text-right font-mono text-[10px] font-medium leading-none text-slate-400 tabular-nums select-none ${
                isMonthMode ? 'mb-4 h-11' : 'mb-4.5 h-10'
              }`}
            >
              <span>{maxDailyViolations}</span>
              <span>0</span>
            </div>

            <div className="min-w-0 flex-1">
              {/* Week Mode: violation count directly above each day's bar */}
              {!isMonthMode && (
                <div className="mb-1 flex h-3.5 gap-1.5 font-mono text-[11px] font-bold leading-none tabular-nums">
                  {visibleDays.map((bucket) => (
                    <div
                      key={`val-${bucket.day}`}
                      className="flex flex-1 items-end justify-center"
                    >
                      {bucket.violations > 0 ? (
                        <span className="text-rose-600">{bucket.violations}</span>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {/* Plot Area with horizontal reference gridlines */}
              <div
                className={`relative flex items-end border-b border-slate-200 ${
                  isMonthMode ? 'h-11 gap-0.5' : 'h-10 gap-1.5'
                }`}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-slate-200/80"
                />
                {maxDailyViolations >= 2 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-100"
                  />
                )}

                {visibleDays.map((bucket) => {
                  const hasError = bucket.violations > 0;
                  const isCleanChecked = !hasError && bucket.total > 0;
                  const heightPct = hasError
                    ? Math.max(
                        18,
                        Math.round((bucket.violations / maxDailyViolations) * 100)
                      )
                    : 0;

                  return (
                    <div
                      key={bucket.day}
                      onMouseEnter={() =>
                        setHoveredTooltip({
                          key: rowKey,
                          day: bucket.day,
                          total: bucket.total,
                          violations: bucket.violations,
                        })
                      }
                      onMouseLeave={() => setHoveredTooltip(null)}
                      className="relative z-10 flex h-full flex-1 items-end justify-center rounded-t-xs transition-colors hover:bg-slate-100/70"
                    >
                      {hasError ? (
                        <div
                          className={`mx-auto w-full rounded-t-[2px] bg-rose-500 transition-colors hover:bg-rose-600 ${
                            isMonthMode ? '' : 'max-w-7 rounded-t-[3px]'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      ) : isCleanChecked ? (
                        <div
                          className={`mx-auto h-1.5 w-full rounded-t-[2px] bg-emerald-500/85 transition-colors hover:bg-emerald-600 ${
                            isMonthMode ? '' : 'max-w-7'
                          }`}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {/* X-axis day ticks */}
              {isMonthMode ? (
                <div className="relative mt-1 h-3.5 font-mono text-[10px] font-medium leading-none text-slate-400 tabular-nums">
                  {tickMarks.map((tick) => {
                    if (tick === 1) {
                      return (
                        <span key={tick} className="absolute left-0 top-0">
                          {tick}
                        </span>
                      );
                    }
                    if (tick === daysInMonth) {
                      return (
                        <span key={tick} className="absolute right-0 top-0">
                          {tick}
                        </span>
                      );
                    }
                    const leftPct = ((tick - 0.5) / Math.max(1, visibleDays.length)) * 100;
                    return (
                      <span
                        key={tick}
                        className="absolute top-0 -translate-x-1/2"
                        style={{ left: `${leftPct}%` }}
                      >
                        {tick}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-1 flex h-3.5 gap-1.5 font-mono text-[11px] leading-none tabular-nums">
                  {visibleDays.map((bucket) => {
                    const dayClass =
                      bucket.violations > 0
                        ? 'font-bold text-rose-600'
                        : bucket.total > 0
                          ? 'font-semibold text-emerald-700'
                          : 'font-medium text-slate-400';
                    return (
                      <span key={bucket.day} className={`flex-1 text-center ${dayClass}`}>
                        {String(bucket.day).padStart(2, '0')}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </td>
    );
  };

  return (
    <section aria-labelledby="section-campus-warning" className="space-y-4">
      {/* Section Header matching reference */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="inline-flex items-center rounded-md bg-rose-600 px-3 py-1 text-sm font-bold tracking-wide text-white uppercase whitespace-nowrap shrink-0">
            PHẦN 2
          </span>
          <h2
            id="section-campus-warning"
            className="text-base font-bold tracking-wide text-slate-900 uppercase whitespace-nowrap"
          >
            BẢNG CẢNH BÁO VI PHẠM
          </h2>
        </div>

        {/* Week Segmented Filter (single horizontal row) */}
        <div
          role="tablist"
          aria-label="Lọc theo tuần trong tháng"
          className="flex flex-nowrap items-center gap-1 self-start overflow-x-auto max-w-full rounded-lg border border-slate-200 bg-white p-1 shadow-2xs shrink-0 xl:self-auto"
        >
          {weekTabs.map((tab) => {
            const isActive = weekFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onWeekFilterChange(tab.key)}
                className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-blue-50 font-semibold text-blue-700 ring-1 ring-inset ring-blue-200/80'
                    : 'font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                }`}
              >
                <span>{tab.label}</span>
                {tab.range && (
                  <span
                    className={`text-xs tabular-nums ${
                      isActive ? 'text-blue-600' : 'text-slate-500'
                    }`}
                  >
                    {tab.range}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Action Button */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              const initialWeek =
                weekFilter !== 'month' ? weekFilter : getWeekForDay(latestDayInMonth);
              setModalWeek(initialWeek);
              setIsSyncModalOpen(true);
            }}
            disabled={isLoading || monthRecords.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            <span>Tạo báo cáo xử lý trên Google Sheet</span>
          </button>
        </div>
      </div>

      {/* Unified Table Card with Role Filter at Top & 10 rows/page */}
      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        {/* Top Filter & Context Bar */}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-slate-100 px-6 py-4 text-sm text-slate-700">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            {/* View Mode Segmented Switch (Theo nhân sự / Theo cơ sở) */}
            <div>
              <span className="mb-2 flex items-center gap-1.5 text-sm font-semibold leading-5 text-slate-700">
                <LayoutGrid className="h-4 w-4 text-[#165193]" aria-hidden="true" />
                <span>Thống kê theo</span>
              </span>
              <div
                role="tablist"
                aria-label="Chế độ thống kê vi phạm"
                className="grid h-[44px] grid-cols-2 items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'person'}
                  onClick={() => setViewMode('person')}
                  className={`inline-flex h-full items-center justify-center gap-1.5 rounded-md px-3.5 text-sm transition-colors whitespace-nowrap cursor-pointer ${
                    viewMode === 'person'
                      ? 'bg-white font-semibold text-[#165193] shadow-2xs ring-1 ring-inset ring-slate-200/80'
                      : 'font-medium text-slate-700 hover:text-slate-950'
                  }`}
                >
                  <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Theo nhân sự</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'campus'}
                  onClick={() => setViewMode('campus')}
                  className={`inline-flex h-full items-center justify-center gap-1.5 rounded-md px-3.5 text-sm transition-colors whitespace-nowrap cursor-pointer ${
                    viewMode === 'campus'
                      ? 'bg-white font-semibold text-[#165193] shadow-2xs ring-1 ring-inset ring-slate-200/80'
                      : 'font-medium text-slate-700 hover:text-slate-950'
                  }`}
                >
                  <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Theo cơ sở</span>
                </button>
              </div>
            </div>

            {/* Role Dropdown Filter matching height & label rhythm */}
            <div className="w-full sm:w-52">
              <label
                htmlFor="filter-section2-role"
                className="mb-2 flex items-center gap-1.5 text-sm font-semibold leading-5 text-slate-700"
              >
                <Users className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <span>Bậc nhân sự</span>
              </label>
              <div className="relative">
                <select
                  id="filter-section2-role"
                  value={roleFilter}
                  onChange={(e) => onRoleFilterChange(e.target.value as RoleFilterKey)}
                  className="h-[44px] w-full appearance-none rounded-lg border border-slate-300 bg-white pr-9 pl-3.5 text-sm font-semibold text-slate-900 transition-colors hover:border-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15 cursor-pointer"
                >
                  <option value="ALL">Tất cả bậc</option>
                  <option value="ADMIN">Admin</option>
                  <option value="CTV">CTV &amp; Học vụ</option>
                </select>
                <ChevronDown
                  className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
              </div>
            </div>

            <div className="flex min-h-[44px] flex-wrap items-center gap-x-4 gap-y-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="h-3 w-3 rounded-xs bg-rose-500" aria-hidden="true" />
                <span>Có lỗi vi phạm</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="h-3 w-3 rounded-xs bg-emerald-500" aria-hidden="true" />
                <span>Đạt (không lỗi)</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="h-3 w-3 rounded-xs border border-slate-300 bg-white" aria-hidden="true" />
                <span>Chưa kiểm tra</span>
              </span>
            </div>
          </div>

          <div className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 tabular-nums">
            <span>
              Vi phạm:{' '}
              <strong className="font-semibold text-rose-600">
                {viewMode === 'campus'
                  ? `${campusRows.length} cơ sở`
                  : `${filteredByRoleRows.length} người`}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">|</span>
            <span>
              Ngày chốt: <strong className="font-semibold text-slate-900">{latestDateShort}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">|</span>
            <span>
              <strong className="font-semibold text-slate-900">{periodRangeLabel}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">|</span>
            <span>
              Tháng <strong className="font-semibold text-slate-900">{activeMonth}</strong>
            </span>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] table-fixed border-collapse text-left text-[15px]">
            <colgroup>
              <col className="w-[52px]" />
              <col className="w-[184px]" />
              <col className="w-[152px]" />
              <col className="w-[152px]" />
              <col className="w-[152px]" />
              <col />
              <col className="w-[128px]" />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-xs font-bold tracking-wide text-slate-700 uppercase">
                <th className="py-3.5 pr-2 pl-5 text-center align-middle">#</th>
                <th className="px-3 py-3.5 align-middle">
                  {viewMode === 'campus' ? 'Cơ sở' : 'Họ và tên'}
                </th>
                <th className="px-2 py-3.5 text-center align-middle">
                  <div className="whitespace-nowrap">Tổng vi phạm</div>
                  <div className="mt-1 text-[11px] font-medium leading-none text-slate-500 normal-case">
                    {weekFilter === 'month' ? 'Cả tháng' : `Tuần ${weekFilter}`}
                  </div>
                </th>
                <th className="px-2 py-3.5 text-center align-middle">
                  <div className="whitespace-nowrap">Lượt đánh giá</div>
                  <div className="mt-1 text-[11px] font-medium leading-none text-slate-500 normal-case">
                    {weekFilter === 'month' ? 'Cả tháng' : `Tuần ${weekFilter}`}
                  </div>
                </th>
                <th className="px-2 py-3.5 text-center align-middle">
                  <div className="whitespace-nowrap">Tỷ lệ vi phạm</div>
                  <div className="mt-1 text-[11px] font-medium leading-none text-slate-500 normal-case">
                    {weekFilter === 'month' ? 'Cả tháng' : `Tuần ${weekFilter}`}
                  </div>
                </th>
                <th className="px-4 py-3.5 text-center align-middle">
                  <div>
                    {weekFilter === 'month'
                      ? `Quá trình vi phạm tháng ${activeMonth}`
                      : `Quá trình vi phạm tuần ${weekFilter} (${activeMonth})`}
                  </div>
                  <div className="mt-1 text-[11px] font-medium leading-none text-slate-500 normal-case tabular-nums">
                    Ngày {String(weekStart).padStart(2, '0')} → {String(weekEnd).padStart(2, '0')}/{monthShort}
                  </div>
                </th>
                <th className="py-3.5 pr-5 pl-3 text-center align-middle">Đối chiếu</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="py-4 pr-2 pl-5">
                      <div className="mx-auto h-4 w-4 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-4">
                      <div className="h-4 w-40 rounded bg-slate-100" />
                      <div className="mt-1.5 h-3 w-28 rounded bg-slate-100" />
                    </td>
                    <td className="px-2 py-4">
                      <div className="mx-auto h-4 w-16 rounded bg-slate-100" />
                    </td>
                    <td className="px-2 py-4">
                      <div className="mx-auto h-4 w-16 rounded bg-slate-100" />
                    </td>
                    <td className="px-2 py-4">
                      <div className="mx-auto h-4 w-16 rounded bg-slate-100" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="h-10 w-full rounded bg-slate-100" />
                    </td>
                    <td className="py-4 pr-5 pl-3">
                      <div className="mx-auto h-7 w-20 rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : activeRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-sm text-slate-500">
                    {viewMode === 'campus'
                      ? roleFilter === 'ADMIN'
                        ? `Không có cơ sở nào có vi phạm của Admin trong ${periodRangeLabel.toLowerCase()}.`
                        : roleFilter === 'CTV'
                          ? `Không có cơ sở nào có vi phạm của CTV & Học vụ trong ${periodRangeLabel.toLowerCase()}.`
                          : `Không có cơ sở nào có lỗi vi phạm trong ${periodRangeLabel.toLowerCase()}.`
                      : roleFilter === 'ADMIN'
                        ? `Không có nhân sự Admin nào có lỗi vi phạm trong ${periodRangeLabel.toLowerCase()}.`
                        : roleFilter === 'CTV'
                          ? `Không có CTV hoặc Học vụ nào có lỗi vi phạm trong ${periodRangeLabel.toLowerCase()}.`
                          : `Không có nhân sự nào có lỗi vi phạm trong ${periodRangeLabel.toLowerCase()}.`}
                  </td>
                </tr>
              ) : viewMode === 'campus' ? (
                paginatedCampusRows.map((row, index) => (
                  <tr key={row.key} className="transition-colors hover:bg-slate-50/70">
                    {/* # */}
                    <td className="py-4 pr-2 pl-5 text-center align-middle font-mono text-sm font-semibold text-slate-600 tabular-nums">
                      {pageStartIndex + index + 1}
                    </td>

                    {/* Cơ sở */}
                    <td className="px-3 py-4 align-middle">
                      <div className="flex items-center gap-2.5">
                        <Building2
                          className="h-4.5 w-4.5 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div
                            title={row.campusName}
                            className="truncate text-[15px] font-semibold leading-snug text-slate-900"
                          >
                            {row.campusName}
                          </div>
                          <div className="mt-1 text-xs font-medium leading-none text-slate-500 tabular-nums whitespace-nowrap">
                            {row.violatingPersonnelCount} nhân sự vi phạm
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Tổng vi phạm */}
                    <td className="px-2 py-4 text-center align-middle tabular-nums">
                      <div className="font-mono text-lg font-bold leading-none text-rose-600">
                        {row.periodViolations.toLocaleString('vi-VN')}
                      </div>
                      <div className="mt-1.5 text-xs font-medium leading-none text-slate-500 whitespace-nowrap">
                        lượt vi phạm
                      </div>
                    </td>

                    {/* Lượt đánh giá */}
                    <td className="px-2 py-4 text-center align-middle tabular-nums">
                      <div className="font-mono text-lg font-bold leading-none text-slate-900">
                        {row.periodTotal.toLocaleString('vi-VN')}
                      </div>
                      <div className="mt-1.5 text-xs font-medium leading-none text-slate-500 whitespace-nowrap">
                        lượt kiểm tra
                      </div>
                    </td>

                    {/* Tỷ lệ vi phạm */}
                    <td className="px-2 py-4 text-center align-middle tabular-nums">
                      <div
                        className={`font-mono text-lg font-bold leading-none ${
                          row.periodRate >= 50
                            ? 'text-rose-600'
                            : row.periodRate >= 20
                              ? 'text-amber-600'
                              : 'text-slate-900'
                        }`}
                      >
                        {row.periodRate.toFixed(1)}%
                      </div>
                      <div className="mt-1.5 text-xs font-medium leading-none text-slate-500 whitespace-nowrap tabular-nums">
                        {row.periodViolations}/{row.periodTotal} lượt
                      </div>
                    </td>

                    {/* Quá trình vi phạm theo ngày */}
                    {renderProgressionChartCell(row.key, row.days)}

                    {/* Đối chiếu */}
                    <td className="py-4 pr-5 pl-3 text-center align-middle">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailCampusKey(row.key);
                          setDetailTab('violations');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50/70 px-3.5 py-2 text-sm font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Eye className="h-4 w-4 text-slate-600" aria-hidden="true" />
                        <span>Chi tiết</span>
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                paginatedPersonRows.map((row, index) => (
                  <tr key={row.key} className="transition-colors hover:bg-slate-50/70">
                    {/* # */}
                    <td className="py-4 pr-2 pl-5 text-center align-middle font-mono text-sm font-semibold text-slate-600 tabular-nums">
                      {pageStartIndex + index + 1}
                    </td>

                    {/* Họ và tên */}
                    <td className="px-3 py-4 align-middle">
                      <div className="flex items-center gap-2.5">
                        <User
                          className="h-4.5 w-4.5 shrink-0 text-slate-500"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div
                            title={row.adminName}
                            className="truncate text-[15px] font-semibold leading-snug text-slate-900"
                          >
                            {row.adminName}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                                isCtvLevel(row.adminLevel)
                                  ? 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/80'
                                  : 'bg-blue-50 text-[#165193] ring-1 ring-inset ring-blue-200/80'
                              }`}
                            >
                              {row.adminLevel}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Tổng vi phạm */}
                    <td className="px-2 py-4 text-center align-middle tabular-nums">
                      <div className="font-mono text-lg font-bold leading-none text-rose-600">
                        {row.periodViolations.toLocaleString('vi-VN')}
                      </div>
                      <div className="mt-1.5 text-xs font-medium leading-none text-slate-500 whitespace-nowrap">
                        lượt vi phạm
                      </div>
                    </td>

                    {/* Lượt đánh giá */}
                    <td className="px-2 py-4 text-center align-middle tabular-nums">
                      <div className="font-mono text-lg font-bold leading-none text-slate-900">
                        {row.periodTotal.toLocaleString('vi-VN')}
                      </div>
                      <div className="mt-1.5 text-xs font-medium leading-none text-slate-500 whitespace-nowrap">
                        lượt kiểm tra
                      </div>
                    </td>

                    {/* Tỷ lệ vi phạm */}
                    <td className="px-2 py-4 text-center align-middle tabular-nums">
                      <div
                        className={`font-mono text-lg font-bold leading-none ${
                          row.periodRate >= 50
                            ? 'text-rose-600'
                            : row.periodRate >= 20
                              ? 'text-amber-600'
                              : 'text-slate-900'
                        }`}
                      >
                        {row.periodRate.toFixed(1)}%
                      </div>
                      <div className="mt-1.5 text-xs font-medium leading-none text-slate-500 whitespace-nowrap tabular-nums">
                        {row.periodViolations}/{row.periodTotal} lượt
                      </div>
                    </td>

                    {/* Quá trình vi phạm theo ngày */}
                    {renderProgressionChartCell(row.key, row.days)}

                    {/* Đối chiếu */}
                    <td className="py-4 pr-5 pl-3 text-center align-middle">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailPersonKey(row.key);
                          setDetailTab('violations');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50/70 px-3.5 py-2 text-sm font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Eye className="h-4 w-4 text-slate-600" aria-hidden="true" />
                        <span>Chi tiết</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer (10 dòng / trang) */}
        {!isLoading && totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/50 px-6 py-3.5 text-sm text-slate-600">
            <div className="tabular-nums">
              Hiển thị{' '}
              <strong className="font-semibold text-slate-900">
                {pageStartIndex + 1}–{Math.min(pageStartIndex + PAGE_SIZE, activeRows.length)}
              </strong>{' '}
              trong tổng số{' '}
              <strong className="font-semibold text-slate-900">{activeRows.length}</strong>{' '}
              {viewMode === 'campus' ? 'cơ sở' : 'người'}
              <span className="mx-2 text-slate-300" aria-hidden="true">|</span>
              Trang{' '}
              <strong className="font-semibold text-slate-900">
                {safeCurrentPage}/{totalPages}
              </strong>
            </div>

            <nav
              aria-label="Phân trang bảng cảnh báo vi phạm"
              className="flex items-center gap-1.5"
            >
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safeCurrentPage <= 1}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Trang trước</span>
              </button>

              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => {
                  const isActive = pageNum === safeCurrentPage;
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setCurrentPage(pageNum)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`min-w-8 rounded-lg px-2.5 py-1.5 text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#165193] text-white shadow-2xs'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safeCurrentPage >= totalPages}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <span>Trang tiếp</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </nav>
          </div>
        )}
      </div>

      {/* Person Detail Modal (live-synced from sheet "Đánh giá admin") */}
      {detailPerson && (() => {
        const violationRecords = detailPerson.periodRecords
          .filter((r) => r.isViolation)
          .sort((a, b) => {
            const dateCmp = b.isoDate.localeCompare(a.isoDate);
            if (dateCmp !== 0) return dateCmp;
            return b.startTime.localeCompare(a.startTime);
          });

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="person-detail-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
            onClick={() => setDetailPersonKey(null)}
          >
            <div
              className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-6 py-4">
                <div>
                  <h3
                    id="person-detail-title"
                    className="text-lg font-bold text-slate-900"
                  >
                    {detailPerson.adminName}
                  </h3>
                  <p className="mt-0.5 text-sm text-slate-600 tabular-nums">
                    {detailPerson.adminLevel} · {periodRangeLabel} ·{' '}
                    {detailPerson.periodTotal} lượt đánh giá ·{' '}
                    <span
                      className={
                        detailPerson.periodViolations > 0
                          ? 'font-semibold text-rose-600'
                          : 'font-semibold text-emerald-700'
                      }
                    >
                      {detailPerson.periodViolations} lượt vi phạm
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setDetailTab('violations')}
                      className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        detailTab === 'violations'
                          ? 'bg-white text-rose-700 shadow-xs'
                          : 'text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      Lỗi vi phạm ({violationRecords.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab('all')}
                      className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        detailTab === 'all'
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      Tất cả lượt kiểm tra ({detailPerson.periodRecords.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDetailPersonKey(null)}
                    aria-label="Đóng chi tiết"
                    className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="overflow-y-auto px-6 py-4">
                {detailTab === 'violations' ? (
                  violationRecords.length === 0 ? (
                    <div className="py-10 text-center">
                      <CheckCircle2
                        className="mx-auto h-9 w-9 text-emerald-600"
                        aria-hidden="true"
                      />
                      <p className="mt-2.5 text-base font-semibold text-slate-900">
                        Không có lỗi vi phạm nào trong {periodRangeLabel.toLowerCase()}
                      </p>
                      <p className="mt-1 text-sm text-slate-600">
                        Tổng cộng {detailPerson.periodTotal} lượt đánh giá đều đạt chuẩn.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                      <table className="w-full border-collapse text-left text-[15px]">
                        <thead>
                          <tr className="border-b border-slate-200/80 bg-slate-50 text-xs font-bold tracking-wide text-slate-700 uppercase">
                            <th className="w-16 py-3 pr-2 pl-4 text-center whitespace-nowrap">
                              Lần
                            </th>
                            <th className="min-w-44 px-3 py-3 whitespace-nowrap">
                              Ngày &amp; Ca vi phạm
                            </th>
                            <th className="min-w-36 px-3 py-3 whitespace-nowrap">
                              Cơ sở
                            </th>
                            <th className="min-w-64 px-3 py-3">Lỗi vi phạm</th>
                            <th className="min-w-48 py-3 pr-4 pl-3 text-right whitespace-nowrap">
                              Link minh chứng
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {violationRecords.map((rec, idx) => {
                            const specificDetails = getSpecificErrorDetails(rec);
                            const evidenceLinks = extractEvidenceLinks(rec.evidenceUrl);

                            return (
                              <tr key={rec.id} className="align-top hover:bg-slate-50/60">
                                <td className="py-3.5 pr-2 pl-4 text-center font-mono text-sm font-bold text-rose-600 tabular-nums whitespace-nowrap">
                                  {idx + 1}
                                </td>

                                <td className="px-3 py-3.5">
                                  <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                    {rec.evaluationDate || '--/--/----'}
                                  </div>
                                  {(rec.startTime || rec.endTime) && (
                                    <div className="mt-0.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                      {rec.startTime}–{rec.endTime}
                                    </div>
                                  )}
                                  {rec.evaluator && (
                                    <div className="mt-0.5 text-xs text-slate-500 whitespace-nowrap">
                                      Kiểm tra: {rec.evaluator}
                                    </div>
                                  )}
                                </td>

                                <td className="px-3 py-3.5 whitespace-nowrap">
                                  <span className="text-sm font-semibold text-slate-800">
                                    {rec.campus || 'Chưa rõ cơ sở'}
                                  </span>
                                </td>

                                <td className="px-3 py-3.5">
                                  <div className="text-sm font-semibold text-slate-900">
                                    {rec.violationCategory ||
                                      rec.violationError ||
                                      'Vi phạm quy định'}
                                    {rec.status ? (
                                      <span className="ml-1.5 font-medium text-amber-700">
                                        · {rec.status}
                                      </span>
                                    ) : null}
                                  </div>

                                  {specificDetails.map((detail, detailIdx) => (
                                    <p
                                      key={detailIdx}
                                      className="mt-1 text-sm text-slate-700 leading-relaxed"
                                    >
                                      {detail}
                                    </p>
                                  ))}
                                </td>

                                <td className="py-3.5 pr-4 pl-3 text-right align-top">
                                  <EvidencePreview urls={evidenceLinks} align="right" />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : detailPerson.periodRecords.length === 0 ? (
                  <p className="py-8 text-center text-base text-slate-600">
                    Không có lượt đánh giá nào trong {periodRangeLabel.toLowerCase()}.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {detailPerson.periodRecords
                      .slice()
                      .sort((a, b) => b.isoDate.localeCompare(a.isoDate))
                      .map((rec) => {
                        const specificDetails = rec.isViolation
                          ? getSpecificErrorDetails(rec)
                          : [];
                        const evidenceLinks = extractEvidenceLinks(rec.evidenceUrl);

                        return (
                          <div key={rec.id} className="py-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-x-2 text-sm text-slate-700 tabular-nums">
                                <span className="font-mono font-semibold text-slate-900">
                                  {rec.evaluationDate}
                                </span>
                                {rec.dayOfWeek && <span>({rec.dayOfWeek})</span>}
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-slate-800">
                                  {rec.campus || 'Chưa rõ cơ sở'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>Kiểm tra: {rec.evaluator || '—'}</span>
                                {(rec.startTime || rec.endTime) && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">
                                      {rec.startTime}–{rec.endTime}
                                    </span>
                                  </>
                                )}
                              </div>

                              {rec.isViolation ? (
                                <span className="inline-flex items-center gap-1 text-sm font-semibold text-rose-600">
                                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                                  <span>Vi phạm</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                  <span>{rec.result || 'Tốt'}</span>
                                </span>
                              )}
                            </div>

                            {rec.isViolation && (
                              <div className="mt-2 rounded-lg border border-rose-100 bg-rose-50/50 px-3.5 py-2.5 text-sm">
                                <div className="font-semibold text-slate-900">
                                  {rec.violationCategory ||
                                    rec.violationError ||
                                    'Vi phạm quy định'}
                                  {rec.status ? ` · ${rec.status}` : ''}
                                </div>
                                {specificDetails.map((detail, idx) => (
                                  <p key={idx} className="mt-1 text-slate-700">
                                    {detail}
                                  </p>
                                ))}
                                {evidenceLinks.length > 0 && (
                                  <div className="mt-2">
                                    <EvidencePreview urls={evidenceLinks} align="left" compact />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
      {/* Campus Detail Modal (live-synced from sheet "Đánh giá admin") */}
      {detailCampus && (() => {
        const violationRecords = detailCampus.periodRecords
          .filter((r) => r.isViolation)
          .sort((a, b) => {
            const dateCmp = b.isoDate.localeCompare(a.isoDate);
            if (dateCmp !== 0) return dateCmp;
            return b.startTime.localeCompare(a.startTime);
          });

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="campus-detail-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
            onClick={() => setDetailCampusKey(null)}
          >
            <div
              className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-6 py-4">
                <div>
                  <h3
                    id="campus-detail-title"
                    className="text-lg font-bold text-slate-900"
                  >
                    {detailCampus.campusName}
                  </h3>
                  <p className="mt-0.5 text-sm text-slate-600 tabular-nums">
                    {detailCampus.violatingPersonnelCount} nhân sự vi phạm · {periodRangeLabel} ·{' '}
                    {detailCampus.periodTotal} lượt đánh giá ·{' '}
                    <span
                      className={
                        detailCampus.periodViolations > 0
                          ? 'font-semibold text-rose-600'
                          : 'font-semibold text-emerald-700'
                      }
                    >
                      {detailCampus.periodViolations} lượt vi phạm
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setDetailTab('violations')}
                      className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        detailTab === 'violations'
                          ? 'bg-white text-rose-700 shadow-xs'
                          : 'text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      Lỗi vi phạm ({violationRecords.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab('all')}
                      className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        detailTab === 'all'
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      Tất cả lượt kiểm tra ({detailCampus.periodRecords.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDetailCampusKey(null)}
                    aria-label="Đóng chi tiết"
                    className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="overflow-y-auto px-6 py-4">
                {detailTab === 'violations' ? (
                  violationRecords.length === 0 ? (
                    <div className="py-10 text-center">
                      <CheckCircle2
                        className="mx-auto h-9 w-9 text-emerald-600"
                        aria-hidden="true"
                      />
                      <p className="mt-2.5 text-base font-semibold text-slate-900">
                        Không có lỗi vi phạm nào trong {periodRangeLabel.toLowerCase()}
                      </p>
                      <p className="mt-1 text-sm text-slate-600">
                        Tổng cộng {detailCampus.periodTotal} lượt đánh giá đều đạt chuẩn.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                      <table className="w-full border-collapse text-left text-[15px]">
                        <thead>
                          <tr className="border-b border-slate-200/80 bg-slate-50 text-xs font-bold tracking-wide text-slate-700 uppercase">
                            <th className="w-16 py-3 pr-2 pl-4 text-center whitespace-nowrap">
                              Lần
                            </th>
                            <th className="min-w-44 px-3 py-3 whitespace-nowrap">
                              Ngày &amp; Ca vi phạm
                            </th>
                            <th className="min-w-40 px-3 py-3 whitespace-nowrap">
                              Nhân sự
                            </th>
                            <th className="min-w-64 px-3 py-3">Lỗi vi phạm</th>
                            <th className="min-w-48 py-3 pr-4 pl-3 text-right whitespace-nowrap">
                              Link minh chứng
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {violationRecords.map((rec, idx) => {
                            const specificDetails = getSpecificErrorDetails(rec);
                            const evidenceLinks = extractEvidenceLinks(rec.evidenceUrl);

                            return (
                              <tr key={rec.id} className="align-top hover:bg-slate-50/60">
                                <td className="py-3.5 pr-2 pl-4 text-center font-mono text-sm font-bold text-rose-600 tabular-nums whitespace-nowrap">
                                  {idx + 1}
                                </td>

                                <td className="px-3 py-3.5">
                                  <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                    {rec.evaluationDate || '--/--/----'}
                                  </div>
                                  {(rec.startTime || rec.endTime) && (
                                    <div className="mt-0.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                      {rec.startTime}–{rec.endTime}
                                    </div>
                                  )}
                                  {rec.evaluator && (
                                    <div className="mt-0.5 text-xs text-slate-500 whitespace-nowrap">
                                      Kiểm tra: {rec.evaluator}
                                    </div>
                                  )}
                                </td>

                                <td className="px-3 py-3.5 whitespace-nowrap">
                                  <div className="text-sm font-semibold text-slate-900">
                                    {rec.adminName || 'Chưa cập nhật tên'}
                                  </div>
                                  <div className="mt-0.5 text-xs text-slate-500">
                                    {rec.adminLevel || 'Admin'}
                                  </div>
                                </td>

                                <td className="px-3 py-3.5">
                                  <div className="text-sm font-semibold text-slate-900">
                                    {rec.violationCategory ||
                                      rec.violationError ||
                                      'Vi phạm quy định'}
                                    {rec.status ? (
                                      <span className="ml-1.5 font-medium text-amber-700">
                                        · {rec.status}
                                      </span>
                                    ) : null}
                                  </div>

                                  {specificDetails.map((detail, detailIdx) => (
                                    <p
                                      key={detailIdx}
                                      className="mt-1 text-sm text-slate-700 leading-relaxed"
                                    >
                                      {detail}
                                    </p>
                                  ))}
                                </td>

                                <td className="py-3.5 pr-4 pl-3 text-right align-top">
                                  <EvidencePreview urls={evidenceLinks} align="right" />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : detailCampus.periodRecords.length === 0 ? (
                  <p className="py-8 text-center text-base text-slate-600">
                    Không có lượt đánh giá nào trong {periodRangeLabel.toLowerCase()}.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {detailCampus.periodRecords
                      .slice()
                      .sort((a, b) => b.isoDate.localeCompare(a.isoDate))
                      .map((rec) => {
                        const specificDetails = rec.isViolation
                          ? getSpecificErrorDetails(rec)
                          : [];
                        const evidenceLinks = extractEvidenceLinks(rec.evidenceUrl);

                        return (
                          <div key={rec.id} className="py-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-x-2 text-sm text-slate-700 tabular-nums">
                                <span className="font-mono font-semibold text-slate-900">
                                  {rec.evaluationDate}
                                </span>
                                {rec.dayOfWeek && <span>({rec.dayOfWeek})</span>}
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-slate-900">
                                  {rec.adminName || 'Chưa cập nhật tên'}
                                </span>
                                <span className="text-slate-500">
                                  ({rec.adminLevel || 'Admin'})
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>Kiểm tra: {rec.evaluator || '—'}</span>
                                {(rec.startTime || rec.endTime) && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">
                                      {rec.startTime}–{rec.endTime}
                                    </span>
                                  </>
                                )}
                              </div>

                              {rec.isViolation ? (
                                <span className="inline-flex items-center gap-1 text-sm font-semibold text-rose-600">
                                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                                  <span>Vi phạm</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                  <span>{rec.result || 'Tốt'}</span>
                                </span>
                              )}
                            </div>

                            {rec.isViolation && (
                              <div className="mt-2 rounded-lg border border-rose-100 bg-rose-50/50 px-3.5 py-2.5 text-sm">
                                <div className="font-semibold text-slate-900">
                                  {rec.violationCategory ||
                                    rec.violationError ||
                                    'Vi phạm quy định'}
                                  {rec.status ? ` · ${rec.status}` : ''}
                                </div>
                                {specificDetails.map((detail, idx) => (
                                  <p key={idx} className="mt-1 text-slate-700">
                                    {detail}
                                  </p>
                                ))}
                                {evidenceLinks.length > 0 && (
                                  <div className="mt-2">
                                    <EvidencePreview urls={evidenceLinks} align="left" compact />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Google Sheet Handling Report Modal */}
      <SheetSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        dateRangeText={modalDateRangeText}
        month={activeMonth}
        daysInMonth={daysInMonth}
        weekFilter={modalWeek}
        onWeekFilterChange={(week) => {
          setModalWeek(week);
          onWeekFilterChange(week);
        }}
        weekLabel={modalWeek}
        cutoffDateText={cutoffDateFull}
        items={modalHandlingItems}
        handlingRecords={handlingRecords}
        onSyncComplete={onHandlingSheetUpdated}
      />
    </section>
  );
}
