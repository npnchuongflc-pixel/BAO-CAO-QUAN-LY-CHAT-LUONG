import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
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
      <div className="tab-view-wrapper min-h-screen bg-slate-50/60 pb-16">
        {/* Loading & Error States */}
        {loading && rawData.length === 0 && (
          <div className="card panel p-12 text-center bg-white border border-slate-200/80 rounded-2xl shadow-sm space-y-4 my-6">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto animate-pulse">
              <RotateCcw className="w-6 h-6 animate-spin" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">
                Đang Tải Dữ Liệu Kiểm Định Từ Google Sheets...
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Hệ thống đang nạp và xử lý dữ liệu ca dạy từ tab Đánh giá qua
                Camera (25 cột dữ liệu). Vui lòng đợi trong giây lát.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="card panel p-6 bg-rose-50 border border-rose-200 rounded-2xl mb-6 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <AlertCircle className="w-6 h-6 text-rose-600" />
              <div>
                <h4 className="font-bold text-sm text-rose-900">
                  Không thể tải dữ liệu
                </h4>
                <p className="text-xs text-rose-700 mt-0.5">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadData}
              className="px-4 py-2 bg-white hover:bg-rose-100 text-rose-800 text-xs font-bold rounded-xl border border-rose-300 transition-colors"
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
            onOpenClassroomReport={() => setViewMode('classroom-report')}
            onSwitchToCameraStatus={() => setViewMode('camera-status')}
          />
        )}

        {/* VIEW: CLASSROOM SCHEDULE & TEACHER ALLOCATION REPORT */}
        {viewMode === 'classroom-report' && (
          <ClassroomReportModule onBack={() => setViewMode('looker-camera')} />
        )}

        {/* VIEW: CAMERA HARDWARE, INCIDENTS & STORAGE REPORT */}
        {viewMode === 'camera-status' && (
          <CameraStatusReportModule
            onBack={() => setViewMode('looker-camera')}
          />
        )}

        {/* Legacy / Secondary subviews */}
        {mergedData.length > 0 && viewMode === 'audit-log' && (
          <div className="space-y-4">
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
