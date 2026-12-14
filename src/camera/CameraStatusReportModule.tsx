import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { FilterOptions, CameraAggregate, RawCheckRow } from './types/camera';
import {
  computeDashboardData,
  exportCameraDataToCSV,
  exportDefectiveCamerasToCSV,
  formatDateVN,
  AVAILABLE_MONTHS,
  setMaxDataDate,
} from './data/cameraDataService';
import { fetchGoogleSheetData } from './data/googleSheetSync';
import { Header } from './components/Header';
import { FiltersBar } from './components/FiltersBar';
import { KpiCards } from './components/KpiCards';
import { InsightBanner } from './components/InsightBanner';
import { ChartsSection } from './components/ChartsSection';
import { CameraTable } from './components/CameraTable';
import { DefectiveCamerasReportTable } from './components/DefectiveCamerasReportTable';
import { CameraDetailModal } from './components/CameraDetailModal';
import { LocationPreviewModal, LocationPreviewData } from './components/LocationPreviewModal';
import { CameraStorageReport } from './components/CameraStorageReport';
import { Footer } from './components/Footer';
import { AlertCircle, BarChart3, Download, RefreshCw } from 'lucide-react';

const INITIAL_FILTERS: FilterOptions = {
  periodMonth: '09/2026',
  dateFrom: '2026-09-01',
  dateTo: '2026-09-22',
  site: 'all',
  owner: 'all',
  status: 'all',
  searchQuery: '',
  evidenceOnly: false,
};

export interface CameraStatusReportModuleProps {
  onBack?: () => void;
  initialScrollToStorage?: boolean;
  embedded?: boolean;
}

