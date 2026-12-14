import React from 'react';
import { FilterOptions } from '../types/camera';
import { AVAILABLE_MONTHS, MIN_DATA_DATE } from '../data/cameraDataService';
import { CustomSelect } from '../../components/facility/CustomSelect';
import { Building2, Calendar, Filter, RotateCcw, X } from 'lucide-react';

interface FiltersBarProps {
  filters: FilterOptions;
  availableSites: string[];
  availableOwners?: string[];
  availableStatuses?: string[];
  totalCamerasCount?: number;
  onChange: (updated: Partial<FilterOptions>) => void;
  onCurrentMonth?: () => void;
  onReset?: () => void;
}

export const FiltersBar: React.FC<FiltersBarProps> = ({
  filters,
  availableSites,
  totalCamerasCount,
  onChange,
  onReset,
}) => {
  const defaultMonth = AVAILABLE_MONTHS[0];

  const handleMonthChange = (val: string) => {
    if (val === 'custom') {
      onChange({ periodMonth: 'custom' });
      return;
    }
    const found = AVAILABLE_MONTHS.find((m) => m.value === val);
    if (found) {
      onChange({
        periodMonth: val,
        dateFrom: found.from,
        dateTo: found.to,
      });
    }
  };

  const handleDateChange = (type: 'from' | 'to', value: string) => {
    let nextFrom = type === 'from' ? value : filters.dateFrom;
    let nextTo = type === 'to' ? value : filters.dateTo;

    if (nextFrom && nextTo && nextFrom > nextTo) {
      if (type === 'from') nextTo = nextFrom;
      else nextFrom = nextTo;
    }

    onChange({
      periodMonth: 'custom',
      dateFrom: nextFrom,
      dateTo: nextTo,
    });
  };

  const isCustomDateMode = filters.periodMonth === 'custom';
  const isFiltered =
    isCustomDateMode ||
    filters.periodMonth !== defaultMonth.value ||
    filters.site !== 'all' ||
    filters.status !== 'all' ||
    filters.owner !== 'all' ||
    Boolean(filters.searchQuery);

  return (
    <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 sm:p-5 mb-6 print:hidden">
      <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Filter className="w-4 h-4 text-[#1B5EA6]" />
          <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
            Bộ Lọc Báo Cáo
          </h2>
          {typeof totalCamerasCount === 'number' && (
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {totalCamerasCount.toLocaleString('vi-VN')} camera được ghi nhận
            </span>
          )}
        </div>

        {isFiltered && onReset && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            <span>Đặt lại</span>
          </button>
        )}
      </div>

      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          isCustomDateMode ? 'lg:grid-cols-4' : 'lg:grid-cols-2'
        } gap-3.5 mt-4 items-end`}
      >
        <CustomSelect
          label="Tháng / Thời gian"
          icon={<Calendar className="w-3.5 h-3.5 text-[#1B5EA6]" />}
          value={filters.periodMonth}
          onChange={handleMonthChange}
          options={[
            ...AVAILABLE_MONTHS.map((m) => ({ value: m.value, label: m.label })),
            { value: 'custom', label: 'Từ ngày – Đến ngày (Tùy chọn)' },
          ]}
        />

        {isCustomDateMode && (
          <>
            <div>
              <label
                htmlFor="cam-status-from-date"
                className="block text-xs font-semibold text-slate-600 mb-1 flex items-center gap-1"
              >
                <Calendar className="w-3.5 h-3.5 text-[#1B5EA6]" />
                <span>Từ ngày</span>
              </label>
              <input
                id="cam-status-from-date"
                type="date"
                value={filters.dateFrom}
                min={MIN_DATA_DATE}
                max="2030-12-31"
                onChange={(e) => handleDateChange('from', e.target.value)}
                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B5EA6] focus:bg-white transition-all cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="cam-status-to-date"
                  className="text-xs font-semibold text-slate-600 flex items-center gap-1"
                >
                  <Calendar className="w-3.5 h-3.5 text-[#1B5EA6]" />
                  <span>Đến ngày</span>
                </label>
                <button
                  type="button"
                  onClick={() => handleMonthChange(defaultMonth.value)}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 inline-flex items-center gap-0.5 cursor-pointer"
                  title="Quay lại tháng mặc định"
                >
                  <X className="w-3 h-3" />
                  <span>Đóng</span>
                </button>
              </div>
              <input
                id="cam-status-to-date"
                type="date"
                value={filters.dateTo}
                min={MIN_DATA_DATE}
                max="2030-12-31"
                onChange={(e) => handleDateChange('to', e.target.value)}
                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B5EA6] focus:bg-white transition-all cursor-pointer"
              />
            </div>
          </>
        )}

        <CustomSelect
          label="Cơ sở kiểm tra"
          icon={<Building2 className="w-3.5 h-3.5 text-teal-600" />}
          value={filters.site}
          onChange={(val) => onChange({ site: val })}
          options={[
            { value: 'all', label: `Tất cả cơ sở (${availableSites.length})` },
            ...availableSites.map((s) => ({ value: s, label: s })),
          ]}
        />
      </div>
    </section>
  );
};
