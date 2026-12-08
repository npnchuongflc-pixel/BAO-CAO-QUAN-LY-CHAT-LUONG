import React, { useMemo } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Filter,
  RotateCcw,
  Search,
  Video,
  X,
} from 'lucide-react';
import {
  TeachingAuditItem,
  TeachingFilterState,
  TeachingQualitySummary,
  TeachingViolationResolutionRecord,
} from '../../types';
import { PrintReportHeader } from '../PrintReportHeader';
import { PrintReportFooter } from '../PrintReportFooter';
import { CameraPart1Overview } from './CameraPart1Overview';
import { CameraPart2Alerts } from './CameraPart2Alerts';
import { CameraPart3Resolution } from './CameraPart3Resolution';

interface CameraReportDashboardProps {
  summary: TeachingQualitySummary;
  rawData: TeachingAuditItem[];
  filteredData: TeachingAuditItem[];
  filters: TeachingFilterState;
  resolutions: Map<string, TeachingViolationResolutionRecord>;
  currentMonthKey: string;
  onFilterChange: (updates: Partial<TeachingFilterState>) => void;
  onResetFilters: () => void;
  onSaveResolution: (record: TeachingViolationResolutionRecord) => Promise<void>;
  onSelectTeacherModal: (teacherName: string) => void;
  onOpenAuditDetail: (item: TeachingAuditItem) => void;
  onOpenEvidence: (url: string, title: string) => void;
  onOpenClassroomReport?: () => void;
  onSwitchToCameraStatus?: () => void;
}

