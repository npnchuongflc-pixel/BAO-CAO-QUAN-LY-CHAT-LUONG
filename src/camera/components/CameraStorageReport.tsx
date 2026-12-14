import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  HardDrive,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Search,
  RefreshCw,
  Download,
  UserCheck,
  Eye,
  AlertOctagon,
  X,
  ShieldAlert,
} from 'lucide-react';
import { CameraStorageRecord, CameraStorageSummary } from '../types/storage';
import { fetchCameraStorageData, exportStorageToCSV } from '../data/cameraStorageService';

interface CameraStorageReportProps {
  onBack?: () => void;
  onViewLocation?: (preview: { camera: string; site?: string; url: string }) => void;
}

export const CameraStorageReport: React.FC<CameraStorageReportProps> = ({
  onViewLocation,
}) => {
  const [records, setRecords] = useState<CameraStorageRecord[]>([]);
  const [summary, setSummary] = useState<CameraStorageSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);

  const [viewTab, setViewTab] = useState<'urgent' | 'all'>('urgent');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedFacility, setSelectedFacility] = useState<string>('all');
  const [selectedManager, setSelectedManager] = useState<string>('all');

  const loadData = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchCameraStorageData(force);
      setRecords(result.records);
      setSummary(result.summary);
      setLastSyncTime(result.lastSync);
    } catch (err: any) {
      console.error('Error fetching camera storage data:', err);
      setError(err.message || 'Lỗi khi tải dữ liệu thẻ nhớ từ Google Sheets.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(true);
  }, [loadData]);

  const facilityList = useMemo(() => {
    const map = new Map<string, string>();
    records.forEach((r) => {
      if (r.facilityName) {
        map.set(r.facilityName, r.facilityName);
      }
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [records]);

  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (viewTab === 'urgent') {
        const isUrgent =
          r.storageStatus === 'expired' ||
          r.cycleStatus === 'overdue' ||
          r.cycleStatus === 'not_checked' ||
          r.storageStatus === 'critical' ||
          r.storageStatus === 'error';
        if (!isUrgent) return false;
      }

      if (selectedManager !== 'all' && r.manager !== selectedManager) {
        return false;
      }

      if (
        selectedFacility !== 'all' &&
        r.facilityName !== selectedFacility &&
        r.facilityCode !== selectedFacility
      ) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = r.deviceName.toLowerCase().includes(q);
        const matchFacility = r.facilityName.toLowerCase().includes(q);
        const matchCode = r.facilityCode.toLowerCase().includes(q);
        const matchNote = r.note.toLowerCase().includes(q);
        const matchManager = r.manager.toLowerCase().includes(q);
        if (!matchName && !matchFacility && !matchCode && !matchNote && !matchManager) {
          return false;
        }
      }

      return true;
    });
  }, [records, viewTab, selectedManager, selectedFacility, searchQuery]);

  const urgentCount = useMemo(() => {
    return records.filter(
      (r) =>
        r.storageStatus === 'expired' ||
        r.cycleStatus === 'overdue' ||
        r.cycleStatus === 'not_checked' ||
        r.storageStatus === 'critical' ||
        r.storageStatus === 'error'
    ).length;
  }, [records]);

  const handleExportCSV = () => {
    const csv = exportStorageToCSV(filteredRecords);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CVSG_KiemTra_TheNho_Camera_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Sub-header */}
      <div className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#1B5EA6]/10 text-[#1B5EA6] flex items-center justify-center shrink-0">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-sm sm:text-base font-bold text-[#1A3A5C] uppercase tracking-tight">
                Kiểm Tra Lưu Trữ Thẻ Nhớ Camera
              </h4>
              <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                Chu kỳ 14 ngày
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Theo dõi số ngày lưu trữ thực tế và nhắc nhở kiểm tra định kỳ 2 tuần
              {lastSyncTime ? ` · Cập nhật: ${lastSyncTime}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center">
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#1B5EA6]' : ''}`} />
            <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3 py-1.5 rounded-xl bg-[#1B5EA6] hover:bg-[#154b86] text-white text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Summary KPIs & Manager Responsibility */}
      {summary && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 flex-wrap gap-2">
            <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] uppercase tracking-wide">
              Số Liệu Thẻ Nhớ &amp; Tiến Độ Phân Công Kiểm Tra
            </h4>
            <div className="text-xs font-mono text-slate-600 tabular-nums">
              Tổng: <strong className="text-[#1A3A5C]">{summary.totalDevices}</strong> camera ({summary.totalFacilities} cơ sở)
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() => {
                setViewTab('urgent');
                setSelectedManager('all');
                setSelectedFacility('all');
              }}
              className="text-left bg-slate-50/70 hover:bg-rose-50/40 border border-slate-200/80 rounded-xl p-4 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-slate-600 pb-2 border-b border-slate-200/80">
                <span className="text-[11px] font-bold uppercase tracking-wider">Hết thẻ / 0 ngày</span>
                <AlertOctagon className="w-4 h-4 text-rose-600" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-rose-700 font-mono tabular-nums mt-2">
                {summary.expiredStorageCount}
                <span className="text-xs font-normal text-slate-500 ml-1.5">camera</span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Không còn dữ liệu lưu trữ (cần thay/format)
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setViewTab('urgent');
                setSelectedManager('all');
                setSelectedFacility('all');
              }}
              className="text-left bg-slate-50/70 hover:bg-amber-50/40 border border-slate-200/80 rounded-xl p-4 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-slate-600 pb-2 border-b border-slate-200/80">
                <span className="text-[11px] font-bold uppercase tracking-wider">Quá hạn 2 tuần</span>
                <ShieldAlert className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-amber-800 font-mono tabular-nums mt-2">
                {summary.overdueCycleCount + summary.notCheckedCount}
                <span className="text-xs font-normal text-slate-500 ml-1.5">camera</span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Đã quá 14 ngày chưa kiểm tra lại
              </p>
            </button>

            <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4">
              <div className="flex items-center justify-between text-slate-600 pb-2 border-b border-slate-200/80">
                <span className="text-[11px] font-bold uppercase tracking-wider">Lưu trữ &lt; 14 ngày</span>
                <Clock className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-[#1A3A5C] font-mono tabular-nums mt-2">
                {summary.shortStorageCount}
                <span className="text-xs font-normal text-slate-500 ml-1.5">camera</span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Ghi đè nhanh, cần theo dõi định kỳ
              </p>
            </div>

            <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4">
              <div className="flex items-center justify-between text-slate-600 pb-2 border-b border-slate-200/80">
                <span className="text-[11px] font-bold uppercase tracking-wider">Đạt chuẩn (≥ 14d)</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-emerald-700 font-mono tabular-nums mt-2">
                {summary.goodStorageCount}
                <span className="text-xs font-normal text-slate-500 ml-1.5">camera</span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Thời gian lưu trữ từ 14 – 45+ ngày
              </p>
            </div>
          </div>

          {/* Managers Progress */}
          <div className="pt-2">
            <div className="text-xs font-bold text-slate-600 mb-2 flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-[#1B5EA6]" />
              <span>Tiến độ kiểm tra định kỳ theo nhân viên phụ trách (bấm để lọc):</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {summary.managers.map((mgr) => {
                const isSelected = selectedManager === mgr.name;
                const hasIssues = mgr.expired > 0 || mgr.overdue > 0;

                return (
                  <button
                    key={mgr.name}
                    type="button"
                    onClick={() => setSelectedManager(isSelected ? 'all' : mgr.name)}
                    className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-sky-50 border-[#1B5EA6] ring-1 ring-[#1B5EA6]/20'
                        : hasIssues
                        ? 'bg-slate-50/70 border-slate-200 hover:border-[#1B5EA6]/50'
                        : 'bg-slate-50/70 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs ${
                          isSelected ? 'bg-[#1B5EA6] text-white' : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {mgr.name.split(' ').slice(-1)[0][0]}
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-800">{mgr.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          Phụ trách: <strong className="text-slate-700">{mgr.total}</strong> camera
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs flex-wrap justify-end">
                      {mgr.expired > 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 font-mono tabular-nums">
                          {mgr.expired} hết thẻ
                        </span>
                      )}
                      {mgr.overdue > 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 font-mono tabular-nums">
                          {mgr.overdue} quá hạn
                        </span>
                      )}
                      {mgr.expired === 0 && mgr.overdue === 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Đạt chuẩn 100%
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Storage Records Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 bg-slate-50/70 border-b border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-0.5 self-start">
            <button
              type="button"
              onClick={() => setViewTab('urgent')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewTab === 'urgent'
                  ? 'bg-white text-rose-700 font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Cần xử lý ({urgentCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setViewTab('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewTab === 'all'
                  ? 'bg-white text-[#1B5EA6] font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Tất cả ({records.length})</span>
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm mã camera, cơ sở..."
                className="w-44 sm:w-52 pl-8 pr-7 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B5EA6] font-medium"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <select
              value={selectedFacility}
              onChange={(e) => setSelectedFacility(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-[#1B5EA6] max-w-[180px] cursor-pointer"
            >
              <option value="all">Tất cả cơ sở ({facilityList.length})</option>
              {facilityList.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>

            {(selectedFacility !== 'all' || selectedManager !== 'all' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedFacility('all');
                  setSelectedManager('all');
                  setSearchQuery('');
                }}
                className="text-xs text-[#1B5EA6] hover:underline font-semibold px-2 py-1 cursor-pointer"
              >
                Đặt lại
              </button>
            )}
          </div>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="p-10 text-center">
            <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-700">
              {viewTab === 'urgent'
                ? 'Không có camera nào đang cần xử lý theo bộ lọc này'
                : 'Không tìm thấy camera nào phù hợp'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {viewTab === 'urgent'
                ? 'Tất cả thẻ nhớ đều đang hoạt động tốt hoặc trong hạn kiểm tra 2 tuần.'
                : 'Vui lòng kiểm tra lại từ khóa tìm kiếm hoặc chọn cơ sở khác.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
            <table className="w-full text-left text-xs text-slate-700 border-collapse">
              <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 uppercase tracking-wider sticky top-0 z-10 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Mã Camera</th>
                  <th className="px-3 py-3">Cơ Sở &amp; Phụ Trách</th>
                  <th className="px-3 py-3">Ngày Kiểm Tra</th>
                  <th className="px-3 py-3">Chu Kỳ 2 Tuần</th>
                  <th className="px-3 py-3">Thời Gian Lưu Trữ</th>
                  <th className="px-3 py-3">Ghi Chú</th>
                  <th className="px-3 py-3 text-center">Ảnh Vị Trí</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.map((item) => (
                  <tr
                    key={item.id}
                    className={`hover:bg-slate-50/90 transition-colors ${
                      item.storageStatus === 'expired' ? 'bg-rose-50/20' : ''
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-bold text-[#1A3A5C] font-mono">{item.deviceName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Mã: {item.facilityCode}
                      </div>
                    </td>

                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-800">{item.facilityName}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{item.manager}</div>
                    </td>

                    <td className="px-3 py-3">
                      {item.checkDateRaw ? (
                        <div>
                          <div className="font-semibold text-slate-800 flex items-center gap-1 font-mono tabular-nums">
                            <Calendar className="w-3 h-3 text-[#1B5EA6]" />
                            <span>{item.checkDateRaw}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {item.daysSinceLastCheck === 0 ? (
                              <span className="text-emerald-700 font-semibold">Hôm nay</span>
                            ) : (
                              <span>{item.daysSinceLastCheck} ngày trước</span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Chưa kiểm tra</span>
                      )}
                    </td>

                    <td className="px-3 py-3">
                      {item.cycleStatus === 'overdue' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 font-mono tabular-nums">
                          <AlertOctagon className="w-3 h-3 text-rose-600" />
                          <span>Quá hạn ({item.daysSinceLastCheck}d)</span>
                        </span>
                      ) : item.cycleStatus === 'due_soon' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 font-mono tabular-nums">
                          <Clock className="w-3 h-3 text-amber-600" />
                          <span>Sắp đến hạn ({item.daysUntilNextCheck}d)</span>
                        </span>
                      ) : item.cycleStatus === 'valid' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono tabular-nums">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>Trong hạn ({item.daysUntilNextCheck}d)</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                          Chưa kiểm tra
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-3">
                      {item.storageStatus === 'expired' ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-600 text-white">
                          Hết thẻ (0 ngày)
                        </span>
                      ) : typeof item.storageDays === 'number' ? (
                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                          <span className="font-bold text-slate-800">{item.storageDays} ngày</span>
                          {item.storageDays < 14 ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                              &lt;14d
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Đạt chuẩn
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500 text-xs">{item.storageDaysRaw || '—'}</span>
                      )}
                    </td>

                    <td className="px-3 py-3">
                      {item.note ? (
                        <span className="inline-block px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                          {item.note}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>

                    <td className="px-3 py-3 text-center">
                      {item.locationLink ? (
                        <button
                          type="button"
                          onClick={() => {
                            const targetUrl = item.locationLink || '';
                            if (onViewLocation) {
                              onViewLocation({
                                camera: item.deviceName,
                                site: item.facilityName,
                                url: targetUrl,
                              });
                            } else if (targetUrl) {
                              window.open(targetUrl, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-sky-50 text-[#1B5EA6] hover:bg-[#1B5EA6] hover:text-white border border-sky-200 transition-colors inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
                          title="Xem ảnh vị trí camera"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Xem ảnh</span>
                        </button>
                      ) : (
                        <span className="text-slate-400 text-[11px]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default CameraStorageReport;
