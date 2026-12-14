import React, { useState, useMemo } from 'react';
import { DefectiveCameraReport, CameraAggregate, InspectionDayInfo } from '../types/camera';
import { formatDateVN } from '../data/cameraDataService';
import {
  AlertOctagon,
  Search,
  Download,
  AlertTriangle,
  ZapOff,
  Activity,
  CheckCircle2,
  Calendar,
  Clock,
  MapPin,
  ChevronRight,
  Filter,
  Image as ImageIcon,
} from 'lucide-react';

interface DefectiveCamerasReportTableProps {
  defectiveList: DefectiveCameraReport[];
  cameraAggregates: CameraAggregate[];
  periodLabel: string;
  inspectionDate: string;
  inspectionDayInfo?: InspectionDayInfo;
  onInspectionDateChange: (date: string) => void;
  onSelectCamera: (cam: CameraAggregate) => void;
  onExportCSV: () => void;
  onViewLocation?: (data: { camera: string; site?: string; url: string }) => void;
}

export const DefectiveCamerasReportTable: React.FC<DefectiveCamerasReportTableProps> = ({
  defectiveList,
  cameraAggregates,
  inspectionDate,
  inspectionDayInfo,
  onInspectionDateChange,
  onSelectCamera,
  onExportCSV,
  onViewLocation,
}) => {
  const [filterCondition, setFilterCondition] = useState<'all' | 'lost' | 'unstable'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSite, setSelectedSite] = useState<string>('all');

  const totalDefective = defectiveList.length;
  const lostCount = defectiveList.filter((d) => d.currentStatus === 'Mất kết nối').length;
  const unstableCount = defectiveList.filter((d) => d.currentStatus === 'Chập chờn').length;
  const uniqueSites = Array.from(new Set(defectiveList.map((d) => d.site))).sort();

  const filteredRows = useMemo(() => {
    return defectiveList.filter((item) => {
      if (filterCondition === 'lost' && item.currentStatus !== 'Mất kết nối') return false;
      if (filterCondition === 'unstable' && item.currentStatus !== 'Chập chờn') return false;
      if (selectedSite !== 'all' && item.site !== selectedSite) return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        const matchCam = item.camera.toLowerCase().includes(q);
        const matchSite = item.site.toLowerCase().includes(q);
        const matchDiag = item.diagnostics.toLowerCase().includes(q);
        const matchOwner = item.owner.toLowerCase().includes(q);
        const matchAction = item.recommendedAction.toLowerCase().includes(q);
        if (!matchCam && !matchSite && !matchDiag && !matchOwner && !matchAction) return false;
      }

      return true;
    });
  }, [defectiveList, filterCondition, selectedSite, searchTerm]);

  const handleRowClick = (cameraCode: string) => {
    const found = cameraAggregates.find((c) => c.camera === cameraCode);
    if (found) {
      onSelectCamera(found);
    }
  };

  const latestDate = inspectionDayInfo?.latestAvailableDate || '2026-09-22';
  const hasRecords = inspectionDayInfo ? inspectionDayInfo.hasRecords : true;

  const quickDates = [
    { label: 'Hôm nay (22/09/2026)', date: '2026-09-22' },
    { label: 'Hôm qua (21/09/2026)', date: '2026-09-21' },
    { label: '20/09/2026', date: '2026-09-20' },
    { label: '19/09/2026', date: '2026-09-19' },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
      {/* Header & Quick Stats */}
      <header className="p-4 sm:p-5 bg-slate-50/70 border-b border-slate-200/80 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
              <AlertOctagon className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm sm:text-base font-bold text-[#1A3A5C] m-0">
                  Báo Cáo Camera Đang Hư Theo Ngày
                </h4>
                <span className="px-2.5 py-0.5 rounded-md text-xs font-mono font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                  {formatDateVN(inspectionDate)}
                </span>
              </div>
              <p className="text-xs text-slate-500 m-0 mt-0.5">
                Danh sách camera ghi nhận mất kết nối hoặc chập chờn trong ngày{' '}
                <strong className="text-slate-700">{formatDateVN(inspectionDate)}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-white border border-slate-300 px-3 py-1.5 rounded-xl">
              <Calendar className="w-3.5 h-3.5 text-[#1B5EA6]" />
              <span className="text-xs font-semibold text-slate-600">Ngày kiểm tra:</span>
              <input
                type="date"
                value={inspectionDate}
                onChange={(e) => e.target.value && onInspectionDateChange(e.target.value)}
                min="2026-03-01"
                max="2030-12-31"
                className="text-xs font-bold text-[#1A3A5C] bg-transparent outline-none cursor-pointer font-mono"
              />
            </div>

            <button
              type="button"
              onClick={onExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-[#1B5EA6] hover:bg-[#154b86] text-white transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất CSV ({totalDefective} cam)</span>
            </button>
          </div>
        </div>

        {/* Quick Date Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-slate-200/70">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">Xem nhanh:</span>
          {quickDates.map((q) => {
            const isActive = inspectionDate === q.date;
            return (
              <button
                key={q.date}
                type="button"
                onClick={() => onInspectionDateChange(q.date)}
                className={`px-2.5 py-1 text-xs rounded-lg font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#1B5EA6] text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {q.label}
              </button>
            );
          })}
        </div>

        {!hasRecords && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-amber-900 text-xs">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Ngày <strong>{formatDateVN(inspectionDate)}</strong> chưa có dữ liệu kiểm tra. Dữ liệu mới nhất hiện có đến ngày{' '}
                <strong>{formatDateVN(latestDate)}</strong>.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onInspectionDateChange(latestDate)}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
            >
              Chuyển về {formatDateVN(latestDate)}
            </button>
          </div>
        )}

        {/* 4 Summary Mini Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
              <span>Tổng camera hư</span>
            </div>
            <div className="text-xl font-extrabold text-[#1A3A5C] font-mono tabular-nums mt-1">
              {totalDefective} <span className="text-xs font-normal text-slate-500">camera</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
              <ZapOff className="w-3.5 h-3.5 text-rose-600" />
              <span>Mất kết nối</span>
            </div>
            <div className="text-xl font-extrabold text-rose-700 font-mono tabular-nums mt-1">
              {lostCount} <span className="text-xs font-normal text-slate-500">camera</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
              <Activity className="w-3.5 h-3.5 text-amber-600" />
              <span>Đang chập chờn</span>
            </div>
            <div className="text-xl font-extrabold text-amber-800 font-mono tabular-nums mt-1">
              {unstableCount} <span className="text-xs font-normal text-slate-500">camera</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-[#1B5EA6]" />
              <span>Cơ sở ảnh hưởng</span>
            </div>
            <div className="text-xl font-extrabold text-[#1A3A5C] font-mono tabular-nums mt-1">
              {uniqueSites.length} <span className="text-xs font-normal text-slate-500">cơ sở</span>
            </div>
          </div>
        </div>
      </header>

      {/* Toolbar */}
      <div className="px-4 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-0.5">
            <button
              type="button"
              onClick={() => setFilterCondition('all')}
              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                filterCondition === 'all'
                  ? 'bg-white text-[#1B5EA6] font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tất cả ({totalDefective})
            </button>
            <button
              type="button"
              onClick={() => setFilterCondition('lost')}
              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                filterCondition === 'lost'
                  ? 'bg-white text-rose-700 font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-rose-700'
              }`}
            >
              Mất kết nối ({lostCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterCondition('unstable')}
              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                filterCondition === 'unstable'
                  ? 'bg-white text-amber-800 font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-amber-800'
              }`}
            >
              Chập chờn ({unstableCount})
            </button>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 px-2.5 py-1.5 rounded-lg">
            <Filter className="w-3 h-3 text-slate-500" />
            <select
              value={selectedSite}
              onChange={(e) => setSelectedSite(e.target.value)}
              className="bg-transparent outline-none text-xs font-medium text-slate-700 cursor-pointer"
            >
              <option value="all">Tất cả cơ sở</option>
              {uniqueSites.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="relative min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Tìm mã camera, cơ sở..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full h-8 pl-8 pr-2.5 text-xs bg-slate-50 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-[#1B5EA6] focus:bg-white font-medium"
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 font-bold uppercase tracking-wider text-[11px]">
              <th className="py-2.5 px-4">Mã Camera &amp; Cơ Sở</th>
              <th className="py-2.5 px-4">Vị Trí Lắp Đặt</th>
              <th className="py-2.5 px-4">Tình Trạng Hiện Trạng</th>
              <th className="py-2.5 px-4">Lần Bị / Gần Nhất</th>
              <th className="py-2.5 px-4 text-right">Thao Tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!hasRecords ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-slate-500">
                  <Clock className="w-8 h-8 mx-auto text-amber-500 mb-2" />
                  <p className="font-bold text-sm text-slate-800 mb-1">
                    Chưa có dữ liệu kiểm tra ngày {formatDateVN(inspectionDate)}
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto mb-3">
                    Dữ liệu thực tế mới nhất hiện có đến ngày {formatDateVN(latestDate)}.
                  </p>
                  <button
                    type="button"
                    onClick={() => onInspectionDateChange(latestDate)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1B5EA6] hover:bg-[#154b86] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Xem ngày {formatDateVN(latestDate)}</span>
                  </button>
                </td>
              </tr>
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-500">
                  <CheckCircle2 className="w-7 h-7 mx-auto text-emerald-500 mb-1.5" />
                  <p className="font-bold text-xs text-slate-800 mb-0.5">
                    Không có camera nào bị hư trong ngày {formatDateVN(inspectionDate)}
                  </p>
                  <p className="text-xs text-slate-500">
                    Tất cả camera đều hoạt động bình thường theo bộ lọc đang chọn.
                  </p>
                </td>
              </tr>
            ) : (
              filteredRows.map((item) => {
                const isLost = item.currentStatus === 'Mất kết nối';

                return (
                  <tr
                    key={item.camera}
                    onClick={() => handleRowClick(item.camera)}
                    className="hover:bg-slate-50/90 transition-colors cursor-pointer group"
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-xs text-[#1A3A5C] bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                          {item.camera}
                        </span>
                        <span className="font-semibold text-xs text-slate-800">{item.site}</span>
                      </div>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      {item.locationLink ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (onViewLocation) {
                              onViewLocation({
                                camera: item.camera,
                                site: item.site,
                                url: item.locationLink!,
                              });
                            } else {
                              window.open(item.locationLink, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          title="Bấm để xem trực tiếp ảnh vị trí lắp đặt camera"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-sky-50 text-[#1B5EA6] hover:bg-[#1B5EA6] hover:text-white border border-sky-200 transition-colors cursor-pointer"
                        >
                          <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>Xem vị trí</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Chưa có link</span>
                      )}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md font-semibold text-[11px] border ${
                          isLost
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {item.currentStatus}
                      </span>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-bold text-xs text-rose-700 font-mono tabular-nums">
                        {item.totalIncidents} lần tái diễn
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        Gần nhất: <strong className="text-slate-700">{item.latestIssueDate}</strong>
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#1B5EA6] hover:bg-sky-50 rounded-lg transition-colors cursor-pointer border border-sky-200"
                      >
                        <span>Chi tiết</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <footer className="px-4 py-3 bg-slate-50/70 border-t border-slate-200/80 flex items-center justify-between text-xs text-slate-600">
        <div className="flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-slate-400" />
          <span>
            Ngày kiểm tra hiện trạng: <strong className="text-slate-800">{formatDateVN(inspectionDate)}</strong>
          </span>
        </div>
        <div className="font-mono font-semibold text-slate-700 tabular-nums">
          Hiển thị <strong>{filteredRows.length}</strong> / <strong>{totalDefective}</strong> camera hư
        </div>
      </footer>
    </section>
  );
};