export const CameraReportDashboard: React.FC<CameraReportDashboardProps> = ({
  summary,
  rawData,
  filteredData,
  filters,
  resolutions,
  currentMonthKey,
  onFilterChange,
  onResetFilters,
  onSaveResolution,
  onSelectTeacherModal,
  onOpenAuditDetail,
  onOpenEvidence,
  onOpenClassroomReport,
  onSwitchToCameraStatus,
}) => {
  const facilitiesList = useMemo(() => {
    const set = new Set<string>();
    rawData.forEach((item) => {
      if (item.facility) set.add(item.facility);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [rawData]);

  const teachersList = useMemo(() => {
    const set = new Set<string>();
    rawData.forEach((item) => {
      if (item.teacherName) set.add(item.teacherName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [rawData]);

  const evaluatorsList = useMemo(() => {
    const set = new Set<string>();
    rawData.forEach((item) => {
      if (item.evaluator) set.add(item.evaluator);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [rawData]);

  const ranksList = useMemo(() => {
    const set = new Set<string>();
    rawData.forEach((item) => {
      if (item.teacherRank) set.add(item.teacherRank);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [rawData]);

  // Available months sorted newest -> oldest
  const monthsList = useMemo(() => {
    const set = new Set<string>();
    rawData.forEach((item) => {
      if (item.month && item.month !== 'Chưa rõ' && !item.month.includes('1899')) {
        set.add(item.month);
      }
    });
    return Array.from(set).sort((a, b) => {
      const [mA, yA] = a.split('/').map(Number);
      const [mB, yB] = b.split('/').map(Number);
      return (yB || 0) * 100 + (mB || 0) - ((yA || 0) * 100 + (mA || 0));
    });
  }, [rawData]);


  const formatYmdToDmy = (ymd: string) => {
    const parts = ymd.split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : ymd;
  };

  const hasCustomDateRange = Boolean(filters.startDate || filters.endDate);
  const isCustomDateMode = hasCustomDateRange || filters.month === 'custom';

  const currentDateLabel = useMemo(() => {
    if (filters.startDate && filters.endDate) {
      return `Từ ${formatYmdToDmy(filters.startDate)} đến ${formatYmdToDmy(filters.endDate)}`;
    }
    if (filters.startDate) {
      return `Từ ngày ${formatYmdToDmy(filters.startDate)}`;
    }
    if (filters.endDate) {
      return `Đến ngày ${formatYmdToDmy(filters.endDate)}`;
    }
    if (filters.month === 'current' || filters.month === currentMonthKey) {
      return `Tháng ${currentMonthKey} (Hiện tại)`;
    }
    if (filters.month && filters.month !== 'all' && filters.month !== 'custom') {
      return `Tháng ${filters.month}`;
    }
    return 'Toàn bộ thời gian';
  }, [filters.startDate, filters.endDate, filters.month, currentMonthKey]);

  const monthSelectValue = isCustomDateMode
    ? 'custom'
    : filters.month === 'current'
      ? currentMonthKey
      : filters.month;

  const hasActiveFilter =
    isCustomDateMode ||
    Boolean(filters.selectedDate) ||
    Boolean(filters.week && filters.week !== 'all') ||
    (filters.month !== 'current' && filters.month !== currentMonthKey) ||
    filters.subject !== 'all' ||
    filters.facility !== 'all' ||
    filters.evaluator !== 'all' ||
    filters.teacherRank !== 'all' ||
    Boolean(filters.searchTeacher.trim()) ||
    filters.onlyViolations ||
    filters.onlySevere;

  const handleDateRangeChange = (type: 'start' | 'end', value: string) => {
    let nextStart = type === 'start' ? value : filters.startDate || '';
    let nextEnd = type === 'end' ? value : filters.endDate || '';
    if (nextStart && nextEnd && nextStart > nextEnd) {
      if (type === 'start') nextEnd = nextStart;
      else nextStart = nextEnd;
    }
    onFilterChange({
      month: 'custom',
      startDate: nextStart || undefined,
      endDate: nextEnd || undefined,
      selectedDate: undefined,
      week: 'all',
    });
  };

  return (
    <div className="space-y-6">
      {/* Print Header */}
      <PrintReportHeader
        title="BÁO CÁO GIÁM SÁT CHẤT LƯỢNG GIẢNG DẠY QUA CAMERA"
        subtitle="HỆ THỐNG QUẢN LÝ CHẤT LƯỢNG NỘI BỘ · TỔNG QUÁT, CẢNH BÁO & XỬ LÝ TÁI PHẠM"
        pageNumber="Trang 1"
        dateRange={currentDateLabel}
        facilityText={filters.facility === 'all' ? 'Tất cả cơ sở' : filters.facility}
        extraMeta={`Môn: ${
          filters.subject === 'all' ? 'Tất cả' : filters.subject === 'Cờ' ? 'Cờ Vua' : 'Mỹ Thuật'
        }${filters.searchTeacher ? ` · GV: ${filters.searchTeacher}` : ''}`}
      />

      {/* Top Title, Actions & Master Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4 print:hidden">
        {/* Title & Quick Module Buttons */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#1A3A5C] uppercase tracking-tight">
              Giám Sát Chất Lượng Giảng Dạy Qua Camera
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Kỳ dữ liệu: <strong className="text-slate-800">{currentDateLabel}</strong>
              {' · '}
              <span className="font-mono tabular-nums">{filteredData.length.toLocaleString('vi-VN')}</span> lượt hiển thị
              {filters.facility !== 'all' && ` · ${filters.facility}`}
              {filters.searchTeacher && ` · GV: ${filters.searchTeacher}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenClassroomReport && (
              <button
                type="button"
                onClick={onOpenClassroomReport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#1B5EA6] hover:bg-[#164b85] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>Báo Cáo Lớp Học</span>
              </button>
            )}

            {onSwitchToCameraStatus && (
              <button
                type="button"
                onClick={onSwitchToCameraStatus}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Video className="w-3.5 h-3.5 shrink-0" />
                <span>Hiện Trạng Camera</span>
              </button>
            )}

            <button
              type="button"
              onClick={onResetFilters}
              disabled={!hasActiveFilter}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>Đặt lại</span>
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="space-y-3">
          {/* Row 1: Month + Start/End Date Range + Subject Segmented + Only Violations */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#1B5EA6] shrink-0" />
                <label htmlFor="camera-month-select" className="text-xs font-bold text-slate-600 uppercase">
                  Thời gian:
                </label>
                <select
                  id="camera-month-select"
                  value={monthSelectValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'custom') {
                      const targetMonthKey =
                        filters.month && filters.month !== 'current' && filters.month !== 'all' && filters.month !== 'custom'
                          ? filters.month
                          : currentMonthKey;
                      const [mmStr, yyyyStr] = targetMonthKey.split('/');
                      const mmNum = Number(mmStr);
                      const yyyyNum = Number(yyyyStr);
                      const now = new Date();
                      const defaultStart =
                        mmNum && yyyyNum
                          ? `${yyyyStr}-${mmStr.padStart(2, '0')}-01`
                          : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
                      const isCurrentTargetMonth =
                        yyyyNum === now.getFullYear() && mmNum === now.getMonth() + 1;
                      const lastDay =
                        mmNum && yyyyNum ? new Date(yyyyNum, mmNum, 0).getDate() : now.getDate();
                      const defaultEnd = isCurrentTargetMonth
                        ? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
                        : `${yyyyStr}-${mmStr.padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

                      onFilterChange({
                        month: 'custom',
                        selectedDate: undefined,
                        week: 'all',
                        startDate: filters.startDate || defaultStart,
                        endDate: filters.endDate || defaultEnd,
                      });
                      return;
                    }
                    onFilterChange({
                      month: val === currentMonthKey ? 'current' : val,
                      selectedDate: undefined,
                      week: 'all',
                      startDate: undefined,
                      endDate: undefined,
                    });
                  }}
                  className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#1B5EA6]"
                >
                  <option value={currentMonthKey}>Tháng hiện tại ({currentMonthKey})</option>
                  {monthsList
                    .filter((m) => m !== currentMonthKey)
                    .map((m) => (
                      <option key={m} value={m}>
                        Tháng {m}
                      </option>
                    ))}
                  <option value="all">Toàn bộ thời gian</option>
                  <option value="custom">Từ ngày – Đến ngày (Tùy chọn)</option>
                </select>
              </div>

              {isCustomDateMode && (
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-50/80 border border-slate-200 rounded-lg px-2.5 py-1">
                  <label htmlFor="camera-start-date" className="text-xs font-bold text-slate-600">
                    Từ:
                  </label>
                  <input
                    id="camera-start-date"
                    type="date"
                    value={filters.startDate || ''}
                    onChange={(e) => handleDateRangeChange('start', e.target.value)}
                    aria-label="Từ ngày bắt đầu"
                    className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                  />
                  <span className="text-slate-300 mx-0.5">—</span>
                  <label htmlFor="camera-end-date" className="text-xs font-bold text-slate-600">
                    Đến:
                  </label>
                  <input
                    id="camera-end-date"
                    type="date"
                    value={filters.endDate || ''}
                    onChange={(e) => handleDateRangeChange('end', e.target.value)}
                    aria-label="Đến ngày kết thúc"
                    className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onFilterChange({
                        month: 'current',
                        startDate: undefined,
                        endDate: undefined,
                      })
                    }
                    className="ml-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="Quay lại tháng hiện tại"
                    aria-label="Đóng khoảng ngày tùy chọn"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Subject Segmented Tabs */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                {[
                  { value: 'all', label: 'Tất cả môn' },
                  { value: 'Cờ', label: 'Cờ Vua' },
                  { value: 'Vẽ', label: 'Mỹ Thuật' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onFilterChange({ subject: opt.value as 'all' | 'Cờ' | 'Vẽ' })}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filters.subject === opt.value
                        ? 'bg-[#1B5EA6] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => onFilterChange({ onlyViolations: !filters.onlyViolations })}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filters.onlyViolations
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Chỉ lượt vi phạm</span>
              </button>
            </div>
          </div>

          {/* Row 2: Facility + Teacher Search + Evaluator + Rank */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
            {/* Cơ sở */}
            <div className="flex items-center gap-2 bg-slate-50/70 border border-slate-200 rounded-lg px-2.5 py-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                aria-label="Lọc theo cơ sở"
                value={filters.facility}
                onChange={(e) => onFilterChange({ facility: e.target.value })}
                className="w-full bg-transparent text-xs font-medium text-slate-800 focus:outline-none"
              >
                <option value="all">Tất cả cơ sở ({facilitiesList.length})</option>
                {facilitiesList.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            {/* Giáo viên */}
            <div className="relative flex items-center bg-slate-50/70 border border-slate-200 rounded-lg px-2.5 py-1.5">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-2" />
              <input
                type="text"
                list="camera-teachers-datalist"
                value={filters.searchTeacher}
                onChange={(e) => onFilterChange({ searchTeacher: e.target.value })}
                placeholder={`Tìm giáo viên (${teachersList.length})...`}
                className="w-full bg-transparent text-xs font-medium text-slate-800 focus:outline-none"
              />
              {filters.searchTeacher && (
                <button
                  type="button"
                  onClick={() => onFilterChange({ searchTeacher: '' })}
                  className="text-slate-400 hover:text-rose-600 ml-1 cursor-pointer"
                  aria-label="Xóa tìm giáo viên"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <datalist id="camera-teachers-datalist">
                {teachersList.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>

            {/* Người đánh giá */}
            <div className="flex items-center gap-2 bg-slate-50/70 border border-slate-200 rounded-lg px-2.5 py-1.5">
              <select
                aria-label="Lọc theo người đánh giá"
                value={filters.evaluator}
                onChange={(e) => onFilterChange({ evaluator: e.target.value })}
                className="w-full bg-transparent text-xs font-medium text-slate-800 focus:outline-none"
              >
                <option value="all">Tất cả giám sát ({evaluatorsList.length})</option>
                {evaluatorsList.map((ev) => (
                  <option key={ev} value={ev}>
                    {ev}
                  </option>
                ))}
              </select>
            </div>

            {/* Bậc GV */}
            <div className="flex items-center gap-2 bg-slate-50/70 border border-slate-200 rounded-lg px-2.5 py-1.5">
              <select
                aria-label="Lọc theo bậc giáo viên"
                value={filters.teacherRank}
                onChange={(e) => onFilterChange({ teacherRank: e.target.value })}
                className="w-full bg-transparent text-xs font-medium text-slate-800 focus:outline-none"
              >
                <option value="all">Tất cả bậc GV ({ranksList.length})</option>
                {ranksList.map((rk) => (
                  <option key={rk} value={rk}>
                    {rk}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* PHẦN 1: CÁC CHỈ SỐ TỔNG QUÁT */}
      <CameraPart1Overview
        summary={summary}
        rawData={rawData}
        filteredData={filteredData}
        filters={filters}
        currentDateLabel={currentDateLabel}
        currentMonthKey={currentMonthKey}
        onFilterChange={onFilterChange}
      />

      {/* PHẦN 2: CẢNH BÁO VI PHẠM (2 LỰA CHỌN: CÁ NHÂN / CƠ SỞ) */}
      <CameraPart2Alerts
        filteredData={filteredData}
        filters={filters}
        currentDateLabel={currentDateLabel}
        onSelectTeacherModal={onSelectTeacherModal}
        onFilterChange={onFilterChange}
      />

      {/* PHẦN 3: XỬ LÝ VI PHẠM, TỔNG HỢP CHỈ SỐ & TÁI PHẠM */}
      <CameraPart3Resolution
        filteredData={filteredData}
        filters={filters}
        resolutions={resolutions}
        currentDateLabel={currentDateLabel}
        onSaveResolution={onSaveResolution}
        onSelectTeacherModal={onSelectTeacherModal}
        onOpenAuditDetail={onOpenAuditDetail}
        onOpenEvidence={onOpenEvidence}
      />

      {/* Print Footer */}
      <PrintReportFooter />
    </div>
  );
};
