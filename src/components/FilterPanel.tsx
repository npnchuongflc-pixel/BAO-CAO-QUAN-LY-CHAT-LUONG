import React from 'react';
import { FilterState } from '../types';
import { Filter, RotateCcw } from 'lucide-react';

export interface MonthOption {
  value: string; // 'YYYY-MM'
  label: string; // 'Tháng MM/YYYY'
  start: string; // 'YYYY-MM-01'
  end: string; // 'YYYY-MM-DD'
}

interface FilterPanelProps {
  filters: FilterState;
  onFilterChange: (updates: Partial<FilterState>) => void;
  onSelectMonth: (monthKey: string) => void;
  onPresetMonth?: (preset: 'current' | 'previous' | 'all') => void;
  onReset: () => void;
  monthOptions: MonthOption[];
  selectedMonthKey: string;
  facilities: string[];
  subjects: string[];
  courses: string[];
}

export const FilterPanel: React.FC<FilterPanelProps> = ({
  filters,
  onFilterChange,
  onSelectMonth,
  onReset,
  monthOptions,
  selectedMonthKey,
  facilities,
  subjects,
  courses
}) => {

  // Ưu tiên hiển thị Giữa khóa / Cuối khóa chuẩn xác
  const surveyTypeOptions = React.useMemo(() => {
    const base = ['Giữa khóa', 'Cuối khóa'];
    const extras = courses.filter((c) => c && !base.includes(c));
    const availableBase = base.filter((b) => courses.length === 0 || courses.includes(b));
    return [...availableBase, ...extras];
  }, [courses]);

  const [forceCustomMode, setForceCustomMode] = React.useState(false);

  const isCustomDateMode = forceCustomMode || selectedMonthKey === 'custom';

  const startValue = filters.start === 'all' ? '' : filters.start;
  const endValue = filters.end === 'all' ? '' : filters.end;

  const handleDateChange = (type: 'start' | 'end', value: string) => {
    if (!value) {
      setForceCustomMode(false);
      onSelectMonth('all');
      return;
    }
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    let nextStart = type === 'start' ? value : startValue || `${value.slice(0, 7)}-01`;
    let nextEnd = type === 'end' ? value : endValue || (value <= todayIso ? todayIso : value);

    if (nextStart > nextEnd) {
      if (type === 'start') nextEnd = nextStart;
      else nextStart = nextEnd;
    }

    setForceCustomMode(true);
    onFilterChange({ start: nextStart, end: nextEnd });
  };

  return (
    <section
      className="mx-[var(--page-gutter)] mb-5 rounded-2xl border border-[#DCE6ED] bg-white overflow-hidden"
      aria-label="Bộ lọc báo cáo Zalo OA"
    >
      <div className="h-[3px] w-full bg-[#1B5EA6]" />

      <div className="px-4 py-3.5 sm:px-5 border-b border-[#E7EEF3] bg-[#F8FBFD] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#1B5EA6] text-white flex items-center justify-center shrink-0">
            <Filter className="w-4 h-4" />
          </div>
          <div>
            <span className="block text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#1B5EA6]">
              PHẠM VI BÁO CÁO ĐỒNG BỘ
            </span>
            <strong className="text-[15px] font-extrabold text-[#1A3A5C] tracking-tight">
              Bộ lọc dữ liệu Zalo OA
            </strong>
          </div>
        </div>
      </div>

      <div
        className={`p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${
          isCustomDateMode ? 'xl:grid-cols-7' : 'xl:grid-cols-5'
        } gap-3 items-end`}
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#647D90]">
            Tháng / Thời gian
          </span>
          <select
            value={isCustomDateMode ? 'custom' : selectedMonthKey}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'custom') {
                setForceCustomMode(true);
                if (filters.start === 'all' || filters.end === 'all') {
                  const fallback = monthOptions[0];
                  if (fallback) {
                    onFilterChange({ start: fallback.start, end: fallback.end });
                  } else {
                    const now = new Date();
                    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
                    const today = `${ym}-${String(now.getDate()).padStart(2, '0')}`;
                    onFilterChange({ start: `${ym}-01`, end: today });
                  }
                }
                return;
              }
              setForceCustomMode(false);
              onSelectMonth(val);
            }}
            className="h-10 px-3 rounded-lg border border-[#DCE6ED] bg-white text-sm font-semibold text-[#1A3A5C] tabular-nums focus:outline-none focus:border-[#3EA8E0]"
          >
            <option value="all">Toàn bộ thời gian</option>
            {monthOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
            <option value="custom">Từ ngày – Đến ngày (Tùy chọn)</option>
          </select>
        </label>

        {isCustomDateMode && (
          <>
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#647D90]">
                Từ ngày
              </span>
              <input
                type="date"
                value={startValue}
                onChange={(e) => handleDateChange('start', e.target.value)}
                aria-label="Từ ngày bắt đầu"
                className="h-10 px-3 rounded-lg border border-[#DCE6ED] bg-white text-sm font-semibold text-[#1A3A5C] tabular-nums focus:outline-none focus:border-[#3EA8E0] cursor-pointer"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#647D90]">
                Đến ngày
              </span>
              <input
                type="date"
                value={endValue}
                onChange={(e) => handleDateChange('end', e.target.value)}
                aria-label="Đến ngày kết thúc"
                className="h-10 px-3 rounded-lg border border-[#DCE6ED] bg-white text-sm font-semibold text-[#1A3A5C] tabular-nums focus:outline-none focus:border-[#3EA8E0] cursor-pointer"
              />
            </label>
          </>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#647D90]">
            Cơ sở
          </span>
          <select
            value={filters.facility}
            onChange={(e) => onFilterChange({ facility: e.target.value })}
            className="h-10 px-3 rounded-lg border border-[#DCE6ED] bg-white text-sm font-semibold text-[#1A3A5C] focus:outline-none focus:border-[#3EA8E0]"
          >
            <option value="Tất cả">Tất cả cơ sở</option>
            {facilities.map((fac) => (
              <option key={fac} value={fac}>
                {fac}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#647D90]">
            Môn học
          </span>
          <select
            value={filters.subject}
            onChange={(e) => onFilterChange({ subject: e.target.value })}
            className="h-10 px-3 rounded-lg border border-[#DCE6ED] bg-white text-sm font-semibold text-[#1A3A5C] focus:outline-none focus:border-[#3EA8E0]"
          >
            <option value="Tất cả">Tất cả môn học</option>
            {subjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#647D90]">
            Loại khảo sát
          </span>
          <select
            value={filters.course}
            onChange={(e) => onFilterChange({ course: e.target.value })}
            className="h-10 px-3 rounded-lg border border-[#DCE6ED] bg-white text-sm font-semibold text-[#1A3A5C] focus:outline-none focus:border-[#3EA8E0]"
          >
            <option value="Tất cả">Giữa khóa &amp; Cuối khóa</option>
            {surveyTypeOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={() => {
            setForceCustomMode(false);
            onReset();
          }}
          className="h-10 px-4 rounded-lg bg-[#1A3A5C] hover:bg-[#1B5EA6] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          title="Đặt lại về mặc định tháng hiện tại"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Mặc định tháng</span>
        </button>
      </div>
    </section>
  );
};
