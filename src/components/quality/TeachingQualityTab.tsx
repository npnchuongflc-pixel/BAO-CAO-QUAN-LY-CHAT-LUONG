import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Camera,
  GraduationCap,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Video,
} from 'lucide-react';
import {
  TeachingAuditItem,
  TeachingFilterState,
  TeachingQualitySummary,
  TeachingViolationResolutionRecord,
} from '../../types';
import {
  applyViolationResolutions,
  computeTeachingQualitySummary,
  fetchTeachingData,
  filterTeachingData,
} from '../../services/teachingSheetService';
import {
  fetchTeachingResolutions,
  saveTeachingResolution,
} from '../../services/teachingResolutionService';
import { CameraReportDashboard } from './CameraReportDashboard';
import { TeachingKpiCards } from './TeachingKpiCards';
import { TeachingCriteriaGrid } from './TeachingCriteriaGrid';
import { TeachingCharts } from './TeachingCharts';
import { TeacherLeaderboard } from './TeacherLeaderboard';
import { TeachingTable } from './TeachingTable';
import { AuditDetailModal } from './AuditDetailModal';
import { EvidenceModal } from './EvidenceModal';
import { getCurrentMonthKey } from '../../utils/dateUtils';

const TeachingAiModal = lazy(() =>
  import('./TeachingAiModal').then((m) => ({ default: m.TeachingAiModal }))
);
const TeacherViolationDetailModal = lazy(() =>
  import('./TeacherViolationDetailModal').then((m) => ({
    default: m.TeacherViolationDetailModal,
  }))
);
const CameraStatusReportModule = lazy(() =>
  import('../../camera/CameraStatusReportModule').then((m) => ({
    default: m.CameraStatusReportModule,
  }))
);
const ClassroomReportModule = lazy(() =>
  import('../../classroom/ClassroomReportModule').then((m) => ({
    default: m.ClassroomReportModule,
  }))
);
const AdminCtvReportModule = lazy(() =>
  import('../../adminCtv/AdminCtvReportModule').then((m) => ({
    default: m.AdminCtvReportModule,
  }))
);

const INITIAL_FILTERS: TeachingFilterState = {
  month: 'current',
  week: 'all',
  selectedDate: undefined,
  subject: 'all',
  facility: 'all',
  teacherRank: 'all',
  result: 'all',
  status: 'all',
  evaluator: 'all',
  searchTeacher: '',
  searchFacility: '',
  onlySevere: false,
  onlyViolations: false,
};

type ReportViewMode =
  | 'looker-camera'
  | 'camera-status'
  | 'classroom-report'
  | 'admin-ctv'
  | 'audit-log'
  | 'standards-6'
  | 'ranking';

interface TeachingQualityTabProps {
  refreshKey?: number;
  onUpdateTotalShifts?: (count: number) => void;
}

