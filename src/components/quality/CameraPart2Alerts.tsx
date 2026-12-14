import React, { useMemo, useState } from 'react';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Crown,
  Eye,
  FileSpreadsheet,
  Palette,
  Search,
  Users,
} from 'lucide-react';
import {
  TeachingAuditItem,
  TeachingFilterState,
  TeachingViolationResolutionRecord,
} from '../../types';
import { getWeekOfMonthFromDate } from '../../services/teachingSheetService';
import { TeacherViolationSyncModal } from './TeacherViolationSyncModal';

interface CameraPart2AlertsProps {
  filteredData: TeachingAuditItem[];
  filters: TeachingFilterState;
  resolutions: Map<string, TeachingViolationResolutionRecord>;
  currentDateLabel: string;
  currentMonthKey: string;
  onSelectTeacherModal: (teacherName: string) => void;
  onFilterChange: (updates: Partial<TeachingFilterState>) => void;
}

type AlertMode = 'teacher' | 'facility';
type WeekFilter = 'all' | '1' | '2' | '3' | '4';

export const CameraPart2Alerts: React.FC<CameraPart2AlertsProps> = ({
  filteredData,
  filters,
  resolutions,
  currentDateLabel,
  currentMonthKey,
  onSelectTeacherModal,
  onFilterChange,
}) => {
  // 2 lựa chọn theo yêu cầu: 1 = Cảnh báo cá nhân vi phạm; 2 = Cảnh báo cơ sở vi phạm
  const [alertMode, setAlertMode] = useState<AlertMode>('teacher');
  const [weekFilter, setWeekFilter] = useState<WeekFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [drawPage, setDrawPage] = useState(1);
  const [chessPage, setChessPage] = useState(1);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const pageSize = 12;
  const splitPageSize = 10;

  const isSingleMonthMode = Boolean(
    !filters.startDate &&
      !filters.endDate &&
      !filters.selectedDate &&
      (!filters.week || filters.week === 'all') &&
      filters.month &&
      filters.month !== 'all'
  );

  // Scope items by optional Part 2 week filter
  const weekScopedItems = useMemo(() => {
    if (!isSingleMonthMode || weekFilter === 'all') return filteredData;
    const targetWeek = Number(weekFilter);
    return filteredData.filter((item) => getWeekOfMonthFromDate(item.date) === targetWeek);
  }, [filteredData, isSingleMonthMode, weekFilter]);

  const weekCounts = useMemo(() => {
    const counts: Record<WeekFilter, number> = { all: 0, '1': 0, '2': 0, '3': 0, '4': 0 };
    filteredData.forEach((item) => {
      if (item.result !== 'Vi phạm') return;
      counts.all += 1;
      const w = String(getWeekOfMonthFromDate(item.date)) as '1' | '2' | '3' | '4';
      counts[w] += 1;
    });
    return counts;
  }, [filteredData]);

  // 1. Cảnh báo cá nhân vi phạm (Giáo viên)
  const teacherAlertRows = useMemo(() => {
    const map = new Map<
      string,
      {
        teacherName: string;
        teacherRank: string;
        subject: string;
        facilities: Set<string>;
        totalAudits: number;
        totalShifts: number;
        violations: number;
        severeCount: number;
        handledCount: number;
        pendingCount: number;
        categories: Map<string, number>;
        cameras: Set<string>;
        latestDateStr: string;
        latestMs: number;
      }
    >();

    weekScopedItems.forEach((item) => {
      const name = item.teacherName?.trim();
      if (!name) return;
      if (!map.has(name)) {
        map.set(name, {
          teacherName: name,
          teacherRank: item.teacherRank,
          subject: item.subject,
          facilities: new Set(),
          totalAudits: 0,
          totalShifts: 0,
          violations: 0,
          severeCount: 0,
          handledCount: 0,
          pendingCount: 0,
          categories: new Map(),
          cameras: new Set(),
          latestDateStr: '',
          latestMs: 0,
        });
      }
      const entry = map.get(name)!;
      entry.totalAudits += 1;
      entry.totalShifts += item.shiftCount || 0;
      if (item.facility) entry.facilities.add(item.facility);
      if (item.cameraOrClass) entry.cameras.add(item.cameraOrClass);
      if (item.result === 'Vi phạm') {
        entry.violations += 1;
        if (item.isSevere) entry.severeCount += 1;
        if (item.status === 'Đã xử lý') entry.handledCount += 1;
        else entry.pendingCount += 1;
        const cat = item.violationCategory || item.violationName || 'Khác';
        entry.categories.set(cat, (entry.categories.get(cat) || 0) + 1);
        const ms = item.date && !isNaN(item.date.getTime()) ? item.date.getTime() : 0;
        if (ms >= entry.latestMs) {
          entry.latestMs = ms;
          entry.latestDateStr = item.dateStr;
        }
      }
    });

    return Array.from(map.values())
      .filter((t) => t.violations > 0)
      .map((t) => {
        const violationRate =
          t.totalAudits > 0 ? Number(((t.violations / t.totalAudits) * 100).toFixed(1)) : 0;
        const severityLevel: 'high' | 'medium' | 'low' =
          t.severeCount > 0 || t.violations >= 3 ? 'high' : t.violations === 2 ? 'medium' : 'low';
        const topCategories = Array.from(t.categories.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([cat, count]) => `${cat} (${count})`);

        return {
          ...t,
          facilitiesList: Array.from(t.facilities),
          camerasList: Array.from(t.cameras),
          violationRate,
          severityLevel,
          topCategoryText: topCategories.slice(0, 2).join(', '),
        };
      })
      .sort(
        (a, b) =>
          b.severeCount - a.severeCount ||
          b.violations - a.violations ||
          b.violationRate - a.violationRate
      );
  }, [weekScopedItems]);

  // 2. Cảnh báo cơ sở vi phạm (Cơ sở)
  const facilityAlertRows = useMemo(() => {
    const map = new Map<
      string,
      {
        facility: string;
        totalAudits: number;
        totalShifts: number;
        violations: number;
        severeCount: number;
        handledCount: number;
        pendingCount: number;
        teachers: Set<string>;
        violatingTeachers: Set<string>;
        categories: Map<string, number>;
        plannedTotal: number;
        actualTotal: number;
      }
    >();

    weekScopedItems.forEach((item) => {
      const fac = item.facility?.trim();
      if (!fac) return;
      if (!map.has(fac)) {
        map.set(fac, {
          facility: fac,
          totalAudits: 0,
          totalShifts: 0,
          violations: 0,
          severeCount: 0,
          handledCount: 0,
          pendingCount: 0,
          teachers: new Set(),
          violatingTeachers: new Set(),
          categories: new Map(),
          plannedTotal: 0,
          actualTotal: 0,
        });
      }
      const entry = map.get(fac)!;
      entry.totalAudits += 1;
      entry.totalShifts += item.shiftCount || 0;
      if (item.teacherName) entry.teachers.add(item.teacherName);
      if (item.plannedStudents != null) entry.plannedTotal += item.plannedStudents;
      if (item.actualStudents != null) entry.actualTotal += item.actualStudents;
      if (item.result === 'Vi phạm') {
        entry.violations += 1;
        if (item.isSevere) entry.severeCount += 1;
        if (item.status === 'Đã xử lý') entry.handledCount += 1;
        else entry.pendingCount += 1;
        if (item.teacherName) entry.violatingTeachers.add(item.teacherName);
        const cat = item.violationCategory || item.violationName || 'Khác';
        entry.categories.set(cat, (entry.categories.get(cat) || 0) + 1);
      }
    });

    const allFacilities = Array.from(map.values());
    const cleanFacilitiesCount = allFacilities.filter((f) => f.violations === 0).length;

    const violatingFacilities = allFacilities
      .filter((f) => f.violations > 0)
      .map((f) => {
        const violationRate =
          f.totalAudits > 0 ? Number(((f.violations / f.totalAudits) * 100).toFixed(1)) : 0;
        const severityLevel: 'high' | 'medium' | 'low' =
          f.severeCount > 0 || violationRate >= 8 || f.violations >= 5
            ? 'high'
            : violationRate >= 4 || f.violations >= 2
              ? 'medium'
              : 'low';
        const topCategories = Array.from(f.categories.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([cat, count]) => `${cat} (${count})`);
        return {
          ...f,
          violatingTeachersCount: f.violatingTeachers.size,
          totalTeachersCount: f.teachers.size,
          violationRate,
          severityLevel,
          topCategoryText: topCategories.slice(0, 2).join(', '),
        };
      })
      .sort(
        (a, b) =>
          b.severeCount - a.severeCount ||
          b.violations - a.violations ||
          b.violationRate - a.violationRate
      );

    return {
      totalMonitored: allFacilities.length,
      cleanFacilitiesCount,
      violatingFacilities,
    };
  }, [weekScopedItems]);

  const filteredTeachers = useMemo(() => {
    return teacherAlertRows.filter((row) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hit =
          row.teacherName.toLowerCase().includes(q) ||
          row.topCategoryText.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [teacherAlertRows, searchQuery]);

  const filteredDrawTeachers = useMemo(
    () => filteredTeachers.filter((t) => t.subject !== 'Cờ'),
    [filteredTeachers]
  );

  const filteredChessTeachers = useMemo(
    () => filteredTeachers.filter((t) => t.subject === 'Cờ'),
    [filteredTeachers]
  );

  const filteredFacilities = useMemo(() => {
    return facilityAlertRows.violatingFacilities.filter((row) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hit =
          row.facility.toLowerCase().includes(q) ||
          row.topCategoryText.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [facilityAlertRows.violatingFacilities, searchQuery]);

  const activeListLength = filteredFacilities.length;
  const totalPages = Math.max(1, Math.ceil(activeListLength / pageSize));
  const safePage = Math.min(page, totalPages);

  const drawTotalPages = Math.max(1, Math.ceil(filteredDrawTeachers.length / splitPageSize));
  const safeDrawPage = Math.min(drawPage, drawTotalPages);
  const pagedDrawTeachers = useMemo(() => {
    const start = (safeDrawPage - 1) * splitPageSize;
    return filteredDrawTeachers.slice(start, start + splitPageSize);
  }, [filteredDrawTeachers, safeDrawPage]);

  const chessTotalPages = Math.max(1, Math.ceil(filteredChessTeachers.length / splitPageSize));
  const safeChessPage = Math.min(chessPage, chessTotalPages);
  const pagedChessTeachers = useMemo(() => {
    const start = (safeChessPage - 1) * splitPageSize;
    return filteredChessTeachers.slice(start, start + splitPageSize);
  }, [filteredChessTeachers, safeChessPage]);

  const pagedFacilities = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredFacilities.slice(start, start + pageSize);
  }, [filteredFacilities, safePage]);

  const resetAllPages = () => {
    setPage(1);
    setDrawPage(1);
    setChessPage(1);
  };

  const renderSeverityLabel = (level: 'high' | 'medium' | 'low') => {
    if (level === 'high') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
          Cảnh báo cao
        </span>
      );
    }
    if (level === 'medium') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
          Cần lưu ý
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-sky-50 text-[#1B5EA6] border border-sky-200 whitespace-nowrap">
        Nhắc nhở
      </span>
    );
  };

  const teacherHighCount = teacherAlertRows.filter((t) => t.severityLevel === 'high').length;
  const teacherMediumCount = teacherAlertRows.filter((t) => t.severityLevel === 'medium').length;
  const drawTeacherRowsAll = teacherAlertRows.filter((t) => t.subject !== 'Cờ');
  const chessTeacherRowsAll = teacherAlertRows.filter((t) => t.subject === 'Cờ');
  const facilityHighCount = facilityAlertRows.violatingFacilities.filter((f) => f.severityLevel === 'high').length;

  return (
    <section aria-label="Phần 2 - Cảnh báo vi phạm" className="pt-6 border-t border-slate-200 space-y-4">
      {/* Header + 2-Option Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider bg-rose-600 text-white">
            Phần 2
          </span>
          <h3 className="text-sm sm:text-base font-bold uppercase tracking-wide text-[#1A3A5C]">
            Cảnh Báo Vi Phạm
          </h3>
          <span className="text-xs text-slate-500">
            {currentDateLabel}
          </span>
        </div>

        {/* 2 Options: 1 = Cá nhân vi phạm, 2 = Cơ sở vi phạm */}
        <div
          role="tablist"
          aria-label="Lựa chọn cảnh báo vi phạm"
          className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={alertMode === 'teacher'}
            onClick={() => {
              setAlertMode('teacher');
              resetAllPages();
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              alertMode === 'teacher'
                ? 'bg-[#1B5EA6] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>1. Cảnh báo cá nhân vi phạm ({teacherAlertRows.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={alertMode === 'facility'}
            onClick={() => {
              setAlertMode('facility');
              resetAllPages();
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              alertMode === 'facility'
                ? 'bg-[#1B5EA6] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 shrink-0" />
            <span>2. Cảnh báo cơ sở vi phạm ({facilityAlertRows.violatingFacilities.length})</span>
          </button>
        </div>
      </div>

      {/* Main Card */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {/* Summary Strip */}
        {alertMode === 'teacher' ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
            <div className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Cá nhân có vi phạm
              </div>
              <div className="text-xl font-extrabold text-[#1A3A5C] font-mono tabular-nums mt-0.5 flex items-baseline justify-between gap-2 flex-wrap">
                <span>
                  {teacherAlertRows.length} <span className="text-xs font-medium text-slate-500">giáo viên</span>
                </span>
                <span className="text-[11px] font-sans font-semibold text-slate-500">
                  Vẽ {drawTeacherRowsAll.length} · Cờ {chessTeacherRowsAll.length}
                </span>
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">
                Cảnh báo cao (≥3 lượt / Nghiêm trọng)
              </div>
              <div className="text-xl font-extrabold text-rose-700 font-mono tabular-nums mt-0.5">
                {teacherHighCount} <span className="text-xs font-medium text-rose-600">giáo viên</span>
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                Cần lưu ý (2 lượt)
              </div>
              <div className="text-xl font-extrabold text-amber-700 font-mono tabular-nums mt-0.5">
                {teacherMediumCount} <span className="text-xs font-medium text-amber-600">giáo viên</span>
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Tổng lượt vi phạm
              </div>
              <div className="text-xl font-extrabold text-slate-900 font-mono tabular-nums mt-0.5 flex items-baseline justify-between gap-2 flex-wrap">
                <span>
                  {teacherAlertRows.reduce((s, t) => s + t.violations, 0)}{' '}
                  <span className="text-xs font-medium text-slate-500">lượt</span>
                </span>
                <span className="text-[11px] font-sans font-semibold text-slate-500">
                  Vẽ {drawTeacherRowsAll.reduce((s, t) => s + t.violations, 0)} · Cờ{' '}
                  {chessTeacherRowsAll.reduce((s, t) => s + t.violations, 0)}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
            <div className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Tổng cơ sở giám sát
              </div>
              <div className="text-xl font-extrabold text-[#1A3A5C] font-mono tabular-nums mt-0.5">
                {facilityAlertRows.totalMonitored}{' '}
                <span className="text-xs font-medium text-slate-500">cơ sở</span>
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                Cơ sở đạt chuẩn 100%
              </div>
              <div className="text-xl font-extrabold text-emerald-700 font-mono tabular-nums mt-0.5">
                {facilityAlertRows.cleanFacilitiesCount}{' '}
                <span className="text-xs font-medium text-emerald-600">cơ sở</span>
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                Cơ sở phát sinh vi phạm
              </div>
              <div className="text-xl font-extrabold text-amber-700 font-mono tabular-nums mt-0.5">
                {facilityAlertRows.violatingFacilities.length}{' '}
                <span className="text-xs font-medium text-amber-600">cơ sở</span>
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">
                Cơ sở cảnh báo cao
              </div>
              <div className="text-xl font-extrabold text-rose-700 font-mono tabular-nums mt-0.5">
                {facilityHighCount}{' '}
                <span className="text-xs font-medium text-rose-600">cơ sở</span>
              </div>
            </div>
          </div>
        )}

        {/* Toolbar: Week filter (4 weeks/month) + Search */}
        <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {isSingleMonthMode && (
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
                {(['all', '1', '2', '3', '4'] as WeekFilter[]).map((wk) => (
                  <button
                    key={wk}
                    type="button"
                    onClick={() => {
                      setWeekFilter(wk);
                      resetAllPages();
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      weekFilter === wk
                        ? 'bg-[#1B5EA6] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {wk === 'all' ? `Cả tháng (${weekCounts.all})` : `Tuần ${wk} (${weekCounts[wk]})`}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
            <div className="relative flex-1 sm:flex-none sm:w-60">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  resetAllPages();
                }}
                placeholder={
                  alertMode === 'teacher'
                    ? 'Tìm tên giáo viên, lỗi...'
                    : 'Tìm tên cơ sở, nhóm lỗi...'
                }
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1B5EA6]"
              />
            </div>

            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Đồng bộ vi phạm giáo viên sang 2 tab Xử lý vi phạm GV cờ & GV vẽ"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isSingleMonthMode && weekFilter !== 'all'
                  ? `Đồng bộ Google Sheet (Tuần ${weekFilter})`
                  : 'Đồng bộ Google Sheet'}
              </span>
            </button>
          </div>
        </div>

        {/* Table Body */}
        {alertMode === 'teacher' ? (
          <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-slate-200">
            {[
              {
                key: 'draw',
                title: 'Khối Mỹ Thuật (Vẽ)',
                icon: <Palette className="w-4 h-4 text-orange-600 shrink-0" />,
                headerBg: 'bg-orange-50/70',
                titleClass: 'text-orange-900',
                badgeClass: 'bg-orange-100 text-orange-800 border-orange-200',
                allRows: filteredDrawTeachers,
                pagedRows: pagedDrawTeachers,
                safeSubPage: safeDrawPage,
                totalSubPages: drawTotalPages,
                onPageChange: setDrawPage,
                emptyText: 'Không có giáo viên Mỹ Thuật vi phạm trong bộ lọc hiện tại.',
              },
              {
                key: 'chess',
                title: 'Khối Cờ Vua (Cờ)',
                icon: <Crown className="w-4 h-4 text-[#1B5EA6] shrink-0" />,
                headerBg: 'bg-sky-50/70',
                titleClass: 'text-[#1A3A5C]',
                badgeClass: 'bg-sky-100 text-[#1B5EA6] border-sky-200',
                allRows: filteredChessTeachers,
                pagedRows: pagedChessTeachers,
                safeSubPage: safeChessPage,
                totalSubPages: chessTotalPages,
                onPageChange: setChessPage,
                emptyText: 'Không có giáo viên Cờ Vua vi phạm trong bộ lọc hiện tại.',
              },
            ].map((panel) => {
              const totalViolationsInPanel = panel.allRows.reduce((s, r) => s + r.violations, 0);
              return (
                <div key={panel.key} className="flex flex-col min-w-0">
                  {/* Panel Subject Header */}
                  <div
                    className={`px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 ${panel.headerBg}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {panel.icon}
                      <h4 className={`text-xs font-extrabold uppercase tracking-wide truncate ${panel.titleClass}`}>
                        {panel.title}
                      </h4>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold font-mono tabular-nums border ${panel.badgeClass}`}
                      >
                        {panel.allRows.length} GV · {totalViolationsInPanel} lượt VP
                      </span>
                    </div>
                  </div>

                  {/* Compact Split Table */}
                  <div className="overflow-x-auto flex-1">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase font-bold text-slate-600">
                          <th className="py-2 px-2 text-center w-8">#</th>
                          <th className="py-2 px-2.5 min-w-[145px]">Giáo viên</th>
                          <th className="py-2 px-2 text-right w-[86px]">VP / Ca</th>
                          <th className="py-2 px-2.5 min-w-[160px]">Lỗi thường gặp</th>
                          <th className="py-2 px-2 text-center w-[68px]">Chi tiết</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-800">
                        {panel.pagedRows.map((t, idx) => (
                          <tr
                            key={t.teacherName}
                            onClick={() => onSelectTeacherModal(t.teacherName)}
                            className="hover:bg-slate-50 cursor-pointer transition-colors"
                          >
                            <td className="py-2 px-2 text-center font-mono text-[11px] text-slate-400">
                              {(panel.safeSubPage - 1) * splitPageSize + idx + 1}
                            </td>
                            <td className="py-2 px-2.5 max-w-[200px]">
                              <div className="font-bold text-slate-900 leading-snug">{t.teacherName}</div>
                              {t.teacherRank && (
                                <div className="text-[10.5px] text-slate-500 mt-0.5">{t.teacherRank}</div>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <div>
                                <strong className="text-rose-700">{t.violations}</strong>
                                <span className="text-slate-400">/{t.totalAudits}</span>
                              </div>
                              <div className="text-[10.5px] font-bold text-slate-600">
                                {t.violationRate}%
                                {t.severeCount > 0 && (
                                  <span className="text-rose-600 ml-1">({t.severeCount} NT)</span>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-2.5 text-slate-700 max-w-[240px]">
                              <div className="truncate text-[11.5px]" title={t.topCategoryText}>
                                {t.topCategoryText || 'Khác'}
                              </div>
                            </td>
                            <td className="py-2 px-2 text-center">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectTeacherModal(t.teacherName);
                                }}
                                title={`Xem chi tiết vi phạm của ${t.teacherName}`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-[#1B5EA6] bg-sky-50 hover:bg-[#1B5EA6] hover:text-white border border-sky-200 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Xem</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                        {panel.pagedRows.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-10 text-center text-slate-400 text-xs px-4">
                              {panel.emptyText}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Panel Footer Pagination */}
                  <div className="px-3.5 py-2.5 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="font-mono tabular-nums">
                      {panel.allRows.length > 0
                        ? `${(panel.safeSubPage - 1) * splitPageSize + 1}–${Math.min(
                            panel.safeSubPage * splitPageSize,
                            panel.allRows.length
                          )} / ${panel.allRows.length} GV`
                        : '0 GV'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={panel.safeSubPage <= 1}
                        onClick={() => panel.onPageChange((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-3 h-3" />
                        <span>Trước</span>
                      </button>
                      <span className="px-1.5 font-mono font-bold text-slate-700">
                        {panel.safeSubPage}/{panel.totalSubPages}
                      </span>
                      <button
                        type="button"
                        disabled={panel.safeSubPage >= panel.totalSubPages}
                        onClick={() => panel.onPageChange((p) => Math.min(panel.totalSubPages, p + 1))}
                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        <span>Sau</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase font-bold text-slate-600">
                    <th className="py-2.5 px-3 text-center w-10">#</th>
                    <th className="py-2.5 px-3 min-w-[180px]">Cơ sở</th>
                    <th className="py-2.5 px-2.5 text-right w-28">Vi phạm / Lượt</th>
                    <th className="py-2.5 px-2.5 text-right w-24">Tỷ lệ VP</th>
                    <th className="py-2.5 px-2.5 text-right w-28">Nghiêm trọng</th>
                    <th className="py-2.5 px-2.5 text-right w-28">GV vi phạm</th>
                    <th className="py-2.5 px-3 text-center w-32">Mức độ</th>
                    <th className="py-2.5 px-3 min-w-[200px]">Nhóm lỗi phổ biến</th>
                    <th className="py-2.5 px-2.5 text-center w-28">Xử lý</th>
                    <th className="py-2.5 px-3 text-center w-32">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {pagedFacilities.map((f, idx) => (
                    <tr key={f.facility} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                        {(safePage - 1) * pageSize + idx + 1}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{f.facility}</td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        <strong className="text-rose-700">{f.violations}</strong>
                        <span className="text-slate-400"> / {f.totalAudits}</span>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-bold text-slate-800">
                        {f.violationRate}%
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        {f.severeCount > 0 ? (
                          <strong className="text-rose-700">{f.severeCount} ca</strong>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        <strong>{f.violatingTeachersCount}</strong>
                        <span className="text-slate-400"> / {f.totalTeachersCount}</span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {renderSeverityLabel(f.severityLevel)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        <div className="truncate max-w-[240px]" title={f.topCategoryText}>
                          {f.topCategoryText || 'Khác'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[11px]">
                        <span className="text-emerald-700 font-semibold">{f.handledCount} xong</span>
                        {f.pendingCount > 0 && (
                          <span className="text-rose-600 block">{f.pendingCount} chờ</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            onFilterChange({
                              facility: filters.facility === f.facility ? 'all' : f.facility,
                            });
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                            filters.facility === f.facility
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'text-[#1B5EA6] bg-sky-50 hover:bg-[#1B5EA6] hover:text-white border-sky-200'
                          }`}
                        >
                          {filters.facility === f.facility ? 'Bỏ lọc cơ sở' : 'Lọc cơ sở'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {pagedFacilities.length === 0 && (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-400">
                        Tất cả cơ sở trong bộ lọc đều đạt chuẩn, không có vi phạm.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Facility Pagination */}
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-mono tabular-nums">
                {activeListLength > 0
                  ? `Hiển thị ${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, activeListLength)} / ${activeListLength} cơ sở`
                  : '0 kết quả'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Trước</span>
                </button>
                <span className="px-2 font-mono font-bold text-slate-700">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <span>Sau</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <TeacherViolationSyncModal
        isOpen={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        baseItems={filteredData}
        filters={filters}
        initialWeekFilter={weekFilter}
        currentMonthKey={currentMonthKey}
        resolutions={resolutions}
      />
    </section>
  );
};
