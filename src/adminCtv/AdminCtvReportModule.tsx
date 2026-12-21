import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  CampusWarningSection,
  type RoleFilterKey,
  type Section2ViewMode,
  type WeekFilterKey,
} from './components/CampusWarningSection';
import { clearEvidenceCache } from './components/EvidencePreview';
import { HandlingSummarySection } from './components/HandlingSummarySection';
import { KpiSummaryCards } from './components/KpiSummaryCards';
import { ReportFilterBar, type TimeFilterMode } from './components/ReportFilterBar';
import { clearCachedToken, getAccessToken, initAuth } from './lib/firebaseAuth';
import { fetchHandlingSheetRecordsFromApi } from './lib/googleSheetsSync';
import { exportFullReportPdf } from './lib/pdfReport';
import type {
  EvaluationRecord,
  EvaluationsResponse,
  HandlingSheetResponse,
} from './types/evaluation';

const DEFAULT_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1If65m8-kv10fLlu9DSgvDJCJEpPBdGrieZ7tJ9aXgmo/edit?gid=1275740707#gid=1275740707';

interface AdminCtvReportModuleProps {
  onBack?: () => void;
}

export function AdminCtvReportModule({ onBack }: AdminCtvReportModuleProps) {
  const [data, setData] = useState<EvaluationsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [timeMode, setTimeMode] = useState<TimeFilterMode>('month');
  const [selectedMonth, setSelectedMonth] = useState<string>('12/2026');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [selectedCampus, setSelectedCampus] = useState<string>('ALL');
  const [section2WeekFilter, setSection2WeekFilter] = useState<WeekFilterKey>('month');
  const [section2RoleFilter, setSection2RoleFilter] = useState<RoleFilterKey>('ALL');
  const [section2ViewMode, setSection2ViewMode] = useState<Section2ViewMode>('person');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [hasInitializedDefaults, setHasInitializedDefaults] = useState(false);
  const [hasEditedCustomDates, setHasEditedCustomDates] = useState(false);

  const [handlingData, setHandlingData] = useState<HandlingSheetResponse | null>(null);
  const [isHandlingLoading, setIsHandlingLoading] = useState(true);
  const [isHandlingRefreshing, setIsHandlingRefreshing] = useState(false);
  const [handlingError, setHandlingError] = useState<string | null>(null);

  const loadHandlingSheet = useCallback(async (refresh = false, silent = false) => {
    if (!silent) {
      if (refresh) {
        setIsHandlingRefreshing(true);
      } else {
        setIsHandlingLoading(true);
      }
      setHandlingError(null);
    }

    try {
      const token = getAccessToken();
      if (token) {
        try {
          const apiData = await fetchHandlingSheetRecordsFromApi(token);
          setHandlingData(apiData);
          setHandlingError(null);
          return;
        } catch (apiErr) {
          if (apiErr instanceof Error && apiErr.message.includes('hết hạn')) {
            clearCachedToken();
          }
          // Fall back to public CSV endpoint
        }
      }

      const response = await fetch(`/api/handling-sheet?t=${Date.now()}`, {
        cache: 'no-store',
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || `Lỗi đọc sheet xử lý (HTTP ${response.status})`);
      }
      setHandlingData(payload as HandlingSheetResponse);
      setHandlingError(null);
    } catch (err) {
      if (!silent) {
        const message =
          err instanceof Error
            ? err.message
            : 'Không thể đọc dữ liệu từ sheet “ADMIN & CTV”.';
        setHandlingError(message);
      }
    } finally {
      if (!silent) {
        setIsHandlingLoading(false);
        setIsHandlingRefreshing(false);
      }
    }
  }, []);

  const loadData = useCallback(
    async (refresh = false, silent = false) => {
      if (!silent) {
        if (refresh) {
          setIsRefreshing(true);
        } else {
          setIsLoading(true);
        }
        setError(null);
      }

      try {
        const response = await fetch(`/api/evaluations?t=${Date.now()}`, {
          cache: 'no-store',
        });
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload?.error || `Lỗi tải dữ liệu (HTTP ${response.status})`);
        }
        const typedPayload = payload as EvaluationsResponse;
        setData(typedPayload);

        const availableMonths = typedPayload.meta.months;
        if (!hasInitializedDefaults) {
          const preferredMonth = availableMonths[0] ?? '12/2026';
          if (preferredMonth) {
            setSelectedMonth(preferredMonth);
          }
          setHasInitializedDefaults(true);
        }

        if (!hasEditedCustomDates) {
          const isoDates = typedPayload.records
            .map((r) => r.isoDate)
            .filter(Boolean)
            .sort();
          if (isoDates.length > 0) {
            setStartDate(isoDates[0]);
            setEndDate(isoDates[isoDates.length - 1]);
          }
        }
      } catch (err) {
        if (!silent) {
          const message =
            err instanceof Error
              ? err.message
              : 'Không thể kết nối đến dữ liệu Google Sheet.';
          setError(message);
        }
      } finally {
        if (!silent) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [hasInitializedDefaults, hasEditedCustomDates]
  );

  useEffect(() => {
    const unsubscribe = initAuth(() => {
      loadHandlingSheet(true, true);
    });
    loadData(false);
    loadHandlingSheet(false);
    return unsubscribe;
  }, [loadData, loadHandlingSheet]);

  useEffect(() => {
    const syncHandlingLive = () => {
      if (document.visibilityState === 'visible') {
        loadHandlingSheet(true, true);
      }
    };
    const syncEvaluationsLive = () => {
      if (document.visibilityState === 'visible') {
        loadData(true, true);
      }
    };
    const syncAll = () => {
      syncHandlingLive();
      syncEvaluationsLive();
    };
    window.addEventListener('focus', syncAll);
    document.addEventListener('visibilitychange', syncAll);
    const handlingIntervalId = window.setInterval(syncHandlingLive, 15000);
    const evalIntervalId = window.setInterval(syncEvaluationsLive, 20000);
    return () => {
      window.removeEventListener('focus', syncAll);
      document.removeEventListener('visibilitychange', syncAll);
      window.clearInterval(handlingIntervalId);
      window.clearInterval(evalIntervalId);
    };
  }, [loadData, loadHandlingSheet]);

  const defaultMonth = useMemo(() => {
    const months = data?.meta.months ?? [];
    return months[0] ?? '12/2026';
  }, [data]);

  const filteredRecords = useMemo<EvaluationRecord[]>(() => {
    if (!data) return [];
    return data.records.filter((record) => {
      if (selectedCampus !== 'ALL' && record.campus !== selectedCampus) {
        return false;
      }
      if (timeMode === 'month') {
        if (selectedMonth && record.month !== selectedMonth) {
          return false;
        }
      } else if (timeMode === 'custom') {
        if (startDate && (!record.isoDate || record.isoDate < startDate)) {
          return false;
        }
        if (endDate && (!record.isoDate || record.isoDate > endDate)) {
          return false;
        }
      }
      return true;
    });
  }, [data, selectedCampus, timeMode, selectedMonth, startDate, endDate]);

  const activeMonth = useMemo(() => {
    return timeMode === 'month' && selectedMonth ? selectedMonth : defaultMonth;
  }, [timeMode, selectedMonth, defaultMonth]);

  const handleReset = () => {
    setTimeMode('month');
    setSelectedMonth(defaultMonth);
    setSelectedCampus('ALL');
    setHasEditedCustomDates(false);
    const isoDates = (data?.records ?? [])
      .map((r) => r.isoDate)
      .filter(Boolean)
      .sort();
    if (isoDates.length > 0) {
      setStartDate(isoDates[0]);
      setEndDate(isoDates[isoDates.length - 1]);
    }
  };

  const handleDownloadPdf = useCallback(async () => {
    if (!data || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      await exportFullReportPdf({
        allRecords: data.records,
        filteredRecords,
        handlingData,
        timeMode,
        selectedMonth,
        activeMonth,
        startDate,
        endDate,
        selectedCampus,
        weekFilter: section2WeekFilter,
        roleFilter: section2RoleFilter,
        viewMode: section2ViewMode,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Không thể xuất toàn bộ báo cáo ra PDF.';
      setError(message);
    } finally {
      setIsExportingPdf(false);
    }
  }, [
    data,
    isExportingPdf,
    filteredRecords,
    handlingData,
    timeMode,
    selectedMonth,
    activeMonth,
    startDate,
    endDate,
    selectedCampus,
    section2WeekFilter,
    section2RoleFilter,
    section2ViewMode,
  ]);

  const formattedSyncTime = useMemo(() => {
    if (!data?.meta.fetchedAt) return '';
    try {
      return new Intl.DateTimeFormat('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(new Date(data.meta.fetchedAt));
    } catch {
      return '';
    }
  }, [data]);

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-5 sm:px-6 lg:px-8">
        {/* Embedded Sub-Header Card */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white px-5 py-3.5 shadow-xs print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 cursor-pointer shrink-0"
                title="Quay lại Giám Sát Giảng Dạy"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Giảng dạy</span>
              </button>
            )}
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 border border-amber-200/80">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 truncate">
                  Giám sát Lễ tân &amp; CTV
                </h2>
                {data && (
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-mono font-semibold text-slate-700 tabular-nums">
                    {data.meta.totalRecords.toLocaleString('vi-VN')} bản ghi
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Nguồn: Sheet{' '}
                <span className="font-semibold text-slate-700">
                  {data?.meta.sheetTitle || 'Đánh giá admin'}
                </span>
                {formattedSyncTime ? ` · Cập nhật lúc ${formattedSyncTime}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href={data?.meta.sourceUrl || DEFAULT_SHEET_URL}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 whitespace-nowrap"
            >
              <span>Mở Google Sheet</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={() => {
                clearEvidenceCache();
                loadData(true);
                loadHandlingSheet(true);
              }}
              disabled={isLoading || isRefreshing}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Đang đồng bộ...' : 'Cập nhật dữ liệu'}</span>
            </button>
          </div>
        </div>

        {/* Error banner */}
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => loadData(true)}
              className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        )}

        {/* 1. Bộ lọc thời gian & cơ sở */}
        <ReportFilterBar
          months={data?.meta.months ?? ['12/2026']}
          campuses={data?.meta.campuses ?? []}
          timeMode={timeMode}
          selectedMonth={selectedMonth}
          startDate={startDate}
          endDate={endDate}
          selectedCampus={selectedCampus}
          filteredCount={filteredRecords.length}
          defaultMonth={defaultMonth}
          onTimeModeChange={setTimeMode}
          onMonthChange={setSelectedMonth}
          onStartDateChange={(date) => {
            setHasEditedCustomDates(true);
            setStartDate(date);
          }}
          onEndDateChange={(date) => {
            setHasEditedCustomDates(true);
            setEndDate(date);
          }}
          onCampusChange={setSelectedCampus}
          onReset={handleReset}
          onDownloadPdf={handleDownloadPdf}
          isExportingPdf={isExportingPdf}
          canExportPdf={!isLoading && (data?.records.length ?? 0) > 0}
        />

        {/* 2. Phần 1: Tổng quan */}
        <KpiSummaryCards
          allRecords={data?.records ?? []}
          activeMonth={activeMonth}
          selectedCampus={selectedCampus}
          isLoading={isLoading}
        />

        {/* 3. Phần 2: Bảng cảnh báo cơ sở theo tuần & tháng */}
        <CampusWarningSection
          allRecords={data?.records ?? []}
          campuses={data?.meta.campuses ?? []}
          activeMonth={activeMonth}
          selectedCampusFilter={selectedCampus}
          weekFilter={section2WeekFilter}
          onWeekFilterChange={setSection2WeekFilter}
          roleFilter={section2RoleFilter}
          onRoleFilterChange={setSection2RoleFilter}
          viewMode={section2ViewMode}
          onViewModeChange={setSection2ViewMode}
          isLoading={isLoading}
          handlingRecords={handlingData?.records ?? []}
          onHandlingSheetUpdated={() => loadHandlingSheet(true)}
        />

        {/* 4. Phần 3: Theo dõi & xử lý vi phạm Admin/CTV */}
        <HandlingSummarySection
          data={handlingData}
          evaluationRecords={data?.records ?? []}
          timeMode={timeMode}
          selectedMonth={selectedMonth}
          startDate={startDate}
          endDate={endDate}
          selectedCampus={selectedCampus}
          isLoading={isHandlingLoading}
          isRefreshing={isHandlingRefreshing}
          error={handlingError}
          onRefresh={() => loadHandlingSheet(true)}
        />
      </main>
    </div>
  );
}
