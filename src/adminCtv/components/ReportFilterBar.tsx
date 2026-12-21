import {
  Building2,
  Calendar,
  ChevronDown,
  Download,
  Filter,
  Loader2,
  RotateCcw,
} from 'lucide-react';

export type TimeFilterMode = 'month' | 'all' | 'custom';

interface ReportFilterBarProps {
  months: string[];
  campuses: string[];
  timeMode: TimeFilterMode;
  selectedMonth: string;
  startDate: string;
  endDate: string;
  selectedCampus: string;
  filteredCount: number;
  defaultMonth: string;
  onTimeModeChange: (mode: TimeFilterMode) => void;
  onMonthChange: (month: string) => void;
  onStartDateChange: (date: string) => void;
  onEndDateChange: (date: string) => void;
  onCampusChange: (campus: string) => void;
  onReset: () => void;
  onDownloadPdf: () => void;
  isExportingPdf: boolean;
  canExportPdf: boolean;
}

export function ReportFilterBar({
  months,
  campuses,
  timeMode,
  selectedMonth,
  startDate,
  endDate,
  selectedCampus,
  filteredCount,
  defaultMonth,
  onTimeModeChange,
  onMonthChange,
  onStartDateChange,
  onEndDateChange,
  onCampusChange,
  onReset,
  onDownloadPdf,
  isExportingPdf,
  canExportPdf,
}: ReportFilterBarProps) {
  const selectValue =
    timeMode === 'all' ? 'ALL' : timeMode === 'custom' ? 'CUSTOM' : selectedMonth;

  const isModified =
    timeMode !== 'month' ||
    selectedMonth !== defaultMonth ||
    selectedCampus !== 'ALL';

  const handleTimeSelectChange = (value: string) => {
    if (value === 'ALL') {
      onTimeModeChange('all');
    } else if (value === 'CUSTOM') {
      onTimeModeChange('custom');
    } else {
      onTimeModeChange('month');
      onMonthChange(value);
    }
  };

  return (
    <section
      aria-label="Bộ lọc báo cáo"
      className="rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
    >
      {/* Header row matching reference */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div className="flex items-center gap-3">
          <Filter className="h-4.5 w-4.5 shrink-0 text-emerald-600" aria-hidden="true" />
          <h2 className="text-base font-bold tracking-wide text-slate-900 uppercase">
            BỘ LỌC BÁO CÁO
          </h2>
          <span className="text-sm font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
            · {filteredCount.toLocaleString('vi-VN')} kết quả
          </span>
        </div>

        {isModified && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Đặt lại mặc định</span>
          </button>
        )}
      </div>

      <div className="border-t border-slate-100 px-6 py-5">
        <div className="flex flex-wrap items-end gap-5">
          {/* Time Filter (Tháng / Khoảng thời gian) */}
          <div className="w-full sm:w-68">
            <label
              htmlFor="filter-month"
              className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-700"
            >
              <Calendar className="h-4 w-4 text-blue-600" aria-hidden="true" />
              <span>Tháng</span>
            </label>
            <div className="relative">
              <select
                id="filter-month"
                value={selectValue}
                onChange={(e) => handleTimeSelectChange(e.target.value)}
                className="w-full appearance-none rounded-lg border border-slate-300 bg-white py-2.5 pr-9 pl-3.5 text-base font-medium text-slate-900 transition-colors hover:border-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15 cursor-pointer"
              >
                {months.map((month) => (
                  <option key={month} value={month}>
                    Tháng {month}
                  </option>
                ))}
                <option value="ALL">Tất cả các tháng</option>
                <option value="CUSTOM">Khoảng ngày tùy chỉnh</option>
              </select>
              <ChevronDown
                className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
            </div>
          </div>

          {/* Custom Date Range Inputs when CUSTOM is selected */}
          {timeMode === 'custom' && (
            <>
              <div className="w-full sm:w-48">
                <label
                  htmlFor="filter-start-date"
                  className="mb-2 block text-sm font-semibold text-slate-700"
                >
                  Từ ngày
                </label>
                <input
                  id="filter-start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => onStartDateChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-medium text-slate-900 tabular-nums transition-colors hover:border-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                />
              </div>
              <div className="w-full sm:w-48">
                <label
                  htmlFor="filter-end-date"
                  className="mb-2 block text-sm font-semibold text-slate-700"
                >
                  Đến ngày
                </label>
                <input
                  id="filter-end-date"
                  type="date"
                  value={endDate}
                  onChange={(e) => onEndDateChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-medium text-slate-900 tabular-nums transition-colors hover:border-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                />
              </div>
            </>
          )}

          {/* Campus Filter (Cơ sở kiểm tra) */}
          <div className="w-full sm:w-80">
            <label
              htmlFor="filter-campus"
              className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-700"
            >
              <Building2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              <span>Cơ sở kiểm tra</span>
            </label>
            <div className="relative">
              <select
                id="filter-campus"
                value={selectedCampus}
                onChange={(e) => onCampusChange(e.target.value)}
                className="w-full appearance-none rounded-lg border border-slate-300 bg-white py-2.5 pr-9 pl-3.5 text-base font-medium text-slate-900 transition-colors hover:border-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15 cursor-pointer"
              >
                <option value="ALL">Tất cả cơ sở</option>
                {campuses.map((campus) => (
                  <option key={campus} value={campus}>
                    {campus}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
            </div>
          </div>

          {/* Export Full Report PDF Button */}
          <div className="w-full sm:w-auto lg:ml-auto">
            <button
              type="button"
              onClick={onDownloadPdf}
              disabled={!canExportPdf || isExportingPdf}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#165193] px-4 py-2.5 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-[#124278] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isExportingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isExportingPdf ? 'Đang tạo PDF...' : 'Tải báo cáo (PDF)'}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
