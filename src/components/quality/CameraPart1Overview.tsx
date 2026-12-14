import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  BarChart,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  PieChart as PieChartIcon,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { TeachingAuditItem, TeachingFilterState, TeachingQualitySummary } from '../../types';
import { getCurrentMonthKey } from '../../utils/dateUtils';
import { computeTeachingQualitySummary } from '../../services/teachingSheetService';

interface CameraPart1OverviewProps {
  summary: TeachingQualitySummary;
  rawData: TeachingAuditItem[];
  filteredData: TeachingAuditItem[];
  filters: TeachingFilterState;
  currentDateLabel: string;
  currentMonthKey?: string;
  onFilterChange: (updates: Partial<TeachingFilterState>) => void;
}

const VIOLATION_CATEGORY_COLORS: Record<string, string> = {
  '15 phút đầu giờ': '#1B5EA6',
  'Sử dụng thiết bị điện tử': '#D97706',
  'Đồng phục/Tác phong': '#7C3AED',
  'Quản lý lớp học': '#DC2626',
  'Kết ca': '#0D9488',
  'Giao ca': '#EC4899',
  'Khác': '#64748B',
};

const FALLBACK_PIE_COLORS = ['#1B5EA6', '#D97706', '#7C3AED', '#DC2626', '#0D9488', '#0284C7', '#64748B'];

function toLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalYmd(ymd: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatShortDm(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return '--/--';
  return `${match[3]}/${match[2]}`;
}

export const CameraPart1Overview: React.FC<CameraPart1OverviewProps> = ({
  summary,
  rawData,
  filteredData,
  filters,
  currentDateLabel,
  currentMonthKey = getCurrentMonthKey(),
  onFilterChange,
}) => {
  // Items filtered by all non-time filters (so Day & Week rows respect facility, subject, teacher, evaluator, rank, violation toggle)
  const nonTimeScopedItems = useMemo(() => {
    return rawData.filter((item) => {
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
  }, [
    rawData,
    filters.subject,
    filters.facility,
    filters.teacherRank,
    filters.result,
    filters.status,
    filters.evaluator,
    filters.onlySevere,
    filters.onlyViolations,
    filters.searchTeacher,
    filters.searchFacility,
  ]);

  // Compute Day (yesterday / latest completed day), Week (this week / final week), and Selected Month / Period metrics
  const kpiTriMetrics = useMemo(() => {
    const now = new Date();
    const todayIso = toLocalYmd(now);
    const yesterdayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const realYesterdayIso = toLocalYmd(yesterdayDate);

    const hasCustomRange = Boolean(filters.startDate || filters.endDate);
    const isAllTime = !hasCustomRange && filters.month === 'all';
    const isCurrentMonth =
      !hasCustomRange && (filters.month === 'current' || filters.month === currentMonthKey);
    const activeMonth = isAllTime
      ? currentMonthKey
      : filters.month === 'current'
        ? currentMonthKey
        : filters.month;

    let monthStartIso = '';
    let monthEndIso = '';
    if (hasCustomRange) {
      monthStartIso = filters.startDate || '';
      monthEndIso = filters.endDate || '';
    } else if (!isAllTime) {
      const [mNum, yNum] = activeMonth.split('/').map(Number);
      if (mNum && yNum) {
        const lastDay = new Date(yNum, mNum, 0).getDate();
        monthStartIso = `${yNum}-${String(mNum).padStart(2, '0')}-01`;
        monthEndIso = `${yNum}-${String(mNum).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      }
    }

    // Available dates in rawData (scoped to activeMonth or custom range)
    const rawDateSet = new Set<string>();
    let latestRawIsoInScope = '';
    let latestRawIsoUpToYesterday = '';

    rawData.forEach((item) => {
      if (!item.date || isNaN(item.date.getTime())) return;
      const ymd = toLocalYmd(item.date);
      if (hasCustomRange) {
        if (filters.startDate && ymd < filters.startDate) return;
        if (filters.endDate && ymd > filters.endDate) return;
      } else if (!isAllTime && item.month !== activeMonth) {
        return;
      }
      rawDateSet.add(ymd);
      if (!latestRawIsoInScope || ymd > latestRawIsoInScope) {
        latestRawIsoInScope = ymd;
      }
      if (ymd <= realYesterdayIso && (!latestRawIsoUpToYesterday || ymd > latestRawIsoUpToYesterday)) {
        latestRawIsoUpToYesterday = ymd;
      }
    });

    let evalDayIso = realYesterdayIso;
    if (hasCustomRange) {
      if (filters.endDate && filters.endDate < realYesterdayIso) {
        evalDayIso = rawDateSet.has(filters.endDate)
          ? filters.endDate
          : latestRawIsoInScope || filters.endDate;
      } else if (rawDateSet.has(realYesterdayIso)) {
        evalDayIso = realYesterdayIso;
      } else {
        evalDayIso = latestRawIsoUpToYesterday || latestRawIsoInScope || filters.endDate || realYesterdayIso;
      }
    } else if (isAllTime) {
      evalDayIso = rawDateSet.has(realYesterdayIso)
        ? realYesterdayIso
        : latestRawIsoUpToYesterday || latestRawIsoInScope || realYesterdayIso;
    } else if (isCurrentMonth) {
      const preferred =
        monthStartIso && realYesterdayIso >= monthStartIso && realYesterdayIso <= monthEndIso
          ? realYesterdayIso
          : todayIso;
      if (rawDateSet.has(preferred)) {
        evalDayIso = preferred;
      } else if (latestRawIsoUpToYesterday) {
        evalDayIso = latestRawIsoUpToYesterday;
      } else if (latestRawIsoInScope) {
        evalDayIso = latestRawIsoInScope;
      } else {
        evalDayIso = preferred;
      }
    } else {
      evalDayIso = latestRawIsoInScope || monthEndIso || realYesterdayIso;
    }

    const anchorDate = parseLocalYmd(evalDayIso) || yesterdayDate;
    const dayOffsetFromMonday = (anchorDate.getDay() + 6) % 7;
    const mondayDate = new Date(anchorDate);
    mondayDate.setDate(mondayDate.getDate() - dayOffsetFromMonday);
    const sundayDate = new Date(mondayDate);
    sundayDate.setDate(sundayDate.getDate() + 6);

    const rawWeekStartIso = toLocalYmd(mondayDate);
    const rawWeekEndIso = toLocalYmd(sundayDate);

    const weekStartIso =
      monthStartIso && rawWeekStartIso < monthStartIso
        ? monthStartIso
        : rawWeekStartIso;

    const weekDisplayEndIso =
      !isCurrentMonth && monthEndIso && rawWeekEndIso > monthEndIso
        ? monthEndIso
        : rawWeekEndIso;

    const weekFilterEndIso = isCurrentMonth || isAllTime ? evalDayIso : weekDisplayEndIso;

    const dayLabel = `Ngày ${formatShortDm(evalDayIso)}`;
    const weekRowLabel = isCurrentMonth || isAllTime ? 'Tuần này' : 'Tuần cuối';
    const weekLabel = `${weekRowLabel} (${formatShortDm(weekStartIso)}–${formatShortDm(weekDisplayEndIso)})`;
    const periodLabel = hasCustomRange
      ? filters.startDate && filters.endDate
        ? `Kỳ ${formatShortDm(filters.startDate)}–${formatShortDm(filters.endDate)}`
        : filters.startDate
          ? `Từ ${formatShortDm(filters.startDate)}`
          : `Đến ${formatShortDm(filters.endDate!)}`
      : isAllTime
        ? 'Toàn bộ thời gian'
        : `Tháng ${activeMonth}`;

    const dayItems: TeachingAuditItem[] = [];
    const weekItems: TeachingAuditItem[] = [];

    nonTimeScopedItems.forEach((item) => {
      if (!item.date || isNaN(item.date.getTime())) return;
      const ymd = toLocalYmd(item.date);
      if (hasCustomRange) {
        if (filters.startDate && ymd < filters.startDate) return;
        if (filters.endDate && ymd > filters.endDate) return;
      }
      if (ymd === evalDayIso) {
        dayItems.push(item);
      }
      if (ymd >= weekStartIso && ymd <= weekFilterEndIso) {
        weekItems.push(item);
      }
    });

    return {
      dayLabel,
      weekLabel,
      periodLabel,
      daySummary: computeTeachingQualitySummary(dayItems),
      weekSummary: computeTeachingQualitySummary(weekItems),
      periodSummary: summary,
    };
  }, [rawData, nonTimeScopedItems, filteredData, summary, filters.month, filters.startDate, filters.endDate, currentMonthKey]);

  // Monthly trend filtered by facility / teacher / evaluator / subject (not by month filter)
  const monthlySubjectTrend = useMemo(() => {
    const map = new Map<
      string,
      { month: string; chess: number; art: number; totalViolations: number; totalAudits: number; violationRate: number }
    >();

    rawData.forEach((item) => {
      if (filters.facility !== 'all' && item.facility !== filters.facility) return;
      if (filters.searchTeacher && !item.teacherName.toLowerCase().includes(filters.searchTeacher.toLowerCase())) return;
      if (filters.evaluator !== 'all' && item.evaluator !== filters.evaluator) return;
      if (filters.subject !== 'all' && item.subject !== filters.subject) return;
      if (!item.month || item.month === 'Chưa rõ' || item.month.includes('1899')) return;

      if (!map.has(item.month)) {
        map.set(item.month, {
          month: item.month,
          chess: 0,
          art: 0,
          totalViolations: 0,
          totalAudits: 0,
          violationRate: 0,
        });
      }
      const entry = map.get(item.month)!;
      entry.totalAudits += 1;
      if (item.result === 'Vi phạm') {
        entry.totalViolations += 1;
        if (item.subject === 'Cờ') entry.chess += 1;
        else entry.art += 1;
      }
    });

    return Array.from(map.values())
      .map((m) => ({
        ...m,
        violationRate: m.totalAudits > 0 ? Number(((m.totalViolations / m.totalAudits) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => {
        const [mA, yA] = a.month.split('/').map(Number);
        const [mB, yB] = b.month.split('/').map(Number);
        return yA * 100 + mA - (yB * 100 + mB);
      });
  }, [rawData, filters.facility, filters.searchTeacher, filters.evaluator, filters.subject]);

  // Pie chart data: group tail slices when there are many rare categories
  const violationPieData = useMemo(() => {
    const list = summary.topViolations || [];
    if (list.length === 0) return [];
    const totalCount = list.reduce((s, item) => s + item.count, 0) || 1;
    const top = list.slice(0, 6);
    const rest = list.slice(6);

    const slices = top.map((item, idx) => ({
      name: item.category,
      value: item.count,
      percentage: Number(((item.count / totalCount) * 100).toFixed(1)),
      chess: item.subjectBreakdown.chess,
      art: item.subjectBreakdown.art,
      color: VIOLATION_CATEGORY_COLORS[item.category] || FALLBACK_PIE_COLORS[idx % FALLBACK_PIE_COLORS.length],
    }));

    if (rest.length > 0) {
      const restCount = rest.reduce((s, r) => s + r.count, 0);
      const restChess = rest.reduce((s, r) => s + r.subjectBreakdown.chess, 0);
      const restArt = rest.reduce((s, r) => s + r.subjectBreakdown.art, 0);
      const existingOther = slices.find((s) => s.name === 'Khác');
      if (existingOther) {
        existingOther.value += restCount;
        existingOther.chess += restChess;
        existingOther.art += restArt;
        existingOther.percentage = Number(((existingOther.value / totalCount) * 100).toFixed(1));
      } else {
        slices.push({
          name: 'Nhóm lỗi khác',
          value: restCount,
          percentage: Number(((restCount / totalCount) * 100).toFixed(1)),
          chess: restChess,
          art: restArt,
          color: '#64748B',
        });
      }
    }

    return slices;
  }, [summary.topViolations]);

  const fmt = (n: number) => n.toLocaleString('vi-VN');

  const triRows: Array<{ label: string; data: TeachingQualitySummary; isPrimary: boolean }> = [
    { label: kpiTriMetrics.dayLabel, data: kpiTriMetrics.daySummary, isPrimary: true },
    { label: kpiTriMetrics.weekLabel, data: kpiTriMetrics.weekSummary, isPrimary: false },
    { label: kpiTriMetrics.periodLabel, data: kpiTriMetrics.periodSummary, isPrimary: false },
  ];

  return (
    <section aria-label="Phần 1 - Các chỉ số tổng quát" className="space-y-4">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider bg-[#1B5EA6] text-white">
            Phần 1
          </span>
          <h3 className="text-sm sm:text-base font-bold uppercase tracking-wide text-[#1A3A5C]">
            Các Chỉ Số Tổng Quát
          </h3>
        </div>
        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
          <span>
            Kỳ dữ liệu: <strong className="text-slate-700">{currentDateLabel}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{fmt(summary.totalAudits)} lượt kiểm tra</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{fmt(summary.uniqueFacilities)} cơ sở</span>
        </div>
      </div>

      {/* Row 1: 6 KPI Cards Grid (3 cột x 2 hàng) - Mỗi thẻ hiển thị Ngày / Tuần này / Tháng */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* KPI 1: Tổng ca & lượt giám sát */}
        <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-4 flex flex-col justify-between gap-2.5 shadow-2xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
            <p className="text-xs font-bold text-slate-700 uppercase tracking-wider truncate">
              1. Tổng ca giám sát
            </p>
            <div className="w-8 h-8 rounded-lg bg-[#1B5EA6]/10 border border-[#1B5EA6]/20 flex items-center justify-center text-[#1B5EA6] shrink-0">
              <Activity className="w-4 h-4" />
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            {triRows.map((row) => (
              <div key={`kpi1-${row.label}`} className="flex items-center justify-between gap-2">
                <span className="text-slate-600 font-medium">{row.label}:</span>
                <span
                  className={`font-bold font-mono tabular-nums ${
                    row.isPrimary ? 'text-[#1A3A5C]' : 'text-slate-800'
                  }`}
                >
                  {fmt(row.data.totalAudits)} lượt
                  <span className="ml-1 text-[11px] font-medium text-slate-500">
                    (Cờ {fmt(row.data.subjectStats.chess.audits)} · Vẽ {fmt(row.data.subjectStats.art.audits)})
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* KPI 2: Tỷ lệ đạt chuẩn */}
        <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-4 flex flex-col justify-between gap-2.5 shadow-2xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
            <p className="text-xs font-bold text-slate-700 uppercase tracking-wider truncate">
              2. Tỷ lệ đạt chuẩn
            </p>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/80 flex items-center justify-center text-emerald-700 shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            {triRows.map((row) => (
              <div key={`kpi2-${row.label}`} className="flex items-center justify-between gap-2">
                <span className="text-slate-600 font-medium">{row.label}:</span>
                <span
                  className={`font-bold font-mono tabular-nums ${
                    row.isPrimary ? 'text-emerald-700' : 'text-slate-800'
                  }`}
                >
                  {row.data.totalAudits > 0 ? `${row.data.complianceRate.toFixed(1)}%` : '--'}
                  <span className="ml-1 text-[11px] font-medium text-slate-500">
                    ({fmt(row.data.goodAudits)}/{fmt(row.data.totalAudits)} lượt)
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* KPI 3: Tỷ lệ lượt vi phạm */}
        <button
          type="button"
          onClick={() => onFilterChange({ onlyViolations: !filters.onlyViolations })}
          className={`text-left rounded-xl border p-4 flex flex-col justify-between gap-2.5 shadow-2xs transition-colors cursor-pointer ${
            filters.onlyViolations
              ? 'border-rose-400 bg-rose-50/50'
              : 'bg-slate-50/70 border-slate-200/80 hover:border-rose-300 hover:bg-rose-50/30'
          }`}
          title="Bấm để lọc nhanh chỉ các lượt có vi phạm"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
            <p className="text-xs font-bold text-slate-700 uppercase tracking-wider truncate">
              3. Tỷ lệ lượt vi phạm
            </p>
            <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-200/80 flex items-center justify-center text-rose-600 shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            {triRows.map((row) => (
              <div key={`kpi3-${row.label}`} className="flex items-center justify-between gap-2">
                <span className="text-slate-600 font-medium">{row.label}:</span>
                <span
                  className={`font-bold font-mono tabular-nums ${
                    row.data.violationAudits > 0
                      ? row.isPrimary
                        ? 'text-rose-700'
                        : 'text-rose-600'
                      : 'text-emerald-700'
                  }`}
                >
                  {row.data.totalAudits > 0 ? `${row.data.violationRate.toFixed(1)}%` : '--'}
                  <span className="ml-1 text-[11px] font-medium text-slate-500">
                    ({fmt(row.data.violationAudits)}/{fmt(row.data.totalAudits)} · {fmt(row.data.severeCount)} NT)
                  </span>
                </span>
              </div>
            ))}
          </div>
        </button>

        {/* KPI 4: Chuyên cần học viên */}
        <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-4 flex flex-col justify-between gap-2.5 shadow-2xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
            <p className="text-xs font-bold text-slate-700 uppercase tracking-wider truncate">
              4. Chuyên cần học viên
            </p>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200/80 flex items-center justify-center text-indigo-700 shrink-0">
              <Users className="w-4 h-4" />
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            {triRows.map((row) => (
              <div key={`kpi4-${row.label}`} className="flex items-center justify-between gap-2">
                <span className="text-slate-600 font-medium">{row.label}:</span>
                <span
                  className={`font-bold font-mono tabular-nums ${
                    row.isPrimary ? 'text-indigo-700' : 'text-slate-800'
                  }`}
                >
                  {row.data.attendanceRate !== null ? `${row.data.attendanceRate.toFixed(1)}%` : '--'}
                  <span className="ml-1 text-[11px] font-medium text-slate-500">
                    (DK {fmt(row.data.plannedStudentsTotal)} · TT {fmt(row.data.actualStudentsTotal)})
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* KPI 5: Độ phủ giám sát */}
        <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-4 flex flex-col justify-between gap-2.5 shadow-2xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
            <p className="text-xs font-bold text-slate-700 uppercase tracking-wider truncate">
              5. Độ phủ giám sát
            </p>
            <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200/80 flex items-center justify-center text-teal-700 shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            {triRows.map((row) => (
              <div key={`kpi5-${row.label}`} className="flex items-center justify-between gap-2">
                <span className="text-slate-600 font-medium">{row.label}:</span>
                <span
                  className={`font-bold font-mono tabular-nums ${
                    row.isPrimary ? 'text-[#1A3A5C]' : 'text-slate-800'
                  }`}
                >
                  {fmt(row.data.uniqueFacilities)} cơ sở
                  <span className="ml-1 text-[11px] font-medium text-slate-500">
                    ({fmt(row.data.uniqueTeachers)} GV · {fmt(row.data.uniqueEvaluators)} GS)
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* KPI 6: Tiến độ xử lý vi phạm */}
        <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-4 flex flex-col justify-between gap-2.5 shadow-2xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
            <p className="text-xs font-bold text-slate-700 uppercase tracking-wider truncate">
              6. Tiến độ xử lý vi phạm
            </p>
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200/80 flex items-center justify-center text-amber-700 shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            {triRows.map((row) => {
              const viols = row.data.violationAudits;
              const handled = row.data.handledCount;
              const pending = row.data.pendingCount;
              const handledPct = viols > 0 ? ((handled / viols) * 100).toFixed(1) : '0.0';
              return (
                <div key={`kpi6-${row.label}`} className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 font-medium">{row.label}:</span>
                  {viols === 0 ? (
                    <span className="font-bold font-mono tabular-nums text-emerald-700">
                      0/0
                      <span className="ml-1 text-[11px] font-medium text-slate-500">(không có VP)</span>
                    </span>
                  ) : (
                    <span
                      className={`font-bold font-mono tabular-nums ${
                        handled === viols
                          ? 'text-emerald-700'
                          : row.isPrimary
                            ? 'text-amber-700'
                            : 'text-slate-800'
                      }`}
                    >
                      {fmt(handled)}/{fmt(viols)}
                      <span className="ml-1 text-[11px] font-medium text-slate-500">
                        ({handledPct}% · {fmt(pending)} chờ)
                      </span>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 2: Daily Trend (7 cols) + Violation Category Pie Chart (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Daily Compliance & Violations Composed Chart */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 mb-3">
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] uppercase tracking-wide">
                Diễn Biến Lượt Đánh Giá &amp; Vi Phạm Theo Ngày
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                So sánh số lượt đạt chuẩn và số lượt phát sinh vi phạm theo từng ngày trong kỳ
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-600 shrink-0">
              <span>{fmt(summary.goodAudits)} đạt</span>
              <span>·</span>
              <span>{fmt(summary.violationAudits)} vi phạm</span>
            </div>
          </div>

          <div className="h-72 w-full">
            {summary.dailyTrends.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={summary.dailyTrends}
                  margin={{ top: 10, right: 12, left: -12, bottom: 24 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="dayLabel"
                    tick={{ fontSize: 10, fill: '#475569' }}
                    angle={-35}
                    textAnchor="end"
                    height={42}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    yAxisId="left"
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tick={{ fontSize: 10, fill: '#dc2626' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                  <Bar
                    yAxisId="left"
                    dataKey="good"
                    name="Đạt chuẩn"
                    fill="#1b5ea6"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={26}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="pending"
                    name="Vi phạm chưa xử lý"
                    stroke="#dc2626"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="handled"
                    name="Vi phạm đã xử lý"
                    stroke="#16a34a"
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Chưa có dữ liệu diễn biến theo ngày trong phạm vi lọc.
              </div>
            )}
          </div>
        </div>

        {/* Pie Chart: Lượt vi phạm theo phân loại vi phạm */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 mb-3">
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] uppercase tracking-wide">
                Biểu Đồ Tròn Phân Loại Vi Phạm
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Thống kê tỷ trọng lượt vi phạm theo từng phân loại
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums font-bold text-rose-700 shrink-0">
              <PieChartIcon className="w-4 h-4 text-[#1B5EA6]" />
              <span>{fmt(summary.violationAudits)} lượt</span>
            </div>
          </div>

          {violationPieData.length > 0 ? (
            <div className="flex-1 flex flex-col justify-between gap-3">
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={violationPieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={76}
                      paddingAngle={2}
                      label={({ percent }) =>
                        percent && percent >= 0.06 ? `${(percent * 100).toFixed(1)}%` : ''
                      }
                      labelLine={false}
                    >
                      {violationPieData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} stroke="#ffffff" strokeWidth={2} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                      formatter={(val: any, name: any, props: any) => {
                        const p = props?.payload;
                        return [
                          `${fmt(Number(val))} lượt (${p?.percentage ?? 0}%) · Cờ ${p?.chess ?? 0} / Vẽ ${p?.art ?? 0}`,
                          String(name),
                        ];
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                {violationPieData.map((slice) => (
                  <div
                    key={slice.name}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="text-slate-700 font-medium truncate" title={slice.name}>
                        {slice.name}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-800 shrink-0">
                      <strong>{fmt(slice.value)}</strong>{' '}
                      <span className="text-slate-500">({slice.percentage}%)</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-xs font-medium text-emerald-700">
              Không phát sinh lượt vi phạm nào trong phạm vi lọc.
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Monthly Violation Trend by Subject (6 cols) + Violation Categories & Weekday Distribution (6 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Monthly Subject Violations */}
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 mb-3">
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] uppercase tracking-wide">
                Xu Hướng Lượt Vi Phạm Theo Tháng &amp; Bộ Môn
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                So sánh giữa Khối Cờ Vua và Khối Mỹ Thuật qua các tháng
              </p>
            </div>
            <BarChart3 className="w-4 h-4 text-slate-400 shrink-0" />
          </div>

          <div className="h-60 w-full">
            {monthlySubjectTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={monthlySubjectTrend}
                  margin={{ top: 8, right: 8, left: -16, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="chess" name="Khối Cờ" stackId="v" fill="#1b5ea6" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="art" name="Khối Vẽ" stackId="v" fill="#d97706" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Chưa có dữ liệu xu hướng theo tháng.
              </div>
            )}
          </div>
        </div>

        {/* Top Violation Categories + Weekday Breakdown */}
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] uppercase tracking-wide">
                Cơ Cấu Phân Loại Lỗi &amp; Ngày Trong Tuần
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Thống kê nhóm lỗi phổ biến và mật độ vi phạm theo thứ (T2 – CN)
              </p>
            </div>
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
          </div>

          {/* Categories */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Top nhóm lỗi vi phạm
            </div>
            {summary.topViolations.length > 0 ? (
              <div className="space-y-2">
                {summary.topViolations.slice(0, 5).map((cat) => (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-slate-800 truncate">{cat.category}</span>
                      <span className="font-mono tabular-nums text-slate-700 shrink-0">
                        <strong>{fmt(cat.count)}</strong> lượt ({cat.percentage}%) · Cờ {cat.subjectBreakdown.chess} / Vẽ {cat.subjectBreakdown.art}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className="h-full bg-rose-600"
                        style={{ width: `${Math.min(100, Math.max(4, cat.percentage))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-emerald-700 font-medium py-3">
                Không có lỗi vi phạm nào trong phạm vi bộ lọc hiện tại.
              </div>
            )}
          </div>

          {/* Weekday summary row */}
          <div className="pt-3 border-t border-slate-100">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
              Phân bố theo thứ trong tuần
            </div>
            <div className="grid grid-cols-7 gap-1.5 text-center">
              {summary.weekdayStats.map((w) => (
                <div
                  key={w.code}
                  className="p-2 rounded-lg border border-slate-200 bg-slate-50/70 flex flex-col items-center justify-between"
                >
                  <span className="text-[11px] font-bold text-slate-700">{w.code}</span>
                  <span className="text-xs font-extrabold text-rose-700 font-mono tabular-nums mt-0.5">
                    {w.violations}
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono tabular-nums">
                    {w.violationRate}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
