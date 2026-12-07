import React, { useMemo, useState } from 'react';
import {
  Building2,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  ListChecks,
  Repeat,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  TeachingAuditItem,
  TeachingFilterState,
  TeachingViolationHandlingStatus,
  TeachingViolationResolutionRecord,
} from '../../types';
import {
  TEACHING_HANDLING_METHODS,
  computePart3CameraAnalytics,
  formatVietnamTimestamp,
} from '../../services/teachingResolutionService';
import { getWeekOfMonthFromDate } from '../../services/teachingSheetService';

interface CameraPart3ResolutionProps {
  filteredData: TeachingAuditItem[];
  filters: TeachingFilterState;
  resolutions: Map<string, TeachingViolationResolutionRecord>;
  currentDateLabel: string;
  onSaveResolution: (record: TeachingViolationResolutionRecord) => Promise<void>;
  onSelectTeacherModal: (teacherName: string) => void;
  onOpenAuditDetail: (item: TeachingAuditItem) => void;
  onOpenEvidence: (url: string, title: string) => void;
}

type Part3DimensionTab = 'handling' | 'teacher-repeat' | 'facility-repeat' | 'week' | 'category';
type StatusFilter = 'all' | 'Chưa xử lý' | 'Đang xử lý' | 'Đã xử lý';
type WeekFilter = 'all' | '1' | '2' | '3' | '4';