export function CameraStatusReportModule({
  onBack,
  initialScrollToStorage,
  embedded = false,
}: CameraStatusReportModuleProps) {
  const [filters, setFilters] = useState<FilterOptions>(INITIAL_FILTERS);
  const [inspectionDate, setInspectionDate] = useState<string>('2026-09-22');
  const [selectedCamera, setSelectedCamera] = useState<CameraAggregate | null>(null);
  const [activeLocationPreview, setActiveLocationPreview] = useState<LocationPreviewData | null>(null);

  // Live Google Sheet State
  const [liveRecords, setLiveRecords] = useState<RawCheckRow[] | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const syncingRef = useRef(false);

  // Sync Google Sheets on startup and upon user refresh
  const syncWithSheet = useCallback(async (forceRefresh = false) => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setIsSyncing(true);
    setSyncError(null);
    try {
      const result = await fetchGoogleSheetData(forceRefresh);
      if (result.records && result.records.length > 0) {
        setLiveRecords(result.records);
        setLastSyncTime(result.lastSync);

        let latest = '';
        for (const r of result.records) {
          if (!latest || r.date > latest) {
            latest = r.date;
          }
        }

        if (latest) {
          setMaxDataDate(latest);
          setFilters((prev) => {
            if (prev.dateTo < latest && prev.periodMonth === '09/2026') {
              return { ...prev, dateTo: latest };
            }
            return prev;
          });
          setInspectionDate((prev) => (prev < latest ? latest : prev));
        }
      }
    } catch (err: unknown) {
      console.warn('Google Sheet live sync notice:', err);
      const msg = err instanceof Error ? err.message : 'Lỗi kết nối';
      setSyncError(msg);
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    syncWithSheet(true);

    const interval = setInterval(() => {
      if (!document.hidden) syncWithSheet(true);
    }, 30000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncWithSheet(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncWithSheet]);

  useEffect(() => {
    if (initialScrollToStorage) {
      const timer = setTimeout(() => {
        const el = document.getElementById('camera-storage-report-section');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [initialScrollToStorage]);

  const dashboardData = useMemo(() => {
    return computeDashboardData(filters, inspectionDate, liveRecords || undefined);
  }, [filters, inspectionDate, liveRecords]);

  const {
    kpis,
    cameraList,
    defectiveCamerasReport,
    inspectionDayInfo,
    siteStatsList,
    dailyTrends,
    insight,
    filterOptions,
  } = dashboardData;

  const handleFilterChange = (updated: Partial<FilterOptions>) => {
    setFilters((prev) => ({ ...prev, ...updated }));
  };

  const handleCurrentMonth = () => {
    const current = AVAILABLE_MONTHS[0];
    setFilters({
      periodMonth: current.value,
      dateFrom: current.from,
      dateTo: current.to,
      site: 'all',
      owner: 'all',
      status: 'all',
      searchQuery: '',
      evidenceOnly: false,
    });
  };

  const handleReset = () => {
    setFilters(INITIAL_FILTERS);
  };

  const handleSelectSiteFromChart = (siteName: string) => {
    setFilters((prev) => ({
      ...prev,
      site: prev.site === siteName ? 'all' : siteName,
    }));
  };

  const handleExportCSV = () => {
    const csvContent = exportCameraDataToCSV(cameraList);
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const periodSlug =
      filters.periodMonth !== 'custom'
        ? filters.periodMonth.replace('/', '-')
        : `${filters.dateFrom}_den_${filters.dateTo}`;
    link.setAttribute('href', url);
    link.setAttribute('download', `CVSG_Camera_BaoCao_${periodSlug}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportDefectiveCSV = () => {
    const csvContent = exportDefectiveCamerasToCSV(defectiveCamerasReport);
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `CVSG_Cam_Hu_Ngay_${inspectionDate.replace(/-/g, '')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const periodLabel =
    filters.periodMonth !== 'custom'
      ? `Tháng ${filters.periodMonth} (${formatDateVN(filters.dateFrom)} – ${formatDateVN(filters.dateTo)})`
      : `Từ ${formatDateVN(filters.dateFrom)} đến ${formatDateVN(filters.dateTo)}`;

  return (
    <div className={embedded ? 'text-slate-800 flex flex-col font-sans' : 'min-h-screen bg-slate-100 text-slate-800 flex flex-col font-sans'}>
      {!embedded && (
        <Header
          dateFrom={filters.dateFrom}
          dateTo={filters.dateTo}
          onReset={handleReset}
          onExportCSV={handleExportCSV}
          isSyncing={isSyncing}
          lastSyncTime={lastSyncTime}
          onRefreshData={() => syncWithSheet(true)}
          totalLiveRecords={liveRecords ? liveRecords.length : undefined}
          syncError={syncError}
          onBack={onBack}
        />
      )}

      <main className={embedded ? 'flex-1 w-full max-w-none py-0' : 'flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6'}>
        {embedded && syncError && (
          <div
            role="alert"
            className="mb-4 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{syncError} (Đang sử dụng dữ liệu lưu tạm)</span>
            </div>
            <button
              type="button"
              onClick={() => syncWithSheet(true)}
              disabled={isSyncing}
              className="shrink-0 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 transition cursor-pointer disabled:opacity-60"
            >
              Thử đồng bộ lại
            </button>
          </div>
        )}

        {/* Filter Controls Card */}
        <FiltersBar
          filters={filters}
          availableSites={filterOptions.availableSites}
          availableOwners={filterOptions.availableOwners}
          availableStatuses={filterOptions.availableStatuses}
          totalCamerasCount={cameraList.length}
          onChange={handleFilterChange}
          onCurrentMonth={handleCurrentMonth}
          onReset={handleReset}
        />

        {/* Unified Summary Dashboard Shell (Matched to FacilityQualityModule SummaryDashboard) */}
        <section className="bg-white text-slate-800 rounded-2xl p-5 sm:p-6 mb-8 shadow-xs border border-slate-200/90">
          {/* Top Section Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200/90">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-[#1B5EA6]" />
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#1A3A5C] uppercase">
                  TỔNG HỢP HIỆN TRẠNG CAMERA &amp; LƯU TRỮ ({periodLabel})
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Theo dõi tình trạng hoạt động camera, xử lý thiết bị hư hỏng và kiểm tra lưu trữ thẻ nhớ định kỳ
                {lastSyncTime ? ` · Cập nhật: ${lastSyncTime}` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => syncWithSheet(true)}
                disabled={isSyncing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                title="Đồng bộ dữ liệu camera mới nhất"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-[#1B5EA6]' : 'text-slate-500'}`} />
                <span>{isSyncing ? 'Đang đồng bộ...' : 'Đồng bộ'}</span>
              </button>

              <button
                type="button"
                onClick={handleExportCSV}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1B5EA6] hover:bg-[#154b86] text-white text-xs font-semibold transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
                title="Xuất danh sách camera ra file CSV"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Xuất CSV Camera</span>
              </button>
            </div>
          </div>

          {/* PHẦN 1: CHỈ SỐ HIỆU SUẤT & BIỂU ĐỒ XU HƯỚNG */}
          <div className="mt-6 space-y-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider bg-[#1B5EA6] text-white">
                Phần 1
              </span>
              <h3 className="text-sm sm:text-base font-bold uppercase tracking-wide text-[#1A3A5C]">
                Tổng Quan Hiện Trạng &amp; Xu Hướng Bất Ổn
              </h3>
            </div>

            <KpiCards kpis={kpis} />

            <InsightBanner
              title={insight.title}
              text={insight.text}
              tag={insight.tag}
            />

            <ChartsSection
              siteStatsList={siteStatsList}
              dailyTrends={dailyTrends}
              kpis={kpis}
              periodLabel={periodLabel}
              onSelectSite={handleSelectSiteFromChart}
            />
          </div>

          {/* PHẦN 2: DANH SÁCH CAMERA THEO DÕI & CAMERA ĐANG HƯ */}
          <div className="mt-8 pt-6 border-t border-slate-200 space-y-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider bg-rose-600 text-white">
                Phần 2
              </span>
              <h3 className="text-sm sm:text-base font-bold uppercase tracking-wide text-[#1A3A5C]">
                Danh Sách Camera Cần Theo Dõi &amp; Thiết Bị Đang Hư
              </h3>
            </div>

            <CameraTable
              cameras={cameraList}
              onSelectCamera={setSelectedCamera}
              onViewLocation={setActiveLocationPreview}
            />

            <DefectiveCamerasReportTable
              defectiveList={defectiveCamerasReport}
              cameraAggregates={cameraList}
              periodLabel={periodLabel}
              inspectionDate={inspectionDate}
              inspectionDayInfo={inspectionDayInfo}
              onInspectionDateChange={setInspectionDate}
              onSelectCamera={setSelectedCamera}
              onExportCSV={handleExportDefectiveCSV}
              onViewLocation={setActiveLocationPreview}
            />
          </div>

          {/* PHẦN 3: BÁO CÁO KIỂM TRA THẺ NHỚ & CHU KỲ 2 TUẦN */}
          <div id="camera-storage-report-section" className="mt-8 pt-6 border-t border-slate-200 space-y-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider bg-emerald-600 text-white">
                Phần 3
              </span>
              <h3 className="text-sm sm:text-base font-bold uppercase tracking-wide text-[#1A3A5C]">
                Kiểm Tra Lưu Trữ Thẻ Nhớ &amp; Chu Kỳ Định Kỳ 2 Tuần
              </h3>
            </div>

            <CameraStorageReport onViewLocation={setActiveLocationPreview} />
          </div>
        </section>

        <Footer />
      </main>

      {/* Modals */}
      <CameraDetailModal
        camera={selectedCamera}
        onClose={() => setSelectedCamera(null)}
        onViewLocation={setActiveLocationPreview}
      />

      <LocationPreviewModal
        data={activeLocationPreview}
        onClose={() => setActiveLocationPreview(null)}
      />
    </div>
  );
}

export default CameraStatusReportModule;
