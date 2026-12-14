import React, { useMemo } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  Eye,
  Filter,
  RotateCcw,
  Search,
  UserCheck,
  Award,
  X,
} from 'lucide-react';
import {
  TeachingAuditItem,
  TeachingFilterState,
  TeachingQualitySummary,
  TeachingViolationResolutionRecord,
} from '../../types';
import { CustomSelect } from '../facility/CustomSelect';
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
  onOpenAuditLog?: () => void;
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
  onOpenAuditLog,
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

  const handleMonthSelectChange = (val: string) => {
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
  };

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

  const monthOptions = [
    { value: currentMonthKey, label: `Tháng hiện tại (${currentMonthKey})` },
    ...monthsList
      .filter((m) => m !== currentMonthKey)
      .map((m) => ({ value: m, label: `Tháng ${m}` })),
    { value: 'all', label: 'Tất cả các tháng' },
    { value: 'custom', label: 'Từ ngày – Đến ngày (Tùy chọn)' },
  ];

  return (
    <div>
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

      {/* Filter Bar Card (Matched to FacilityQualityModule FilterBar) */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 sm:p-5 mb-6 print:hidden">
        <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Filter className="w-4 h-4 text-[#1B5EA6]" />
            <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
              Bộ Lọc Báo Cáo
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {filteredData.length.toLocaleString('vi-VN')} kết quả
              {filters.facility !== 'all' ? ` · ${filters.facility}` : ''}
              {filters.searchTeacher ? ` · GV: ${filters.searchTeacher}` : ''}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Subject Segmented Tabs */}
            <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-0.5">
              {[
                { value: 'all', label: 'Tất cả môn' },
                { value: 'Cờ', label: 'Cờ Vua' },
                { value: 'Vẽ', label: 'Mỹ Thuật' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onFilterChange({ subject: opt.value as 'all' | 'Cờ' | 'Vẽ' })}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filters.subject === opt.value
                      ? 'bg-white text-[#1B5EA6] shadow-2xs font-bold'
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
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Chỉ lượt vi phạm</span>
            </button>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                <span>Đặt lại</span>
              </button>
            )}
          </div>
        </div>

        {/* Filter Controls Grid */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            isCustomDateMode ? 'lg:grid-cols-4' : 'lg:grid-cols-5'
          } gap-3.5 mt-4 items-end`}
        >
          <CustomSelect
            label="Tháng / Thời gian"
            icon={<Calendar className="w-3.5 h-3.5 text-[#1B5EA6]" />}
            value={monthSelectValue}
            onChange={handleMonthSelectChange}
            options={monthOptions}
          />

          {isCustomDateMode && (
            <>
              <div>
                <label
                  htmlFor="camera-start-date"
                  className="block text-xs font-semibold text-slate-600 mb-1 flex items-center gap-1"
                >
                  <Calendar className="w-3.5 h-3.5 text-[#1B5EA6]" />
                  <span>Từ ngày</span>
                </label>
                <input
                  id="camera-start-date"
                  type="date"
                  value={filters.startDate || ''}
                  onChange={(e) => handleDateRangeChange('start', e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B5EA6] focus:bg-white transition-all cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="camera-end-date"
                    className="text-xs font-semibold text-slate-600 flex items-center gap-1"
                  >
                    <Calendar className="w-3.5 h-3.5 text-[#1B5EA6]" />
                    <span>Đến ngày</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onFilterChange({
                        month: 'current',
                        startDate: undefined,
                        endDate: undefined,
                      })
                    }
                    className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 inline-flex items-center gap-0.5 cursor-pointer"
                    title="Quay lại tháng hiện tại"
                  >
                    <X className="w-3 h-3" />
                    <span>Đóng</span>
                  </button>
                </div>
                <input
                  id="camera-end-date"
                  type="date"
                  value={filters.endDate || ''}
                  onChange={(e) => handleDateRangeChange('end', e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B5EA6] focus:bg-white transition-all cursor-pointer"
                />
              </div>
            </>
          )}

          <CustomSelect
            label="Cơ sở kiểm tra"
            icon={<Building2 className="w-3.5 h-3.5 text-teal-600" />}
            value={filters.facility}
            onChange={(val) => onFilterChange({ facility: val })}
            options={[
              { value: 'all', label: `Tất cả cơ sở (${facilitiesList.length})` },
              ...facilitiesList.map((f) => ({ value: f, label: f })),
            ]}
          />

          <div>
            <label
              htmlFor="camera-teacher-search"
              className="block text-xs font-semibold text-slate-600 mb-1 flex items-center gap-1"
            >
              <Search className="w-3.5 h-3.5 text-slate-500" />
              <span>Giáo viên</span>
            </label>
            <div className="relative">
              <input
                id="camera-teacher-search"
                type="text"
                list="camera-teachers-datalist"
                value={filters.searchTeacher}
                onChange={(e) => onFilterChange({ searchTeacher: e.target.value })}
                placeholder={`Tìm giáo viên (${teachersList.length})...`}
                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 pr-7 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B5EA6] focus:bg-white transition-all"
              />
              {filters.searchTeacher && (
                <button
                  type="button"
                  onClick={() => onFilterChange({ searchTeacher: '' })}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-600 cursor-pointer"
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
          </div>

          <CustomSelect
            label="Người giám sát"
            icon={<UserCheck className="w-3.5 h-3.5 text-[#1B5EA6]" />}
            value={filters.evaluator}
            onChange={(val) => onFilterChange({ evaluator: val })}
            options={[
              { value: 'all', label: `Tất cả giám sát (${evaluatorsList.length})` },
              ...evaluatorsList.map((ev) => ({ value: ev, label: ev })),
            ]}
          />

          <CustomSelect
            label="Bậc giáo viên"
            icon={<Award className="w-3.5 h-3.5 text-amber-600" />}
            value={filters.teacherRank}
            onChange={(val) => onFilterChange({ teacherRank: val })}
            options={[
              { value: 'all', label: `Tất cả bậc GV (${ranksList.length})` },
              ...ranksList.map((rk) => ({ value: rk, label: rk })),
            ]}
          />
        </div>
      </div>

      {/* Unified Summary Dashboard Container (Matched to FacilityQualityModule SummaryDashboard) */}
      <section className="bg-white text-slate-800 rounded-2xl p-5 sm:p-6 mb-8 shadow-xs border border-slate-200/90 print:p-0 print:m-0 print:border-none print:shadow-none print:bg-transparent">
        {/* Top Section Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200/90 print:pb-2 print:mb-2">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#1B5EA6]" />
              <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#1A3A5C] font-display uppercase">
                TỔNG HỢP GIÁM SÁT GIẢNG DẠY QUA CAMERA ({currentDateLabel})
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1 print:text-[10px]">
              Bảng thống kê chất lượng ca dạy, cảnh báo vi phạm cá nhân &amp; cơ sở và tiến độ xử lý theo bộ lọc được chọn
            </p>
          </div>

          {onOpenAuditLog && (
            <div className="flex items-center gap-3 flex-wrap print:hidden">
              <button
                type="button"
                onClick={onOpenAuditLog}
                className="flex items-center gap-1.5 bg-[#1B5EA6]/10 hover:bg-[#1B5EA6]/20 text-[#1B5EA6] border border-[#1B5EA6]/30 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all shadow-2xs whitespace-nowrap shrink-0 cursor-pointer"
                title="Mở toàn bộ nhật ký đánh giá chi tiết"
              >
                <Eye className="w-4 h-4 text-[#1B5EA6]" />
                <span>Xem Tất Cả Nhật Ký</span>
              </button>
            </div>
          )}
        </div>

        {/* PHẦN 1: CÁC CHỈ SỐ TỔNG QUÁT */}
        <div className="mt-5">
          <CameraPart1Overview
            summary={summary}
            rawData={rawData}
            filteredData={filteredData}
            filters={filters}
            currentDateLabel={currentDateLabel}
            currentMonthKey={currentMonthKey}
            onFilterChange={onFilterChange}
          />
        </div>

        {/* PHẦN 2: CẢNH BÁO VI PHẠM (2 LỰA CHỌN: CÁ NHÂN / CƠ SỞ) */}
        <div className="mt-8">
          <CameraPart2Alerts
            filteredData={filteredData}
            filters={filters}
            resolutions={resolutions}
            currentDateLabel={currentDateLabel}
            currentMonthKey={currentMonthKey}
            onSelectTeacherModal={onSelectTeacherModal}
            onFilterChange={onFilterChange}
          />
        </div>

        {/* PHẦN 3: XỬ LÝ VI PHẠM, TỔNG HỢP CHỈ SỐ & TÁI PHẠM */}
        <div className="mt-8">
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
        </div>
      </section>

      {/* Print Footer */}
      <PrintReportFooter />
    </div>
  );
};
