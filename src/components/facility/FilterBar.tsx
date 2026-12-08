import React from 'react';
import { FilterState, ReportMode } from './facilityTypes';
import { CustomSelect } from './CustomSelect';
import {
  Calendar,
  Building2,
  Filter,
  RotateCcw,
  X,
} from 'lucide-react';

interface FilterBarProps {
  mode: ReportMode;
  filters: FilterState;
  onFilterChange: (newFilters: FilterState) => void;
  availableMonths: string[];
  availableFacilities: string[];
  availableAreas: string[];
  onExportCSV?: () => void;
  totalFilteredCount: number;
  onOpenRepairReport?: () => void;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  filters,
  onFilterChange,
  availableMonths,
  availableFacilities,
  totalFilteredCount,
}) => {
  const hasCustomDateRange = Boolean(filters.tuNgay || filters.denNgay);
  const isCustomDateMode = filters.thang === 'custom' || hasCustomDateRange;
  const currentMonthLabel = (() => {
    const now = new Date();
    return `Tháng ${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  })();

  const handleMonthChange = (thang: string) => {
    if (thang === 'custom') {
      const parsed = filters.thang.match(/(\d{1,2})\/(\d{4})/);
      const now = new Date();
      const mmNum = parsed ? Number(parsed[1]) : now.getMonth() + 1;
      const yyyyNum = parsed ? Number(parsed[2]) : now.getFullYear();
      const mmStr = String(mmNum).padStart(2, '0');
      const yyyyStr = String(yyyyNum);
      const isCurrentTargetMonth =
        yyyyNum === now.getFullYear() && mmNum === now.getMonth() + 1;
      const lastDay = new Date(yyyyNum, mmNum, 0).getDate();
      const defaultFrom = `${yyyyStr}-${mmStr}-01`;
      const defaultTo = isCurrentTargetMonth
        ? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
        : `${yyyyStr}-${mmStr}-${String(lastDay).padStart(2, '0')}`;

      onFilterChange({
        ...filters,
        thang: 'custom',
        tuNgay: filters.tuNgay || defaultFrom,
        denNgay: filters.denNgay || defaultTo,
        khuVuc: 'all',
        trangThai: 'all',
        searchQuery: '',
      });
      return;
    }

    onFilterChange({
      ...filters,
      thang,
      tuNgay: '',
      denNgay: '',
      khuVuc: 'all',
      trangThai: 'all',
      searchQuery: '',
    });
  };

  const handleFacilityChange = (coSo: string) => {
    onFilterChange({
      ...filters,
      coSo,
      khuVuc: 'all',
      trangThai: 'all',
      searchQuery: '',
    });
  };

  const handleDateChange = (type: 'from' | 'to', value: string) => {
    let nextFrom = type === 'from' ? value : filters.tuNgay || '';
    let nextTo = type === 'to' ? value : filters.denNgay || '';
    if (nextFrom && nextTo && nextFrom > nextTo) {
      if (type === 'from') nextTo = nextFrom;
      else nextFrom = nextTo;
    }
    onFilterChange({
      ...filters,
      thang: 'custom',
      tuNgay: nextFrom,
      denNgay: nextTo,
    });
  };

  const handleReset = () => {
    onFilterChange({
      thang: currentMonthLabel,
      tuNgay: '',
      denNgay: '',
      coSo: 'all',
      khuVuc: 'all',
      trangThai: 'all',
      searchQuery: '',
    });
  };

  const isFiltered =
    isCustomDateMode ||
    filters.thang !== currentMonthLabel ||
    filters.coSo !== 'all';

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 sm:p-5 mb-6 print:hidden">
      <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-emerald-600" />
          <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
            Bộ Lọc Báo Cáo
          </h2>
          <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full font-medium">
            {totalFilteredCount} kết quả
          </span>
        </div>

        {isFiltered && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            <span>Đặt lại</span>
          </button>
        )}
      </div>

      {/* Filter Controls Grid: Tháng / Thời gian (+ Từ ngày / Đến ngày khi chọn tùy chọn) & Cơ sở kiểm tra */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          isCustomDateMode ? 'lg:grid-cols-4' : 'lg:grid-cols-2'
        } gap-3.5 mt-4 items-end`}
      >
        <CustomSelect
          label="Tháng / Thời gian"
          icon={<Calendar className="w-3.5 h-3.5 text-blue-600" />}
          value={isCustomDateMode ? 'custom' : filters.thang}
          onChange={handleMonthChange}
          options={[
            { value: 'all', label: 'Tất cả các tháng' },
            ...availableMonths.map((m) => ({ value: m, label: m })),
            { value: 'custom', label: 'Từ ngày – Đến ngày (Tùy chọn)' },
          ]}
        />

        {isCustomDateMode && (
          <>
            <div>
              <label htmlFor="facility-start-date" className="block text-xs font-semibold text-slate-600 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-blue-600" />
                <span>Từ ngày</span>
              </label>
              <input
                id="facility-start-date"
                type="date"
                value={filters.tuNgay || ''}
                onChange={(e) => handleDateChange('from', e.target.value)}
                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="facility-end-date" className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-blue-600" />
                  <span>Đến ngày</span>
                </label>
                <button
                  type="button"
                  onClick={() => handleMonthChange(currentMonthLabel)}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 inline-flex items-center gap-0.5 cursor-pointer"
                  title="Quay lại tháng hiện tại"
                >
                  <X className="w-3 h-3" />
                  <span>Đóng</span>
                </button>
              </div>
              <input
                id="facility-end-date"
                type="date"
                value={filters.denNgay || ''}
                onChange={(e) => handleDateChange('to', e.target.value)}
                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all cursor-pointer"
              />
            </div>
          </>
        )}

        <CustomSelect
          label="Cơ sở kiểm tra"
          icon={<Building2 className="w-3.5 h-3.5 text-teal-600" />}
          value={filters.coSo}
          onChange={handleFacilityChange}
          options={[
            { value: 'all', label: 'Tất cả cơ sở' },
            ...availableFacilities.map((f) => ({ value: f, label: f })),
          ]}
        />
      </div>
    </div>
  );
};