export const TeachingQualityTab: React.FC<TeachingQualityTabProps> = ({
  onUpdateTotalShifts,
  refreshKey = 0,
}) => {
  const [rawData, setRawData] = useState<TeachingAuditItem[]>([]);
  const [resolutions, setResolutions] = useState<
    Map<string, TeachingViolationResolutionRecord>
  >(() => new Map());
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<TeachingFilterState>(INITIAL_FILTERS);
  const [viewMode, setViewMode] = useState<ReportViewMode>('looker-camera');
  const [currentMonthKey, setCurrentMonthKey] = useState<string>(() =>
    getCurrentMonthKey()
  );

  // Modals state
  const [selectedAuditItem, setSelectedAuditItem] =
    useState<TeachingAuditItem | null>(null);
  const [selectedTeacherNameForModal, setSelectedTeacherNameForModal] =
    useState<string | null>(null);
  const [evidenceUrl, setEvidenceUrl] = useState<string | null>(null);
  const [evidenceTitle, setEvidenceTitle] = useState<string>('');
  const [isAiModalOpen, setIsAiModalOpen] = useState<boolean>(false);

  // Load Data + Part 3 Violation Resolutions
  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [items, resMap] = await Promise.all([
        fetchTeachingData(),
        fetchTeachingResolutions(),
      ]);
      setRawData(items);
      setResolutions(resMap);

      const totalShifts = items.reduce(
        (sum, item) =>
          sum +
          (typeof item.shiftCount === 'number' &&
          !isNaN(item.shiftCount) &&
          item.shiftCount > 0
            ? item.shiftCount
            : 0),
        0
      );
      try {
        localStorage.setItem('teaching_total_shifts', String(totalShifts));
      } catch {
        // Ignore storage errors
      }
      onUpdateTotalShifts?.(totalShifts);
    } catch (err: any) {
      console.error('Error fetching teaching sheet data:', err);
      setError(
        err.message || 'Không thể kết nối đến Google Sheets Giám sát giảng dạy'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [refreshKey]);

  useEffect(() => {
    const refreshCalendarMonth = () => {
      const nextMonthKey = getCurrentMonthKey();
      setCurrentMonthKey((previousMonthKey) =>
        previousMonthKey === nextMonthKey ? previousMonthKey : nextMonthKey
      );
    };

    const intervalId = window.setInterval(refreshCalendarMonth, 60_000);
    window.addEventListener('focus', refreshCalendarMonth);
    document.addEventListener('visibilitychange', refreshCalendarMonth);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshCalendarMonth);
      document.removeEventListener('visibilitychange', refreshCalendarMonth);
    };
  }, []);

  // Merge raw 25-col rows with persisted Part 3 resolutions
  const mergedData = useMemo(
    () => applyViolationResolutions(rawData, resolutions),
    [rawData, resolutions]
  );

  // Filtered dataset
  const filteredData = useMemo(() => {
    return filterTeachingData(mergedData, filters, currentMonthKey);
  }, [mergedData, filters, currentMonthKey]);

  // Computed summary metrics
  const summary: TeachingQualitySummary = useMemo(() => {
    return computeTeachingQualitySummary(filteredData);
  }, [filteredData]);

  const handleFilterChange = (newFilters: Partial<TeachingFilterState>) => {
    setFilters((prev) => ({ ...prev, ...newFilters }));
  };

  const handleResetFilters = () => {
    setFilters(INITIAL_FILTERS);
  };

  const handleOpenEvidence = (url: string, title: string) => {
    setEvidenceUrl(url);
    setEvidenceTitle(title);
  };

  const handleSelectTeacherModal = (teacherName: string) => {
    setSelectedTeacherNameForModal(teacherName);
  };

  const handleSaveResolution = async (
    record: TeachingViolationResolutionRecord
  ) => {
    // Optimistically update local state so Part 1/2/3 & modals reflect changes immediately
    setResolutions((prev) => {
      const next = new Map(prev);
      next.set(record.recordKey, record);
      return next;
    });
    const saved = await saveTeachingResolution(record);
    setResolutions((prev) => {
      const next = new Map(prev);
      next.set(saved.recordKey, saved);
      return next;
    });
  };

  return (
    <Suspense
      fallback={
        <div className="report-loading" role="status">
          Đang mở báo cáo…
        </div>
      }
    >
      <div className="tab-view-wrapper min-h-screen bg-slate-100 text-slate-800 flex flex-col font-sans">
        {/* Top Module Sub-Navigation Bar (Matched to FacilityQualityModule) */}
        <header className="bg-white border-b border-slate-200/90 sticky top-0 z-30 shadow-2xs print:hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 sm:py-3">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              {/* Left branding */}
              <div className="flex items-center gap-3 shrink-0 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1B5EA6] to-[#0D3866] text-white flex items-center justify-center shadow-xs shrink-0 ring-1 ring-black/5">
                  <Video className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight whitespace-nowrap">
                      Báo cáo giám sát qua camera
                    </h1>
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/80 shrink-0">
                      Live Sync
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate hidden sm:block">
                    Giảng dạy, lịch lớp học, hiện trạng camera &amp; lễ tân/CTV
                  </p>
                </div>
              </div>

              {/* Right: Segmented Sub-Navigation Bar */}
              <div className="flex items-center gap-2 self-stretch xl:self-auto min-w-0">
                <nav
                  aria-label="Phân hệ giám sát camera"
                  className="inline-flex w-full sm:w-auto p-1 bg-slate-100 rounded-xl border border-slate-200/80 shadow-2xs gap-1 overflow-x-auto custom-scrollbar"
                >
                  {/* Tab 1: Giám Sát Giảng Dạy */}
                  <button
                    type="button"
                    onClick={() => setViewMode('looker-camera')}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg text-xs sm:text-[13px] transition-all duration-150 cursor-pointer select-none whitespace-nowrap ${
                      viewMode === 'looker-camera' ||
                      viewMode === 'audit-log' ||
                      viewMode === 'standards-6' ||
                      viewMode === 'ranking'
                        ? 'bg-white text-[#1B5EA6] shadow-xs border border-slate-200/80 font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-medium'
                    }`}
                    title="Xem Báo Cáo Giám Sát Giảng Dạy Qua Camera"
                  >
                    <GraduationCap
                      className={`w-4 h-4 shrink-0 ${
                        viewMode === 'looker-camera' ||
                        viewMode === 'audit-log' ||
                        viewMode === 'standards-6' ||
                        viewMode === 'ranking'
                          ? 'text-[#1B5EA6]'
                          : 'text-slate-400'
                      }`}
                    />
                    <span>Giám Sát Giảng Dạy</span>
                    <span
                      className={`text-[10.5px] font-mono font-semibold tabular-nums px-1.5 py-0.5 rounded-md ${
                        viewMode === 'looker-camera' ||
                        viewMode === 'audit-log' ||
                        viewMode === 'standards-6' ||
                        viewMode === 'ranking'
                          ? 'bg-sky-50 text-[#1B5EA6] border border-sky-100'
                          : 'bg-slate-200/70 text-slate-600'
                      }`}
                    >
                      {mergedData.length.toLocaleString('vi-VN')}
                    </span>
                  </button>

                  {/* Tab 2: Giám sát Lễ tân &CTV */}
                  <button
                    type="button"
                    onClick={() => setViewMode('admin-ctv')}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg text-xs sm:text-[13px] transition-all duration-150 cursor-pointer select-none whitespace-nowrap ${
                      viewMode === 'admin-ctv'
                        ? 'bg-white text-amber-700 shadow-xs border border-slate-200/80 font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-medium'
                    }`}
                    title="Xem Giám sát Lễ tân &CTV (Báo cáo Admin & CTV)"
                  >
                    <ShieldCheck
                      className={`w-4 h-4 shrink-0 ${
                        viewMode === 'admin-ctv' ? 'text-amber-600' : 'text-slate-400'
                      }`}
                    />
                    <span>Giám sát Lễ tân &amp;CTV</span>
                  </button>

                  {/* Tab 3: Báo Cáo Lớp Học */}
                  <button
                    type="button"
                    onClick={() => setViewMode('classroom-report')}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg text-xs sm:text-[13px] transition-all duration-150 cursor-pointer select-none whitespace-nowrap ${
                      viewMode === 'classroom-report'
                        ? 'bg-white text-[#1B5EA6] shadow-xs border border-slate-200/80 font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-medium'
                    }`}
                    title="Xem Báo Cáo Lớp Học & Lịch Ca Dạy"
                  >
                    <BookOpen
                      className={`w-4 h-4 shrink-0 ${
                        viewMode === 'classroom-report' ? 'text-[#1B5EA6]' : 'text-slate-400'
                      }`}
                    />
                    <span>Báo Cáo Lớp Học</span>
                  </button>

                  {/* Tab 4: Hiện Trạng Camera */}
                  <button
                    type="button"
                    onClick={() => setViewMode('camera-status')}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg text-xs sm:text-[13px] transition-all duration-150 cursor-pointer select-none whitespace-nowrap ${
                      viewMode === 'camera-status'
                        ? 'bg-white text-[#1B5EA6] shadow-xs border border-slate-200/80 font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-medium'
                    }`}
                    title="Xem Hiện Trạng Camera & Thẻ Nhớ Cơ Sở"
                  >
                    <Camera
                      className={`w-4 h-4 shrink-0 ${
                        viewMode === 'camera-status' ? 'text-[#1B5EA6]' : 'text-slate-400'
                      }`}
                    />
                    <span>Hiện Trạng Camera</span>
                  </button>
                </nav>

                {/* Quick Sync Button */}
                <button
                  type="button"
                  onClick={() => void loadData()}
                  disabled={loading}
                  className="p-2 text-slate-500 hover:text-[#1B5EA6] hover:bg-slate-100 rounded-xl border border-slate-200/80 transition-colors shadow-2xs disabled:opacity-50 cursor-pointer hidden md:inline-flex shrink-0"
                  title="Đồng bộ / Tải lại dữ liệu Google Sheet mới nhất"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#1B5EA6]' : ''}`} />
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* Main Content Area */}
        <main className="flex-1 w-full max-w-none py-0">
          {/* Loading & Error States */}
          {viewMode === 'looker-camera' && loading && rawData.length === 0 && (
            <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs p-12 text-center space-y-4 my-6">
              <div className="w-12 h-12 rounded-2xl bg-sky-50 text-[#1B5EA6] flex items-center justify-center mx-auto">
                <RotateCcw className="w-6 h-6 animate-spin" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  Đang tải dữ liệu giám sát qua camera...
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Hệ thống đang nạp và xử lý dữ liệu ca dạy từ Google Sheets. Vui lòng đợi trong giây lát.
                </p>
              </div>
            </div>
          )}

          {viewMode === 'looker-camera' && error && (
            <div
              role="alert"
              className="mb-4 flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                <div>
                  <strong className="block font-bold">Chưa kết nối được dữ liệu gốc</strong>
                  <span className="text-xs">{error}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={loadData}
                className="shrink-0 rounded-lg bg-rose-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-800 cursor-pointer"
              >
                Thử kết nối lại
              </button>
            </div>
          )}

          {/* VIEW 1: 3-PART CAMERA MONITORING REPORT */}
          {mergedData.length > 0 && viewMode === 'looker-camera' && (
            <CameraReportDashboard
              summary={summary}
              rawData={mergedData}
              filteredData={filteredData}
              filters={filters}
              resolutions={resolutions}
              currentMonthKey={currentMonthKey}
              onFilterChange={handleFilterChange}
              onResetFilters={handleResetFilters}
              onSaveResolution={handleSaveResolution}
              onSelectTeacherModal={handleSelectTeacherModal}
              onOpenAuditDetail={(item) => setSelectedAuditItem(item)}
              onOpenEvidence={handleOpenEvidence}
              onOpenAuditLog={() => setViewMode('audit-log')}
            />
          )}

          {/* VIEW: CLASSROOM SCHEDULE & TEACHER ALLOCATION REPORT */}
          {viewMode === 'classroom-report' && (
            <ClassroomReportModule onBack={() => setViewMode('looker-camera')} />
          )}

          {/* VIEW: CAMERA HARDWARE, INCIDENTS & STORAGE REPORT */}
          {viewMode === 'camera-status' && (
            <CameraStatusReportModule
              embedded
              onBack={() => setViewMode('looker-camera')}
            />
          )}

          {/* VIEW: ADMIN & CTV MONITORING (Giám sát Lễ tân &CTV) */}
          {viewMode === 'admin-ctv' && (
            <AdminCtvReportModule onBack={() => setViewMode('looker-camera')} />
          )}

          {/* VIEW: FULL AUDIT LOG TABLE */}
          {mergedData.length > 0 && viewMode === 'audit-log' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setViewMode('looker-camera')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Quay lại Tổng hợp</span>
                  </button>
                  <div>
                    <h2 className="text-sm font-bold text-[#1A3A5C] uppercase tracking-wide">
                      Nhật Ký Giám Sát Chi Tiết ({filteredData.length.toLocaleString('vi-VN')} lượt)
                    </h2>
                  </div>
                </div>
              </div>
              <TeachingTable
                items={filteredData}
                onSelectItem={(item) => setSelectedAuditItem(item)}
                onOpenEvidence={handleOpenEvidence}
              />
            </div>
          )}

          {mergedData.length > 0 && viewMode === 'standards-6' && (
            <div className="space-y-6">
              <TeachingKpiCards
                summary={summary}
                onSelectViolationFilter={() =>
                  handleFilterChange({ onlyViolations: true })
                }
                onSelectSevereFilter={() =>
                  handleFilterChange({ onlySevere: true })
                }
              />
              <TeachingCriteriaGrid criteria={summary.criteria} />
              <TeachingCharts
                summary={summary}
                onSelectViolationCategory={() =>
                  handleFilterChange({ result: 'Vi phạm' })
                }
              />
            </div>
          )}

          {mergedData.length > 0 && viewMode === 'ranking' && (
            <div className="space-y-6">
              <TeacherLeaderboard
                teachers={summary.teacherRanks}
                facilities={summary.facilityRanks}
                onSelectTeacher={(name) => handleSelectTeacherModal(name)}
                onSelectFacility={(fac) => handleFilterChange({ facility: fac })}
              />
            </div>
          )}
        </main>

        {/* MODALS */}
        {selectedTeacherNameForModal && (
          <TeacherViolationDetailModal
            teacherName={selectedTeacherNameForModal}
            allData={mergedData}
            currentFilters={filters}
            currentMonthKey={currentMonthKey}
            onClose={() => setSelectedTeacherNameForModal(null)}
            onOpenEvidence={handleOpenEvidence}
            onOpenSingleAuditDetail={(item) => setSelectedAuditItem(item)}
          />
        )}

        <AuditDetailModal
          item={selectedAuditItem}
          onClose={() => setSelectedAuditItem(null)}
          onOpenEvidence={handleOpenEvidence}
        />

        <EvidenceModal
          imageUrl={evidenceUrl}
          title={evidenceTitle}
          onClose={() => setEvidenceUrl(null)}
        />

        {isAiModalOpen && (
          <TeachingAiModal
            isOpen={isAiModalOpen}
            onClose={() => setIsAiModalOpen(false)}
            summary={summary}
          />
        )}
      </div>
    </Suspense>
  );
};