export const CameraPart3Resolution: React.FC<CameraPart3ResolutionProps> = ({
  filteredData,
  filters,
  resolutions,
  currentDateLabel,
  onSaveResolution,
  onSelectTeacherModal,
  onOpenAuditDetail,
  onOpenEvidence,
}) => {
  const [activeTab, setActiveTab] = useState<Part3DimensionTab>('handling');
  const [weekFilter, setWeekFilter] = useState<WeekFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [onlySevere, setOnlySevere] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const pageSize = 12;

  const isSingleMonthMode = Boolean(
    !filters.startDate &&
      !filters.endDate &&
      !filters.selectedDate &&
      (!filters.week || filters.week === 'all') &&
      filters.month &&
      filters.month !== 'all'
  );

  const analytics = useMemo(
    () => computePart3CameraAnalytics(filteredData, resolutions),
    [filteredData, resolutions]
  );

  // Scoped violation records for Tab 1 (Danh sách xử lý vi phạm)
  const violationItems = useMemo(() => {
    return filteredData
      .filter((item) => item.result === 'Vi phạm')
      .filter((item) => {
        if (isSingleMonthMode && weekFilter !== 'all') {
          if (String(getWeekOfMonthFromDate(item.date)) !== weekFilter) return false;
        }
        const resRec = resolutions.get(item.recordKey);
        const effStatus = resRec?.status || item.status || 'Chưa xử lý';
        if (statusFilter !== 'all' && effStatus !== statusFilter) return false;
        if (onlySevere && !item.isSevere) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const hit =
            item.teacherName.toLowerCase().includes(q) ||
            item.facility.toLowerCase().includes(q) ||
            item.violationName.toLowerCase().includes(q) ||
            item.violationCategory.toLowerCase().includes(q) ||
            item.cameraOrClass.toLowerCase().includes(q) ||
            item.evaluatorNote.toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const msA = a.date && !isNaN(a.date.getTime()) ? a.date.getTime() : 0;
        const msB = b.date && !isNaN(b.date.getTime()) ? b.date.getTime() : 0;
        return msB - msA;
      });
  }, [filteredData, resolutions, isSingleMonthMode, weekFilter, statusFilter, onlySevere, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(violationItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedViolations = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return violationItems.slice(start, start + pageSize);
  }, [violationItems, safePage]);

  const handleUpdateItem = async (
    item: TeachingAuditItem,
    patch: Partial<{
      status: TeachingViolationHandlingStatus;
      handlingMethod: string;
      note: string;
    }>
  ) => {
    const existing = resolutions.get(item.recordKey);
    const nextStatus: TeachingViolationHandlingStatus =
      patch.status ||
      (existing?.status as TeachingViolationHandlingStatus) ||
      (item.status === 'Đã xử lý'
        ? 'Đã xử lý'
        : item.status === 'Đang xử lý'
          ? 'Đang xử lý'
          : 'Chưa xử lý');
    const nextMethod = patch.handlingMethod ?? existing?.handlingMethod ?? item.emailSent ?? '';
    const nextNote = patch.note ?? draftNotes[item.recordKey] ?? existing?.note ?? '';
    const resolvedAt =
      nextStatus === 'Đã xử lý'
        ? existing?.resolvedAt || formatVietnamTimestamp(new Date())
        : nextStatus === 'Đang xử lý'
          ? existing?.resolvedAt || ''
          : '';

    setSavingKey(item.recordKey);
    try {
      await onSaveResolution({
        recordKey: item.recordKey,
        dateStr: item.dateStr,
        month: item.month,
        facility: item.facility,
        teacherName: item.teacherName,
        subject: item.subject,
        violationName: item.violationName,
        violationCategory: item.violationCategory,
        isSevere: item.isSevere,
        status: nextStatus,
        handlingMethod: nextMethod,
        note: nextNote,
        resolvedAt,
        resolvedBy: existing?.resolvedBy || 'QLCL',
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setSavingKey(null);
    }
  };

  const handleExportHandlingCsv = () => {
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'Ngày',
      'Tuần',
      'Cơ sở',
      'Tên Camera',
      'Giáo viên',
      'Bậc GV',
      'Môn',
      'Phân loại lỗi',
      'Lỗi vi phạm',
      'Nghiêm trọng',
      'Trạng thái xử lý',
      'Phương án xử lý',
      'Ghi chú xử lý',
      'Thời gian cập nhật',
      'Link ảnh',
    ];
    const rows = violationItems.map((item) => {
      const r = resolutions.get(item.recordKey);
      return [
        item.dateStr,
        `Tuần ${getWeekOfMonthFromDate(item.date)}`,
        item.facility,
        item.cameraOrClass,
        item.teacherName,
        item.teacherRank,
        item.subject,
        item.violationCategory,
        item.violationName,
        item.isSevere ? 'Có' : 'Không',
        r?.status || item.status || 'Chưa xử lý',
        r?.handlingMethod || '',
        r?.note || '',
        r?.resolvedAt || '',
        item.evidenceImage,
      ]
        .map(escape)
        .join(',');
    });
    const csv = '\uFEFF' + [headers.map(escape).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Xu_Ly_Vi_Pham_Va_Tai_Pham_Camera.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const fmt = (n: number) => n.toLocaleString('vi-VN');

  return (
    <section aria-label="Phần 3 - Xử lý vi phạm, tổng hợp và tái phạm" className="pt-6 border-t border-slate-200 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider bg-[#1A3A5C] text-white">
              Phần 3
            </span>
            <h3 className="text-sm sm:text-base font-bold uppercase tracking-wide text-[#1A3A5C]">
              Xử Lý Vi Phạm, Tổng Hợp Chỉ Số &amp; Tái Phạm
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Tổng hợp tiến độ xử lý vi phạm, thời gian hoàn tất, phương án xử lý và phân tích tỷ lệ tái phạm của giáo viên và cơ sở ({currentDateLabel})
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportHandlingCsv}
          disabled={violationItems.length === 0}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#1B5EA6]" />
          <span>Xuất CSV xử lý vi phạm</span>
        </button>
      </div>

      {/* Row 1: 4 KPI Tổng hợp Xử lý Vi phạm */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* 1. Tổng vi phạm cần xử lý */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              1. Hồ sơ vi phạm cần xử lý
            </span>
            <ListChecks className="w-4 h-4 text-[#1A3A5C] shrink-0" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-extrabold text-[#1A3A5C] font-mono tabular-nums">
              {fmt(analytics.totalViolations)}
            </span>
            <span className="text-xs text-slate-500">lượt vi phạm</span>
          </div>
          <div className="pt-2 border-t border-slate-100 text-[11px] flex items-center justify-between gap-2 font-mono tabular-nums">
            <span className="text-emerald-700 font-semibold">Đã xong: {fmt(analytics.handledCount)}</span>
            <span className="text-amber-700 font-semibold">Đang xử lý: {fmt(analytics.inProgressCount)}</span>
            <span className="text-rose-700 font-semibold">Chờ: {fmt(analytics.pendingCount)}</span>
          </div>
        </div>

        {/* 2. Tỷ lệ hoàn thành xử lý */}
        <div className="bg-sky-50/40 rounded-xl border border-sky-200 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#1B5EA6]">
              2. Tỷ lệ xử lý hoàn tất
            </span>
            <CheckCircle2 className="w-4 h-4 text-[#1B5EA6] shrink-0" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-[#1B5EA6] font-mono tabular-nums">
              {analytics.handledRate.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-600 font-mono tabular-nums">
              ({fmt(analytics.handledCount)}/{fmt(analytics.totalViolations)})
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="w-full h-2 bg-sky-100 rounded-sm overflow-hidden">
              <div
                className="h-full bg-[#1B5EA6] transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, analytics.handledRate))}%` }}
              />
            </div>
            <div className="text-[11px] text-slate-600 font-mono tabular-nums">
              Ca nghiêm trọng: <strong>{analytics.severeHandledCount}/{analytics.severeCount}</strong> đã xử lý
            </div>
          </div>
        </div>

        {/* 3. Thời gian xử lý trung bình */}
        <div className="bg-amber-50/40 rounded-xl border border-amber-200 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
              3. Thời gian xử lý trung bình
            </span>
            <Clock className="w-4 h-4 text-amber-700 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-extrabold text-amber-900 font-mono tabular-nums">
              {analytics.avgProcessingDays !== null ? analytics.avgProcessingDays.toFixed(1) : '--'}
            </span>
            <span className="text-xs font-semibold text-amber-800">ngày / lượt</span>
          </div>
          <div className="pt-2 border-t border-amber-200/60 text-[11px] text-amber-900/90 font-mono tabular-nums">
            {analytics.timedCount > 0
              ? `Tổng ${analytics.totalDiffDays} ngày / ${analytics.timedCount} ca đã có ngày hoàn tất`
              : 'Tự động tính khi chuyển trạng thái sang "Đã xử lý"'}
          </div>
        </div>

        {/* 4. Phân bổ Phương án xử lý */}
        <div className="bg-emerald-50/35 rounded-xl border border-emerald-200 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
              4. Phương án xử lý
            </span>
            <span className="text-[11px] font-mono font-semibold text-emerald-800 tabular-nums">
              {analytics.methodChosenTotal}/{analytics.totalViolations} đã chọn
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {analytics.methodBreakdown.slice(0, 4).map((m) => (
              <div
                key={m.method}
                className="px-2 py-1.5 rounded-lg bg-white border border-emerald-200/80"
              >
                <div className="text-[10.5px] font-semibold text-slate-700 truncate" title={m.method}>
                  {m.method}
                </div>
                <div className="flex items-baseline justify-between font-mono tabular-nums mt-0.5">
                  <span className="text-xs font-extrabold text-slate-900">{m.percent.toFixed(1)}%</span>
                  <span className="text-[10px] text-slate-500">({m.count})</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Row 2: 4 KPI Chỉ số Tái phạm (Recurrence Analytics) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* 1. Tái phạm Giáo viên */}
        <div className="bg-rose-50/45 rounded-xl border border-rose-200 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800">
              1. Tái phạm cá nhân (GV)
            </span>
            <span className="text-[11px] font-mono font-semibold text-rose-700 tabular-nums">
              {analytics.recurrence.repeatTeacherCount}/{analytics.recurrence.totalViolatingTeachers} GV
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-rose-800 font-mono tabular-nums">
              {analytics.recurrence.repeatTeacherRate.toFixed(1)}%
            </span>
            <span className="text-[11px] text-rose-900/80 font-mono tabular-nums">
              ({analytics.recurrence.totalTeacherRepeatEvents} lượt lặp lại)
            </span>
          </div>
          <div className="w-full h-1.5 bg-rose-100 rounded-sm overflow-hidden">
            <div
              className="h-full bg-rose-600"
              style={{ width: `${Math.min(100, Math.max(0, analytics.recurrence.repeatTeacherRate))}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-600">
            Tỷ lệ GV vi phạm từ <strong>2 lượt trở lên</strong> ({analytics.recurrence.sameCategoryRepeatTeachersCount} GV lặp lại cùng loại lỗi)
          </p>
        </div>

        {/* 2. Không tái phạm (GV) */}
        <div className="bg-emerald-50/45 rounded-xl border border-emerald-200 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
              2. Không tái phạm (GV)
            </span>
            <span className="text-[11px] font-mono font-semibold text-emerald-700 tabular-nums">
              {analytics.recurrence.nonRepeatTeacherCount}/{analytics.recurrence.totalViolatingTeachers} GV
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-emerald-800 font-mono tabular-nums">
              {analytics.recurrence.nonRepeatTeacherRate.toFixed(1)}%
            </span>
            <span className="text-[11px] text-emerald-900/80">vi phạm đơn lẻ</span>
          </div>
          <div className="w-full h-1.5 bg-emerald-100 rounded-sm overflow-hidden">
            <div
              className="h-full bg-emerald-600"
              style={{ width: `${Math.min(100, Math.max(0, analytics.recurrence.nonRepeatTeacherRate))}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-600">
            Tỷ lệ GV chỉ ghi nhận <strong>1 lượt vi phạm</strong> và chưa tái phạm trong kỳ
          </p>
        </div>

        {/* 3. Tái phạm Cơ sở */}
        <div className="bg-amber-50/45 rounded-xl border border-amber-200 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
              3. Cơ sở tái phạm
            </span>
            <span className="text-[11px] font-mono font-semibold text-amber-800 tabular-nums">
              {analytics.recurrence.repeatFacilityCount}/{analytics.recurrence.totalViolatingFacilities} CS
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-amber-900 font-mono tabular-nums">
              {analytics.recurrence.repeatFacilityRate.toFixed(1)}%
            </span>
            <span className="text-[11px] text-amber-900/80">lặp lại ≥ 2 tuần / ≥ 2 lượt</span>
          </div>
          <div className="w-full h-1.5 bg-amber-100 rounded-sm overflow-hidden">
            <div
              className="h-full bg-amber-600"
              style={{ width: `${Math.min(100, Math.max(0, analytics.recurrence.repeatFacilityRate))}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-600">
            Cơ sở phát sinh vi phạm lặp lại nhiều tuần hoặc nhiều ca trong kỳ
          </p>
        </div>

        {/* 4. Top lỗi & Thứ hay tái phạm */}
        <div className="bg-slate-50/80 rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#1A3A5C]">
              4. Điểm nóng lặp lại
            </span>
            <Repeat className="w-4 h-4 text-[#1B5EA6] shrink-0" />
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="p-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2">
              <span className="text-slate-600 truncate">
                Lỗi chính:{' '}
                <strong className="text-slate-900">
                  {analytics.recurrence.topRepeatCategory?.category || 'Không có'}
                </strong>
              </span>
              {analytics.recurrence.topRepeatCategory && (
                <span className="font-mono font-bold text-rose-700 shrink-0 tabular-nums">
                  {analytics.recurrence.topRepeatCategory.count} ({analytics.recurrence.topRepeatCategory.percent}%)
                </span>
              )}
            </div>
            <div className="p-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2">
              <span className="text-slate-600">
                Thứ cao điểm:{' '}
                <strong className="text-[#1A3A5C]">
                  {analytics.recurrence.topViolationWeekday?.label || 'Không có'}
                </strong>
              </span>
              {analytics.recurrence.topViolationWeekday && (
                <span className="font-mono font-bold text-[#1B5EA6] shrink-0 tabular-nums">
                  {analytics.recurrence.topViolationWeekday.count} lượt
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Multi-Dimensional Tabs + Interactive Handling Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {/* Dimension Switcher */}
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold uppercase tracking-wider text-[#1A3A5C]">
            Tổng hợp &amp; Xử lý vi phạm theo chiều dữ liệu
          </div>
          <div className="inline-flex flex-wrap p-1 bg-white rounded-lg border border-slate-200 gap-1">
            {[
              { id: 'handling', label: `Danh sách xử lý (${analytics.totalViolations})`, icon: ShieldCheck },
              { id: 'teacher-repeat', label: `Tái phạm GV (${analytics.teacherRecurrenceList.filter((t) => t.isRepeat).length})`, icon: Users },
              { id: 'facility-repeat', label: `Tái phạm Cơ sở (${analytics.facilityRecurrenceList.length})`, icon: Building2 },
              { id: 'week', label: 'Theo Tuần (4)', icon: CalendarRange },
              { id: 'category', label: `Theo Nhóm lỗi (${analytics.byCategory.length})`, icon: ListChecks },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id as Part3DimensionTab);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-[#1B5EA6] text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* TAB 1: DANH SÁCH XỬ LÝ VI PHẠM */}
        {activeTab === 'handling' && (
          <div>
            {/* Filters bar */}
            <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {isSingleMonthMode && (
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
                    {(['all', '1', '2', '3', '4'] as WeekFilter[]).map((wk) => (
                      <button
                        key={wk}
                        type="button"
                        onClick={() => {
                          setWeekFilter(wk);
                          setPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                          weekFilter === wk ? 'bg-[#1B5EA6] text-white' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {wk === 'all' ? 'Cả tháng' : `Tuần ${wk}`}
                      </button>
                    ))}
                  </div>
                )}

                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as StatusFilter);
                    setPage(1);
                  }}
                  className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="Chưa xử lý">Chưa xử lý</option>
                  <option value="Đang xử lý">Đang xử lý</option>
                  <option value="Đã xử lý">Đã xử lý</option>
                </select>

                <button
                  type="button"
                  onClick={() => {
                    setOnlySevere((v) => !v);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap cursor-pointer ${
                    onlySevere
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Chỉ ca nghiêm trọng
                </button>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Tìm GV, cơ sở, lỗi, camera..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase font-bold text-slate-600">
                    <th className="py-2.5 px-3 w-28">Ngày / Ca</th>
                    <th className="py-2.5 px-3 min-w-[150px]">Giáo viên &amp; Cơ sở</th>
                    <th className="py-2.5 px-3 min-w-[180px]">Lỗi vi phạm &amp; Ghi chú</th>
                    <th className="py-2.5 px-2.5 text-center w-20">Ảnh</th>
                    <th className="py-2.5 px-2.5 w-32">Trạng thái</th>
                    <th className="py-2.5 px-2.5 w-44">Phương án xử lý</th>
                    <th className="py-2.5 px-2.5 min-w-[160px]">Ghi chú xử lý</th>
                    <th className="py-2.5 px-3 w-32">Cập nhật</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {pagedViolations.map((item) => {
                    const rec = resolutions.get(item.recordKey);
                    const effStatus = (rec?.status || item.status || 'Chưa xử lý') as TeachingViolationHandlingStatus;
                    const effMethod = rec?.handlingMethod || item.emailSent || '';
                    const effNote = draftNotes[item.recordKey] ?? rec?.note ?? '';
                    const effResolvedAt = rec?.resolvedAt || item.resolutionDateStr || '';
                    const isSaving = savingKey === item.recordKey;

                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{item.dateStr}</div>
                          <div className="text-[10.5px] text-slate-500">
                            {item.dayOfWeek} · Tuần {getWeekOfMonthFromDate(item.date)}
                          </div>
                          {item.cameraOrClass && (
                            <div className="text-[10.5px] text-[#1B5EA6] font-medium">
                              Cam: {item.cameraOrClass}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => onSelectTeacherModal(item.teacherName)}
                            className="font-bold text-slate-900 hover:text-[#1B5EA6] text-left cursor-pointer"
                          >
                            {item.teacherName}
                          </button>
                          <div className="text-[11px] text-slate-500">
                            {item.facility} · {item.subject === 'Cờ' ? 'Cờ' : 'Vẽ'} · {item.teacherRank}
                          </div>
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-rose-700 flex items-center gap-1.5">
                            <span>{item.violationName || item.violationCategory || 'Vi phạm tiêu chuẩn'}</span>
                            {item.isSevere && (
                              <span className="px-1.5 py-0.2 bg-rose-600 text-white text-[10px] rounded font-bold">
                                Nghiêm trọng
                              </span>
                            )}
                          </div>
                          {item.violationCategory && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Nhóm: {item.violationCategory}
                            </div>
                          )}
                          {item.evaluatorNote && (
                            <div className="text-[11px] text-slate-600 italic mt-0.5 line-clamp-2" title={item.evaluatorNote}>
                              "{item.evaluatorNote}"
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenAuditDetail(item)}
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B5EA6] hover:underline cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Xem phiếu chấm</span>
                          </button>
                        </td>

                        <td className="py-2.5 px-2.5 text-center">
                          {item.evidenceImage && item.evidenceImage.startsWith('http') ? (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenEvidence(
                                  item.evidenceImage,
                                  `${item.teacherName} - ${item.dateStr}`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[#1B5EA6] text-[11px] font-semibold cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Ảnh</span>
                            </button>
                          ) : (
                            <span className="text-slate-400 text-[11px]">Không có</span>
                          )}
                        </td>

                        <td className="py-2.5 px-2.5">
                          <select
                            disabled={isSaving}
                            value={effStatus}
                            onChange={(e) =>
                              void handleUpdateItem(item, {
                                status: e.target.value as TeachingViolationHandlingStatus,
                              })
                            }
                            className={`w-full rounded-lg border px-2 py-1.5 text-xs font-semibold cursor-pointer ${
                              effStatus === 'Đã xử lý'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                : effStatus === 'Đang xử lý'
                                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                                  : 'bg-rose-50 text-rose-800 border-rose-300'
                            }`}
                          >
                            <option value="Chưa xử lý">Chưa xử lý</option>
                            <option value="Đang xử lý">Đang xử lý</option>
                            <option value="Đã xử lý">Đã xử lý</option>
                          </select>
                        </td>

                        <td className="py-2.5 px-2.5">
                          <select
                            disabled={isSaving}
                            value={effMethod}
                            onChange={(e) =>
                              void handleUpdateItem(item, {
                                handlingMethod: e.target.value,
                              })
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800"
                          >
                            <option value="">-- Chọn phương án --</option>
                            {TEACHING_HANDLING_METHODS.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="py-2.5 px-2.5">
                          <input
                            type="text"
                            value={effNote}
                            onChange={(e) =>
                              setDraftNotes((prev) => ({ ...prev, [item.recordKey]: e.target.value }))
                            }
                            onBlur={() => {
                              if ((draftNotes[item.recordKey] ?? '') !== (rec?.note ?? '')) {
                                void handleUpdateItem(item, { note: effNote });
                              }
                            }}
                            placeholder="Nhập ghi chú xử lý..."
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                          />
                        </td>

                        <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-600">
                          {effResolvedAt ? (
                            <span className="text-emerald-700 font-semibold">{effResolvedAt}</span>
                          ) : (
                            <span className="text-slate-400">Chưa cập nhật</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {pagedViolations.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400">
                        Không có hồ sơ vi phạm nào khớp với bộ lọc hiện tại.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-mono tabular-nums">
                {violationItems.length > 0
                  ? `Hiển thị ${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, violationItems.length)} / ${violationItems.length} hồ sơ`
                  : '0 hồ sơ'}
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
          </div>
        )}

        {/* TAB 2: TÁI PHẠM GIÁO VIÊN */}
        {activeTab === 'teacher-repeat' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase font-bold text-slate-600">
                  <th className="py-2.5 px-3 text-center w-10">#</th>
                  <th className="py-2.5 px-3">Giáo viên</th>
                  <th className="py-2.5 px-3">Cơ sở</th>
                  <th className="py-2.5 px-2.5 text-right">Lượt VP</th>
                  <th className="py-2.5 px-2.5 text-right">Lượt tái phạm</th>
                  <th className="py-2.5 px-2.5 text-center">Tuần VP</th>
                  <th className="py-2.5 px-3">Lỗi lặp lại</th>
                  <th className="py-2.5 px-2.5 text-center">Đã xử lý / Chờ</th>
                  <th className="py-2.5 px-3 text-center">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {analytics.teacherRecurrenceList.map((t, idx) => (
                  <tr key={t.teacherName} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 text-center font-mono text-slate-400">{idx + 1}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-slate-900">{t.teacherName}</div>
                      <div className="text-[11px] text-slate-500">
                        {t.subject === 'Cờ' ? 'Cờ' : 'Vẽ'} · {t.teacherRank}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-[180px] truncate">
                      {t.facilities.join(', ')}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-bold text-rose-700">
                      {t.violationCount} <span className="text-slate-400 font-normal">/ {t.totalAudits}</span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                      {t.reViolationCount > 0 ? (
                        <strong className="text-rose-700">+{t.reViolationCount} lần</strong>
                      ) : (
                        <span className="text-emerald-700">Không tái phạm</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-center font-mono text-slate-700">
                      {t.weeksAffected.map((w) => `T${w}`).join(', ')}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {t.repeatedCategories
                        .slice(0, 2)
                        .map((c) => `${c.category} (${c.count})`)
                        .join(', ')}
                    </td>
                    <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                      <span className="text-emerald-700 font-semibold">{t.handledCount}</span>
                      {' / '}
                      <span className="text-rose-700 font-semibold">{t.pendingCount}</span>
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => onSelectTeacherModal(t.teacherName)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#1B5EA6] bg-sky-50 hover:bg-[#1B5EA6] hover:text-white border border-sky-200 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Lịch sử</span>
                      </button>
                    </td>
                  </tr>
                ))}
                {analytics.teacherRecurrenceList.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      Chưa ghi nhận giáo viên nào vi phạm trong phạm vi lọc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: TÁI PHẠM CƠ SỞ */}
        {activeTab === 'facility-repeat' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase font-bold text-slate-600">
                  <th className="py-2.5 px-3 text-center w-10">#</th>
                  <th className="py-2.5 px-3">Cơ sở</th>
                  <th className="py-2.5 px-2.5 text-right">Lượt VP / Tổng</th>
                  <th className="py-2.5 px-2.5 text-right">Tỷ lệ VP</th>
                  <th className="py-2.5 px-2.5 text-center">Số tuần phát sinh</th>
                  <th className="py-2.5 px-2.5 text-right">GV tái phạm</th>
                  <th className="py-2.5 px-3">Nhóm lỗi chính</th>
                  <th className="py-2.5 px-2.5 text-center">Đã xử lý / Chờ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {analytics.facilityRecurrenceList.map((f, idx) => (
                  <tr key={f.facility} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 text-center font-mono text-slate-400">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-bold text-slate-900">{f.facility}</td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                      <strong className="text-rose-700">{f.violationCount}</strong>
                      <span className="text-slate-400"> / {f.totalAudits}</span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-bold">
                      {f.violationRate}%
                    </td>
                    <td className="py-2.5 px-2.5 text-center font-mono">
                      <span className={f.isRepeat ? 'text-rose-700 font-bold' : 'text-slate-700'}>
                        {f.weeksAffected.map((w) => `Tuần ${w}`).join(', ')}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                      <strong>{f.repeatTeachersCount}</strong> / {f.violatingTeachersCount} GV
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">{f.topCategory}</td>
                    <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                      <span className="text-emerald-700 font-semibold">{f.handledCount}</span>
                      {' / '}
                      <span className="text-rose-700 font-semibold">{f.pendingCount}</span>
                    </td>
                  </tr>
                ))}
                {analytics.facilityRecurrenceList.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Chưa ghi nhận cơ sở nào vi phạm trong phạm vi lọc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4: THEO TUẦN (TUẦN 1 - 4) */}
        {activeTab === 'week' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase font-bold text-slate-600">
                  <th className="py-2.5 px-4">Tuần</th>
                  <th className="py-2.5 px-3">Khoảng ngày</th>
                  <th className="py-2.5 px-3 text-right">Tổng lượt</th>
                  <th className="py-2.5 px-3 text-right">Tổng ca</th>
                  <th className="py-2.5 px-3 text-right">Lượt vi phạm</th>
                  <th className="py-2.5 px-3 text-right">Tỷ lệ VP</th>
                  <th className="py-2.5 px-3 text-right">Nghiêm trọng</th>
                  <th className="py-2.5 px-3 text-right">Đã xử lý</th>
                  <th className="py-2.5 px-3 text-right">Chưa xử lý</th>
                  <th className="py-2.5 px-4 text-right">Tỷ lệ xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800 font-mono tabular-nums">
                {analytics.byWeek.map((w) => (
                  <tr key={w.weekNumber} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-sans font-bold text-slate-900">{w.label}</td>
                    <td className="py-2.5 px-3 font-sans text-slate-600">{w.dayRange}</td>
                    <td className="py-2.5 px-3 text-right">{fmt(w.totalAudits)}</td>
                    <td className="py-2.5 px-3 text-right">{fmt(Math.round(w.totalShifts))}</td>
                    <td className="py-2.5 px-3 text-right font-bold text-rose-700">{fmt(w.violationCount)}</td>
                    <td className="py-2.5 px-3 text-right">{w.violationRate}%</td>
                    <td className="py-2.5 px-3 text-right">{w.severeCount}</td>
                    <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">{w.handledCount}</td>
                    <td className="py-2.5 px-3 text-right text-rose-700 font-semibold">{w.pendingCount + w.inProgressCount}</td>
                    <td className="py-2.5 px-4 text-right font-bold text-[#1B5EA6]">{w.handledRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 5: THEO NHÓM LỖI */}
        {activeTab === 'category' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase font-bold text-slate-600">
                  <th className="py-2.5 px-4">Phân loại lỗi vi phạm</th>
                  <th className="py-2.5 px-3 text-right">Số lượt</th>
                  <th className="py-2.5 px-3 text-right">Tỷ trọng</th>
                  <th className="py-2.5 px-3 text-right">Ca nghiêm trọng</th>
                  <th className="py-2.5 px-3 text-right">GV lặp lại nhóm lỗi</th>
                  <th className="py-2.5 px-3 text-right">Đã xử lý</th>
                  <th className="py-2.5 px-4 text-right">Chờ xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800 font-mono tabular-nums">
                {analytics.byCategory.map((c) => (
                  <tr key={c.category} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-sans font-semibold text-slate-900">{c.category}</td>
                    <td className="py-2.5 px-3 text-right font-bold text-rose-700">{c.count}</td>
                    <td className="py-2.5 px-3 text-right">{c.percent}%</td>
                    <td className="py-2.5 px-3 text-right">{c.severeCount}</td>
                    <td className="py-2.5 px-3 text-right">{c.repeatTeachersCount} GV</td>
                    <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">{c.handledCount}</td>
                    <td className="py-2.5 px-4 text-right text-rose-700 font-semibold">{c.pendingCount}</td>
                  </tr>
                ))}
                {analytics.byCategory.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center font-sans text-slate-400">
                      Không có lỗi vi phạm nào trong phạm vi lọc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
